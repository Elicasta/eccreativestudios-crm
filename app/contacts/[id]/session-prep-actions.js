"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { enqueueAiJob } from "@/lib/ai/jobs";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireOrganizationMembership, requireUser } from "@/lib/supabase/auth";

function fail(contactId, message) {
  redirect(`/contacts/${contactId}?error=${encodeURIComponent(message)}`);
}

export async function setSessionPrepOverride(formData) {
  const contactId = String(formData.get("contactId") || "");
  const projectId = String(formData.get("projectId") || "");
  const override = String(formData.get("override") || "") || null;
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("staff_set_session_prep_override", {
    target_project_id: projectId,
    override_value: override,
  });
  if (error) fail(contactId, error.message);
  revalidatePath(`/contacts/${contactId}`);
}

export async function saveBriefSection(formData) {
  const contactId = String(formData.get("contactId") || "");
  const sectionId = String(formData.get("sectionId") || "");
  let content;
  try {
    content = JSON.parse(String(formData.get("content") || "{}"));
  } catch {
    fail(contactId, "Section content must be valid JSON.");
  }
  const { supabase } = await requireUser();
  const { data: section } = await supabase
    .from("photoshoot_brief_sections")
    .select("id, organization_id, brief_id")
    .eq("id", sectionId)
    .maybeSingle();
  if (!section) fail(contactId, "Section not found.");
  await requireOrganizationMembership(section.organization_id, ["owner", "admin", "manager", "staff"]);
  const { error } = await supabase
    .from("photoshoot_brief_sections")
    .update({ content, updated_at: new Date().toISOString() })
    .eq("id", sectionId);
  if (error) fail(contactId, error.message);
  await supabase.from("activity_logs").insert({
    organization_id: section.organization_id,
    entity_type: "photoshoot_brief",
    entity_id: section.brief_id,
    action: "brief.section_edited",
    summary: "Staff edited a photoshoot brief section",
  });
  revalidatePath(`/contacts/${contactId}`);
}

export async function regenerateBriefSection(formData) {
  const contactId = String(formData.get("contactId") || "");
  const organizationId = String(formData.get("organizationId") || "");
  const projectId = String(formData.get("projectId") || "");
  const sectionKey = String(formData.get("sectionKey") || "");
  await requireOrganizationMembership(organizationId, ["owner", "admin", "manager", "staff"]);
  const admin = createSupabaseAdminClient();
  await enqueueAiJob(admin, {
    organizationId,
    projectId,
    contactId,
    jobType: "regenerate_section",
    payload: { sectionKey },
    dedupe: `regen:${projectId}:${sectionKey}:${Date.now()}`,
  });
  revalidatePath(`/contacts/${contactId}`);
}

export async function runAiJobNow(formData) {
  const contactId = String(formData.get("contactId") || "");
  const jobId = String(formData.get("jobId") || "");
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("staff_run_ai_job_now", { target_job_id: jobId });
  if (error) fail(contactId, error.message);
  revalidatePath(`/contacts/${contactId}`);
}

export async function publishBrief(formData) {
  const contactId = String(formData.get("contactId") || "");
  const briefId = String(formData.get("briefId") || "");
  const { supabase, user } = await requireUser();
  const { data: brief } = await supabase
    .from("photoshoot_briefs")
    .select("id, organization_id, project_id, contact_id")
    .eq("id", briefId)
    .maybeSingle();
  if (!brief) fail(contactId, "Brief not found.");
  await requireOrganizationMembership(brief.organization_id, ["owner", "admin", "manager", "staff"]);
  const { error } = await supabase
    .from("photoshoot_briefs")
    .update({
      status: "published",
      published_at: new Date().toISOString(),
      published_by: user.id,
    })
    .eq("id", briefId);
  if (error) fail(contactId, error.message);
  await supabase
    .from("session_prep_states")
    .update({ status: "published" })
    .eq("project_id", brief.project_id);
  await supabase.from("activity_logs").insert({
    organization_id: brief.organization_id,
    actor_user_id: user.id,
    contact_id: brief.contact_id,
    project_id: brief.project_id,
    entity_type: "photoshoot_brief",
    entity_id: brief.id,
    action: "brief.published",
    summary: "Photoshoot brief published to the client portal",
  });
  revalidatePath(`/contacts/${contactId}`);
}
