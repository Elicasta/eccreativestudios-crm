import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { getServerEnv } from "@/lib/env";
import { getResend } from "@/lib/resend";
import { publishEmailContent, unlockEmailContent } from "@/lib/session-prep";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

function replaceFields(value, contact) {
  return String(value || "")
    .replaceAll("{{client.first_name}}", contact.first_name || "there")
    .replaceAll("{{client.last_name}}", contact.last_name || "")
    .replaceAll("{{client.email}}", contact.email || "");
}

function replaceHtmlFields(value, contact) {
  const escaped = Object.fromEntries(
    Object.entries(contact).map(([key, entry]) => [
      key,
      String(entry || "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#39;"),
    ]),
  );
  return replaceFields(value, escaped);
}

async function executeRun(supabase, run) {
  const { data: steps, error } = await supabase
    .from("automation_steps")
    .select("id, position, action_type, delay_seconds, config")
    .eq("automation_id", run.automation_id)
    .order("position");
  if (error) throw error;
  const step = steps?.[run.current_step];
  if (!step) {
    await supabase
      .from("automation_runs")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
        locked_at: null,
        locked_by: null,
      })
      .eq("id", run.id);
    return "completed";
  }

  if (step.action_type === "create_task") {
    const dueInSeconds = Math.max(0, Number(step.config?.dueInSeconds || 0));
    const { error: taskError } = await supabase.from("tasks").upsert(
      {
        organization_id: run.organization_id,
        contact_id: run.entity_type === "contact" ? run.entity_id : null,
        title: String(step.config?.title || "Automation follow-up"),
        description: step.config?.description || null,
        due_at: new Date(Date.now() + dueInSeconds * 1000).toISOString(),
        automation_run_id: run.id,
        automation_step_id: step.id,
      },
      {
        onConflict: "automation_run_id,automation_step_id",
        ignoreDuplicates: true,
      },
    );
    if (taskError) throw taskError;
  } else if (step.action_type === "send_email") {
    const env = getServerEnv();
    if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL)
      throw new Error("Resend is not configured.");
    const [{ data: contact }, { data: template }] = await Promise.all([
      supabase
        .from("contacts")
        .select("id, first_name, last_name, email")
        .eq("organization_id", run.organization_id)
        .eq("id", run.entity_id)
        .single(),
      supabase
        .from("email_templates")
        .select("id, subject, body_text, body_html")
        .eq("organization_id", run.organization_id)
        .eq("id", step.config?.templateId)
        .single(),
    ]);
    if (!contact?.email || !template)
      throw new Error("Automation email is missing a contact or template.");
    const idempotencyKey = `automation:${run.id}:${step.id}`;
    const { data: existing } = await supabase
      .from("messages")
      .select("id, status")
      .eq("organization_id", run.organization_id)
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (!existing) {
      const subject = replaceFields(template.subject, contact);
      const text = replaceFields(template.body_text, contact);
      const html = replaceHtmlFields(template.body_html, contact);
      const { data: message, error: messageError } = await supabase
        .from("messages")
        .insert({
          organization_id: run.organization_id,
          contact_id: contact.id,
          direction: "outbound",
          channel: "email",
          status: "queued",
          subject,
          body_text: text,
          body_html: html,
          from_address: env.RESEND_FROM_EMAIL,
          to_addresses: [contact.email],
          idempotency_key: idempotencyKey,
        })
        .select("id")
        .single();
      if (messageError) throw messageError;
      const result = await getResend().emails.send({
        from: env.RESEND_FROM_EMAIL,
        to: [contact.email],
        subject,
        text,
        html,
      });
      if (result.error) throw new Error(result.error.message);
      await supabase
        .from("messages")
        .update({
          status: "sent",
          sent_at: new Date().toISOString(),
          provider_message_id: result.data.id,
        })
        .eq("id", message.id);
    }
  } else {
    throw new Error(`Unsupported automation action: ${step.action_type}`);
  }

  const nextStep = steps[run.current_step + 1];
  await supabase
    .from("automation_runs")
    .update(
      nextStep
        ? {
            status: "pending",
            current_step: run.current_step + 1,
            run_after: new Date(
              Date.now() + Number(nextStep.delay_seconds || 0) * 1000,
            ).toISOString(),
            locked_at: null,
            locked_by: null,
            last_error: null,
          }
        : {
            status: "completed",
            current_step: run.current_step + 1,
            completed_at: new Date().toISOString(),
            locked_at: null,
            locked_by: null,
            last_error: null,
          },
    )
    .eq("id", run.id);
  return nextStep ? "advanced" : "completed";
}

async function sendBrandedEmail(supabase, { organizationId, contact, subject, text, html, idempotencyKey }) {
  const env = getServerEnv();
  if (!env.RESEND_API_KEY || !env.RESEND_FROM_EMAIL || !contact?.email) return false;
  const { data: existing } = await supabase
    .from("messages")
    .select("id")
    .eq("organization_id", organizationId)
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  if (existing) return true;
  const { data: message, error } = await supabase
    .from("messages")
    .insert({
      organization_id: organizationId,
      contact_id: contact.id,
      direction: "outbound",
      channel: "email",
      status: "queued",
      subject,
      body_text: text,
      body_html: html,
      from_address: env.RESEND_FROM_EMAIL,
      to_addresses: [contact.email],
      idempotency_key: idempotencyKey,
    })
    .select("id")
    .single();
  if (error) throw error;
  const result = await getResend().emails.send({
    from: env.RESEND_FROM_EMAIL,
    to: [contact.email],
    subject,
    text,
    html,
  });
  if (result.error) throw new Error(result.error.message);
  await supabase
    .from("messages")
    .update({
      status: "sent",
      sent_at: new Date().toISOString(),
      provider_message_id: result.data.id,
    })
    .eq("id", message.id);
  return true;
}

async function sendSessionPrepEmails(supabase) {
  const env = getServerEnv();
  const portalUrl = env.NEXT_PUBLIC_PORTAL_URL || env.NEXT_PUBLIC_APP_URL || "";
  let sent = 0;
  const { data: unlocked } = await supabase
    .from("session_prep_states")
    .select("id, organization_id, contact_id, project_id")
    .not("unlocked_at", "is", null)
    .is("unlock_email_sent_at", null)
    .limit(20);
  for (const state of unlocked || []) {
    const [{ data: contact }, { data: organization }] = await Promise.all([
      supabase.from("contacts").select("id, first_name, email").eq("id", state.contact_id).single(),
      supabase.from("organizations").select("name").eq("id", state.organization_id).single(),
    ]);
    const content = unlockEmailContent({
      firstName: contact?.first_name,
      portalUrl: `${portalUrl}/portal/session-prep`,
      organizationName: organization?.name || "EC Creative Studios",
    });
    try {
      const ok = await sendBrandedEmail(supabase, {
        organizationId: state.organization_id,
        contact,
        ...content,
        idempotencyKey: `session-prep-unlock:${state.project_id}`,
      });
      if (ok) {
        await supabase
          .from("session_prep_states")
          .update({ unlock_email_sent_at: new Date().toISOString() })
          .eq("id", state.id);
        sent += 1;
      }
    } catch {
      // Leave unsent so the next cron pass can retry.
    }
  }
  const { data: published } = await supabase
    .from("photoshoot_briefs")
    .select("id, organization_id, contact_id, project_id")
    .eq("status", "published")
    .is("publish_email_sent_at", null)
    .limit(20);
  for (const brief of published || []) {
    const [{ data: contact }, { data: organization }] = await Promise.all([
      supabase.from("contacts").select("id, first_name, email").eq("id", brief.contact_id).single(),
      supabase.from("organizations").select("name").eq("id", brief.organization_id).single(),
    ]);
    const content = publishEmailContent({
      firstName: contact?.first_name,
      portalUrl: `${portalUrl}/portal/briefs/${brief.id}`,
      organizationName: organization?.name || "EC Creative Studios",
    });
    try {
      const ok = await sendBrandedEmail(supabase, {
        organizationId: brief.organization_id,
        contact,
        ...content,
        idempotencyKey: `session-prep-publish:${brief.id}`,
      });
      if (ok) {
        await supabase
          .from("photoshoot_briefs")
          .update({ publish_email_sent_at: new Date().toISOString() })
          .eq("id", brief.id);
        sent += 1;
      }
    } catch {
      // Retry on the next cron pass.
    }
  }
  return sent;
}

async function sendMorningAiSummary(supabase) {
  const { morningSummaryDue } = await import("@/domain/ai-schedule");
  if (!morningSummaryDue(new Date())) return 0;
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  const { data: orgs } = await supabase.from("organizations").select("id, name, sender_email").is("deleted_at", null);
  let sent = 0;
  for (const org of orgs || []) {
    const { data: existing } = await supabase
      .from("ai_morning_summaries")
      .select("organization_id")
      .eq("organization_id", org.id)
      .eq("summary_date", today)
      .maybeSingle();
    if (existing) continue;
    const [{ count: ready }, { count: failed }, { count: queued }, { data: members }] = await Promise.all([
      supabase.from("photoshoot_briefs").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("status", "in_review"),
      supabase.from("ai_jobs").select("id", { count: "exact", head: true }).eq("organization_id", org.id).eq("status", "failed"),
      supabase.from("ai_jobs").select("id", { count: "exact", head: true }).eq("organization_id", org.id).in("status", ["pending", "retry"]),
      supabase.from("organization_members").select("user_id").eq("organization_id", org.id).eq("status", "active").in("role", ["owner", "admin"]),
    ]);
    const payload = { ready: ready || 0, failed: failed || 0, queued: queued || 0 };
    if (members?.length) {
      await supabase.from("notifications").insert(
        members.map((member) => ({
          organization_id: org.id,
          user_id: member.user_id,
          type: "ai_morning_summary",
          title: "Overnight AI summary",
          body: `${payload.ready} briefs ready for review, ${payload.failed} failures, ${payload.queued} still queued.`,
          action_url: "/settings",
        })),
      );
    }
    const env = getServerEnv();
    if (env.RESEND_API_KEY && env.RESEND_FROM_EMAIL && org.sender_email) {
      try {
        await getResend().emails.send({
          from: env.RESEND_FROM_EMAIL,
          to: [org.sender_email],
          subject: "Overnight AI summary",
          text: `${payload.ready} briefs ready for review. ${payload.failed} failures. ${payload.queued} jobs still queued.`,
        });
      } catch {
        // Notification is the durable record if email is unavailable.
      }
    }
    await supabase.from("ai_morning_summaries").insert({
      organization_id: org.id,
      summary_date: today,
      payload,
    });
    sent += 1;
  }
  return sent;
}

export async function POST(request) {
  try {
    const env = getServerEnv();
    if (
      !env.CRON_SECRET ||
      request.headers.get("authorization") !== `Bearer ${env.CRON_SECRET}`
    )
      return jsonError("Unauthorized.", 401, "unauthorized");
    const supabase = createSupabaseAdminClient();
    const worker = `next-cron:${crypto.randomUUID()}`;
    const { data: runs, error } = await supabase.rpc("claim_automation_runs", {
      worker_name: worker,
      batch_size: 20,
    });
    if (error) throw error;
    const results = [];
    for (const run of runs || []) {
      try {
        results.push({ id: run.id, status: await executeRun(supabase, run) });
      } catch (runError) {
        const retry = run.attempts < 5;
        await supabase
          .from("automation_runs")
          .update({
            status: retry ? "retry" : "failed",
            run_after: new Date(
              Date.now() + Math.min(3600, 2 ** run.attempts * 60) * 1000,
            ).toISOString(),
            locked_at: null,
            locked_by: null,
            last_error: String(runError.message || runError).slice(0, 2000),
          })
          .eq("id", run.id);
        results.push({ id: run.id, status: retry ? "retry" : "failed" });
      }
    }
    const emails = await sendSessionPrepEmails(supabase);
    const morning = await sendMorningAiSummary(supabase);
    return jsonOk(
      { claimed: runs?.length || 0, results, emails, morning },
      200,
      noStoreHeaders(),
    );
  } catch (error) {
    return routeError(error);
  }
}
