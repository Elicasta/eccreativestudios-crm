"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  Bell,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  ChevronRight,
  CircleDollarSign,
  Command,
  FileText,
  Inbox,
  LayoutDashboard,
  Menu,
  Plus,
  Search,
  Settings,
  Users,
  X,
} from "lucide-react";

import {
  createLead,
  createTask,
  moveOpportunity,
  updateTaskStatus,
} from "@/app/actions";
import WorkspacePicker from "./WorkspacePicker";
import { workspaceHref } from "@/lib/workspaces";
import { signOut } from "@/app/login/actions";

const COLORS = {
  ink: "#1F2A24",
  bg: "#F7F2E8",
  card: "#FFFFFF",
  line: "#DED6C9",
  muted: "#6D756F",
  sage: "#6F8A74",
  rose: "#B86F67",
  gold: "#B18B47",
};
const NAV = [
  ["dashboard", "Overview", LayoutDashboard],
  ["pipeline", "Pipeline", BriefcaseBusiness],
  ["contacts", "Contacts", Users],
  ["projects", "Projects", CalendarDays],
  ["invoices", "Invoices", CircleDollarSign],
  ["tasks", "Tasks", CheckCircle2],
];

function money(value, currency = "USD") {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(Number(value || 0));
}

function shortDate(value) {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(value));
}

function initials(contact) {
  return (
    `${contact?.first_name?.[0] || ""}${contact?.last_name?.[0] || ""}`.toUpperCase() ||
    "?"
  );
}

function Avatar({ contact, size = "h-9 w-9" }) {
  return (
    <span
      className={`${size} shrink-0 rounded-full grid place-items-center text-xs font-semibold`}
      style={{ background: "#E4EBE4", color: COLORS.ink }}
    >
      {initials(contact)}
    </span>
  );
}

function Status({ children, tone = "neutral" }) {
  const styles =
    tone === "good"
      ? ["#E7F2E9", "#2F6941"]
      : tone === "warn"
        ? ["#FBF0D9", "#7C5B1B"]
        : tone === "bad"
          ? ["#F9E5E2", "#8A3730"]
          : ["#F0EEE9", COLORS.muted];
  return (
    <span
      className="inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize"
      style={{ background: styles[0], color: styles[1] }}
    >
      {String(children).replaceAll("_", " ")}
    </span>
  );
}

function Empty({ icon: Icon = Inbox, title, body }) {
  return (
    <div className="py-14 px-6 text-center">
      <Icon className="h-8 w-8 mx-auto opacity-35" />
      <p className="mt-4 font-semibold">{title}</p>
      <p
        className="mt-2 text-sm max-w-sm mx-auto"
        style={{ color: COLORS.muted }}
      >
        {body}
      </p>
    </div>
  );
}

function Metric({ label, value, detail, icon: Icon, tone = COLORS.sage }) {
  return (
    <div
      className="rounded-2xl p-5"
      style={{ background: COLORS.card, border: `1px solid ${COLORS.line}` }}
    >
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium" style={{ color: COLORS.muted }}>
            {label}
          </p>
          <p className="mt-2 text-2xl font-semibold">{value}</p>
        </div>
        <span
          className="h-9 w-9 rounded-xl grid place-items-center"
          style={{ background: `${tone}18`, color: tone }}
        >
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <p className="mt-3 text-xs" style={{ color: COLORS.muted }}>
        {detail}
      </p>
    </div>
  );
}

function SectionHeader({ eyebrow, title, action }) {
  return (
    <div className="flex items-end justify-between gap-4 mb-5">
      <div>
        <p
          className="text-[11px] uppercase tracking-[0.2em]"
          style={{ color: COLORS.muted }}
        >
          {eyebrow}
        </p>
        <h2 className="mt-1 text-xl font-semibold">{title}</h2>
      </div>
      {action}
    </div>
  );
}

function LeadModal({ organization, sources, onClose }) {
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Add lead"
    >
      <button
        className="absolute inset-0 bg-black/35"
        aria-label="Close"
        onClick={onClose}
      />
      <form
        action={async formData=>{const result=await createLead(formData);if(result?.ok)onClose();}}
        className="relative w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white p-6 sm:p-8 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div>
            <p
              className="text-xs uppercase tracking-[0.2em]"
              style={{ color: COLORS.muted }}
            >
              New relationship
            </p>
            <h2 className="mt-1 text-2xl font-semibold">Add a lead</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-10 w-10 rounded-full grid place-items-center hover:bg-black/5"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <input type="hidden" name="organizationId" value={organization.id} />
        <div className="mt-7 grid sm:grid-cols-2 gap-4">
          <label className="text-sm font-medium">
            First name
            <input name="firstName" required className="field" />
          </label>
          <label className="text-sm font-medium">
            Last name
            <input name="lastName" className="field" />
          </label>
          <label className="text-sm font-medium">
            Email
            <input type="email" name="email" required className="field" />
          </label>
          <label className="text-sm font-medium">
            Phone
            <input name="phone" className="field" />
          </label>
          <label className="text-sm font-medium">
            Service interest
            <input
              name="service"
              className="field"
              placeholder="Portrait session"
            />
          </label>
          <label className="text-sm font-medium">
            Estimated value
            <input
              type="number"
              name="value"
              min="0"
              step="0.01"
              className="field"
              placeholder="0"
            />
          </label>
          <label className="text-sm font-medium sm:col-span-2">
            Lead source
            <select name="source" className="field">
              <option value="">Not specified</option>
              {sources.map((source) => (
                <option key={source.id} value={source.slug}>
                  {source.name}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-7 flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full px-5 py-3 text-sm font-semibold"
            style={{ border: `1px solid ${COLORS.line}` }}
          >
            Cancel
          </button>
          <button
            className="rounded-full px-6 py-3 text-sm font-semibold text-white"
            style={{ background: COLORS.ink }}
          >
            Create lead
          </button>
        </div>
      </form>
    </div>
  );
}

export default function ProductionWorkspace({
  organization,
  documentWorkflowEnabled=false,
  memberships,
  role,
  user,
  data,
  error,
}) {
  const [view, setView] = useState("dashboard");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [leadOpen, setLeadOpen] = useState(false);
  const [query, setQuery] = useState("");
  const contactById = useMemo(
    () =>
      Object.fromEntries(data.contacts.map((contact) => [contact.id, contact])),
    [data.contacts],
  );
  const openStageIds = new Set(
    data.stages.filter((stage) => !stage.is_closed).map((stage) => stage.id),
  );
  const openOpportunities = data.opportunities.filter((opportunity) =>
    openStageIds.has(opportunity.stage_id),
  );
  const pipelineValue = openOpportunities.reduce(
    (sum, opportunity) => sum + Number(opportunity.value || 0),
    0,
  );
  const collected = data.invoices.reduce(
    (sum, invoice) => sum + Number(invoice.amount_paid || 0),
    0,
  );
  const outstanding = data.invoices.reduce(
    (sum, invoice) => sum + Number(invoice.balance_due || 0),
    0,
  );
  const overdueTasks = data.tasks.filter(
    (task) =>
      task.status !== "done" &&
      task.due_at &&
      new Date(task.due_at) < new Date(),
  );
  const filteredContacts = data.contacts.filter((contact) =>
    `${contact.first_name} ${contact.last_name || ""} ${contact.email || ""}`
      .toLowerCase()
      .includes(query.toLowerCase()),
  );

  const go = (next) => {
    setView(next);
    setMobileOpen(false);
  };
  const nav = (
    <>
      {NAV.map(([key, label, Icon]) => (
        <button
          key={key}
          onClick={() => go(key)}
          className="w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition"
          style={{
            background: view === key ? "#E8EDE7" : "transparent",
            color: view === key ? COLORS.ink : COLORS.muted,
          }}
        >
          <Icon className="h-[18px] w-[18px]" />
          {label}
        </button>
      ))}
    </>
  );

  return (
    <div
      className="min-h-screen"
      style={{ background: COLORS.bg, color: COLORS.ink }}
    >
      <style jsx global>{`
        .field {
          display: block;
          width: 100%;
          margin-top: 0.5rem;
          border: 1px solid ${COLORS.line};
          border-radius: 0.75rem;
          padding: 0.7rem 0.8rem;
          outline: none;
          background: #fff;
        }
        .field:focus {
          box-shadow: 0 0 0 2px #9caf9e;
        }
        .workspace-scroll::-webkit-scrollbar {
          height: 6px;
          width: 6px;
        }
        .workspace-scroll::-webkit-scrollbar-thumb {
          background: #c9c0b4;
          border-radius: 20px;
        }
      `}</style>
      {leadOpen ? (
        <LeadModal
          organization={organization}
          sources={data.sources}
          onClose={() => setLeadOpen(false)}
        />
      ) : null}
      <aside
        className="hidden lg:flex fixed inset-y-0 left-0 w-64 flex-col p-4 z-30"
        style={{
          background: "#FBF8F1",
          borderRight: `1px solid ${COLORS.line}`,
        }}
      >
        <div className="px-3 pt-3 pb-8">
          <p
            className="text-[10px] uppercase tracking-[0.28em]"
            style={{ color: COLORS.muted }}
          >
            FROST
          </p>
          <WorkspacePicker memberships={memberships} selected={organization.id} />
        </div>
        <nav className="space-y-1">{nav}</nav>
        <div
          className="mt-auto pt-4"
          style={{ borderTop: `1px solid ${COLORS.line}` }}
        >
          <Link
            href={workspaceHref("/settings",organization.id)}
            className="w-full flex items-center gap-3 px-3 py-2.5 text-sm"
            style={{ color: COLORS.muted }}
          >
            <Settings className="h-[18px] w-[18px]" />
            Settings
          </Link>
          <form action={signOut}>
            <button
              className="w-full text-left px-3 py-2 text-xs truncate"
              style={{ color: COLORS.muted }}
            >
              {user.email}
              <span className="block mt-0.5 capitalize opacity-60">
                {role} · Sign out
              </span>
            </button>
          </form>
        </div>
      </aside>
      {mobileOpen ? (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button
            className="absolute inset-0 bg-black/35"
            onClick={() => setMobileOpen(false)}
            aria-label="Close menu"
          />
          <aside className="absolute inset-y-0 left-0 w-72 p-5 bg-white">
            <div className="flex justify-between items-center mb-8">
              <div className="flex-1 min-w-0 mr-3"><WorkspacePicker memberships={memberships} selected={organization.id} /></div>
              <button onClick={() => setMobileOpen(false)} aria-label="Close">
                <X />
              </button>
            </div>
            {nav}
            <Link
              href={workspaceHref("/settings",organization.id)}
              className="mt-3 w-full flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium"
              style={{ color: COLORS.muted }}
            >
              <Settings className="h-[18px] w-[18px]" />
              Settings
            </Link>
          </aside>
        </div>
      ) : null}

      <div className="lg:pl-64 min-h-screen">
        <header
          className="sticky top-0 z-20 h-16 px-4 sm:px-7 flex items-center gap-3 backdrop-blur"
          style={{
            background: "rgba(247,242,232,.9)",
            borderBottom: `1px solid ${COLORS.line}`,
          }}
        >
          <button
            className="lg:hidden"
            onClick={() => setMobileOpen(true)}
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div
            className="hidden sm:flex items-center gap-2 rounded-full px-4 py-2 flex-1 max-w-md"
            style={{ background: "#fff", border: `1px solid ${COLORS.line}` }}
          >
            <Search className="h-4 w-4" style={{ color: COLORS.muted }} />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search contacts..."
              className="w-full bg-transparent outline-none text-sm"
            />
            <kbd
              className="text-[10px] rounded px-1.5 py-0.5"
              style={{ background: COLORS.bg, color: COLORS.muted }}
            >
              ⌘K
            </kbd>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <button
              className="h-9 w-9 rounded-full grid place-items-center"
              style={{ background: "#fff", border: `1px solid ${COLORS.line}` }}
              aria-label="Notifications"
            >
              <Bell className="h-4 w-4" />
            </button>
            <button
              onClick={() => setLeadOpen(true)}
              className="rounded-full px-4 py-2.5 text-sm font-semibold text-white flex items-center gap-2"
              style={{ background: COLORS.ink }}
            >
              <Plus className="h-4 w-4" />
              <span className="hidden sm:inline">Add lead</span>
            </button>
          </div>
        </header>
        <main className="p-4 sm:p-7 xl:p-9 max-w-[1600px] mx-auto">
          {error ? (
            <div
              role="alert"
              className="mb-5 rounded-xl px-4 py-3 text-sm bg-red-50 text-red-800"
            >
              {error}
            </div>
          ) : null}

          {view === "dashboard" ? (
            <>
              <div className="flex items-start justify-between gap-5">
                <div>
                  <p className="text-sm" style={{ color: COLORS.muted }}>
                    Command center
                  </p>
                  <h1 className="mt-1 text-2xl sm:text-3xl font-semibold">
                    Here’s what needs attention.
                  </h1>
                </div>
                <p
                  className="hidden md:block text-xs rounded-full px-3 py-1.5"
                  style={{ background: "#E7F2E9", color: "#2F6941" }}
                >
                  Live · Supabase connected
                </p>
              </div>
              <div className="mt-7 grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <Metric
                  label="Open pipeline"
                  value={money(pipelineValue, organization.currency)}
                  detail={`${openOpportunities.length} active opportunities`}
                  icon={BriefcaseBusiness}
                />
                <Metric
                  label="Collected"
                  value={money(collected, organization.currency)}
                  detail="Verified and recorded payments"
                  icon={CircleDollarSign}
                  tone={COLORS.gold}
                />
                <Metric
                  label="Outstanding"
                  value={money(outstanding, organization.currency)}
                  detail={`${data.invoices.filter((item) => Number(item.balance_due) > 0).length} invoices with balance`}
                  icon={FileText}
                  tone={COLORS.rose}
                />
                <Metric
                  label="Overdue tasks"
                  value={overdueTasks.length}
                  detail={`${data.tasks.filter((task) => task.status !== "done").length} total open tasks`}
                  icon={CheckCircle2}
                  tone={overdueTasks.length ? COLORS.rose : COLORS.sage}
                />
              </div>
              <div className="mt-8 grid min-w-0 xl:grid-cols-[1.4fr_.8fr] gap-5">
                <section
                  className="min-w-0 max-w-full rounded-2xl p-5 sm:p-6"
                  style={{
                    background: COLORS.card,
                    border: `1px solid ${COLORS.line}`,
                  }}
                >
                  <SectionHeader
                    eyebrow="Pipeline"
                    title="Leads needing movement"
                    action={
                      <button
                        onClick={() => setView("pipeline")}
                        className="text-xs font-semibold flex items-center"
                      >
                        View pipeline
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    }
                  />
                  {openOpportunities.length ? (
                    <div className="space-y-1">
                      {openOpportunities.slice(0, 7).map((opportunity) => {
                        const contact = contactById[opportunity.contact_id];
                        const stage = data.stages.find(
                          (item) => item.id === opportunity.stage_id,
                        );
                        return (
                          <div
                            key={opportunity.id}
                            className="flex items-center gap-3 py-3"
                            style={{ borderBottom: `1px solid ${COLORS.line}` }}
                          >
                            <Avatar contact={contact} />
                            <div className="min-w-0 flex-1">
                              <Link
                                href={contact ? `/contacts/${contact.id}` : "#"}
                                className="text-sm font-semibold truncate hover:underline"
                              >
                                {contact?.first_name} {contact?.last_name}
                              </Link>
                              <p
                                className="text-xs truncate"
                                style={{ color: COLORS.muted }}
                              >
                                {opportunity.service_interest ||
                                  "Service not set"}
                              </p>
                            </div>
                            <Status>{stage?.name || "New"}</Status>
                            <p className="w-20 text-right text-sm font-semibold">
                              {money(opportunity.value, organization.currency)}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <Empty
                      title="The pipeline is clear"
                      body="New inquiries and manually added leads will appear here."
                    />
                  )}
                </section>
                <section
                  className="min-w-0 max-w-full rounded-2xl p-5 sm:p-6"
                  style={{
                    background: COLORS.card,
                    border: `1px solid ${COLORS.line}`,
                  }}
                >
                  <SectionHeader eyebrow="Recent" title="Activity" />
                  {data.activity.length ? (
                    <div className="space-y-5">
                      {data.activity.slice(0, 8).map((item) => (
                        <div key={item.id} className="flex gap-3">
                          <span
                            className="mt-1.5 h-2 w-2 rounded-full shrink-0"
                            style={{ background: COLORS.sage }}
                          />
                          <div>
                            <p className="text-sm leading-5">{item.summary}</p>
                            <p
                              className="mt-1 text-xs"
                              style={{ color: COLORS.muted }}
                            >
                              {shortDate(item.created_at)}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <Empty
                      icon={Activity}
                      title="No activity yet"
                      body="Actions across the CRM are recorded here."
                    />
                  )}
                </section>
              </div>
            </>
          ) : null}

          {view === "pipeline" ? (
            <>
              <SectionHeader
                eyebrow="Sales"
                title="Client pipeline"
                action={
                  <button
                    onClick={() => setLeadOpen(true)}
                    className="rounded-full px-4 py-2 text-xs font-semibold text-white flex gap-2"
                    style={{ background: COLORS.ink }}
                  >
                    <Plus className="h-4 w-4" />
                    Add lead
                  </button>
                }
              />
              <div className="workspace-scroll overflow-x-auto pb-4">
                <div className="flex gap-4 min-w-max">
                  {data.stages.map((stage) => {
                    const cards = data.opportunities.filter(
                      (item) => item.stage_id === stage.id,
                    );
                    return (
                      <section
                        key={stage.id}
                        className="w-72 rounded-2xl p-3"
                        style={{ background: "#EEE8DD" }}
                      >
                        <div className="px-1 py-2 flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span
                              className="h-2 w-2 rounded-full"
                              style={{
                                background: stage.is_won
                                  ? COLORS.sage
                                  : stage.is_closed
                                    ? COLORS.rose
                                    : COLORS.gold,
                              }}
                            />
                            <h3 className="text-xs font-semibold uppercase tracking-wide">
                              {stage.name}
                            </h3>
                          </div>
                          <span
                            className="text-xs"
                            style={{ color: COLORS.muted }}
                          >
                            {cards.length}
                          </span>
                        </div>
                        <div className="space-y-2">
                          {cards.map((opportunity) => {
                            const contact = contactById[opportunity.contact_id];
                            return (
                              <article
                                key={opportunity.id}
                                className="rounded-xl bg-white p-4 shadow-sm"
                              >
                                <div className="flex items-center gap-2">
                                  <Avatar contact={contact} size="h-8 w-8" />
                                  <Link
                                    href={
                                      contact ? `/contacts/${contact.id}` : "#"
                                    }
                                    className="font-semibold text-sm truncate hover:underline"
                                  >
                                    {contact?.first_name} {contact?.last_name}
                                  </Link>
                                </div>
                                <p
                                  className="mt-3 text-xs"
                                  style={{ color: COLORS.muted }}
                                >
                                  {opportunity.service_interest ||
                                    "Service not set"}
                                </p>
                                <p className="mt-1 text-lg font-semibold">
                                  {money(
                                    opportunity.value,
                                    organization.currency,
                                  )}
                                </p>
                                <form action={moveOpportunity} className="mt-3">
                                  <input
                                    type="hidden"
                                    name="organizationId"
                                    value={organization.id}
                                  />
                                  <input
                                    type="hidden"
                                    name="opportunityId"
                                    value={opportunity.id}
                                  />
                                  <select
                                    name="stageId"
                                    defaultValue={stage.id}
                                    onChange={(event) =>
                                      event.currentTarget.form.requestSubmit()
                                    }
                                    className="w-full rounded-lg p-2 text-xs"
                                    style={{
                                      border: `1px solid ${COLORS.line}`,
                                    }}
                                  >
                                    {data.stages.map((option) => (
                                      <option key={option.id} value={option.id}>
                                        {option.name}
                                      </option>
                                    ))}
                                  </select>
                                </form>
                              </article>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })}
                </div>
              </div>
            </>
          ) : null}

          {view === "contacts" ? (
            <>
              <SectionHeader
                eyebrow="Relationships"
                title={`${data.contacts.length} contacts`}
                action={
                  <button
                    onClick={() => setLeadOpen(true)}
                    className="rounded-full px-4 py-2 text-xs font-semibold text-white flex gap-2"
                    style={{ background: COLORS.ink }}
                  >
                    <Plus className="h-4 w-4" />
                    Add contact
                  </button>
                }
              />
              <div
                className="rounded-2xl overflow-hidden"
                style={{
                  background: COLORS.card,
                  border: `1px solid ${COLORS.line}`,
                }}
              >
                {filteredContacts.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead>
                        <tr
                          className="text-[11px] uppercase tracking-wider"
                          style={{
                            color: COLORS.muted,
                            borderBottom: `1px solid ${COLORS.line}`,
                          }}
                        >
                          <th className="p-4 font-medium">Contact</th>
                          <th className="p-4 font-medium">Status</th>
                          <th className="p-4 font-medium">Next follow-up</th>
                          <th className="p-4 font-medium text-right">
                            Lifetime value
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredContacts.map((contact) => (
                          <tr
                            key={contact.id}
                            style={{ borderBottom: `1px solid ${COLORS.line}` }}
                          >
                            <td className="p-4">
                              <div className="flex items-center gap-3">
                                <Avatar contact={contact} />
                                <div>
                                  <Link
                                    href={`/contacts/${contact.id}`}
                                    className="text-sm font-semibold hover:underline"
                                  >
                                    {contact.first_name} {contact.last_name}
                                  </Link>
                                  <p
                                    className="text-xs"
                                    style={{ color: COLORS.muted }}
                                  >
                                    {contact.email}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="p-4">
                              <Status
                                tone={
                                  contact.kind === "client" ? "good" : "neutral"
                                }
                              >
                                {contact.kind}
                              </Status>
                            </td>
                            <td className="p-4 text-sm">
                              {shortDate(contact.next_follow_up_at)}
                            </td>
                            <td className="p-4 text-sm font-semibold text-right">
                              {money(
                                contact.lifetime_value,
                                organization.currency,
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty
                    icon={Users}
                    title="No contacts found"
                    body="Add your first lead or adjust the search."
                  />
                )}
              </div>
            </>
          ) : null}

          {view === "projects" ? (
            <>
              <SectionHeader eyebrow="Delivery" title="Projects" />
              {data.projects.length ? (
                <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {data.projects.map((project) => {
                    const contact = contactById[project.contact_id];
                    return (
                      <article
                        key={project.id}
                        className="rounded-2xl p-5"
                        style={{
                          background: COLORS.card,
                          border: `1px solid ${COLORS.line}`,
                        }}
                      >
                        <div className="flex items-center justify-between">
                          <Status
                            tone={
                              project.status === "completed"
                                ? "good"
                                : "neutral"
                            }
                          >
                            {project.status}
                          </Status>
                          <CalendarDays
                            className="h-4 w-4"
                            style={{ color: COLORS.muted }}
                          />
                        </div>
                        <h3 className="mt-4 font-semibold">{project.name}</h3>
                        <p
                          className="mt-1 text-sm"
                          style={{ color: COLORS.muted }}
                        >
                          {contact?.first_name} {contact?.last_name}
                        </p>
                        <p className="mt-5 text-xs">
                          {shortDate(project.start_at)}
                        </p>
                      </article>
                    );
                  })}
                </div>
              ) : (
                <div
                  className="rounded-2xl bg-white"
                  style={{ border: `1px solid ${COLORS.line}` }}
                >
                  <Empty
                    icon={CalendarDays}
                    title="No projects yet"
                    body="Accepted work becomes a project with its own schedule, tasks, files, and delivery timeline."
                  />
                </div>
              )}
            </>
          ) : null}

          {view === "invoices" ? (
            <>
              <SectionHeader eyebrow="Financials" title="Invoices" />
              {documentWorkflowEnabled&&["owner","admin"].includes(role)&&<a href={workspaceHref("/documents",organization.id)} className="inline-block rounded-xl bg-[#2f4635] text-white px-4 py-3 text-sm font-semibold mb-4">Quote & invoice workflow</a>}
              <div
                className="rounded-2xl overflow-hidden"
                style={{
                  background: COLORS.card,
                  border: `1px solid ${COLORS.line}`,
                }}
              >
                {data.invoices.length ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead>
                        <tr
                          className="text-[11px] uppercase tracking-wider"
                          style={{
                            color: COLORS.muted,
                            borderBottom: `1px solid ${COLORS.line}`,
                          }}
                        >
                          <th className="p-4">Invoice</th>
                          <th className="p-4">Client</th>
                          <th className="p-4">Status</th>
                          <th className="p-4">Due</th>
                          <th className="p-4 text-right">Balance</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.invoices.map((invoice) => {
                          const contact = contactById[invoice.contact_id];
                          return (
                            <tr
                              key={invoice.id}
                              style={{
                                borderBottom: `1px solid ${COLORS.line}`,
                              }}
                            >
                              <td className="p-4 font-semibold text-sm">
                                {invoice.number}
                              </td>
                              <td className="p-4 text-sm">
                                {contact?.first_name} {contact?.last_name}
                              </td>
                              <td className="p-4">
                                <Status
                                  tone={
                                    invoice.status === "paid"
                                      ? "good"
                                      : invoice.status === "past_due"
                                        ? "bad"
                                        : "warn"
                                  }
                                >
                                  {invoice.status}
                                </Status>
                              </td>
                              <td className="p-4 text-sm">
                                {shortDate(invoice.due_at)}
                              </td>
                              <td className="p-4 text-right font-semibold text-sm">
                                {money(
                                  invoice.balance_due,
                                  organization.currency,
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty
                    icon={FileText}
                    title="No invoices"
                    body="Invoices created from accepted work will appear here."
                  />
                )}
              </div>
            </>
          ) : null}

          {view === "tasks" ? (
            <>
              <SectionHeader eyebrow="Operations" title="Tasks" />
              <div className="grid xl:grid-cols-[1fr_340px] gap-5">
                <section
                  className="rounded-2xl overflow-hidden"
                  style={{
                    background: COLORS.card,
                    border: `1px solid ${COLORS.line}`,
                  }}
                >
                  {data.tasks.length ? (
                    data.tasks.map((task) => (
                      <div
                        key={task.id}
                        className="p-4 flex items-center gap-3"
                        style={{ borderBottom: `1px solid ${COLORS.line}` }}
                      >
                        <form action={updateTaskStatus}>
                          <input
                            type="hidden"
                            name="organizationId"
                            value={organization.id}
                          />
                          <input type="hidden" name="taskId" value={task.id} />
                          <input
                            type="hidden"
                            name="status"
                            value={task.status === "done" ? "todo" : "done"}
                          />
                          <button
                            aria-label={
                              task.status === "done"
                                ? "Reopen task"
                                : "Complete task"
                            }
                            className="h-6 w-6 rounded-full grid place-items-center"
                            style={{
                              border: `1px solid ${task.status === "done" ? COLORS.sage : COLORS.line}`,
                              background:
                                task.status === "done"
                                  ? COLORS.sage
                                  : "transparent",
                              color: "white",
                            }}
                          >
                            {task.status === "done" ? (
                              <CheckCircle2 className="h-4 w-4" />
                            ) : null}
                          </button>
                        </form>
                        <div className="flex-1 min-w-0">
                          <p
                            className={`text-sm font-medium ${task.status === "done" ? "line-through opacity-50" : ""}`}
                          >
                            {task.title}
                          </p>
                          <p
                            className="mt-1 text-xs"
                            style={{
                              color:
                                task.due_at &&
                                new Date(task.due_at) < new Date() &&
                                task.status !== "done"
                                  ? COLORS.rose
                                  : COLORS.muted,
                            }}
                          >
                            {shortDate(task.due_at)}
                          </p>
                        </div>
                        <Status>{task.status}</Status>
                      </div>
                    ))
                  ) : (
                    <Empty
                      icon={CheckCircle2}
                      title="No tasks"
                      body="Create a task or let a workflow generate it."
                    />
                  )}
                </section>
                <form
                  action={createTask}
                  className="rounded-2xl p-5 h-fit"
                  style={{
                    background: COLORS.card,
                    border: `1px solid ${COLORS.line}`,
                  }}
                >
                  <h3 className="font-semibold">Quick task</h3>
                  <input
                    type="hidden"
                    name="organizationId"
                    value={organization.id}
                  />
                  <label className="block mt-5 text-sm font-medium">
                    What needs doing?
                    <input name="title" required className="field" />
                  </label>
                  <label className="block mt-4 text-sm font-medium">
                    Due date
                    <input
                      name="dueAt"
                      type="datetime-local"
                      className="field"
                    />
                  </label>
                  <button
                    className="mt-5 w-full rounded-full px-4 py-3 text-sm font-semibold text-white"
                    style={{ background: COLORS.ink }}
                  >
                    Create task
                  </button>
                </form>
              </div>
            </>
          ) : null}
        </main>
      </div>
    </div>
  );
}
