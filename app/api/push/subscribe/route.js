import { z } from "zod";

import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { requireOrganizationMembership } from "@/lib/supabase/auth";

const subscriptionSchema = z.object({
  organizationId: z.uuid(),
  subscription: z.object({
    endpoint: z.url().max(2000),
    keys: z.object({
      p256dh: z.string().min(20).max(500),
      auth: z.string().min(8).max(500),
    }),
  }),
});

export async function POST(request) {
  try {
    const parsed = subscriptionSchema.safeParse(await request.json());
    if (!parsed.success)
      return jsonError("Invalid push subscription.", 422, "validation_error");
    const { organizationId, subscription } = parsed.data;
    const { supabase, user } =
      await requireOrganizationMembership(organizationId);
    const { error } = await supabase.from("push_subscriptions").upsert(
      {
        organization_id: organizationId,
        user_id: user.id,
        endpoint: subscription.endpoint,
        p256dh: subscription.keys.p256dh,
        auth_key: subscription.keys.auth,
        user_agent: request.headers.get("user-agent"),
        last_seen_at: new Date().toISOString(),
      },
      { onConflict: "user_id,endpoint" },
    );
    if (error) throw error;
    return jsonOk({ subscribed: true }, 201, noStoreHeaders());
  } catch (error) {
    return routeError(error);
  }
}
