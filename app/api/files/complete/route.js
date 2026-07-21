import { z } from "zod";

import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { requireOrganizationMembership } from "@/lib/supabase/auth";

const completeSchema = z.object({ organizationId: z.uuid(), fileId: z.uuid() });

export async function POST(request) {
  try {
    const parsed = completeSchema.safeParse(await request.json());
    if (!parsed.success)
      return jsonError("Invalid file confirmation.", 422, "validation_error");
    const { organizationId, fileId } = parsed.data;
    const { supabase } = await requireOrganizationMembership(organizationId, [
      "owner",
      "admin",
      "manager",
      "staff",
    ]);
    const { data: file, error } = await supabase
      .from("files")
      .select("id, object_path, upload_status")
      .eq("organization_id", organizationId)
      .eq("id", fileId)
      .single();
    if (error || !file)
      return jsonError("File record not found.", 404, "not_found");
    const parts = file.object_path.split("/");
    const name = parts.pop();
    const folder = parts.join("/");
    const { data: objects, error: listError } = await supabase.storage
      .from("crm-private")
      .list(folder, { search: name, limit: 2 });
    if (listError) throw listError;
    if (!objects?.some((object) => object.name === name))
      return jsonError(
        "The upload has not completed.",
        409,
        "upload_incomplete",
      );
    await supabase
      .from("files")
      .update({ upload_status: "ready" })
      .eq("id", fileId);
    return jsonOk({ fileId, ready: true }, 200, noStoreHeaders());
  } catch (error) {
    return routeError(error);
  }
}
