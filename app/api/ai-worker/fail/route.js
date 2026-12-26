import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { markJobFailure } from "@/lib/ai/jobs";
import { requireAiWorker } from "@/lib/ai/worker-auth";

export async function POST(request) {
  try {
    const { admin, organizationId } = await requireAiWorker(request);
    const body = await request.json().catch(() => ({}));
    const { data: job } = await admin
      .from("ai_jobs")
      .select("*")
      .eq("id", String(body.jobId || ""))
      .eq("organization_id", organizationId)
      .maybeSingle();
    if (!job) return jsonError("Job not found.", 404, "not_found", noStoreHeaders());
    await markJobFailure(admin, job, body.error || "Worker reported a failure");
    return jsonOk({ ok: true }, 200, noStoreHeaders());
  } catch (error) {
    if (error.status === 401) return jsonError("Unauthorized.", 401, "unauthorized", noStoreHeaders());
    return routeError(error);
  }
}
