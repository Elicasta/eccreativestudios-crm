import "server-only";

import {
  defaultBriefSections,
  publicAiSettings,
} from "@/domain/session-prep";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function loadPortalMembership(supabase, userId) {
  const { data: membership } = await supabase
    .from("client_portal_memberships")
    .select(
      "organization_id, contact_id, organizations(id,name,slug,currency,timezone,branding,settings), contacts(id,first_name,last_name,email,phone,preferences)",
    )
    .eq("user_id", userId)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  return membership;
}

export async function ensureBriefDraft(admin, { organizationId, projectId, contactId, settings }) {
  const ai = publicAiSettings(settings || {});
  const { data: existing } = await admin
    .from("photoshoot_briefs")
    .select("id, status")
    .eq("project_id", projectId)
    .maybeSingle();
  if (existing) return existing;
  const { data: brief, error } = await admin
    .from("photoshoot_briefs")
    .insert({
      organization_id: organizationId,
      project_id: projectId,
      contact_id: contactId,
      status: "draft",
      thank_you: ai.thankYou,
    })
    .select("id, status")
    .single();
  if (error) throw error;
  const sections = defaultBriefSections({
    thankYou: ai.thankYou,
    signature: ai.thankYouSignature,
  });
  const rows = Object.entries(sections).map(([section_key, content], position) => ({
    organization_id: organizationId,
    brief_id: brief.id,
    section_key,
    content,
    position,
  }));
  const inserted = await admin.from("photoshoot_brief_sections").insert(rows);
  if (inserted.error) throw inserted.error;
  return brief;
}

export async function signedFileUrl(fileId, expiresIn = 120) {
  const admin = createSupabaseAdminClient();
  const { data: file } = await admin
    .from("files")
    .select("id, bucket, object_path, upload_status, organization_id")
    .eq("id", fileId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!file || file.upload_status !== "ready") return null;
  const { data } = await admin.storage
    .from(file.bucket)
    .createSignedUrl(file.object_path, expiresIn);
  return data?.signedUrl || null;
}

export { publishEmailContent, unlockEmailContent } from "@/domain/session-prep-email";
