"use client";
import { collectionChannelsForSlug, paymentRouteForSlug } from "@/features/client-documents/workflow.mjs";
import PaymentPanel from "@/features/payments/PaymentPanel";

import { useMemo, useState } from "react";
import {
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Download,
  FileCheck2,
  FileText,
  Home,
  LogOut,
  Menu,
  MessageCircle,
  Send,
  Settings,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";

import { signOut } from "@/app/login/actions";
import {
  acceptProposal,
  sendPortalMessage,
  signContract,
  submitPortalForm,
  updatePortalProfile,
} from "@/app/portal/actions";

const C = {
  ink: "#213029",
  bg: "#F5F0E7",
  card: "#FFFFFF",
  line: "#DED5C8",
  muted: "#737A75",
  sage: "#65806B",
  rose: "#A96560",
  gold: "#A88343",
};
const NAV = [
  ["home", "Home", Home],
  ["documents", "Documents", FileCheck2],
  ["forms", "Forms", FileText],
  ["messages", "Messages", MessageCircle],
  ["files", "Files", Download],
  ["profile", "Profile", UserRound],
];

function money(value, currency) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: currency || "USD",
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}
function date(value, options = {}) {
  return value
    ? new Intl.DateTimeFormat("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        ...options,
      }).format(new Date(value))
    : "To be confirmed";
}
function Badge({ children, good = false, warn = false }) {
  return (
    <span
      className="rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize"
      style={{
        background: good ? "#E5F0E7" : warn ? "#FAEED7" : "#EFECE6",
        color: good ? "#376244" : warn ? "#74551F" : C.muted,
      }}
    >
      {String(children).replaceAll("_", " ")}
    </span>
  );
}
function Empty({ icon: Icon, title, body }) {
  return (
    <div className="py-14 px-6 text-center">
      <Icon className="mx-auto h-8 w-8 opacity-30" />
      <h3 className="mt-4 font-semibold">{title}</h3>
      <p
        className="mt-2 text-sm leading-6 max-w-sm mx-auto"
        style={{ color: C.muted }}
      >
        {body}
      </p>
    </div>
  );
}
function Heading({ eyebrow, title, body }) {
  return (
    <div className="mb-7">
      <p
        className="text-[11px] uppercase tracking-[0.24em]"
        style={{ color: C.muted }}
      >
        {eyebrow}
      </p>
      <h1 className="mt-2 text-3xl sm:text-4xl font-semibold">{title}</h1>
      {body ? (
        <p className="mt-3 max-w-2xl leading-7" style={{ color: C.muted }}>
          {body}
        </p>
      ) : null}
    </div>
  );
}

function DocumentCard({ title, subtitle, status, amount, children }) {
  return (
    <article
      className="rounded-2xl bg-white p-5 sm:p-6"
      style={{ border: `1px solid ${C.line}` }}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="font-semibold">{title}</p>
          <p className="mt-1 text-xs" style={{ color: C.muted }}>
            {subtitle}
          </p>
        </div>
        <Badge
          good={["accepted", "paid"].includes(status)}
          warn={["sent", "open", "partially_paid", "past_due"].includes(status)}
        >
          {status}
        </Badge>
      </div>
      {amount ? <p className="mt-4 text-2xl font-semibold">{amount}</p> : null}
      {children}
    </article>
  );
}

export default function ClientPortal({ user, membership, data, error, documentWorkflowEnabled=false }) {
  const [view, setView] = useState("home");
  const [menu, setMenu] = useState(false);
  const [signing, setSigning] = useState(null);
  const [paying, setPaying] = useState(null);
  const organization = membership.organizations;
  const contact = membership.contacts;
  const pixiesetPayments = documentWorkflowEnabled && paymentRouteForSlug(organization.slug)==="pixieset";
  const project = data.projects[0] || null;
  const pendingProposals = data.proposals.filter((item) =>
    ["sent", "viewed"].includes(item.status),
  );
  const pendingContracts = data.contracts.filter((item) =>
    ["sent", "viewed"].includes(item.status),
  );
  const openInvoices = data.invoices.filter(
    (item) =>
      Number(item.balance_due) > 0 &&
      ["open", "partially_paid", "past_due"].includes(item.status),
  );
  const incompleteForms = data.forms.filter(
    (form) =>
      !data.submissions.some(
        (submission) =>
          submission.form_id === form.id && submission.status === "submitted",
      ),
  );
  const actionCount =
    pendingProposals.length +
    pendingContracts.length +
    openInvoices.length +
    incompleteForms.length;
  const upcoming = data.appointments.filter(
    (item) =>
      item.status === "scheduled" && new Date(item.ends_at) >= new Date(),
  );

  async function pay(invoice) {
    setPaying(invoice.id);
    try {
      const response = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          organizationId: organization.id,
          invoiceId: invoice.id,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error?.message || "Checkout could not start.");
      window.location.assign(body.data.checkoutUrl);
    } catch (paymentError) {
      window.alert(paymentError.message);
      setPaying(null);
    }
  }

  const go = (next) => {
    setView(next);
    setMenu(false);
  };
  const nav = (
    <>
      {NAV.map(([key, label, Icon]) => (
        <button
          key={key}
          onClick={() => go(key)}
          className="w-full rounded-xl px-3 py-2.5 flex items-center gap-3 text-sm font-medium"
          style={{
            background: view === key ? "#E6ECE5" : "transparent",
            color: view === key ? C.ink : C.muted,
          }}
        >
          <Icon className="h-[18px] w-[18px]" />
          {label}
          {key === "documents" && actionCount ? (
            <span
              className="ml-auto h-5 min-w-5 rounded-full px-1 grid place-items-center text-[10px] text-white"
              style={{ background: C.rose }}
            >
              {actionCount}
            </span>
          ) : null}
        </button>
      ))}
    </>
  );

  return (
    <div className="min-h-screen" style={{ background: C.bg, color: C.ink }}>
      <style jsx global>{`
        .portal-field {
          display: block;
          width: 100%;
          margin-top: 0.5rem;
          border: 1px solid ${C.line};
          border-radius: 0.8rem;
          padding: 0.75rem 0.85rem;
          outline: none;
          background: #fff;
        }
        .portal-field:focus {
          box-shadow: 0 0 0 2px #9caf9e;
        }
      `}</style>
      {signing ? (
        <div className="fixed inset-0 z-50 grid place-items-center p-4">
          <button
            aria-label="Close signing dialog"
            className="absolute inset-0 bg-black/40"
            onClick={() => setSigning(null)}
          />
          <form
            action={signContract}
            className="relative w-full max-w-lg rounded-3xl bg-white p-6 sm:p-8 shadow-2xl"
          >
            <div className="flex justify-between gap-4">
              <div>
                <p
                  className="text-xs uppercase tracking-[0.2em]"
                  style={{ color: C.muted }}
                >
                  Electronic signature
                </p>
                <h2 className="mt-2 text-2xl font-semibold">
                  Sign {signing.number}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSigning(null)}
                aria-label="Close"
              >
                <X />
              </button>
            </div>
            <input type="hidden" name="contractId" value={signing.id} />
            <label className="block mt-7 text-sm font-medium">
              Legal name
              <input
                name="signerName"
                required
                minLength={2}
                className="portal-field"
                defaultValue={`${contact.first_name} ${contact.last_name || ""}`.trim()}
              />
            </label>
            <label className="block mt-5 text-sm font-medium">
              Type your signature
              <input
                name="signatureValue"
                required
                minLength={2}
                className="portal-field font-serif italic text-xl"
              />
            </label>
            <label className="mt-5 flex gap-3 text-sm leading-6">
              <input name="consent" type="checkbox" required className="mt-1" />
              <span>
                I have reviewed this contract and intend this typed signature to
                record my acceptance.
              </span>
            </label>
            <p className="mt-4 text-xs leading-5" style={{ color: C.muted }}>
              The audit record includes your authenticated account, contract
              version, timestamp, IP address, and browser information. This
              interface does not make a legal-compliance certification.
            </p>
            <button
              className="mt-6 w-full rounded-full px-5 py-3.5 text-sm font-semibold text-white"
              style={{ background: C.ink }}
            >
              Sign contract
            </button>
          </form>
        </div>
      ) : null}
      <aside
        className="hidden lg:flex fixed inset-y-0 left-0 w-64 p-4 flex-col"
        style={{ background: "#FBF8F2", borderRight: `1px solid ${C.line}` }}
      >
        <div className="px-3 pt-4 pb-8">
          <p
            className="text-[10px] uppercase tracking-[0.28em]"
            style={{ color: C.muted }}
          >
            {organization.name}
          </p>
          <p className="mt-2 font-semibold">Client portal</p>
        </div>
        <nav className="space-y-1">{nav}</nav>
        <form action={signOut} className="mt-auto">
          <button
            className="w-full flex items-center gap-3 px-3 py-3 text-sm"
            style={{ color: C.muted }}
          >
            <LogOut className="h-4 w-4" />
            Sign out
          </button>
        </form>
      </aside>
      {menu ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            className="absolute inset-0 bg-black/35"
            aria-label="Close menu"
            onClick={() => setMenu(false)}
          />
          <aside className="absolute inset-y-0 left-0 w-72 bg-white p-5">
            <div className="flex justify-between mb-8">
              <p className="font-semibold">Client portal</p>
              <button onClick={() => setMenu(false)} aria-label="Close">
                <X />
              </button>
            </div>
            {nav}
          </aside>
        </div>
      ) : null}
      <div className="lg:pl-64">
        <header
          className="h-16 sticky top-0 z-30 px-4 sm:px-7 flex items-center backdrop-blur"
          style={{
            background: "rgba(245,240,231,.9)",
            borderBottom: `1px solid ${C.line}`,
          }}
        >
          <button
            className="lg:hidden"
            onClick={() => setMenu(true)}
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <p className="ml-3 lg:ml-0 text-sm font-semibold">
            {organization.name}
          </p>
          <div className="ml-auto text-right">
            <p className="text-sm font-medium">
              {contact.first_name} {contact.last_name}
            </p>
            <p className="text-[11px]" style={{ color: C.muted }}>
              {user.email}
            </p>
          </div>
        </header>
        <main className="p-4 sm:p-8 xl:p-10 max-w-6xl mx-auto">
          {error ? (
            <div
              role="alert"
              className="mb-6 rounded-xl bg-red-50 p-4 text-sm text-red-800"
            >
              {error}
            </div>
          ) : null}
          {view === "home" ? (
            <>
              <div
                className="rounded-3xl p-7 sm:p-10 text-white overflow-hidden relative"
                style={{ background: C.ink }}
              >
                <Sparkles className="absolute right-8 top-8 h-24 w-24 opacity-10" />
                <p className="text-xs uppercase tracking-[0.24em] opacity-60">
                  Welcome back
                </p>
                <h1 className="mt-3 text-4xl sm:text-5xl font-semibold">
                  Hi, {contact.first_name}.
                </h1>
                <p className="mt-4 max-w-xl leading-7 opacity-70">
                  Everything for your experience is organized here—from next
                  steps and documents to payments and final delivery.
                </p>
                {actionCount ? (
                  <button
                    onClick={() => setView("documents")}
                    className="mt-7 rounded-full bg-white px-5 py-3 text-sm font-semibold flex items-center gap-2"
                    style={{ color: C.ink }}
                  >
                    {actionCount} action{actionCount === 1 ? "" : "s"} waiting{" "}
                    <ChevronRight className="h-4 w-4" />
                  </button>
                ) : (
                  <p className="mt-7 inline-flex items-center gap-2 text-sm">
                    <CheckCircle2 className="h-5 w-5" />
                    You’re all caught up.
                  </p>
                )}
              </div>
              <div className="mt-7 grid md:grid-cols-3 gap-4">
                <div
                  className="rounded-2xl bg-white p-5"
                  style={{ border: `1px solid ${C.line}` }}
                >
                  <CalendarDays className="h-5 w-5" style={{ color: C.sage }} />
                  <p className="mt-4 text-xs" style={{ color: C.muted }}>
                    Next appointment
                  </p>
                  <p className="mt-1 font-semibold">
                    {upcoming[0]
                      ? date(upcoming[0].starts_at, {
                          hour: "numeric",
                          minute: "2-digit",
                        })
                      : "Nothing scheduled"}
                  </p>
                </div>
                <div
                  className="rounded-2xl bg-white p-5"
                  style={{ border: `1px solid ${C.line}` }}
                >
                  <CircleDollarSign
                    className="h-5 w-5"
                    style={{ color: C.gold }}
                  />
                  <p className="mt-4 text-xs" style={{ color: C.muted }}>
                    Outstanding balance
                  </p>
                  <p className="mt-1 font-semibold">
                    {money(
                      openInvoices.reduce(
                        (sum, item) => sum + Number(item.balance_due),
                        0,
                      ),
                      organization.currency,
                    )}
                  </p>
                </div>
                <div
                  className="rounded-2xl bg-white p-5"
                  style={{ border: `1px solid ${C.line}` }}
                >
                  <FileCheck2 className="h-5 w-5" style={{ color: C.rose }} />
                  <p className="mt-4 text-xs" style={{ color: C.muted }}>
                    Project
                  </p>
                  <p className="mt-1 font-semibold">
                    {project?.name || "Not booked yet"}
                  </p>
                  <p
                    className="mt-1 text-xs capitalize"
                    style={{ color: C.muted }}
                  >
                    {project?.status || "Inquiry stage"}
                  </p>
                </div>
              </div>
              {upcoming.length ? (
                <section
                  className="mt-7 rounded-2xl bg-white p-6"
                  style={{ border: `1px solid ${C.line}` }}
                >
                  <h2 className="font-semibold">Upcoming</h2>
                  <div className="mt-4 space-y-3">
                    {upcoming.map((item) => (
                      <div
                        key={item.id}
                        className="flex items-center gap-4 rounded-xl p-4"
                        style={{ background: C.bg }}
                      >
                        <span
                          className="h-10 w-10 rounded-xl grid place-items-center"
                          style={{ background: "#E4ECE4" }}
                        >
                          <CalendarDays className="h-5 w-5" />
                        </span>
                        <div>
                          <p className="text-sm font-semibold">{item.title}</p>
                          <p
                            className="text-xs mt-1"
                            style={{ color: C.muted }}
                          >
                            {date(item.starts_at, {
                              hour: "numeric",
                              minute: "2-digit",
                            })}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}
            </>
          ) : null}

          {view === "documents" ? (
            <>
              <Heading
                eyebrow="Documents & payments"
                title="Your paperwork"
                body={documentWorkflowEnabled?"Review, accept and sign. Pay the deposit or balance in Studio OS. Status changes only after verified reconciliation.":"Review, accept, sign, and pay securely. Payment status changes only after Stripe confirms the transaction."}
              />
              <div className="grid lg:grid-cols-2 gap-4">
                {data.proposals.map((proposal) => (
                  <DocumentCard
                    key={proposal.id}
                    title={`${proposal.number} · ${proposal.title}`}
                    subtitle={`Proposal · Version ${proposal.version} · ${date(proposal.sent_at || proposal.created_at)}`}
                    status={proposal.status}
                    amount={money(proposal.total, proposal.currency)}
                  >
                    <div className="mt-4 space-y-2">
                      {data.proposalItems
                        .filter(
                          (item) =>
                            item.proposal_id === proposal.id &&
                            (!item.is_optional || item.is_selected),
                        )
                        .map((item) => (
                          <div
                            key={item.id}
                            className="flex justify-between gap-4 text-sm"
                          >
                            <span>
                              {item.name} × {item.quantity}
                            </span>
                            <span>
                              {money(
                                Number(item.quantity) * Number(item.unit_price),
                                proposal.currency,
                              )}
                            </span>
                          </div>
                        ))}
                    </div>
                    {documentWorkflowEnabled&&pixiesetPayments&&["sent","viewed","accepted"].includes(proposal.status)?<a href={"/portal/documents/quote/"+proposal.id} className="block mt-5 rounded-full py-3 text-center text-sm font-semibold text-white" style={{background:C.ink}}>Open proposal</a>:["sent", "viewed"].includes(proposal.status) ? (
                      <form action={acceptProposal} className="mt-5">
                        <input
                          type="hidden"
                          name="proposalId"
                          value={proposal.id}
                        />
                        <input
                          type="hidden"
                          name="signerName"
                          value={`${contact.first_name} ${contact.last_name || ""}`.trim()}
                        />
                        <button
                          className="w-full rounded-full py-3 text-sm font-semibold text-white"
                          style={{ background: C.ink }}
                        >
                          Accept proposal
                        </button>
                      </form>
                    ) : null}
                  </DocumentCard>
                ))}
                {data.contracts.map((contract) => (
                  <DocumentCard
                    key={contract.id}
                    title={`${contract.number} · ${contract.title}`}
                    subtitle={`Contract · Version ${contract.version} · ${date(contract.sent_at || contract.created_at)}`}
                    status={contract.status}
                  >
                    <div
                      className="mt-4 max-h-44 overflow-y-auto text-sm leading-6"
                      style={{ color: C.muted }}
                    >
                      {Array.isArray(contract.content) ? (
                        contract.content.map((section, index) => (
                          <div key={section.id || index} className="mb-3">
                            <p
                              className="font-semibold"
                              style={{ color: C.ink }}
                            >
                              {section.title}
                            </p>
                            <p>{section.body}</p>
                          </div>
                        ))
                      ) : (
                        <p>Open the contract to review its terms.</p>
                      )}
                    </div>
                    {["sent", "viewed"].includes(contract.status) ? (
                      <button
                        onClick={() => setSigning(contract)}
                        className="mt-5 w-full rounded-full py-3 text-sm font-semibold text-white"
                        style={{ background: C.ink }}
                      >
                        Review and sign
                      </button>
                    ) : contract.signed_at ? (
                      <p
                        className="mt-5 text-xs flex items-center gap-2"
                        style={{ color: C.sage }}
                      >
                        <Check className="h-4 w-4" />
                        Signed {date(contract.signed_at)}
                      </p>
                    ) : null}
                  </DocumentCard>
                ))}
                {data.invoices.map((invoice) => (
                  <DocumentCard
                    key={invoice.id}
                    title={`Invoice ${invoice.number}`}
                    subtitle={`${invoice.kind} · Due ${date(invoice.due_at)}`}
                    status={invoice.status}
                    amount={money(invoice.balance_due, invoice.currency)}
                  >
                    <div className="mt-4 space-y-2">
                      {data.invoiceItems
                        .filter((item) => item.invoice_id === invoice.id)
                        .map((item) => (
                          <div
                            key={item.id}
                            className="flex justify-between gap-4 text-sm"
                          >
                            <span>
                              {item.name} × {item.quantity}
                            </span>
                            <span>
                              {money(
                                Number(item.quantity) * Number(item.unit_price),
                                invoice.currency,
                              )}
                            </span>
                          </div>
                        ))}
                    </div>
                    {documentWorkflowEnabled&&["open","partially_paid","paid","past_due"].includes(invoice.status)&&<a href={"/portal/documents/invoice/"+invoice.id} className="block mt-5 rounded-full border py-3 text-center text-sm font-semibold">View invoice</a>}
                    {documentWorkflowEnabled ? (
                      <PaymentPanel
                        invoice={invoice}
                        organizationId={organization.id}
                        depositCents={Number((data.workflows||[]).find(item=>item.invoice_id===invoice.id)?.snapshot?.depositCents||0)}
                        channels={collectionChannelsForSlug(organization.slug).filter(channel=>channel!=="pixieset"||pixiesetPayments)}
                        zelle={data.paymentSettings}
                        payments={(data.payments||[]).filter(item=>item.invoice_id===invoice.id)}
                        pendingZelle={(data.zelleReports||[]).find(item=>item.invoice_id===invoice.id)||null}
                        pixiesetNote={pixiesetPayments?(Number(invoice.balance_due)>0?"Pixieset can collect only the remaining Studio OS balance.":"Paid in Studio OS. Do not collect again through Pixieset."):null}
                      />
                    ) : Number(invoice.balance_due) > 0 &&
                    ["open", "partially_paid", "past_due"].includes(
                      invoice.status,
                    ) ? (
                      <button
                        disabled={paying === invoice.id}
                        onClick={() => pay(invoice)}
                        className="mt-5 w-full rounded-full py-3 text-sm font-semibold text-white disabled:opacity-60"
                        style={{ background: C.ink }}
                      >
                        {paying === invoice.id
                          ? "Opening secure checkout…"
                          : `Pay ${money(invoice.balance_due, invoice.currency)}`}
                      </button>
                    ) : null}
                  </DocumentCard>
                ))}
                {!data.proposals.length &&
                !data.contracts.length &&
                !data.invoices.length ? (
                  <div
                    className="lg:col-span-2 rounded-2xl bg-white"
                    style={{ border: `1px solid ${C.line}` }}
                  >
                    <Empty
                      icon={FileCheck2}
                      title="No documents yet"
                      body="Your proposals, contracts, and invoices will appear here when they’re ready."
                    />
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          {view === "forms" ? (
            <>
              <Heading
                eyebrow="Questionnaires"
                title="Details that make it yours"
                body="Complete your outstanding questionnaires. Submitted responses remain available as a completion record."
              />
              <div className="space-y-5">
                {data.forms.map((form) => {
                  const submission = data.submissions.find(
                    (item) =>
                      item.form_id === form.id && item.status === "submitted",
                  );
                  const fields = data.fields.filter(
                    (field) => field.form_id === form.id,
                  );
                  return (
                    <section
                      key={form.id}
                      className="rounded-2xl bg-white p-5 sm:p-7"
                      style={{ border: `1px solid ${C.line}` }}
                    >
                      <div className="flex justify-between gap-4">
                        <div>
                          <h2 className="font-semibold">{form.name}</h2>
                          <p
                            className="mt-1 text-xs capitalize"
                            style={{ color: C.muted }}
                          >
                            {form.type}
                          </p>
                        </div>
                        <Badge good={Boolean(submission)}>
                          {submission ? "completed" : "due"}
                        </Badge>
                      </div>
                      {submission ? (
                        <p
                          className="mt-5 text-sm flex items-center gap-2"
                          style={{ color: C.sage }}
                        >
                          <CheckCircle2 className="h-5 w-5" />
                          Submitted {date(submission.submitted_at)}
                        </p>
                      ) : (
                        <form
                          action={submitPortalForm}
                          className="mt-6 grid gap-5"
                        >
                          <input type="hidden" name="formId" value={form.id} />
                          <input
                            type="hidden"
                            name="projectId"
                            value={project?.id || ""}
                          />
                          <input
                            type="hidden"
                            name="submissionKey"
                            value={`portal:${contact.id}:${form.id}`}
                          />
                          {fields.map((field) => (
                            <label
                              key={field.id}
                              className="text-sm font-medium"
                            >
                              {field.label}
                              {field.type === "textarea" ? (
                                <textarea
                                  name={`field:${field.key}`}
                                  required={field.required}
                                  rows={4}
                                  className="portal-field"
                                />
                              ) : field.type === "select" ? (
                                <select
                                  name={`field:${field.key}`}
                                  required={field.required}
                                  className="portal-field"
                                >
                                  <option value="">Choose…</option>
                                  {(field.options || []).map((option) => (
                                    <option
                                      key={String(option.value || option)}
                                      value={String(option.value || option)}
                                    >
                                      {String(option.label || option)}
                                    </option>
                                  ))}
                                </select>
                              ) : (
                                <input
                                  name={`field:${field.key}`}
                                  type={
                                    ["email", "tel", "date", "number"].includes(
                                      field.type,
                                    )
                                      ? field.type
                                      : "text"
                                  }
                                  required={field.required}
                                  className="portal-field"
                                />
                              )}
                            </label>
                          ))}
                          <button
                            className="rounded-full px-5 py-3 text-sm font-semibold text-white"
                            style={{ background: C.ink }}
                          >
                            Submit questionnaire
                          </button>
                        </form>
                      )}
                    </section>
                  );
                })}
                {!data.forms.length ? (
                  <div
                    className="rounded-2xl bg-white"
                    style={{ border: `1px solid ${C.line}` }}
                  >
                    <Empty
                      icon={FileText}
                      title="No questionnaires due"
                      body="Any intake or planning forms will appear here."
                    />
                  </div>
                ) : null}
              </div>
            </>
          ) : null}

          {view === "messages" ? (
            <>
              <Heading
                eyebrow="Conversation"
                title="Messages"
                body="Keep project communication together so details don’t get lost across inboxes."
              />
              <section
                className="rounded-2xl bg-white overflow-hidden"
                style={{ border: `1px solid ${C.line}` }}
              >
                <div className="p-5 sm:p-7 max-h-[55vh] overflow-y-auto space-y-4">
                  {data.messages.map((message) => (
                    <div
                      key={message.id}
                      className={`flex ${message.direction === "inbound" ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className="max-w-[82%] rounded-2xl px-4 py-3"
                        style={{
                          background:
                            message.direction === "inbound" ? C.ink : C.bg,
                          color:
                            message.direction === "inbound" ? "white" : C.ink,
                        }}
                      >
                        <p className="text-sm leading-6">{message.body_text}</p>
                        <p className="mt-1 text-[10px] opacity-55">
                          {date(message.sent_at || message.created_at, {
                            hour: "numeric",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>
                    </div>
                  ))}
                  {!data.messages.length ? (
                    <Empty
                      icon={MessageCircle}
                      title="Start the conversation"
                      body="Send a message to the studio below."
                    />
                  ) : null}
                </div>
                <form
                  action={sendPortalMessage}
                  className="p-4 flex gap-3"
                  style={{ borderTop: `1px solid ${C.line}` }}
                >
                  <input
                    type="hidden"
                    name="organizationId"
                    value={organization.id}
                  />
                  <input type="hidden" name="contactId" value={contact.id} />
                  <input
                    type="hidden"
                    name="projectId"
                    value={project?.id || ""}
                  />
                  <label className="sr-only" htmlFor="portal-message">
                    Message
                  </label>
                  <input
                    id="portal-message"
                    name="message"
                    required
                    maxLength={5000}
                    placeholder="Write a message…"
                    className="flex-1 rounded-full px-4 py-3 text-sm outline-none"
                    style={{ border: `1px solid ${C.line}` }}
                  />
                  <button
                    className="h-11 w-11 rounded-full grid place-items-center text-white"
                    style={{ background: C.ink }}
                    aria-label="Send message"
                  >
                    <Send className="h-4 w-4" />
                  </button>
                </form>
              </section>
            </>
          ) : null}

          {view === "files" ? (
            <>
              <Heading
                eyebrow="Delivery"
                title="Files & deliverables"
                body="Download final images, documents, and resources through short-lived private links."
              />
              <div
                className="rounded-2xl bg-white overflow-hidden"
                style={{ border: `1px solid ${C.line}` }}
              >
                {data.files.map((file) => (
                  <a
                    key={file.id}
                    href={`/api/files/${file.id}/download`}
                    className="p-4 sm:p-5 flex items-center gap-4 hover:bg-black/[.02]"
                    style={{ borderBottom: `1px solid ${C.line}` }}
                  >
                    <span
                      className="h-10 w-10 rounded-xl grid place-items-center"
                      style={{ background: C.bg }}
                    >
                      <Download className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-semibold truncate">
                        {file.original_name}
                      </p>
                      <p
                        className="mt-1 text-xs capitalize"
                        style={{ color: C.muted }}
                      >
                        {file.category} ·{" "}
                        {Math.max(1, Math.round(file.size_bytes / 1024))} KB
                      </p>
                    </div>
                    <ChevronRight className="h-4 w-4" />
                  </a>
                ))}
                {!data.files.length ? (
                  <Empty
                    icon={Download}
                    title="Nothing delivered yet"
                    body="Your studio will release files here when they’re ready."
                  />
                ) : null}
              </div>
            </>
          ) : null}

          {view === "profile" ? (
            <>
              <Heading
                eyebrow="Your information"
                title="Profile & preferences"
              />
              <form
                action={updatePortalProfile}
                className="rounded-2xl bg-white p-6 sm:p-8 max-w-2xl"
                style={{ border: `1px solid ${C.line}` }}
              >
                <div className="grid sm:grid-cols-2 gap-5">
                  <label className="text-sm font-medium">
                    First name
                    <input
                      name="firstName"
                      required
                      defaultValue={contact.first_name}
                      className="portal-field"
                    />
                  </label>
                  <label className="text-sm font-medium">
                    Last name
                    <input
                      name="lastName"
                      defaultValue={contact.last_name || ""}
                      className="portal-field"
                    />
                  </label>
                  <label className="text-sm font-medium sm:col-span-2">
                    Phone
                    <input
                      name="phone"
                      type="tel"
                      defaultValue={contact.phone || ""}
                      className="portal-field"
                    />
                  </label>
                  <label className="text-sm font-medium sm:col-span-2">
                    Preferred communication
                    <select
                      name="communication"
                      defaultValue={
                        contact.preferences?.communication || "email"
                      }
                      className="portal-field"
                    >
                      <option value="email">Email</option>
                      <option value="phone">Phone</option>
                      <option value="text">Text message</option>
                    </select>
                  </label>
                  <label className="text-sm font-medium sm:col-span-2">
                    Preferences or accessibility needs
                    <textarea
                      name="preferenceNotes"
                      rows={4}
                      defaultValue={contact.preferences?.notes || ""}
                      className="portal-field"
                    />
                  </label>
                </div>
                <button
                  className="mt-6 rounded-full px-6 py-3 text-sm font-semibold text-white"
                  style={{ background: C.ink }}
                >
                  Save changes
                </button>
              </form>
            </>
          ) : null}
        </main>
      </div>
    </div>
  );
}
