import { randomUUID } from "node:crypto";
import path from "node:path";
import { z } from "zod";

import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { requireOrganizationMembership } from "@/lib/supabase/auth";

const ALLOWED_TYPES = new Set([
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);
const uploadSchema = z.object({
  organizationId: z.uuid(),
  contactId: z.uuid().nullable().optional(),
  projectId: z.uuid().nullable().optional(),
  fileName: z.string().trim().min(1).max(180),
  mimeType: z.string().max(150),
  size: z.number().int().min(1).max(52_428_800),
  category: z
    .enum([
      "contract",
      "invoice",
      "questionnaire",
      "image",
      "deliverable",
      "attachment",
      "document",
    ])
    .default("document"),
  visibility: z.enum(["private", "client"]).default("private"),
});

function safeExtension(fileName) {
  const extension = path.extname(fileName).toLowerCase();
  return /^\.[a-z0-9]{1,10}$/.test(extension) ? extension : "";
}

export async function POST(request) {
  try {
    const parsed = uploadSchema.safeParse(await request.json());
    if (!parsed.success || !ALLOWED_TYPES.has(parsed.data?.mimeType))
      return jsonError(
        "This file type or size is not allowed.",
        422,
        "validation_error",
      );
    const input = parsed.data;
    const { supabase, user } = await requireOrganizationMembership(
      input.organizationId,
      ["owner", "admin", "manager", "staff"],
    );
    const fileId = randomUUID();
    const objectPath = `${input.organizationId}/${input.projectId || "unassigned"}/${fileId}${safeExtension(input.fileName)}`;
    const { data: signedUpload, error: signError } = await supabase.storage
      .from("crm-private")
      .createSignedUploadUrl(objectPath);
    if (signError) throw signError;
    const { error: fileError } = await supabase.from("files").insert({
      id: fileId,
      organization_id: input.organizationId,
      contact_id: input.contactId || null,
      project_id: input.projectId || null,
      uploaded_by: user.id,
      bucket: "crm-private",
      object_path: objectPath,
      original_name: input.fileName,
      mime_type: input.mimeType,
      size_bytes: input.size,
      category: input.category,
      visibility: input.visibility,
      upload_status: "pending",
    });
    if (fileError) throw fileError;
    return jsonOk(
      {
        fileId,
        path: objectPath,
        token: signedUpload.token,
        signedUrl: signedUpload.signedUrl,
      },
      201,
      noStoreHeaders(),
    );
  } catch (error) {
    return routeError(error);
  }
}
