import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { requireAiWorker } from "@/lib/ai/worker-auth";
import { signedFileUrl } from "@/lib/session-prep";

async function attachAssets(admin, job) {
  const fileIds = [];
  if (job.payload?.fileId) fileIds.push(job.payload.fileId);
  if (Array.isArray(job.payload?.fileIds)) fileIds.push(...job.payload.fileIds);
  const assets = [];
  for (const fileId of [...new Set(fileIds)].slice(0, 30)) {
    const { data: file } = await admin
      .from("files")
      .select("id, organization_id, original_name, mime_type")
      .eq("id", fileId)
      .eq("organization_id", job.organization_id)
      .maybeSingle();
    if (!file) continue;
    assets.push({
      fileId: file.id,
      name: file.original_name,
      mimeType: file.mime_type,
      url: await signedFileUrl(file.id, 180),
    });
  }
  return { ...job, assets };
}

export async function POST(request) {
  try {
    const { admin, organizationId } = await requireAiWorker(request);
    const body = await request.json().catch(() => ({}));
    const allowed = Array.isArray(body.allowedTypes) ? body.allowedTypes : null;
    const waitMs = Math.min(Math.max(Number(body.waitMs || 0), 0), 20000);
    const workerName = String(body.workerName || "ec-ai-server").slice(0, 80);
    const started = Date.now();
    let jobs = [];
    while (Date.now() - started <= waitMs) {
      const claimed = await admin.rpc("claim_ai_jobs", {
        org_id: organizationId,
        worker_name: workerName,
        allowed_types: allowed,
        batch_size: 1,
        claim_lane: body.claimLane === "all" ? "all" : "realtime",
      });
      if (claimed.error) throw claimed.error;
      jobs = claimed.data || [];
      if (jobs.length || waitMs === 0) break;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    const hydrated = [];
    for (const job of jobs) hydrated.push(await attachAssets(admin, job));
    return jsonOk({ jobs: hydrated }, 200, noStoreHeaders());
  } catch (error) {
    if (error.status === 401) return jsonError("Unauthorized.", 401, "unauthorized", noStoreHeaders());
    if (error.status === 429) return jsonError("Please slow down.", 429, "rate_limited", noStoreHeaders());
    return routeError(error);
  }
}
