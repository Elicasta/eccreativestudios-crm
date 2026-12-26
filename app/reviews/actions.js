"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { enqueueAiJob } from "@/lib/ai/jobs";
import { REVIEW_ROLES } from "@/lib/workspaces";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireOrganizationMembership, requireUser } from "@/lib/supabase/auth";

function fail(message) {
  redirect(`/reviews?error=${encodeURIComponent(message)}`);
}

export async function assignReviewer(formData) {
  const briefId = String(formData.get("briefId") || "");
  const reviewerId = String(formData.get("reviewerId") || "") || null;
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("staff_assign_brief_reviewer", {
    target_brief_id: briefId,
    reviewer_id: reviewerId,
  });
  if (error) fail(error.message);
  revalidatePath("/reviews");
}

export async function addReviewComment(formData) {
  const briefId = String(formData.get("briefId") || "");
  const organizationId = String(formData.get("organizationId") || "");
  const body = String(formData.get("body") || "").trim();
  if (!body) return;
  const { supabase, user } = await requireOrganizationMembership(organizationId, REVIEW_ROLES);
  const { error } = await supabase.from("brief_review_comments").insert({
    organization_id: organizationId,
    brief_id: briefId,
    author_id: user.id,
    body,
  });
  if (error) fail(error.message);
  await supabase.from("activity_logs").insert({
    organization_id: organizationId,
    actor_user_id: user.id,
    entity_type: "photoshoot_brief",
    entity_id: briefId,
    action: "brief.commented",
    summary: "Internal brief review comment added",
  });
  revalidatePath("/reviews");
  revalidatePath(`/reviews/${briefId}`);
}

export async function reviewBrief(formData) {
  const briefId = String(formData.get("briefId") || "");
  const decision = String(formData.get("decision") || "");
  const note = String(formData.get("note") || "");
  const { supabase } = await requireUser();
  const { data: brief, error } = await supabase.rpc("staff_review_brief", {
    target_brief_id: briefId,
    decision,
    note,
  });
  if (error) fail(error.message);
  if (decision === "publish" && brief?.organization_id) {
    const admin = createSupabaseAdminClient();
    const { data: owners } = await admin
      .from("organization_members")
      .select("user_id")
      .eq("organization_id", brief.organization_id)
      .eq("status", "active")
      .in("role", ["owner", "admin"]);
    if (owners?.length) {
      await admin.from("notifications").insert(
        owners.map((owner) => ({
          organization_id: brief.organization_id,
          user_id: owner.user_id,
          type: "brief_published",
          title: "Photoshoot brief published",
          body: "A reviewed brief is now visible in the client portal.",
          action_url: `/reviews/${briefId}`,
        })),
      );
    }
  }
  revalidatePath("/reviews");
  revalidatePath(`/reviews/${briefId}`);
}

export async function saveReviewSection(formData) {
  const briefId = String(formData.get("briefId") || "");
  const sectionId = String(formData.get("sectionId") || "");
  const organizationId = String(formData.get("organizationId") || "");
  let content;
  try {
    content = JSON.parse(String(formData.get("content") || "{}"));
  } catch {
    fail("Section content must be valid JSON.");
  }
  const { supabase, user } = await requireOrganizationMembership(organizationId, REVIEW_ROLES);
  const { error } = await supabase
    .from("photoshoot_brief_sections")
    .update({ content, updated_at: new Date().toISOString() })
    .eq("id", sectionId);
  if (error) fail(error.message);
  await supabase.from("activity_logs").insert({
    organization_id: organizationId,
    actor_user_id: user.id,
    entity_type: "photoshoot_brief",
    entity_id: briefId,
    action: "brief.section_edited",
    summary: "Brief section edited during review",
  });
  revalidatePath(`/reviews/${briefId}`);
}

export async function chooseBriefImage(formData) {
  const briefId = String(formData.get("briefId") || "");
  const organizationId = String(formData.get("organizationId") || "");
  const sectionId = String(formData.get("sectionId") || "");
  const image = String(formData.get("image") || "");
  const { supabase, user } = await requireOrganizationMembership(organizationId, REVIEW_ROLES);
  const { data: section } = await supabase
    .from("photoshoot_brief_sections")
    .select("id, content")
    .eq("id", sectionId)
    .maybeSingle();
  if (!section) fail("Section not found.");
  const content = { ...(section.content || {}) };
  const images = Array.isArray(content.images) ? content.images : [];
  content.images = [image, ...images.filter((item) => item !== image)].slice(0, 12);
  const { error } = await supabase.from("photoshoot_brief_sections").update({ content }).eq("id", sectionId);
  if (error) fail(error.message);
  await supabase.from("activity_logs").insert({
    organization_id: organizationId,
    actor_user_id: user.id,
    entity_type: "photoshoot_brief",
    entity_id: briefId,
    action: "brief.image_chosen",
    summary: "Reviewer chose a brief image",
  });
  revalidatePath(`/reviews/${briefId}`);
}

export async function regenerateReviewSection(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const projectId = String(formData.get("projectId") || "");
  const contactId = String(formData.get("contactId") || "");
  const sectionKey = String(formData.get("sectionKey") || "");
  const briefId = String(formData.get("briefId") || "");
  await requireOrganizationMembership(organizationId, REVIEW_ROLES);
  const admin = createSupabaseAdminClient();
  await enqueueAiJob(admin, {
    organizationId,
    projectId,
    contactId,
    jobType: "regenerate_section",
    payload: { sectionKey },
    dedupe: `regen:${projectId}:${sectionKey}:${Date.now()}`,
  });
  revalidatePath(`/reviews/${briefId}`);
}

export async function runReviewJobNow(formData) {
  const jobId = String(formData.get("jobId") || "");
  const briefId = String(formData.get("briefId") || "");
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("staff_run_ai_job_now", { target_job_id: jobId });
  if (error) fail(error.message);
  revalidatePath(`/reviews/${briefId}`);
}
