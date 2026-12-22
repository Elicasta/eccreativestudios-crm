import { randomUUID } from "node:crypto";
import path from "node:path";
import { z } from "zod";

import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { requireUser } from "@/lib/supabase/auth";
import { isDocumentStaging } from "@/lib/document-staging";

const ALLOWED_TYPES = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);
const uploadSchema = z.object({
  organizationId: z.uuid(),
  invoiceId: z.uuid(),
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.string().max(150),
  size: z.number().int().min(1).max(10_485_760),
});

function safeExtension(fileName) {
  const extension = path.extname(fileName).toLowerCase();
  return /^\.[a-z0-9]{1,10}$/.test(extension) ? extension : "";
}

export async function POST(request) {
  try {
    if (!isDocumentStaging()) return jsonError("Not found.", 404, "not_found");
    const parsed = uploadSchema.safeParse(await request.json());
    if (!parsed.success || !ALLOWED_TYPES.has(parsed.data?.mimeType))
      return jsonError("This file type or size is not allowed.", 422, "validation_error");
    const input = parsed.data;
    const { supabase, user } = await requireUser();
    const { data: invoice } = await supabase
      .from("invoices")
      .select("id, organization_id, contact_id")
      .eq("id", input.invoiceId)
      .eq("organization_id", input.organizationId)
      .is("deleted_at", null)
      .maybeSingle();
    if (!invoice) return jsonError("Invoice not found.", 404, "not_found");
    const { data: membership } = await supabase
      .from("client_portal_memberships")
      .select("contact_id")
      .eq("user_id", user.id)
      .eq("organization_id", invoice.organization_id)
      .eq("contact_id", invoice.contact_id)
      .eq("status", "active")
      .maybeSingle();
    if (!membership) return jsonError("Invoice not found.", 404, "not_found");
    const fileId = randomUUID();
    const objectPath = `${invoice.organization_id}/zelle/${invoice.contact_id}/${fileId}${safeExtension(input.fileName)}`;
    const { data: signedUpload, error: signError } = await supabase.storage
      .from("crm-private")
      .createSignedUploadUrl(objectPath);
    if (signError) throw signError;
    const { error: fileError } = await supabase.from("files").insert({
      id: fileId,
      organization_id: invoice.organization_id,
      contact_id: invoice.contact_id,
      uploaded_by: user.id,
      bucket: "crm-private",
      object_path: objectPath,
      original_name: input.fileName,
      mime_type: input.mimeType,
      size_bytes: input.size,
      category: "zelle_confirmation",
      visibility: "private",
      upload_status: "pending",
    });
    if (fileError) throw fileError;
    return jsonOk(
      { fileId, path: objectPath, token: signedUpload.token, signedUrl: signedUpload.signedUrl },
      201,
      noStoreHeaders(),
    );
  } catch (error) {
    return routeError(error);
  }
}
