import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { applyAiJobResult } from "@/lib/ai/jobs";
import { requireAiWorker } from "@/lib/ai/worker-auth";

export async function POST(request) {
  try {
    const { admin, organizationId } = await requireAiWorker(request);
    const body = await request.json().catch(() => ({}));
    const jobId = String(body.jobId || "");
    const { data: job } = await admin
      .from("ai_jobs")
      .select("*")
      .eq("id", jobId)
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (!job) return jsonError("Job not found.", 404, "not_found", noStoreHeaders());
    if (job.status === "completed")
      return jsonOk({ ok: true, duplicate: true }, 200, noStoreHeaders());
    if (job.status !== "running")
      return jsonError("Job is not running.", 409, "invalid_state", noStoreHeaders());
    await applyAiJobResult(admin, job, body.result || {});
    await admin
      .from("ai_jobs")
      .update({
        status: "completed",
        result: body.result || {},
        completed_at: new Date().toISOString(),
        locked_at: null,
        locked_by: null,
        lease_expires_at: null,
        last_error: null,
      })
      .eq("id", job.id);
    return jsonOk({ ok: true }, 200, noStoreHeaders());
  } catch (error) {
    if (error.status === 401) return jsonError("Unauthorized.", 401, "unauthorized", noStoreHeaders());
    return routeError(error);
  }
}
