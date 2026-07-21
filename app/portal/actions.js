"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/supabase/auth";

export async function acceptProposal(formData) {
  const proposalId = String(formData.get("proposalId") || "");
  const signerName = String(formData.get("signerName") || "").trim();
  if (!proposalId || signerName.length < 2) return;
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("portal_accept_proposal", {
    target_proposal_id: proposalId,
    signer_name: signerName,
  });
  if (error) redirect(`/portal?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/portal");
}

export async function signContract(formData) {
  const contractId = String(formData.get("contractId") || "");
  const signerName = String(formData.get("signerName") || "").trim();
  const signatureValue = String(formData.get("signatureValue") || "").trim();
  const consent = formData.get("consent") === "on";
  if (
    !contractId ||
    signerName.length < 2 ||
    signatureValue.length < 2 ||
    !consent
  )
    redirect("/portal?error=Complete+the+signature+and+consent+fields.");
  const requestHeaders = await headers();
  const forwarded =
    requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("portal_sign_contract", {
    target_contract_id: contractId,
    signer_name: signerName,
    signature_value: signatureValue,
    signer_ip: forwarded,
    signer_user_agent: requestHeaders.get("user-agent"),
  });
  if (error) redirect(`/portal?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/portal");
}

export async function sendPortalMessage(formData) {
  const organizationId = String(formData.get("organizationId") || "");
  const contactId = String(formData.get("contactId") || "");
  const projectId = String(formData.get("projectId") || "") || null;
  const text = String(formData.get("message") || "").trim();
  if (!text || text.length > 5000) return;
  const { supabase } = await requireUser();
  const { error } = await supabase.from("messages").insert({
    organization_id: organizationId,
    contact_id: contactId,
    project_id: projectId,
    direction: "inbound",
    channel: "portal",
    status: "sent",
    body_text: text,
    sent_at: new Date().toISOString(),
  });
  if (error) redirect(`/portal?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/portal");
}

export async function submitPortalForm(formData) {
  const formId = String(formData.get("formId") || "");
  const projectId = String(formData.get("projectId") || "") || null;
  const submissionKey = String(formData.get("submissionKey") || "");
  const values = {};
  for (const [key, value] of formData.entries())
    if (key.startsWith("field:"))
      values[key.slice(6)] = String(value).slice(0, 10_000);
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("portal_submit_form", {
    target_form_id: formId,
    target_project_id: projectId,
    submission_key: submissionKey,
    answers: values,
  });
  if (error) redirect(`/portal?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/portal");
}

export async function updatePortalProfile(formData) {
  const firstName = String(formData.get("firstName") || "").trim();
  const lastName = String(formData.get("lastName") || "").trim();
  const phone = String(formData.get("phone") || "").trim();
  const preferences = {
    communication: String(formData.get("communication") || "email"),
    notes: String(formData.get("preferenceNotes") || "").slice(0, 2000),
  };
  if (!firstName) return;
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("portal_update_contact", {
    first_name_value: firstName,
    last_name_value: lastName,
    phone_value: phone,
    preferences_value: preferences,
  });
  if (error) redirect(`/portal?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/portal");
}
