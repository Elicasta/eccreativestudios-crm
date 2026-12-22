"use server";
import {validateBuilder} from "@/features/client-documents/quote-builder.mjs";
import {isDocumentStaging} from "@/lib/document-staging";
import {emailFailureMessage} from "@/features/payments/reservations.mjs";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getServerEnv } from "@/lib/env";
import { getResend } from "@/lib/resend";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import {
  requireOrganizationMembership,
  requireUser,
} from "@/lib/supabase/auth";

function fail(contactId, message) {
  redirect(`/contacts/${contactId}?error=${encodeURIComponent(message)}`);
}
function refresh(contactId) {
  revalidatePath(`/contacts/${contactId}`);
  revalidatePath("/");
  revalidatePath("/documents");
  revalidatePath("/portal");
  revalidatePath("/settings");
}

async function deliverDocumentEmail(
  supabase,
  { organizationId, contactId, documentId, kind, number, subject },
) {
  // Staging only marks the document state; never send a provider email.
  if (isDocumentStaging())
    throw new Error(emailFailureMessage({ staging: true }));
  const env = getServerEnv();
  if (
    !env.RESEND_API_KEY ||
    !env.RESEND_FROM_EMAIL ||
    !env.NEXT_PUBLIC_PORTAL_URL
  )
    throw new Error(emailFailureMessage({ resendConfigured: false }));
  const [{ data: contact }, { data: organization }] = await Promise.all([
    supabase
      .from("contacts")
      .select("id,first_name,email")
      .eq("organization_id", organizationId)
      .eq("id", contactId)
      .single(),
    supabase
      .from("organizations")
      .select("id,name")
      .eq("id", organizationId)
      .single(),
  ]);
  if (!contact?.email)
    throw new Error(
      "The client needs an email address before this document can be sent.",
    );
  const idempotencyKey = `document:${kind}:${documentId}:sent:v1`;
  let { data: message } = await supabase
    .from("messages")
    .select("id,status")
    .eq("organization_id", organizationId)
    .eq("idempotency_key", idempotencyKey)
    .maybeSingle();
  const text = `Hi ${contact.first_name},\n\nYour ${kind} ${number} is ready in your secure client portal:\n${env.NEXT_PUBLIC_PORTAL_URL}\n\n${organization.name}`;
  if (!message) {
    const created = await supabase
      .from("messages")
      .insert({
        organization_id: organizationId,
        contact_id: contactId,
        direction: "outbound",
        channel: "email",
        status: "queued",
        subject,
        body_text: text,
        from_address: env.RESEND_FROM_EMAIL,
        to_addresses: [contact.email],
        idempotency_key: idempotencyKey,
      })
      .select("id,status")
      .single();
    if (created.error) throw created.error;
    message = created.data;
  }
  if (message.status === "sent" || message.status === "delivered") return;
  const result = await getResend().emails.send({
    from: env.RESEND_FROM_EMAIL,
    to: [contact.email],
    subject,
    text,
  });
  if (result.error) {
    await supabase
      .from("messages")
      .update({
        status: "failed",
        failed_at: new Date().toISOString(),
        failure_reason: result.error.message,
      })
      .eq("id", message.id);
    throw new Error(result.error.message);
  }
  await supabase
    .from("messages")
    .update({
      status: "sent",
      sent_at: new Date().toISOString(),
      failed_at: null,
      failure_reason: null,
      provider_message_id: result.data.id,
    })
    .eq("id", message.id);
}

export async function createProposal(formData) {
  const contactId = String(formData.get("contactId") || "");
  const organizationId = String(formData.get("organizationId") || "");
  if(isDocumentStaging()&&formData.has("builderPayload")&&!formData.get("proposalId")){
    let input;try{input=validateBuilder(JSON.parse(String(formData.get("builderPayload"))))}catch(e){fail(contactId,e.message)}
    const {supabase}=await requireOrganizationMembership(organizationId,["owner","admin","manager","staff"]);
    const {error}=await supabase.rpc("studio_create_builder_quote",{org_id:organizationId,target_contact_id:contactId,target_opportunity_id:String(formData.get("opportunityId")||"")||null,proposal_title:input.title,lines:input.lines,deposit_bps:input.depositBps,request_id:String(formData.get("builderRequestId"))});
    if(error)fail(contactId,error.message);
    refresh(contactId);redirect(`/contacts/${contactId}?saved=quote`);
  }
  if(isDocumentStaging()&&formData.has("proposalId")&&formData.has("builderPayload")){
    const proposalId=String(formData.get("proposalId")||"");
    let input;try{input=validateBuilder(JSON.parse(String(formData.get("builderPayload"))))}catch(e){fail(contactId,e.message)}
    const {supabase}=await requireOrganizationMembership(organizationId,["owner","admin","manager","staff"]);
    const {error}=await supabase.rpc("studio_update_builder_quote",{target_proposal_id:proposalId,proposal_title:input.title,lines:input.lines,deposit_bps:input.depositBps,request_id:String(formData.get("builderRequestId"))});
    if(error)fail(contactId,error.message);
    refresh(contactId);redirect(`/contacts/${contactId}?saved=quote`);
  }
  const title = String(formData.get("title") || "").trim();
  const item = String(formData.get("item") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const quantity = Number(formData.get("quantity") || 1);
  const price = Number(formData.get("price") || 0);
  const opportunityId = String(formData.get("opportunityId") || "") || null;
  if (
    !title ||
    !item ||
    !Number.isFinite(quantity) ||
    quantity <= 0 ||
    !Number.isFinite(price) ||
    price < 0
  )
    fail(contactId, "Check the proposal fields.");
  const { supabase } = await requireOrganizationMembership(organizationId, [
    "owner",
    "admin",
    "manager",
    "staff",
  ]);
  const { error } = await supabase.rpc("staff_create_proposal", {
    org_id: organizationId,
    target_contact_id: contactId,
    target_opportunity_id: opportunityId,
    proposal_title: title,
    item_name: item,
    item_description: description,
    quantity_value: quantity,
    unit_price_value: price,
    expiration_days: 14,
  });
  if (error) fail(contactId, error.message);
  refresh(contactId);
}

export async function sendProposal(formData) {
  const contactId = String(formData.get("contactId") || "");
  const proposalId = String(formData.get("proposalId") || "");
  const { supabase } = await requireUser();
  const { data: proposal, error } = await supabase.rpc("staff_send_proposal", {
    target_proposal_id: proposalId,
  });
  if (error) fail(contactId, error.message);
  if(isDocumentStaging()){refresh(contactId);redirect(`/contacts/${contactId}?saved=staging-sent`);}
  try {
    await deliverDocumentEmail(supabase, {
      organizationId: proposal.organization_id,
      contactId: proposal.contact_id,
      documentId: proposal.id,
      kind: "proposal",
      number: proposal.number,
      subject: `Your proposal ${proposal.number} is ready`,
    });
  } catch (emailError) {
    fail(contactId, emailError.message);
  }
  refresh(contactId);
}

export async function createContract(formData) {
  const contactId = String(formData.get("contactId") || "");
  const proposalId = String(formData.get("proposalId") || "");
  const title = String(formData.get("title") || "Service Agreement").trim();
  const scope = String(formData.get("scope") || "").trim();
  const terms = String(formData.get("terms") || "").trim();
  if (!scope || !terms)
    fail(contactId, "Contract scope and terms are required.");
  const { supabase } = await requireUser();
  const content = [
    { id: "scope", title: "Scope of services", body: scope },
    { id: "terms", title: "Terms and responsibilities", body: terms },
    {
      id: "cancellation",
      title: "Cancellation and rescheduling",
      body: "Changes must be requested in writing. Fees already earned or expenses already incurred may remain due as described above.",
    },
  ];
  const { error } = await supabase.rpc("staff_create_contract", {
    target_proposal_id: proposalId,
    contract_title: title,
    contract_content: content,
  });
  if (error) fail(contactId, error.message);
  refresh(contactId);
}

export async function sendContract(formData) {
  const contactId = String(formData.get("contactId") || "");
  const contractId = String(formData.get("contractId") || "");
  const { supabase } = await requireUser();
  const { data: contract, error } = await supabase.rpc("staff_send_contract", {
    target_contract_id: contractId,
  });
  if (error) fail(contactId, error.message);
  if(isDocumentStaging()){refresh(contactId);redirect(`/contacts/${contactId}?saved=staging-sent`);}
  try {
    await deliverDocumentEmail(supabase, {
      organizationId: contract.organization_id,
      contactId: contract.contact_id,
      documentId: contract.id,
      kind: "contract",
      number: contract.number,
      subject: `Please review and sign ${contract.number}`,
    });
  } catch (emailError) {
    fail(contactId, emailError.message);
  }
  refresh(contactId);
}

export async function createInvoice(formData) {
  const contactId = String(formData.get("contactId") || "");
  const contractId = String(formData.get("contractId") || "");
  const kind = String(formData.get("kind") || "deposit");
  const item = String(formData.get("item") || "").trim();
  const description = String(formData.get("description") || "").trim();
  const quantity = Number(formData.get("quantity") || 1);
  const price = Number(formData.get("price") || 0);
  const dueDays = Number(formData.get("dueDays") || 7);
  const { supabase } = await requireUser();
  if(isDocumentStaging()){
    let deposit=String(formData.get("deposit")||"0").trim();
    if(!/^\d{1,8}(\.\d{1,2})?$/.test(deposit)||!Number.isInteger(dueDays)||dueDays<1||dueDays>90)fail(contactId,"Invalid deposit or due date.");
    const {data:contract}=await supabase.from("contracts").select("id,organization_id").eq("id",contractId).eq("contact_id",contactId).maybeSingle();
    if(!contract)fail(contactId,"Contract not found.");
    const {data:linked}=await supabase.from("contracts").select("proposal_id").eq("id",contractId).single();
    const {data:quote}=await supabase.from("proposals").select("studio_deposit_bps,total").eq("id",linked?.proposal_id).maybeSingle();
    if(quote?.studio_deposit_bps!=null)deposit=(Math.round(Number(quote.total)*100*quote.studio_deposit_bps/10000)/100).toFixed(2);
    const {error}=await supabase.rpc("studio_create_snapshot_invoice",{target_contract_id:contractId,deposit_cents:Math.round(Number(deposit)*100),due_days:dueDays,request_id:crypto.randomUUID()});
    if(error)fail(contactId,error.message);
    refresh(contactId);redirect("/documents?workspace="+contract.organization_id);
  }
  const { error } = await supabase.rpc("staff_create_invoice", {
    target_contract_id: contractId,
    invoice_kind: kind,
    item_name: item,
    item_description: description,
    quantity_value: quantity,
    unit_price_value: price,
    due_days: dueDays,
  });
  if (error) fail(contactId, error.message);
  refresh(contactId);
}

export async function sendInvoice(formData) {
  const contactId = String(formData.get("contactId") || "");
  const invoiceId = String(formData.get("invoiceId") || "");
  const { supabase } = await requireUser();
  if(isDocumentStaging()){
    const {data:target}=await supabase.from("invoices").select("organization_id").eq("id",invoiceId).eq("contact_id",contactId).is("deleted_at",null).maybeSingle();
    if(!target)fail(contactId,"Invoice not found.");
    redirect("/documents?workspace="+target.organization_id);
  }
  const { data: invoice, error } = await supabase.rpc("staff_send_invoice", {
    target_invoice_id: invoiceId,
  });
  if (error) fail(contactId, error.message);
  try {
    await deliverDocumentEmail(supabase, {
      organizationId: invoice.organization_id,
      contactId: invoice.contact_id,
      documentId: invoice.id,
      kind: "invoice",
      number: invoice.number,
      subject: `Invoice ${invoice.number} is ready`,
    });
  } catch (emailError) {
    fail(contactId, emailError.message);
  }
  refresh(contactId);
}

export async function createProject(formData) {
  const contactId = String(formData.get("contactId") || "");
  const opportunityId = String(formData.get("opportunityId") || "");
  const name = String(formData.get("name") || "").trim();
  const { supabase } = await requireUser();
  const { error } = await supabase.rpc("staff_create_project", {
    target_opportunity_id: opportunityId,
    project_name: name,
  });
  if (error) fail(contactId, error.message);
  refresh(contactId);
}

export async function scheduleAppointment(formData) {
  const contactId = String(formData.get("contactId") || "");
  const organizationId = String(formData.get("organizationId") || "");
  const projectId = String(formData.get("projectId") || "") || null;
  const title = String(formData.get("title") || "").trim();
  const type = String(formData.get("type") || "consultation");
  const startsAt = new Date(String(formData.get("startsAt") || ""));
  const endsAt = new Date(String(formData.get("endsAt") || ""));
  if (
    !title ||
    Number.isNaN(startsAt.valueOf()) ||
    Number.isNaN(endsAt.valueOf()) ||
    endsAt <= startsAt
  )
    fail(contactId, "Appointment times are invalid.");
  const { supabase, user } = await requireOrganizationMembership(
    organizationId,
    ["owner", "admin", "manager", "staff"],
  );
  const { error } = await supabase.from("appointments").insert({
    organization_id: organizationId,
    contact_id: contactId,
    project_id: projectId,
    assigned_user_id: user.id,
    type,
    title,
    starts_at: startsAt.toISOString(),
    ends_at: endsAt.toISOString(),
  });
  if (error)
    fail(
      contactId,
      error.code === "23P01"
        ? "That team member is already booked during this time."
        : error.message,
    );
  refresh(contactId);
}

export async function authorizeSyntheticPortal(formData) {
  const contactId = String(formData.get("contactId") || "");
  if (!isDocumentStaging()) fail(contactId, "Synthetic portal accounts are staging-only.");
  const organizationId = String(formData.get("organizationId") || "");
  const email = String(formData.get("email") || "").trim().toLowerCase();
  const password = String(formData.get("password") || "");
  if (!/@(?:example\.com|example\.invalid|example\.test)$/i.test(email) || password.length < 12)
    fail(contactId, "Use a synthetic example.test, example.com or example.invalid email and a password of at least 12 characters.");
  const {supabase} = await requireOrganizationMembership(organizationId, ["owner", "admin"]);
  const { data: contact, error: contactError } = await supabase.from("contacts").select("id,email,first_name,last_name,organization_id").eq("id", contactId).eq("organization_id", organizationId).maybeSingle();
  if (contactError) fail(contactId, "Contact lookup failed: " + contactError.message);
  if (!contact || contact.email?.toLowerCase() !== email)
    fail(contactId, "Synthetic contact email does not match.");
  let admin;
  try {admin = createSupabaseAdminClient();} catch {fail(contactId, "Staging Supabase admin configuration is missing or invalid.");}
  let userId;
  const created = await admin.auth.admin.createUser({ email, password, email_confirm: true });
  if (created.error && !["email_exists", "user_already_exists"].includes(created.error.code)) {
    if ([401,403].includes(created.error.status)) fail(contactId, "Staging Supabase rejected the service-role key. Replace SUPABASE_SERVICE_ROLE_KEY in the staging Vercel preview.");
    fail(contactId, "Synthetic portal authorization failed: " + created.error.message);
  }
  if (created.data?.user) userId = created.data.user.id;
  if (!userId) {
    for (let page = 1; page <= 10 && !userId; page += 1) {
      const listed = await admin.auth.admin.listUsers({ page, perPage: 1000 });
      if (listed.error) fail(contactId, "Synthetic account lookup failed: " + listed.error.message);
      userId = listed.data?.users?.find((item) => item.email?.toLowerCase() === email)?.id;
      if ((listed.data?.users?.length || 0) < 1000) break;
    }
  }
  if (!userId) fail(contactId, created.error?.message || "Synthetic portal account could not be authorized.");
  const {data:existingMemberships,error:membershipError}=await admin.from("client_portal_memberships").select("organization_id,contact_id").eq("user_id",userId).eq("status","active");
  if(membershipError)fail(contactId,"Synthetic membership lookup failed: "+membershipError.message);
  if(existingMemberships?.some(m=>m.organization_id!==organizationId||m.contact_id!==contactId))fail(contactId,"This synthetic email is already assigned to another client. Create a unique test email.");
  const { error } = await admin.from("client_portal_memberships").upsert(
    { organization_id: organizationId, contact_id: contactId, user_id: userId, status: "active" },
    { onConflict: "organization_id,user_id,contact_id" },
  );
  if (error) fail(contactId, error.message);
  refresh(contactId);
  redirect(`/contacts/${contactId}?saved=${created.data?.user?"portal":"portal-existing"}`);
}

export async function inviteClient(formData) {
  const contactId = String(formData.get("contactId") || "");
  if (isDocumentStaging()) fail(contactId, "Client invitations are disabled in staging. Use an authorized synthetic test account.");
  const organizationId = String(formData.get("organizationId") || "");
  const email = String(formData.get("email") || "")
    .trim()
    .toLowerCase();
  await requireOrganizationMembership(organizationId, [
    "owner",
    "admin",
    "manager",
  ]);
  const env = getServerEnv();
  if (!env.NEXT_PUBLIC_PORTAL_URL)
    fail(contactId, "Portal URL is not configured.");
  const admin = createSupabaseAdminClient();
  let userId;
  const invited = await admin.auth.admin.inviteUserByEmail(email, {
    redirectTo: `${env.NEXT_PUBLIC_PORTAL_URL}/auth/callback?next=/`,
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
  if (!userId)
    fail(contactId, invited.error?.message || "Client invitation failed.");
  const { error } = await admin.from("client_portal_memberships").upsert(
    {
      organization_id: organizationId,
      contact_id: contactId,
      user_id: userId,
      status: "active",
    },
    { onConflict: "organization_id,user_id,contact_id" },
  );
  if (error) fail(contactId, error.message);
  refresh(contactId);
}

export async function addInternalNote(formData) {
  const contactId = String(formData.get("contactId") || "");
  const organizationId = String(formData.get("organizationId") || "");
  const projectId = String(formData.get("projectId") || "") || null;
  const note = String(formData.get("note") || "").trim();
  if (!note || note.length > 5000) return;
  const { supabase, user } = await requireOrganizationMembership(
    organizationId,
    ["owner", "admin", "manager", "staff"],
  );
  const { error } = await supabase.from("messages").insert({
    organization_id: organizationId,
    contact_id: contactId,
    project_id: projectId,
    direction: "internal",
    channel: "note",
    status: "sent",
    body_text: note,
    sent_at: new Date().toISOString(),
    created_by: user.id,
  });
  if (error) fail(contactId, error.message);
  refresh(contactId);
}

export async function acceptInternalBuilderQuote(formData){
 if(!isDocumentStaging())throw Error("Staging only");
 const contactId=String(formData.get("contactId")||""),proposalId=String(formData.get("proposalId")||"");
 const {supabase}=await requireUser();
 const {data:q}=await supabase.from("proposals").select("id,organization_id,version,studio_request_id").eq("id",proposalId).eq("contact_id",contactId).maybeSingle();
 if(!q?.studio_request_id)fail(contactId,"Quote not found.");
 await requireOrganizationMembership(q.organization_id,["owner","admin"]);
 const {data:org}=await supabase.from("organizations").select("slug").eq("id",q.organization_id).single();
 const {error}=await supabase.rpc(org?.slug==="the-story-room"?"studio_select_builder_quote":"studio_qa_select_quote",{target_proposal_id:proposalId,expected_version:Number(formData.get("version")),selected_optional_ids:formData.getAll("optionalId").map(String),accept_quote:formData.get("intent")==="accept"});
 if(error)fail(contactId,error.message);
 refresh(contactId);redirect(`/contacts/${contactId}?saved=${formData.get("intent")==="accept"?"accepted":"choices"}`);
}
export async function simulateContractAndInvoice(formData){
 if(!isDocumentStaging()||formData.get("confirm")!=="on")throw Error("Explicit staging confirmation required");
 const contactId=String(formData.get("contactId")||""),contractId=String(formData.get("contractId")||"");
 const {supabase}=await requireUser();
 const {data:c}=await supabase.from("contracts").select("organization_id").eq("id",contractId).eq("contact_id",contactId).maybeSingle();
 if(!c)fail(contactId,"Contract not found.");
 await requireOrganizationMembership(c.organization_id,["owner","admin"]);
 const {error}=await supabase.rpc("studio_qa_sign_and_invoice",{target_contract_id:contractId,request_id:crypto.randomUUID()});
 if(error)fail(contactId,error.message);
 refresh(contactId);redirect("/documents?workspace="+c.organization_id);
}
