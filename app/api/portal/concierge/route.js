import { enqueueAiJob } from "@/lib/ai/jobs";
import { resolveAiRoute, runCloudChat } from "@/lib/ai/provider";
import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import {
  conciergeNeedsStaffFollowUp,
  publicAiSettings,
  sanitizeConciergeReply,
} from "@/domain/session-prep";
import { loadPortalMembership } from "@/lib/session-prep";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { requireUser } from "@/lib/supabase/auth";

export async function POST(request) {
  try {
    const { supabase, user } = await requireUser();
    const membership = await loadPortalMembership(supabase, user.id);
    if (!membership) return jsonError("Portal access required.", 403, "forbidden");
    const body = await request.json().catch(() => ({}));
    const projectId = String(body.projectId || "");
    const text = String(body.message || "").trim().slice(0, 2000);
    if (!projectId || !text) return jsonError("Message is required.", 422, "validation_error");
    const admin = createSupabaseAdminClient();
    const allowed = await admin.rpc("consume_rate_limit", {
      rate_key: `concierge:${user.id}`,
      allowed_requests: 20,
      window_seconds: 60,
    });
    if (allowed.data === false)
      return jsonError("Please slow down.", 429, "rate_limited", noStoreHeaders());
    const { data: project } = await supabase
      .from("projects")
      .select("id, name, start_at, location, organization_id, contact_id")
      .eq("id", projectId)
      .eq("contact_id", membership.contact_id)
      .maybeSingle();
    if (!project) return jsonError("Project not found.", 404, "not_found");
    const { data: state } = await admin.rpc("evaluate_session_prep_unlock", {
      target_project_id: project.id,
    });
    if (!state?.unlocked_at || state.status === "locked")
      return jsonError("Session prep is locked.", 403, "locked");

    await admin.from("concierge_messages").insert({
      organization_id: project.organization_id,
      project_id: project.id,
      contact_id: project.contact_id,
      role: "client",
      body_text: text,
      status: "complete",
    });

    const { data: heartbeat } = await admin
      .from("ai_worker_heartbeats")
      .select("*")
      .eq("organization_id", project.organization_id)
      .maybeSingle();
    const route = resolveAiRoute({
      organization: membership.organizations,
      heartbeat,
    });
    const settings = publicAiSettings(membership.organizations?.settings || {});
    const needsStaff = conciergeNeedsStaffFollowUp(text);

    if (route.mode === "cloud") {
      const reply = sanitizeConciergeReply(
        await runCloudChat({
          model: settings.textModel,
          messages: [
            {
              role: "system",
              content: `You are EC Concierge for Emma Cast Creative Studios. ${settings.conciergePolicies} FAQ: ${settings.conciergeFaq} Never quote prices or change bookings. If asked, say Emma or Eli will follow up.`,
            },
            { role: "user", content: text },
          ],
        }),
      );
      await admin.from("concierge_messages").insert({
        organization_id: project.organization_id,
        project_id: project.id,
        contact_id: project.contact_id,
        role: "assistant",
        body_text: reply,
        status: "complete",
      });
      if (needsStaff) {
        await admin.from("tasks").insert({
          organization_id: project.organization_id,
          project_id: project.id,
          contact_id: project.contact_id,
          title: "Concierge follow-up",
          description: text,
        });
      }
      return jsonOk({ queued: false, reply }, 200, noStoreHeaders());
    }

    const waiting =
      route.mode === "queue"
        ? "I'll reply shortly. Emma or Eli have been notified that the studio assistant is catching up."
        : "";
    const { data: assistant } = await admin
      .from("concierge_messages")
      .insert({
        organization_id: project.organization_id,
        project_id: project.id,
        contact_id: project.contact_id,
        role: "assistant",
        body_text: waiting,
        status: route.mode === "queue" ? "waiting_for_studio" : "queued",
      })
      .select("id")
      .single();

    if (route.mode === "queue") {
      const { data: members } = await admin
        .from("organization_members")
        .select("user_id")
        .eq("organization_id", project.organization_id)
        .eq("status", "active")
        .in("role", ["owner", "admin", "manager"]);
      if (members?.length) {
        await admin.from("notifications").insert(
          members.map((member) => ({
            organization_id: project.organization_id,
            user_id: member.user_id,
            type: "concierge_offline",
            title: "Local AI offline",
            body: "A client sent a concierge message while the EC AI Server was offline.",
            action_url: `/contacts/${project.contact_id}`,
          })),
        );
      }
    }

    const jobId = await enqueueAiJob(admin, {
      organizationId: project.organization_id,
      projectId: project.id,
      contactId: project.contact_id,
      jobType: "concierge_reply",
      payload: {
        assistantMessageId: assistant.id,
        message: text,
        projectName: project.name,
        sessionDate: project.start_at,
        location: project.location,
        faq: settings.conciergeFaq,
        policies: settings.conciergePolicies,
        createTask: needsStaff,
      },
      dedupe: `concierge:${assistant.id}`,
    });
    await admin.from("concierge_messages").update({ job_id: jobId }).eq("id", assistant.id);
    return jsonOk(
      { queued: true, assistantMessageId: assistant.id, waiting: route.mode === "queue" },
      200,
      noStoreHeaders(),
    );
  } catch (error) {
    return routeError(error);
  }
}

export async function GET(request) {
  try {
    const { supabase, user } = await requireUser();
    const membership = await loadPortalMembership(supabase, user.id);
    if (!membership) return jsonError("Portal access required.", 403, "forbidden");
    const projectId = new URL(request.url).searchParams.get("projectId");
    const { data } = await supabase
      .from("concierge_messages")
      .select("id, role, body_text, partial_text, status, created_at")
      .eq("project_id", projectId)
      .eq("contact_id", membership.contact_id)
      .order("created_at");
    return jsonOk({ messages: data || [] }, 200, noStoreHeaders());
  } catch (error) {
    return routeError(error);
  }
}
