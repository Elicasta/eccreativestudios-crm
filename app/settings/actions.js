"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireOrganizationMembership } from "@/lib/supabase/auth";

function fail(message, organizationId) {
  redirect(`/settings?workspace=${encodeURIComponent(organizationId)}&error=${encodeURIComponent(message)}`);
}
function refresh() {
  revalidatePath("/settings");
  revalidatePath("/");
}

export async function updateBusiness(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const name = String(formData.get("name") || "").trim();
  const timezone = String(formData.get("timezone") || "America/New_York");
  const currency = String(formData.get("currency") || "USD").toUpperCase();
  const senderName = String(formData.get("senderName") || "").trim();
  const senderEmail = String(formData.get("senderEmail") || "")
    .trim()
    .toLowerCase();
  if (!name || !/^[A-Z]{3}$/.test(currency))
    fail("Business settings are invalid.", organizationId);
  const { supabase } = await requireOrganizationMembership(organizationId, [
    "owner",
    "admin",
  ]);
  const { error } = await supabase
    .from("organizations")
    .update({
      name,
      timezone,
      currency,
      sender_name: senderName || null,
      sender_email: senderEmail || null,
    })
    .eq("id", organizationId);
  if (error) fail(error.message, organizationId);
  refresh();
}

export async function inviteTeamMember(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const email = String(formData.get("email") || "")
    .trim()
    .toLowerCase();
  const role = String(formData.get("role") || "staff");
  if (!email || !["admin", "manager", "staff", "brief_reviewer"].includes(role))
    fail("Team invitation is invalid.", organizationId);
  const { user } = await requireOrganizationMembership(organizationId, [
    "owner",
    "admin",
  ]);
  const env = getServerEnv();
  const admin = createSupabaseAdminClient();
  let userId;
  const invited = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"}/auth/callback?next=/`,
  });
  if (invited.data?.user) userId = invited.data.user.id;
  if (!userId) {
    for (let page = 1; page <= 10 && !userId; page += 1) {
      const listed = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      userId = listed.data?.users?.find(
        (item) => item.email?.toLowerCase() === email,
      )?.id;
      if ((listed.data?.users?.length || 0) < 1000) break;
    }
  }
  if (!userId) fail(invited.error?.message || "Team invitation failed.", organizationId);
  const { error } = await admin.from("organization_members").upsert(
    {
      organization_id: organizationId,
      user_id: userId,
      role,
      status: "active",
      invited_by: user.id,
      invited_email: email,
      invited_at: new Date().toISOString(),
    },
    { onConflict: "organization_id,user_id" },
  );
  if (error) fail(error.message, organizationId);
  refresh();
}

export async function createService(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const name = String(formData.get("name") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const duration = Number(formData.get("duration") || 60);
  const price = Number(formData.get("price") || 0);
  if (!name || duration <= 0 || price < 0) fail("Service details are invalid.", organizationId);
  const { supabase } = await requireOrganizationMembership(organizationId, [
    "owner",
    "admin",
    "manager",
  ]);
  const { error } = await supabase.from("services").insert({
    organization_id: organizationId,
    name,
    description: description || null,
    duration_minutes: duration,
    base_price: price,
  });
  if (error) fail(error.message, organizationId);
  refresh();
}

export async function createEmailTemplate(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const name = String(formData.get("name") || "").trim();
  const subject = String(formData.get("subject") || "").trim();
  const body = String(formData.get("body") || "").trim();
  if (!name || !subject || !body)
    fail("Template name, subject, and body are required.", organizationId);
  const { supabase } = await requireOrganizationMembership(organizationId, [
    "owner",
    "admin",
    "manager",
  ]);
  const html = `<p>${body.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("\n", "</p><p>")}</p>`;
  const { error } = await supabase.from("email_templates").insert({
    organization_id: organizationId,
    name,
    subject,
    body_text: body,
    body_html: html,
  });
  if (error) fail(error.message, organizationId);
  refresh();
}

export async function createQuestionnaire(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const name = String(formData.get("name") || "").trim();
  const slug = String(formData.get("slug") || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const questions = [1, 2, 3]
    .map((index) => String(formData.get(`question${index}`) || "").trim())
    .filter(Boolean);
  const { supabase } = await requireOrganizationMembership(organizationId, [
    "owner",
    "admin",
    "manager",
  ]);
  const { error } = await supabase.rpc("staff_create_questionnaire", {
    org_id: organizationId,
    form_name: name,
    form_slug: slug,
    question_labels: questions,
  });
  if (error) fail(error.message, organizationId);
  refresh();
}

export async function createAutomation(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const name = String(formData.get("name") || "").trim();
  const trigger = String(formData.get("trigger") || "inquiry.received");
  const templateId = String(formData.get("templateId") || "") || null;
  const taskTitle = String(formData.get("taskTitle") || "").trim();
  const delay = Number(formData.get("delay") || 0);
  const { supabase } = await requireOrganizationMembership(organizationId, [
    "owner",
    "admin",
    "manager",
  ]);
  const { error } = await supabase.rpc("staff_create_automation", {
    org_id: organizationId,
    automation_name: name,
    trigger_name: trigger,
    template_id: templateId,
    task_title: taskTitle,
    delay_minutes: delay,
  });
  if (error) fail(error.message, organizationId);
  refresh();
}

export async function rotateAiWorkerToken(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const { user } = await requireOrganizationMembership(organizationId, ["owner", "admin"]);
  const { mintWorkerToken } = await import("@/lib/ai/worker-auth");
  const minted = mintWorkerToken();
  const admin = createSupabaseAdminClient();
  await admin
    .from("ai_worker_credentials")
    .update({ revoked_at: new Date().toISOString(), rotated_at: new Date().toISOString() })
    .eq("organization_id", organizationId)
    .is("revoked_at", null);
  const { error } = await admin.from("ai_worker_credentials").insert({
    organization_id: organizationId,
    token_hash: minted.tokenHash,
    token_prefix: minted.tokenPrefix,
    created_by: user.id,
  });
  if (error) fail(error.message, organizationId);
  refresh();
  redirect(`/settings?workspace=${encodeURIComponent(organizationId)}&workerToken=${encodeURIComponent(minted.token)}`);
}

export async function updateSessionPrepSettings(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const { supabase } = await requireOrganizationMembership(organizationId, ["owner", "admin", "manager"]);
  const { data: organization } = await supabase.from("organizations").select("settings").eq("id", organizationId).single();
  const settings = {
    ...(organization?.settings || {}),
    sessionPrep: {
      thankYou: String(formData.get("thankYou") || "").slice(0, 2000),
      thankYouSignature: String(formData.get("thankYouSignature") || "Emma + Eli").slice(0, 80),
      conciergeFaq: String(formData.get("conciergeFaq") || "").slice(0, 4000),
      conciergePolicies: String(formData.get("conciergePolicies") || "").slice(0, 4000),
      twoStepApproval: formData.get("twoStepApproval") === "on",
    },
    ai: {
      provider: "local",
      cloudFallbackEnabled: formData.get("cloudFallbackEnabled") === "on",
      textModel: String(formData.get("textModel") || "qwen3:8b").slice(0, 80),
      visionModel: String(formData.get("visionModel") || "qwen2.5vl:7b").slice(0, 80),
      embeddingModel: String(formData.get("embeddingModel") || "nomic-embed-text").slice(0, 80),
      conceptImagesEnabled: formData.get("conceptImagesEnabled") === "on",
      heartbeatTimeoutMinutes: Number(formData.get("heartbeatTimeoutMinutes") || 5),
      nightWindowStart: String(formData.get("nightWindowStart") || "23:00"),
      nightWindowEnd: String(formData.get("nightWindowEnd") || "07:00"),
      nightTimezone: "America/New_York",
      dayTextModel: String(formData.get("dayTextModel") || "qwen3:8b").slice(0, 80),
      dayVisionModel: String(formData.get("dayVisionModel") || "qwen2.5vl:7b").slice(0, 80),
      nightTextModel: String(formData.get("nightTextModel") || "qwen3:8b").slice(0, 80),
      nightVisionModel: String(formData.get("nightVisionModel") || "qwen2.5vl:7b").slice(0, 80),
      maxImagesPerBrief: Number(formData.get("maxImagesPerBrief") || 6),
    },
  };
  const { error } = await supabase.from("organizations").update({ settings }).eq("id", organizationId);
  if (error) fail(error.message, organizationId);
  refresh();
}

export async function toggleAutomation(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const automationId = String(formData.get("automationId") || "");
  const enable = String(formData.get("enable") || "false") === "true";
  const { supabase } = await requireOrganizationMembership(organizationId, [
    "owner",
    "admin",
    "manager",
  ]);
  const { error } = await supabase
    .from("automations")
    .update({ enabled: enable, test_mode: !enable })
    .eq("organization_id", organizationId)
    .eq("id", automationId);
  if (error) fail(error.message, organizationId);
  refresh();
}
