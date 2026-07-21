import { inquirySchema } from "@/domain/schemas";
import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { requestFingerprint } from "@/lib/crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function POST(request) {
  try {
    const contentLength = Number(request.headers.get("content-length") || 0);
    if (contentLength > 32_000)
      return jsonError("Request body is too large.", 413, "payload_too_large");
    const parsed = inquirySchema.safeParse(await request.json());
    if (!parsed.success)
      return jsonError(
        "Please check the inquiry fields and try again.",
        422,
        "validation_error",
      );
    if (parsed.data.website)
      return jsonOk({ accepted: true }, 202, noStoreHeaders());

    const {
      organization,
      form,
      idempotencyKey,
      website: _honeypot,
      ...payload
    } = parsed.data;
    const supabase = createSupabaseAdminClient();
    const fingerprint = requestFingerprint(request);
    const { data: allowed, error: rateError } = await supabase.rpc(
      "consume_rate_limit",
      {
        rate_key: `inquiry:${organization}:${fingerprint}`,
        allowed_requests: 8,
        window_seconds: 3600,
      },
    );
    if (rateError) throw rateError;
    if (!allowed)
      return jsonError(
        "Too many inquiries were submitted. Please try again later.",
        429,
        "rate_limited",
        { ...noStoreHeaders(), "Retry-After": "3600" },
      );
    const { data, error } = await supabase.rpc("submit_public_inquiry", {
      org_slug: organization,
      inquiry_form_slug: form,
      submission_key: `${idempotencyKey}:${fingerprint.slice(0, 16)}`,
      payload,
    });
    if (error) throw error;
    return jsonOk(
      { submissionId: data.submissionId, duplicate: data.duplicate },
      data.duplicate ? 200 : 201,
      noStoreHeaders(),
    );
  } catch (error) {
    return routeError(error);
  }
}
