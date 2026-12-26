import "server-only";

import {
  defaultBriefSections,
  publicAiSettings,
  sanitizeConciergeReply,
} from "@/domain/session-prep";
import { ensureBriefDraft } from "@/lib/session-prep";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function enqueueAiJob(admin, input) {
  const { data, error } = await admin.rpc("enqueue_ai_job", {
    org_id: input.organizationId,
    target_project_id: input.projectId || null,
    target_contact_id: input.contactId || null,
    job_type_value: input.jobType,
    payload_value: input.payload || {},
    dedupe: input.dedupe,
  });
  if (error) throw error;
  return data;
}

export async function applyAiJobResult(admin, job, result) {
  if (job.job_type === "concierge_reply") {
    const reply = sanitizeConciergeReply(result?.text || result?.reply || "");
    if (job.payload?.assistantMessageId) {
      await admin
        .from("concierge_messages")
        .update({
          body_text: reply,
          partial_text: null,
          status: "complete",
        })
        .eq("id", job.payload.assistantMessageId)
        .eq("organization_id", job.organization_id);
    }
    if (result?.createTask) {
      await admin.from("tasks").insert({
        organization_id: job.organization_id,
        project_id: job.project_id,
        contact_id: job.contact_id,
        title: result.taskTitle || "Concierge follow-up",
        description: result.taskDescription || reply,
      });
    }
    return;
  }

  if (job.job_type === "analyze_inspo" && job.payload?.inspoId) {
    await admin
      .from("session_prep_inspo")
      .update({
        analysis: result?.analysis || {},
        caption: result?.caption || null,
      })
      .eq("id", job.payload.inspoId)
      .eq("organization_id", job.organization_id);
    return;
  }

  if (job.job_type === "embed") {
    if (job.payload?.inspoId && result?.embedding) {
      await admin
        .from("session_prep_inspo")
        .update({ embedding: result.embedding })
        .eq("id", job.payload.inspoId)
        .eq("organization_id", job.organization_id);
    }
    if (job.payload?.portfolioItemId && result?.embedding) {
      await admin
        .from("portfolio_items")
        .update({ embedding: result.embedding })
        .eq("id", job.payload.portfolioItemId)
        .eq("organization_id", job.organization_id);
    }
    return;
  }

  if (job.job_type === "generate_brief" || job.job_type === "regenerate_section") {
    const { data: organization } = await admin
      .from("organizations")
      .select("settings")
      .eq("id", job.organization_id)
      .single();
    const brief = await ensureBriefDraft(admin, {
      organizationId: job.organization_id,
      projectId: job.project_id,
      contactId: job.contact_id,
      settings: organization?.settings,
    });
    const sections = result?.sections || defaultBriefSections(publicAiSettings(organization?.settings));
    const keys =
      job.job_type === "regenerate_section" && job.payload?.sectionKey
        ? [job.payload.sectionKey]
        : Object.keys(sections);
    for (const key of keys) {
      if (!sections[key]) continue;
      await admin
        .from("photoshoot_brief_sections")
        .update({ content: sections[key], updated_at: new Date().toISOString() })
        .eq("brief_id", brief.id)
        .eq("section_key", key);
    }
    await admin
      .from("photoshoot_briefs")
      .update({ status: "in_review", review_status: "in_review" })
      .eq("id", brief.id);
    const { data: readyBrief } = await admin
      .from("photoshoot_briefs")
      .select("id, assignee_id")
      .eq("id", brief.id)
      .maybeSingle();
    const reviewerIds = [];
    if (readyBrief?.assignee_id) reviewerIds.push(readyBrief.assignee_id);
    else {
      const { data: reviewers } = await admin
        .from("organization_members")
        .select("user_id")
        .eq("organization_id", job.organization_id)
        .eq("status", "active")
        .eq("role", "brief_reviewer");
      reviewerIds.push(...(reviewers || []).map((row) => row.user_id));
    }
    if (reviewerIds.length) {
      await admin.from("notifications").insert(
        reviewerIds.map((userId) => ({
          organization_id: job.organization_id,
          user_id: userId,
          type: "brief_ready",
          title: "Brief ready for review",
          body: "An overnight draft is ready for review.",
          action_url: `/reviews/${brief.id}`,
        })),
      );
    }
    await admin
      .from("session_prep_states")
      .update({ status: "in_review" })
      .eq("project_id", job.project_id);
    await admin.from("activity_logs").insert({
      organization_id: job.organization_id,
      contact_id: job.contact_id,
      project_id: job.project_id,
      entity_type: "photoshoot_brief",
      entity_id: brief.id,
      action: job.job_type === "generate_brief" ? "brief.generated" : "brief.section_regenerated",
      summary:
        job.job_type === "generate_brief"
          ? "Draft photoshoot brief generated for staff review"
          : `Brief section ${job.payload?.sectionKey || ""} regenerated`,
    });
    await admin.from("notifications").insert({
      organization_id: job.organization_id,
      user_id: (
        await admin
          .from("organization_members")
          .select("user_id")
          .eq("organization_id", job.organization_id)
          .eq("status", "active")
          .in("role", ["owner", "admin", "manager"])
          .limit(1)
          .maybeSingle()
      ).data?.user_id,
      type: "brief_review",
      title: "Photoshoot brief ready for review",
      body: "A draft brief is waiting for staff curation.",
      action_url: job.contact_id ? `/contacts/${job.contact_id}` : "/",
    }).then(() => null).catch(() => null);
  }
}

export async function markJobFailure(admin, job, message) {
  const retry = job.attempts < 5;
  await admin
    .from("ai_jobs")
    .update({
      status: retry ? "retry" : "failed",
      run_after: new Date(Date.now() + Math.min(3600, 2 ** job.attempts * 30) * 1000).toISOString(),
      locked_at: null,
      locked_by: null,
      lease_expires_at: null,
      last_error: String(message || "Job failed").slice(0, 2000),
    })
    .eq("id", job.id)
    .eq("organization_id", job.organization_id);
}

export function createAdmin() {
  return createSupabaseAdminClient();
}
