import { redirect } from "next/navigation";
import {isDocumentStaging} from "@/lib/document-staging";

import ClientPortal from "@/features/platform/ClientPortal";
import { getServerEnv } from "@/lib/env";
import { requireUser } from "@/lib/supabase/auth";
import { signOut } from "@/app/login/actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Client portal · EC Creative Studios" };

export default async function PortalPage({ searchParams }) {
  const params = await searchParams;
  const { supabase, user } = await requireUser();
  const { data: membershipRow,error:membershipError } = await supabase
    .from("client_portal_memberships")
    .select(
      "organization_id,contact_id",
    )
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();
  if(membershipError){console.error("Portal membership lookup failed",membershipError.code);throw Error("Unable to load portal membership");}
  let membership=null;
  if(membershipRow){
   const [{data:organization,error:orgError},{data:contact,error:contactError}]=await Promise.all([supabase.from("organizations").select("id,name,slug,currency,timezone,branding").eq("id",membershipRow.organization_id).maybeSingle(),supabase.from("contacts").select("id,first_name,last_name,email,phone,preferences").eq("id",membershipRow.contact_id).eq("organization_id",membershipRow.organization_id).is("deleted_at",null).maybeSingle()]);
   if(orgError||contactError)throw Error("Unable to load portal workspace");
   if(organization&&contact)membership={...membershipRow,organizations:organization,contacts:contact};
  }
  if (!membership?.contacts || !membership?.organizations) {
    const { data: staffMembership } = await supabase
      .from("organization_members")
      .select("organization_id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();
    const appUrl = getServerEnv().NEXT_PUBLIC_APP_URL;
    if(staffMembership&&isDocumentStaging())redirect("/");
    if (staffMembership && appUrl) redirect(appUrl);
    return (
      <main
        className="min-h-screen grid place-items-center px-6 text-center"
        style={{ background: "#F5F0E7", color: "#213029" }}
      >
        <div className="max-w-md">
          <p className="text-xs uppercase tracking-[0.24em] opacity-60">
            Client portal
          </p>
          <h1 className="mt-4 text-3xl font-semibold">
            Portal access has not been assigned.
          </h1>
          <p className="mt-4 leading-7 opacity-65">
            Ask the studio to send your portal invitation to this account.
          </p>
          <form action={signOut}>
            <button
              className="mt-7 rounded-full px-5 py-3 text-sm font-semibold text-white"
              style={{ background: "#213029" }}
            >
              Sign out
            </button>
          </form>
        </div>
      </main>
    );
  }
  const orgId = membership.organization_id;
  const contactId = membership.contact_id;
  const [
    projects,
    proposals,
    proposalItems,
    contracts,
    signatures,
    invoices,
    invoiceItems,
    payments,
    appointments,
    forms,
    fields,
    submissions,
    messages,
    files,
    paymentSettings,
    zelleReports,
    workflows,
  ] = await Promise.all([
    supabase
      .from("projects")
      .select("id,name,status,start_at,end_at,location,client_checklist")
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("proposals")
      .select(
        "id,number,title,status,version,currency,subtotal,discount_total,tax_total,total,terms,expires_at,accepted_at,created_at,sent_at",
      )
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("proposal_items")
      .select(
        "id,proposal_id,name,description,quantity,unit_price,is_optional,is_selected,position",
      )
      .eq("organization_id", orgId)
      .order("position"),
    supabase
      .from("contracts")
      .select(
        "id,number,title,status,version,content,expires_at,sent_at,signed_at,created_at",
      )
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("signatures")
      .select("id,contract_id,signer_name,signed_at")
      .eq("organization_id", orgId)
      .order("signed_at", { ascending: false }),
    supabase
      .from("invoices")
      .select(
        "id,number,status,kind,currency,subtotal,discount_total,tax_total,total,amount_paid,balance_due,due_at,memo,created_at,sent_at,paid_at",
      )
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("invoice_items")
      .select(
        "id,invoice_id,name,description,quantity,unit_price,tax_rate,position",
      )
      .eq("organization_id", orgId)
      .order("position"),
    supabase
      .from("payments")
      .select("id,invoice_id,amount,currency,status,method,received_at,receipt_number,purpose")
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false }),
    supabase
      .from("appointments")
      .select(
        "id,project_id,type,title,starts_at,ends_at,timezone,status,location,cancellation_reason",
      )
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .order("starts_at"),
    supabase
      .from("forms")
      .select("id,name,type,confirmation_message,settings")
      .eq("organization_id", orgId)
      .eq("status", "published")
      .order("created_at"),
    supabase
      .from("form_fields")
      .select(
        "id,form_id,key,label,type,required,position,options,conditional_logic",
      )
      .eq("organization_id", orgId)
      .order("position"),
    supabase
      .from("form_submissions")
      .select("id,form_id,project_id,status,values,submitted_at,updated_at")
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false }),
    supabase
      .from("messages")
      .select(
        "id,project_id,direction,channel,status,subject,body_text,sent_at,created_at",
      )
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .neq("direction", "internal")
      .order("created_at"),
    supabase
      .from("files")
      .select(
        "id,project_id,original_name,mime_type,size_bytes,category,created_at",
      )
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .eq("visibility", "client")
      .eq("upload_status", "ready")
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("studio_payment_settings")
      .select("zelle_recipient_name,zelle_recipient_handle,zelle_instructions,zelle_verified,zelle_enabled,stripe_enabled")
      .eq("organization_id", orgId)
      .maybeSingle(),
    supabase
      .from("studio_zelle_reports")
      .select("id,invoice_id,status,amount_cents,purpose")
      .eq("organization_id", orgId)
      .eq("contact_id", contactId)
      .eq("status", "pending"),
    supabase
      .from("studio_invoice_workflows")
      .select("invoice_id,state,route,snapshot")
      .eq("organization_id", orgId),
  ]);

  return (
    <ClientPortal
      user={{ email: user.email }}
      membership={membership}
      documentWorkflowEnabled={isDocumentStaging()}
      error={params?.error || null}
      data={{
        projects: projects.data || [],
        proposals: proposals.data || [],
        proposalItems: proposalItems.data || [],
        contracts: contracts.data || [],
        signatures: signatures.data || [],
        invoices: invoices.data || [],
        invoiceItems: invoiceItems.data || [],
        payments: payments.data || [],
        appointments: appointments.data || [],
        forms: forms.data || [],
        fields: fields.data || [],
        submissions: submissions.data || [],
        messages: messages.data || [],
        files: files.data || [],
        paymentSettings: paymentSettings.data || null,
        zelleReports: zelleReports.data || [],
        workflows: workflows.data || [],
      }}
    />
  );
}
