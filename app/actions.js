"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  requireOrganizationMembership,
  requireUser,
} from "@/lib/supabase/auth";

const uuid = z.uuid();

export async function createOrganization(formData) {
  const name = String(formData.get("name") || "").trim();
  const slug = String(formData.get("slug") || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  if (!name || !slug)
    redirect("/?error=Enter+a+business+name+and+workspace+URL.");
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("create_organization", {
    org_name: name,
    org_slug: slug,
  });
  if (error) redirect(`/?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/");
}

export async function createLead(formData) {
  const input = {
    organizationId: String(formData.get("organizationId") || ""),
    firstName: String(formData.get("firstName") || "").trim(),
    lastName: String(formData.get("lastName") || "").trim(),
    email: String(formData.get("email") || "").trim(),
    phone: String(formData.get("phone") || "").trim(),
    service: String(formData.get("service") || "").trim(),
    value: Number(formData.get("value") || 0),
    source: String(formData.get("source") || "").trim(),
  };
  if (
    !uuid.safeParse(input.organizationId).success ||
    !input.firstName ||
    !z.email().safeParse(input.email).success ||
    !Number.isFinite(input.value) ||
    input.value < 0
  ) {
    redirect(`/?workspace=${encodeURIComponent(input.organizationId)}&error=Check+the+lead+details+and+try+again.`);
  }
  const { supabase } = await requireOrganizationMembership(
    input.organizationId,
    ["owner", "admin", "manager", "staff"],
  );
  const { error } = await supabase.rpc("create_lead", {
    org_id: input.organizationId,
    first_name: input.firstName,
    last_name: input.lastName,
    email: input.email,
    phone: input.phone,
    service_interest: input.service,
    estimated_value: input.value,
    source_slug: input.source || null,
  });
  if (error) redirect(`/?workspace=${encodeURIComponent(input.organizationId)}&error=${encodeURIComponent(error.message)}`);
  revalidatePath("/");
  return {ok:true};
}

export async function moveOpportunity(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const opportunityId = String(formData.get("opportunityId") || "");
  const stageId = String(formData.get("stageId") || "");
  if (
    ![organizationId, opportunityId, stageId].every(
      (value) => uuid.safeParse(value).success,
    )
  )
    return;
  const { supabase } = await requireOrganizationMembership(organizationId, [
    "owner",
    "admin",
    "manager",
    "staff",
  ]);
  const { data: stage } = await supabase
    .from("pipeline_stages")
    .select("id, probability, is_closed, is_won")
    .eq("organization_id", organizationId)
    .eq("id", stageId)
    .single();
  if (!stage) return;
  await supabase
    .from("opportunities")
    .update({
      stage_id: stageId,
      probability: stage.probability,
      last_stage_changed_at: new Date().toISOString(),
      closed_at: stage.is_closed ? new Date().toISOString() : null,
    })
    .eq("organization_id", organizationId)
    .eq("id", opportunityId);
  revalidatePath("/");
}

export async function createTask(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const title = String(formData.get("title") || "").trim();
  const dueAt = String(formData.get("dueAt") || "");
  if (!uuid.safeParse(organizationId).success || !title) return;
  const { supabase, user } = await requireOrganizationMembership(
    organizationId,
    ["owner", "admin", "manager", "staff"],
  );
  await supabase.from("tasks").insert({
    organization_id: organizationId,
    title,
    due_at: dueAt ? new Date(dueAt).toISOString() : null,
    assignee_id: user.id,
    created_by: user.id,
  });
  revalidatePath("/");
}

export async function updateTaskStatus(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const taskId = String(formData.get("taskId") || "");
  const status = String(formData.get("status") || "todo");
  if (
    ![organizationId, taskId].every((value) => uuid.safeParse(value).success) ||
    !["todo", "in_progress", "blocked", "done", "cancelled"].includes(status)
  )
    return;
  const { supabase } = await requireOrganizationMembership(organizationId, [
    "owner",
    "admin",
    "manager",
    "staff",
  ]);
  await supabase
    .from("tasks")
    .update({
      status,
      completed_at: status === "done" ? new Date().toISOString() : null,
    })
    .eq("organization_id", organizationId)
    .eq("id", taskId);
  revalidatePath("/");
}
