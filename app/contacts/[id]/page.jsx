import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  CircleDollarSign,
  FileCheck2,
  FileText,
  FolderKanban,
  Mail,
  MessageSquareText,
  ShieldCheck,
  Upload,
  UserRound,
} from "lucide-react";

import FileUploader from "@/features/platform/FileUploader";
import StaffSessionPrep from "@/features/session-prep/StaffSessionPrep";
import { signedFileUrl } from "@/lib/session-prep";
import { workspaceHref, STAFF_ROLES } from "@/lib/workspaces";
import { requireOrganizationMembership, requireUser } from "@/lib/supabase/auth";

import {
  addInternalNote,
  createContract,
  createInvoice,
  createProject,
  createProposal,
  inviteClient,
  scheduleAppointment,
  sendContract,
  sendInvoice,
  sendProposal,
} from "./actions";

export const dynamic = "force-dynamic";

const C = {
  ink: "#213029",
  bg: "#F5F0E7",
  card: "#fff",
  line: "#DDD4C7",
  muted: "#707873",
  sage: "#65806B",
  rose: "#A96560",
};
const money = (value, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(
    Number(value || 0),
  );
const date = (value) =>
  value
    ? new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
      }).format(new Date(value))
    : "—";
function Badge({ children }) {
  const value = String(children);
  const good = ["accepted", "paid", "active", "completed"].includes(value);
  return (
    <span
      className="rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize"
      style={{
        background: good ? "#E6F0E7" : "#F1EDE6",
        color: good ? "#376244" : C.muted,
      }}
    >
      {value.replaceAll("_", " ")}
    </span>
  );
}
function Panel({ title, icon: Icon, children }) {
  return (
    <section
      className="rounded-2xl bg-white p-5 sm:p-6"
      style={{ border: `1px solid ${C.line}` }}
    >
      <div className="flex items-center gap-2 mb-5">
        <Icon className="h-4 w-4" style={{ color: C.sage }} />
        <h2 className="font-semibold">{title}</h2>
      </div>
      {children}
    </section>
  );
}

export default async function ContactWorkspace({ params, searchParams }) {
  const route = await params;
  const query = await searchParams;
  const { supabase } = await requireUser();
  const { data: contact } = await supabase
    .from("contacts")
    .select(
      "id,organization_id,first_name,last_name,email,phone,kind,lifetime_value,next_follow_up_at,preferences,lead_source_id,organizations(id,name,currency,timezone)",
    )
    .eq("id", route.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (!contact?.organizations) notFound();
  const orgId = contact.organization_id;
  await requireOrganizationMembership(orgId, STAFF_ROLES);
  const [
    opportunities,
    stages,
    proposals,
    proposalItems,
    contracts,
    invoices,
    invoiceItems,
    projects,
    appointments,
    messages,
    activity,
    files,
    portal,
  ] = await Promise.all([
    supabase
      .from("opportunities")
      .select(
        "id,title,stage_id,service_interest,value,probability,expected_close_date,created_at",
      )
      .eq("organization_id", orgId)
      .eq("contact_id", contact.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("pipeline_stages")
      .select("id,name,position,is_closed,is_won")
      .eq("organization_id", orgId)
      .order("position"),
    supabase
      .from("proposals")
      .select(
        "id,number,title,status,total,currency,expires_at,sent_at,accepted_at,created_at",
      )
      .eq("organization_id", orgId)
      .eq("contact_id", contact.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("proposal_items")
      .select("id,proposal_id,name,quantity,unit_price")
      .eq("organization_id", orgId),
    supabase
      .from("contracts")
      .select("id,proposal_id,number,title,status,sent_at,signed_at,created_at")
      .eq("organization_id", orgId)
      .eq("contact_id", contact.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("invoices")
      .select(
        "id,contract_id,number,status,kind,total,amount_paid,balance_due,currency,due_at,sent_at,paid_at,created_at",
      )
      .eq("organization_id", orgId)
      .eq("contact_id", contact.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("invoice_items")
      .select("id,invoice_id,name,quantity,unit_price")
      .eq("organization_id", orgId),
    supabase
      .from("projects")
      .select("id,opportunity_id,name,status,start_at,end_at,created_at")
      .eq("organization_id", orgId)
      .eq("contact_id", contact.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("appointments")
      .select("id,project_id,title,type,status,starts_at,ends_at")
      .eq("organization_id", orgId)
      .eq("contact_id", contact.id)
      .order("starts_at"),
    supabase
      .from("messages")
      .select(
        "id,direction,channel,status,subject,body_text,sent_at,created_at",
      )
      .eq("organization_id", orgId)
      .eq("contact_id", contact.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("activity_logs")
      .select("id,action,summary,created_at")
      .eq("organization_id", orgId)
      .eq("contact_id", contact.id)
      .order("created_at", { ascending: false })
      .limit(50),
    supabase
      .from("files")
      .select(
        "id,original_name,category,visibility,upload_status,size_bytes,created_at",
      )
      .eq("organization_id", orgId)
      .eq("contact_id", contact.id)
      .is("deleted_at", null)
      .order("created_at", { ascending: false }),
    supabase
      .from("client_portal_memberships")
      .select("user_id,status,created_at")
      .eq("organization_id", orgId)
      .eq("contact_id", contact.id)
      .limit(1)
      .maybeSingle(),
  ]);
  const data = {
    opportunities: opportunities.data || [],
    stages: stages.data || [],
    proposals: proposals.data || [],
    proposalItems: proposalItems.data || [],
    contracts: contracts.data || [],
    invoices: invoices.data || [],
    invoiceItems: invoiceItems.data || [],
    projects: projects.data || [],
    appointments: appointments.data || [],
    messages: messages.data || [],
    activity: activity.data || [],
    files: files.data || [],
  };
  const currentOpportunity = data.opportunities[0];
  const project = data.projects[0];
  let sessionPrep = { state: null, brief: null, sections: [], inspo: [], heartbeat: null, queueDepth: 0, jobs: [] };
  if (project) {
    const [{ data: state }, { data: brief }, { data: heartbeat }, queue] = await Promise.all([
      supabase.from("session_prep_states").select("*").eq("project_id", project.id).maybeSingle(),
      supabase.from("photoshoot_briefs").select("id,status").eq("project_id", project.id).maybeSingle(),
      supabase.from("ai_worker_heartbeats").select("*").eq("organization_id", orgId).maybeSingle(),
      supabase.from("ai_jobs").select("id", { count: "exact", head: true }).eq("organization_id", orgId).in("status", ["pending", "retry", "running"]),
    ]);
    const { data: sections } = brief
      ? await supabase.from("photoshoot_brief_sections").select("id,section_key,content,position").eq("brief_id", brief.id).order("position")
      : { data: [] };
    const { data: inspoRows } = await supabase.from("session_prep_inspo").select("id,file_id").eq("project_id", project.id).order("position");
    const inspo = [];
    for (const item of inspoRows || []) inspo.push({ ...item, url: await signedFileUrl(item.file_id, 180) });
    const { data: jobs } = await supabase
      .from("ai_jobs")
      .select("id,job_type,status,lane,run_now,eta_label,quality")
      .eq("project_id", project.id)
      .in("status", ["pending", "retry", "running", "failed"])
      .order("priority");
    sessionPrep = {
      state,
      brief,
      sections: sections || [],
      inspo,
      heartbeat,
      queueDepth: queue.count || 0,
      jobs: jobs || [],
    };
  }
  const acceptedProposal = data.proposals.find(
    (item) =>
      item.status === "accepted" &&
      !data.contracts.some((contract) => contract.proposal_id === item.id),
  );
  const signedContract = data.contracts.find(
    (item) => item.status === "accepted",
  );

  return (
    <main
      className="min-h-screen p-4 sm:p-8"
      style={{ background: C.bg, color: C.ink }}
    >
      <style>{`.staff-field{display:block;width:100%;margin-top:.45rem;border:1px solid ${C.line};border-radius:.75rem;padding:.65rem .75rem;outline:none}.staff-field:focus{box-shadow:0 0 0 2px #9caf9e}`}</style>
      <div className="max-w-7xl mx-auto">
        <Link
          href={workspaceHref("/",orgId)}
          className="inline-flex items-center gap-2 text-sm"
          style={{ color: C.muted }}
        >
          <ArrowLeft className="h-4 w-4" />
          Back to CRM
        </Link>
        {query?.error ? (
          <div
            role="alert"
            className="mt-5 rounded-xl bg-red-50 p-4 text-sm text-red-800"
          >
            {query.error}
          </div>
        ) : null}
        <header className="mt-7 flex flex-col sm:flex-row sm:items-end justify-between gap-5">
          <div>
            <p className="mb-2 text-xs uppercase tracking-widest" style={{color:C.muted}}>{contact.organizations.name} · Client profile</p>
            <div className="flex items-center gap-3">
              <span
                className="h-12 w-12 rounded-full grid place-items-center font-semibold"
                style={{ background: "#E2EAE2" }}
              >
                {contact.first_name[0]}
                {contact.last_name?.[0]}
              </span>
              <div>
                <h1 className="text-3xl font-semibold">
                  {contact.first_name} {contact.last_name}
                </h1>
                <p className="mt-1 text-sm" style={{ color: C.muted }}>
                  {contact.email} · {contact.phone || "No phone"}
                </p>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge>{contact.kind}</Badge>
            <span className="text-sm font-semibold">
              {money(contact.lifetime_value, contact.organizations.currency)}{" "}
              lifetime
            </span>
          </div>
        </header>
        <div className="mt-8 grid xl:grid-cols-[1.55fr_.85fr] gap-5">
          <div className="space-y-5">
            <Panel title="Lifecycle" icon={FolderKanban}>
              <div className="grid sm:grid-cols-4 gap-3">
                {[
                  [
                    "Opportunity",
                    currentOpportunity
                      ? data.stages.find(
                          (stage) => stage.id === currentOpportunity.stage_id,
                        )?.name
                      : "None",
                  ],
                  ["Proposal", data.proposals[0]?.status || "None"],
                  ["Contract", data.contracts[0]?.status || "None"],
                  ["Invoice", data.invoices[0]?.status || "None"],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="rounded-xl p-3"
                    style={{ background: C.bg }}
                  >
                    <p
                      className="text-[10px] uppercase tracking-wide"
                      style={{ color: C.muted }}
                    >
                      {label}
                    </p>
                    <p className="mt-1 text-sm font-semibold capitalize">
                      {value}
                    </p>
                  </div>
                ))}
              </div>
            </Panel>
            <Panel title="Proposals" icon={FileText}>
              {data.proposals.map((proposal) => (
                <div
                  key={proposal.id}
                  className="py-3 flex items-center gap-3"
                  style={{ borderBottom: `1px solid ${C.line}` }}
                >
                  <div className="flex-1">
                    <p className="text-sm font-semibold">
                      {proposal.number} · {proposal.title}
                    </p>
                    <p className="text-xs mt-1" style={{ color: C.muted }}>
                      {money(proposal.total, proposal.currency)} · expires{" "}
                      {date(proposal.expires_at)}
                    </p>
                  </div>
                  <Badge>{proposal.status}</Badge>
                  {proposal.status === "draft" || proposal.status === "sent" ? (
                    <form action={sendProposal}>
                      <input
                        type="hidden"
                        name="contactId"
                        value={contact.id}
                      />
                      <input
                        type="hidden"
                        name="proposalId"
                        value={proposal.id}
                      />
                      <button className="rounded-full px-3 py-2 text-xs font-semibold border">
                        {proposal.status === "sent" ? "Retry email" : "Send"}
                      </button>
                    </form>
                  ) : null}
                </div>
              ))}
              <form
                action={createProposal}
                className="mt-5 grid sm:grid-cols-2 gap-3"
              >
                <input type="hidden" name="contactId" value={contact.id} />
                <input type="hidden" name="organizationId" value={orgId} />
                <input
                  type="hidden"
                  name="opportunityId"
                  value={currentOpportunity?.id || ""}
                />
                <label className="text-xs font-medium">
                  Proposal title
                  <input
                    name="title"
                    required
                    className="staff-field"
                    placeholder="Portrait Collection"
                  />
                </label>
                <label className="text-xs font-medium">
                  Line item
                  <input
                    name="item"
                    required
                    className="staff-field"
                    placeholder="Signature collection"
                  />
                </label>
                <label className="text-xs font-medium">
                  Description
                  <input name="description" className="staff-field" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs font-medium">
                    Qty
                    <input
                      name="quantity"
                      type="number"
                      min="0.01"
                      step="0.01"
                      defaultValue="1"
                      className="staff-field"
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Price
                    <input
                      name="price"
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      className="staff-field"
                    />
                  </label>
                </div>
                <button
                  className="sm:col-span-2 rounded-full py-2.5 text-sm font-semibold text-white"
                  style={{ background: C.ink }}
                >
                  Create proposal
                </button>
              </form>
            </Panel>
            <Panel title="Contracts" icon={FileCheck2}>
              {data.contracts.map((contract) => (
                <div
                  key={contract.id}
                  className="py-3 flex items-center gap-3"
                  style={{ borderBottom: `1px solid ${C.line}` }}
                >
                  <div className="flex-1">
                    <p className="text-sm font-semibold">
                      {contract.number} · {contract.title}
                    </p>
                    <p className="text-xs mt-1" style={{ color: C.muted }}>
                      {contract.signed_at
                        ? `Signed ${date(contract.signed_at)}`
                        : `Created ${date(contract.created_at)}`}
                    </p>
                  </div>
                  <Badge>{contract.status}</Badge>
                  {["draft", "sent"].includes(contract.status) ? (
                    <form action={sendContract}>
                      <input
                        type="hidden"
                        name="contactId"
                        value={contact.id}
                      />
                      <input
                        type="hidden"
                        name="contractId"
                        value={contract.id}
                      />
                      <button className="rounded-full px-3 py-2 text-xs font-semibold border">
                        {contract.status === "sent" ? "Retry email" : "Send"}
                      </button>
                    </form>
                  ) : null}
                </div>
              ))}
              {acceptedProposal ? (
                <form action={createContract} className="mt-5 grid gap-3">
                  <input type="hidden" name="contactId" value={contact.id} />
                  <input
                    type="hidden"
                    name="proposalId"
                    value={acceptedProposal.id}
                  />
                  <label className="text-xs font-medium">
                    Contract title
                    <input
                      name="title"
                      defaultValue="Photography Service Agreement"
                      className="staff-field"
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Scope
                    <textarea
                      name="scope"
                      required
                      rows={3}
                      className="staff-field"
                    />
                  </label>
                  <label className="text-xs font-medium">
                    Terms
                    <textarea
                      name="terms"
                      required
                      rows={4}
                      className="staff-field"
                    />
                  </label>
                  <button
                    className="rounded-full py-2.5 text-sm font-semibold text-white"
                    style={{ background: C.ink }}
                  >
                    Create contract from accepted proposal
                  </button>
                </form>
              ) : (
                <p className="mt-4 text-xs" style={{ color: C.muted }}>
                  A contract can be created after a proposal is accepted.
                </p>
              )}
            </Panel>
            <Panel title="Invoices & payments" icon={CircleDollarSign}>
              {data.invoices.map((invoice) => (
                <div
                  key={invoice.id}
                  className="py-3 flex items-center gap-3"
                  style={{ borderBottom: `1px solid ${C.line}` }}
                >
                  <div className="flex-1">
                    <p className="text-sm font-semibold">
                      {invoice.number} · {invoice.kind}
                    </p>
                    <p className="text-xs mt-1" style={{ color: C.muted }}>
                      {money(invoice.balance_due, invoice.currency)} due ·{" "}
                      {date(invoice.due_at)}
                    </p>
                  </div>
                  <Badge>{invoice.status}</Badge>
                  {["draft", "open"].includes(invoice.status) ? (
                    <form action={sendInvoice}>
                      <input
                        type="hidden"
                        name="contactId"
                        value={contact.id}
                      />
                      <input
                        type="hidden"
                        name="invoiceId"
                        value={invoice.id}
                      />
                      <button className="rounded-full px-3 py-2 text-xs font-semibold border">
                        {invoice.status === "open" ? "Retry email" : "Send"}
                      </button>
                    </form>
                  ) : null}
                </div>
              ))}
              {signedContract ? (
                <form
                  action={createInvoice}
                  className="mt-5 grid sm:grid-cols-2 gap-3"
                >
                  <input type="hidden" name="contactId" value={contact.id} />
                  <input
                    type="hidden"
                    name="contractId"
                    value={signedContract.id}
                  />
                  <label className="text-xs font-medium">
                    Invoice type
                    <select name="kind" className="staff-field">
                      <option value="deposit">Deposit</option>
                      <option value="installment">Installment</option>
                      <option value="final">Final</option>
                      <option value="full">Full</option>
                    </select>
                  </label>
                  <label className="text-xs font-medium">
                    Line item
                    <input name="item" required className="staff-field" />
                  </label>
                  <label className="text-xs font-medium">
                    Description
                    <input name="description" className="staff-field" />
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="text-xs">
                      Qty
                      <input
                        name="quantity"
                        type="number"
                        defaultValue="1"
                        min="0.01"
                        step="0.01"
                        className="staff-field"
                      />
                    </label>
                    <label className="text-xs">
                      Price
                      <input
                        name="price"
                        type="number"
                        required
                        min="0"
                        step="0.01"
                        className="staff-field"
                      />
                    </label>
                    <label className="text-xs">
                      Due days
                      <input
                        name="dueDays"
                        type="number"
                        defaultValue="7"
                        min="1"
                        max="90"
                        className="staff-field"
                      />
                    </label>
                  </div>
                  <button
                    className="sm:col-span-2 rounded-full py-2.5 text-sm font-semibold text-white"
                    style={{ background: C.ink }}
                  >
                    Create invoice
                  </button>
                </form>
              ) : (
                <p className="mt-4 text-xs" style={{ color: C.muted }}>
                  Invoices become available after the contract is signed.
                </p>
              )}
            </Panel>
            <Panel
              title="Conversation & internal notes"
              icon={MessageSquareText}
            >
              <div className="space-y-3 max-h-80 overflow-y-auto">
                {data.messages.map((message) => (
                  <div
                    key={message.id}
                    className="rounded-xl p-3"
                    style={{
                      background:
                        message.direction === "internal" ? "#FFF6DD" : C.bg,
                    }}
                  >
                    <div className="flex justify-between gap-3">
                      <p className="text-[10px] uppercase tracking-wide font-semibold">
                        {message.direction === "internal"
                          ? "Internal note"
                          : `${message.direction} ${message.channel}`}
                      </p>
                      <p className="text-[10px]" style={{ color: C.muted }}>
                        {date(message.sent_at || message.created_at)}
                      </p>
                    </div>
                    <p className="mt-2 text-sm leading-6">
                      {message.body_text}
                    </p>
                  </div>
                ))}
              </div>
              <form action={addInternalNote} className="mt-4">
                <input type="hidden" name="organizationId" value={orgId} />
                <input type="hidden" name="contactId" value={contact.id} />
                <input
                  type="hidden"
                  name="projectId"
                  value={project?.id || ""}
                />
                <textarea
                  name="note"
                  required
                  maxLength={5000}
                  rows={3}
                  placeholder="Add a private team note…"
                  className="staff-field"
                />
                <button className="mt-3 rounded-full px-4 py-2 text-xs font-semibold border">
                  Save internal note
                </button>
              </form>
            </Panel>
          </div>
          <aside className="space-y-5">
            <Panel title="Client portal" icon={ShieldCheck}>
              {portal.data?.status === "active" ? (
                <div>
                  <p
                    className="text-sm flex items-center gap-2"
                    style={{ color: C.sage }}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Portal access active
                  </p>
                  <p className="mt-2 text-xs" style={{ color: C.muted }}>
                    The client uses the separate portal application and cannot
                    access CRM routes.
                  </p>
                </div>
              ) : (
                <form action={inviteClient}>
                  <input type="hidden" name="contactId" value={contact.id} />
                  <input type="hidden" name="organizationId" value={orgId} />
                  <input
                    type="hidden"
                    name="email"
                    value={contact.email || ""}
                  />
                  <p className="text-sm" style={{ color: C.muted }}>
                    Invite {contact.email} to the separate client portal.
                  </p>
                  <button
                    disabled={!contact.email}
                    className="mt-4 w-full rounded-full py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                    style={{ background: C.ink }}
                  >
                    Send portal invitation
                  </button>
                </form>
              )}
            </Panel>
            <Panel title="Project" icon={FolderKanban}>
              {project ? (
                <div>
                  <p className="font-semibold">{project.name}</p>
                  <p
                    className="mt-1 text-xs capitalize"
                    style={{ color: C.muted }}
                  >
                    {project.status}
                  </p>
                </div>
              ) : currentOpportunity ? (
                <form action={createProject}>
                  <input type="hidden" name="contactId" value={contact.id} />
                  <input
                    type="hidden"
                    name="opportunityId"
                    value={currentOpportunity.id}
                  />
                  <label className="text-xs font-medium">
                    Project name
                    <input
                      name="name"
                      required
                      defaultValue={`${contact.first_name} ${contact.last_name || ""} · ${currentOpportunity.service_interest || "Project"}`}
                      className="staff-field"
                    />
                  </label>
                  <button
                    className="mt-3 w-full rounded-full py-2.5 text-sm font-semibold text-white"
                    style={{ background: C.ink }}
                  >
                    Create project
                  </button>
                </form>
              ) : (
                <p className="text-sm" style={{ color: C.muted }}>
                  Create an opportunity first.
                </p>
              )}
            </Panel>
            <Panel title="Schedule" icon={CalendarDays}>
              {data.appointments.map((item) => (
                <div key={item.id} className="mb-3">
                  <p className="text-sm font-semibold">{item.title}</p>
                  <p className="text-xs mt-1" style={{ color: C.muted }}>
                    {date(item.starts_at)}
                  </p>
                </div>
              ))}
              <form action={scheduleAppointment} className="mt-4 grid gap-3">
                <input type="hidden" name="organizationId" value={orgId} />
                <input type="hidden" name="contactId" value={contact.id} />
                <input
                  type="hidden"
                  name="projectId"
                  value={project?.id || ""}
                />
                <label className="text-xs">
                  Type
                  <select name="type" className="staff-field">
                    <option value="consultation">Consultation</option>
                    <option value="session">Session</option>
                    <option value="meeting">Meeting</option>
                  </select>
                </label>
                <label className="text-xs">
                  Title
                  <input name="title" required className="staff-field" />
                </label>
                <label className="text-xs">
                  Starts
                  <input
                    name="startsAt"
                    type="datetime-local"
                    required
                    className="staff-field"
                  />
                </label>
                <label className="text-xs">
                  Ends
                  <input
                    name="endsAt"
                    type="datetime-local"
                    required
                    className="staff-field"
                  />
                </label>
                <button
                  className="rounded-full py-2.5 text-sm font-semibold text-white"
                  style={{ background: C.ink }}
                >
                  Schedule
                </button>
              </form>
            </Panel>
            <StaffSessionPrep
              contactId={contact.id}
              organizationId={orgId}
              project={project}
              state={sessionPrep.state}
              brief={sessionPrep.brief}
              sections={sessionPrep.sections}
              inspo={sessionPrep.inspo}
              heartbeat={sessionPrep.heartbeat}
              queueDepth={sessionPrep.queueDepth}
              jobs={sessionPrep.jobs}
            />
            <Panel title="Files" icon={Upload}>
              <FileUploader
                organizationId={orgId}
                contactId={contact.id}
                projectId={project?.id || null}
              />
              {data.files.length ? (
                <div className="mt-4 space-y-2">
                  {data.files.map((file) => (
                    <a
                      key={file.id}
                      href={`/api/files/${file.id}/download`}
                      className="block text-xs underline truncate"
                    >
                      {file.original_name} · {file.visibility}
                    </a>
                  ))}
                </div>
              ) : null}
            </Panel>
            <Panel title="Activity" icon={UserRound}>
              <div className="space-y-4">
                {data.activity.slice(0, 12).map((item) => (
                  <div key={item.id}>
                    <p className="text-sm">{item.summary}</p>
                    <p className="mt-1 text-[10px]" style={{ color: C.muted }}>
                      {date(item.created_at)}
                    </p>
                  </div>
                ))}
              </div>
            </Panel>
          </aside>
        </div>
      </div>
    </main>
  );
}
