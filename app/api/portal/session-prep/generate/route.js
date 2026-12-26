import { enqueueAiJob } from "@/lib/ai/jobs";
import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { ensureBriefDraft, loadPortalMembership } from "@/lib/session-prep";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/auth";

export async function POST(request) {
  try {
    const { supabase, user } = await requireUser();
    const membership = await loadPortalMembership(supabase, user.id);
    if (!membership) return jsonError("Portal access required.", 403, "forbidden");
    const body = await request.json().catch(() => ({}));
    const projectId = String(body.projectId || "");
    const { data: project } = await supabase
      .from("projects")
      .select("id, organization_id, contact_id, name, start_at, location")
      .eq("id", projectId)
      .eq("contact_id", membership.contact_id)
      .maybeSingle();
    if (!project) return jsonError("Project not found.", 404, "not_found");
    const admin = createSupabaseAdminClient();
    const { data: state } = await admin.rpc("evaluate_session_prep_unlock", {
      target_project_id: project.id,
    });
    if (!state?.unlocked_at || state.status === "locked")
      return jsonError("Session prep is locked.", 403, "locked");
    const { data: inspo } = await admin
      .from("session_prep_inspo")
      .select("id, file_id, caption, analysis")
      .eq("project_id", project.id)
      .order("position");
    if (!inspo?.length)
      return jsonError("Upload at least one inspiration image first.", 422, "missing_inspo");
    await ensureBriefDraft(admin, {
      organizationId: project.organization_id,
      projectId: project.id,
      contactId: project.contact_id,
      settings: membership.organizations?.settings,
    });
    await admin.from("session_prep_states").update({ status: "generating" }).eq("project_id", project.id);
    await enqueueAiJob(admin, {
      organizationId: project.organization_id,
      projectId: project.id,
      contactId: project.contact_id,
      jobType: "generate_brief",
      payload: {
        fileIds: inspo.map((item) => item.file_id),
        notes: state.notes,
        pinterestUrl: state.pinterest_url,
        projectName: project.name,
        sessionDate: project.start_at,
        location: project.location,
      },
      dedupe: `brief:${project.id}:v1`,
    });
    return jsonOk({ queued: true }, 200, noStoreHeaders());
  } catch (error) {
    return routeError(error);
  }
}
