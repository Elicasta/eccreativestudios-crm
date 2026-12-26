import { randomUUID } from "node:crypto";
import path from "node:path";
import { z } from "zod";

import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { loadPortalMembership } from "@/lib/session-prep";
import { requireUser } from "@/lib/supabase/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const schema = z.object({
  projectId: z.uuid(),
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
  size: z.number().int().min(1).max(12_000_000),
});

export async function POST(request) {
  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success)
      return jsonError("This image type or size is not allowed.", 422, "validation_error");
    const { supabase, user } = await requireUser();
    const membership = await loadPortalMembership(supabase, user.id);
    if (!membership) return jsonError("Portal access required.", 403, "forbidden");
    const { data: project } = await supabase
      .from("projects")
      .select("id, contact_id, organization_id")
      .eq("id", parsed.data.projectId)
      .eq("contact_id", membership.contact_id)
      .maybeSingle();
    if (!project) return jsonError("Project not found.", 404, "not_found");
    const admin = createSupabaseAdminClient();
    const { data: state } = await admin.rpc("evaluate_session_prep_unlock", {
      target_project_id: project.id,
    });
    if (!state?.unlocked_at || state.status === "locked")
      return jsonError("Session prep is locked.", 403, "locked");
    const { count } = await admin
      .from("session_prep_inspo")
      .select("id", { count: "exact", head: true })
      .eq("project_id", project.id);
    if ((count || 0) >= 30)
      return jsonError("You can upload up to 30 inspiration images.", 422, "limit");
    const fileId = randomUUID();
    const extension = path.extname(parsed.data.fileName).toLowerCase() || ".jpg";
    const objectPath = `${project.organization_id}/session-prep/${project.id}/${fileId}${/^\.[a-z0-9]{1,10}$/.test(extension) ? extension : ".jpg"}`;
    const { data: signed, error: signError } = await admin.storage
      .from("crm-private")
      .createSignedUploadUrl(objectPath);
    if (signError) throw signError;
    const { error: fileError } = await admin.from("files").insert({
      id: fileId,
      organization_id: project.organization_id,
      contact_id: project.contact_id,
      project_id: project.id,
      uploaded_by: user.id,
      bucket: "crm-private",
      object_path: objectPath,
      original_name: parsed.data.fileName,
      mime_type: parsed.data.mimeType,
      size_bytes: parsed.data.size,
      category: "image",
      visibility: "client",
      upload_status: "pending",
    });
    if (fileError) throw fileError;
    return jsonOk(
      { fileId, path: objectPath, token: signed.token, signedUrl: signed.signedUrl },
      201,
      noStoreHeaders(),
    );
  } catch (error) {
    return routeError(error);
  }
}
