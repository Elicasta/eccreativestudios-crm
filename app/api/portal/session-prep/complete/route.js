import { z } from "zod";

import { enqueueAiJob } from "@/lib/ai/jobs";
import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { loadPortalMembership } from "@/lib/session-prep";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/auth";

const schema = z.object({ projectId: z.uuid(), fileId: z.uuid() });

export async function POST(request) {
  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return jsonError("Invalid upload confirmation.", 422, "validation_error");
    const { supabase, user } = await requireUser();
    const membership = await loadPortalMembership(supabase, user.id);
    if (!membership) return jsonError("Portal access required.", 403, "forbidden");
    const admin = createSupabaseAdminClient();
    const { data: file } = await admin
      .from("files")
      .select("id, object_path, organization_id, contact_id, project_id, upload_status")
      .eq("id", parsed.data.fileId)
      .eq("contact_id", membership.contact_id)
      .eq("project_id", parsed.data.projectId)
      .maybeSingle();
    if (!file) return jsonError("File not found.", 404, "not_found");
    const parts = file.object_path.split("/");
    const name = parts.pop();
    const folder = parts.join("/");
    const { data: objects, error: listError } = await admin.storage
      .from("crm-private")
      .list(folder, { search: name, limit: 2 });
    if (listError) throw listError;
    if (!objects?.some((object) => object.name === name))
      return jsonError("The upload has not completed.", 409, "upload_incomplete");
    await admin.from("files").update({ upload_status: "ready" }).eq("id", file.id);
    const { count } = await admin
      .from("session_prep_inspo")
      .select("id", { count: "exact", head: true })
      .eq("project_id", file.project_id);
    const { data: inspo, error } = await admin
      .from("session_prep_inspo")
      .insert({
        organization_id: file.organization_id,
        project_id: file.project_id,
        contact_id: file.contact_id,
        file_id: file.id,
        position: count || 0,
      })
      .select("id")
      .single();
    if (error) throw error;
    await admin
      .from("session_prep_states")
      .update({ status: "collecting" })
      .eq("project_id", file.project_id)
      .in("status", ["unlocked", "collecting"]);
    await enqueueAiJob(admin, {
      organizationId: file.organization_id,
      projectId: file.project_id,
      contactId: file.contact_id,
      jobType: "analyze_inspo",
      payload: { inspoId: inspo.id, fileId: file.id },
      dedupe: `analyze:${inspo.id}`,
    });
    await enqueueAiJob(admin, {
      organizationId: file.organization_id,
      projectId: file.project_id,
      contactId: file.contact_id,
      jobType: "embed",
      payload: { inspoId: inspo.id, fileId: file.id },
      dedupe: `embed:inspo:${inspo.id}`,
    });
    return jsonOk({ fileId: file.id, inspoId: inspo.id }, 200, noStoreHeaders());
  } catch (error) {
    return routeError(error);
  }
}
