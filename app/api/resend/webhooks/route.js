import { Webhook } from "svix";

import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { requireServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const STATUS_RANK = {
  draft: 0,
  queued: 1,
  sent: 2,
  delivered: 3,
  opened: 4,
  clicked: 5,
  failed: 6,
  bounced: 6,
  complained: 6,
};
const EVENT_STATUS = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.opened": "opened",
  "email.clicked": "clicked",
  "email.failed": "failed",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.suppressed": "failed",
};

export async function POST(request) {
  try {
    const env = requireServerEnv("RESEND_WEBHOOK_SECRET");
    const eventId = request.headers.get("svix-id");
    const timestamp = request.headers.get("svix-timestamp");
    const signature = request.headers.get("svix-signature");
    if (!eventId || !timestamp || !signature)
      return jsonError("Missing webhook signature.", 400, "missing_signature");

    const payload = await request.text();
    let event;
    try {
      event = new Webhook(env.RESEND_WEBHOOK_SECRET).verify(payload, {
        "svix-id": eventId,
        "svix-timestamp": timestamp,
        "svix-signature": signature,
      });
    } catch {
      return jsonError("Invalid webhook signature.", 400, "invalid_signature");
    }

    const supabase = createSupabaseAdminClient();
    const emailId = event.data?.email_id;
    if (!emailId)
      return jsonOk({ received: true, ignored: true }, 200, noStoreHeaders());
    const { data: message } = await supabase
      .from("messages")
      .select("id, organization_id, status")
      .eq("provider_message_id", emailId)
      .maybeSingle();
    if (!message)
      return jsonOk({ received: true, unmatched: true }, 200, noStoreHeaders());

    const { error: insertError } = await supabase.from("email_events").insert({
      organization_id: message.organization_id,
      message_id: message.id,
      provider_event_id: eventId,
      event_type: event.type,
      payload: event,
      occurred_at: event.created_at || new Date().toISOString(),
    });
    if (insertError?.code === "23505")
      return jsonOk({ received: true, duplicate: true }, 200, noStoreHeaders());
    if (insertError) throw insertError;

    const nextStatus = EVENT_STATUS[event.type];
    if (
      nextStatus &&
      (STATUS_RANK[nextStatus] || 0) >= (STATUS_RANK[message.status] || 0)
    ) {
      const patch = { status: nextStatus };
      if (nextStatus === "delivered")
        patch.delivered_at = event.created_at || new Date().toISOString();
      if (["failed", "bounced", "complained"].includes(nextStatus)) {
        patch.failed_at = event.created_at || new Date().toISOString();
        patch.failure_reason =
          event.data?.bounce?.message ||
          event.data?.failed?.reason ||
          `Resend reported ${event.type}`;
      }
      await supabase.from("messages").update(patch).eq("id", message.id);
    }
    return jsonOk({ received: true }, 200, noStoreHeaders());
  } catch (error) {
    return routeError(error);
  }
}
