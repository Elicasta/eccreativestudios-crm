import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { requireAiWorker } from "@/lib/ai/worker-auth";

export async function POST(request) {
  try {
    const { admin, credential, organizationId } = await requireAiWorker(request);
    const body = await request.json().catch(() => ({}));
    const status = ["online", "busy", "paused"].includes(body.status)
      ? body.status
      : "online";
    const { count } = await admin
      .from("ai_jobs")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", organizationId)
      .in("status", ["pending", "retry", "running"]);
    await admin.from("ai_worker_heartbeats").upsert({
      organization_id: organizationId,
      credential_id: credential.id,
      status,
      queue_depth: count || 0,
      running_job_type: body.runningJobType || null,
      capacity: {
        gpu: body.gpu || null,
        ram: body.ram || null,
        loadedModels: Array.isArray(body.loadedModels) ? body.loadedModels.slice(0, 12) : [],
        paused: Boolean(body.paused),
        enabledJobTypes: Array.isArray(body.enabledJobTypes) ? body.enabledJobTypes : [],
        maxConcurrency: Number(body.maxConcurrency || 1),
      },
      last_seen_at: new Date().toISOString(),
    });
    const { data: organization } = await admin
      .from("organizations")
      .select("settings")
      .eq("id", organizationId)
      .maybeSingle();
    const { publicAiSettings } = await import("@/domain/session-prep");
    return jsonOk(
      { ok: true, queueDepth: count || 0, settings: publicAiSettings(organization?.settings || {}) },
      200,
      noStoreHeaders(),
    );
  } catch (error) {
    if (error.status === 401) return jsonError("Unauthorized.", 401, "unauthorized", noStoreHeaders());
    if (error.status === 429) return jsonError("Please slow down.", 429, "rate_limited", noStoreHeaders());
    return routeError(error);
  }
}
