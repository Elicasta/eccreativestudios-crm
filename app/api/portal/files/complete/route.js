import { z } from "zod";

import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { requireUser } from "@/lib/supabase/auth";
import { isDocumentStaging } from "@/lib/document-staging";

const completeSchema = z.object({ organizationId: z.uuid(), fileId: z.uuid() });

export async function POST(request) {
  try {
    if (!isDocumentStaging()) return jsonError("Not found.", 404, "not_found");
    const parsed = completeSchema.safeParse(await request.json());
    if (!parsed.success)
      return jsonError("Invalid file confirmation.", 422, "validation_error");
    const { organizationId, fileId } = parsed.data;
    const { supabase, user } = await requireUser();
    const { data: file, error } = await supabase
      .from("files")
      .select("id, object_path, upload_status, contact_id, category")
      .eq("organization_id", organizationId)
      .eq("id", fileId)
      .eq("category", "zelle_confirmation")
      .maybeSingle();
    if (error || !file) return jsonError("File record not found.", 404, "not_found");
    const { data: membership } = await supabase
      .from("client_portal_memberships")
      .select("contact_id")
      .eq("user_id", user.id)
      .eq("organization_id", organizationId)
      .eq("contact_id", file.contact_id)
      .eq("status", "active")
      .maybeSingle();
    if (!membership) return jsonError("File record not found.", 404, "not_found");
    const parts = file.object_path.split("/");
    const name = parts.pop();
    const folder = parts.join("/");
    const { data: objects, error: listError } = await supabase.storage
      .from("crm-private")
      .list(folder, { search: name, limit: 2 });
    if (listError) throw listError;
    if (!objects?.some((object) => object.name === name))
      return jsonError("The upload has not completed.", 409, "upload_incomplete");
    const { error: updateError } = await supabase
      .from("files")
      .update({ upload_status: "ready" })
      .eq("id", fileId)
      .eq("organization_id", organizationId);
    if (updateError) throw updateError;
    return jsonOk({ fileId, ready: true }, 200, noStoreHeaders());
  } catch (error) {
    return routeError(error);
  }
}
