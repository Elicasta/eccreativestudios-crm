import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { requireAiWorker } from "@/lib/ai/worker-auth";

export async function POST(request) {
  try {
    const { admin, organizationId } = await requireAiWorker(request);
    const body = await request.json().catch(() => ({}));
    const jobId = String(body.jobId || "");
    const partial = String(body.partialText || "").slice(0, 4000);
    const { data: job } = await admin
      .from("ai_jobs")
      .select("id, organization_id, job_type, payload, status")
      .eq("id", jobId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (!job || job.status !== "running")
      return jsonError("Job not found.", 404, "not_found", noStoreHeaders());
    await admin
      .from("ai_jobs")
      .update({ lease_expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() })
      .eq("id", job.id);
    if (job.job_type === "concierge_reply" && job.payload?.assistantMessageId) {
      await admin
        .from("concierge_messages")
        .update({ partial_text: partial, status: "streaming" })
        .eq("id", job.payload.assistantMessageId)
        .eq("organization_id", organizationId);
    }
    return jsonOk({ ok: true }, 200, noStoreHeaders());
  } catch (error) {
    if (error.status === 401) return jsonError("Unauthorized.", 401, "unauthorized", noStoreHeaders());
    return routeError(error);
  }
}
