import { z } from "zod";

import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { getServerEnv } from "@/lib/env";
import { getResend } from "@/lib/resend";
import { requireOrganizationMembership } from "@/lib/supabase/auth";

const emailSchema = z.object({
  organizationId: z.uuid(),
  contactId: z.uuid(),
  projectId: z.uuid().nullable().optional(),
  subject: z.string().trim().min(1).max(200),
  text: z.string().trim().min(1).max(50_000),
  html: z.string().max(150_000).optional(),
  idempotencyKey: z.string().min(12).max(160),
});

export async function POST(request) {
  try {
    const parsed = emailSchema.safeParse(await request.json());
    if (!parsed.success)
      return jsonError("Invalid email request.", 422, "validation_error");
    const input = parsed.data;
    const { supabase, user } = await requireOrganizationMembership(
      input.organizationId,
      ["owner", "admin", "manager", "staff"],
    );
    const { data: contact, error: contactError } = await supabase
      .from("contacts")
      .select("id, first_name, last_name, email")
      .eq("organization_id", input.organizationId)
      .eq("id", input.contactId)
      .is("deleted_at", null)
      .single();
    if (contactError || !contact?.email)
      return jsonError(
        "This contact does not have a deliverable email address.",
        422,
        "missing_recipient",
      );

    const { data: existing } = await supabase
      .from("messages")
      .select("id, status, provider_message_id")
      .eq("organization_id", input.organizationId)
      .eq("idempotency_key", input.idempotencyKey)
      .maybeSingle();
    if (existing)
      return jsonOk(
        { messageId: existing.id, status: existing.status, duplicate: true },
        200,
        noStoreHeaders(),
      );

    const env = getServerEnv();
    if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL)
      return jsonError(
        "Email delivery is not configured.",
        503,
        "integration_not_configured",
      );
    const { data: message, error: insertError } = await supabase
      .from("messages")
      .insert({
        organization_id: input.organizationId,
        contact_id: input.contactId,
        project_id: input.projectId || null,
        direction: "outbound",
        channel: "email",
        status: "queued",
        subject: input.subject,
        body_text: input.text,
        body_html: input.html || null,
        from_address: env.RESEND_FROM_EMAIL,
        to_addresses: [contact.email],
        idempotency_key: input.idempotencyKey,
        created_by: user.id,
      })
      .select("id")
      .single();
    if (insertError) throw insertError;

    const resend = getResend();
    const result = await resend.emails.send({
      from: env.RESEND_FROM_EMAIL,
      to: [contact.email],
      subject: input.subject,
      text: input.text,
      html: input.html,
    });
    if (result.error) {
      await supabase
        .from("messages")
        .update({
          status: "failed",
          failed_at: new Date().toISOString(),
          failure_reason: result.error.message,
        })
        .eq("id", message.id);
      return jsonError(
        "The email provider rejected this message.",
        502,
        "email_delivery_failed",
      );
    }
    await supabase
      .from("messages")
      .update({
        status: "sent",
        sent_at: new Date().toISOString(),
        provider_message_id: result.data.id,
      })
      .eq("id", message.id);
    return jsonOk(
      {
        messageId: message.id,
        providerMessageId: result.data.id,
        duplicate: false,
      },
      201,
      noStoreHeaders(),
    );
  } catch (error) {
    return routeError(error);
  }
}
