import {isDocumentStaging} from "@/lib/document-staging";
import {loadWorkspaceMemberships} from "@/lib/supabase/workspace-memberships";
import Link from "next/link";
import {
  ArrowLeft,
  Bot,
  Building2,
  CheckCircle2,
  FileQuestion,
  Mail,
  Package,
  ShieldCheck,
  Users,
} from "lucide-react";

import { getServerEnv } from "@/lib/env";
import { resolveWorkspace, workspaceHref } from "@/lib/workspaces";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/supabase/auth";

import {
  saveCatalogItem,
  createAutomation,
  createEmailTemplate,
  createQuestionnaire,
  createService,
  inviteTeamMember,
  toggleAutomation,
  updateBusiness,
  saveZelleSettings,
} from "./actions";

export const dynamic = "force-dynamic";
const C = {
  ink: "#213029",
  bg: "#F5F0E7",
  line: "#DDD4C7",
  muted: "#707873",
  sage: "#65806B",
};
function Panel({ title, icon: Icon, children }) {
  return (
    <section
      className="rounded-2xl bg-white p-5 sm:p-7"
      style={{ border: `1px solid ${C.line}` }}
    >
      <div className="flex items-center gap-2 mb-6">
        <Icon className="h-4 w-4" style={{ color: C.sage }} />
        <h2 className="font-semibold">{title}</h2>
      </div>
      {children}
    </section>
  );
}
function Connected({ value, label }) {
  return (
    <div
      className="flex items-center justify-between py-3"
      style={{ borderBottom: `1px solid ${C.line}` }}
    >
      <span className="text-sm">{label}</span>
      <span
        className="text-xs font-semibold flex items-center gap-1.5"
        style={{ color: value ? "#376244" : "#9A5A54" }}
      >
        {value ? <CheckCircle2 className="h-4 w-4" /> : null}
        {value ? "Configured" : "Missing"}
      </span>
    </div>
  );
}

export default async function SettingsPage({ searchParams }) {
  const query = await searchParams;
  const { supabase, user } = await requireUser();
  const memberships=await loadWorkspaceMemberships(supabase,user.id);
  const selected = resolveWorkspace(memberships || [],query?.workspace);
  if (selected.kind !== "single") notFound();
  const membership = selected.membership;
  const org = membership.organizations;
  const orgId = org.id;
  const [members, services, templates, forms, automations] = await Promise.all([
    supabase
      .from("organization_members")
      .select(
        "user_id,role,status,invited_email,invited_at,profiles(full_name)",
      )
      .eq("organization_id", orgId)
      .order("created_at"),
    supabase
      .from("services")
      .select("id,name,description,duration_minutes,base_price,is_active")
      .eq("organization_id", orgId)
      .order("name"),
    supabase
      .from("email_templates")
      .select("id,name,subject,category")
      .eq("organization_id", orgId)
      .order("name"),
    supabase
      .from("forms")
      .select("id,name,slug,type,status")
      .eq("organization_id", orgId)
      .order("name"),
    supabase
      .from("automations")
      .select("id,name,trigger_type,enabled,test_mode,updated_at")
      .eq("organization_id", orgId)
      .order("name"),
  ]);
  const {data:catalog,error:catalogError}=isDocumentStaging()?await supabase.from("packages").select("id,name,description,price,details,is_active").eq("organization_id",orgId).order("name"):{data:[]};
  const {data:paymentSettings}=isDocumentStaging()?await supabase.from("studio_payment_settings").select("zelle_recipient_name,zelle_recipient_handle,zelle_instructions,zelle_verified,zelle_enabled").eq("organization_id",orgId).maybeSingle():{data:null};
  const env = getServerEnv();
  return (
    <main
      className="min-h-screen p-4 sm:p-8"
      style={{ background: C.bg, color: C.ink }}
    >
      <style>{`.settings-field{display:block;width:100%;margin-top:.45rem;border:1px solid ${C.line};border-radius:.75rem;padding:.68rem .78rem;outline:none}.settings-field:focus{box-shadow:0 0 0 2px #9caf9e}`}</style>
      <div className="max-w-6xl mx-auto">
        <Link
          href={workspaceHref("/",orgId)}
          className="inline-flex items-center gap-2 text-sm"
          style={{ color: C.muted }}
        >
          <ArrowLeft className="h-4 w-4" />
          Back to CRM
        </Link>
        <header className="mt-7">
          <p
            className="text-xs uppercase tracking-[0.22em]"
            style={{ color: C.muted }}
          >
            Workspace administration
          </p>
          <h1 className="mt-2 text-4xl font-semibold">{org.name} settings</h1>
          <p className="mt-3" style={{ color: C.muted }}>
            Business identity, team access, client forms, and workflow
            automation.
          </p>
        </header>
        {query?.saved && <p role="status" className="rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800">Changes saved.</p>}
        {query?.error ? (
          <div
            role="alert"
            className="mt-6 rounded-xl bg-red-50 p-4 text-sm text-red-800"
          >
            {query.error}
          </div>
        ) : null}
        {isDocumentStaging()&&["owner","admin"].includes(membership.role)&&<div className="mt-8"><Panel title="Zelle recipient" icon={ShieldCheck}>
          <p className="text-sm mb-4">Each business stores its own verified Zelle recipient. Clients can report a payment, but only an owner or admin can apply it after checking the bank transaction.</p>
          <form action={saveZelleSettings} className="grid sm:grid-cols-2 gap-4">
            <input type="hidden" name="organizationId" value={orgId}/>
            <label className="text-xs font-medium">Recipient name<input className="settings-field" name="recipientName" required defaultValue={paymentSettings?.zelle_recipient_name||""}/></label>
            <label className="text-xs font-medium">Zelle email or phone<input className="settings-field" name="recipientHandle" required defaultValue={paymentSettings?.zelle_recipient_handle||""}/></label>
            <label className="text-xs font-medium sm:col-span-2">Payment instructions<textarea className="settings-field" name="instructions" rows={3} defaultValue={paymentSettings?.zelle_instructions||""}/></label>
            <label className="text-xs sm:col-span-2"><input type="checkbox" name="verified" defaultChecked={paymentSettings?.zelle_verified}/> I verified this recipient belongs to this business</label>
            <button className="sm:col-span-2 rounded-full py-2.5 text-sm font-semibold text-white" style={{background:C.ink}}>Save Zelle recipient</button>
          </form>
        </Panel></div>}
        {isDocumentStaging()&&<div className="mt-8"><Panel title="Packages & add-ons" icon={Package}>
  {catalogError&&<p role="alert">Could not load catalog.</p>}
  {(catalog||[]).map(item=><div key={item.id} className="border-b py-3"><form action={saveCatalogItem} className="grid sm:grid-cols-5 gap-2"><input type="hidden" name="organizationId" value={orgId}/><input type="hidden" name="id" value={item.id}/><label className="text-xs">Name<input className="settings-field" name="name" required defaultValue={item.name}/></label><label className="text-xs">Type<select className="settings-field" name="kind" defaultValue={item.details?.studioQuoteKind||"package"}><option value="package">Package</option><option value="addon">Add-on</option></select></label><label className="text-xs">Price<input type="number" min="0" step=".01" className="settings-field" name="price" required defaultValue={item.price}/></label><label className="text-xs">Description<input className="settings-field" name="description" defaultValue={item.description||""}/></label><div className="text-xs"><label><input type="checkbox" name="active" defaultChecked={item.is_active}/> Active</label><button disabled={!["owner","admin"].includes(membership.role)} className="block border rounded-full px-3 py-2 mt-2">Save</button></div></form></div>)}
  {["owner","admin"].includes(membership.role)&&<form action={saveCatalogItem} className="grid sm:grid-cols-5 gap-2 mt-4"><input type="hidden" name="organizationId" value={orgId}/><label className="text-xs">Name<input className="settings-field" name="name" required/></label><label className="text-xs">Type<select className="settings-field" name="kind"><option value="package">Package</option><option value="addon">Add-on</option></select></label><label className="text-xs">Price<input type="number" min="0" step=".01" className="settings-field" name="price" required/></label><label className="text-xs">Description<input className="settings-field" name="description"/></label><div className="text-xs"><input type="hidden" name="active" value="on"/><button className="border rounded-full px-3 py-2 mt-5">Add item</button></div></form>}
  <p className="text-xs mt-3">Catalog edits apply to new quotes only. Existing quote prices stay frozen.</p>
 </Panel></div>}
 <div className="mt-8 grid lg:grid-cols-2 gap-5">
          <Panel title="Business profile" icon={Building2}>
            <form action={updateBusiness} className="grid sm:grid-cols-2 gap-4">
              <input type="hidden" name="organizationId" value={orgId} />
              <label className="text-xs font-medium sm:col-span-2">
                Business name
                <input
                  name="name"
                  required
                  defaultValue={org.name}
                  className="settings-field"
                />
              </label>
              <label className="text-xs font-medium">
                Timezone
                <input
                  name="timezone"
                  defaultValue={org.timezone}
                  className="settings-field"
                />
              </label>
              <label className="text-xs font-medium">
                Currency
                <input
                  name="currency"
                  maxLength={3}
                  defaultValue={org.currency}
                  className="settings-field"
                />
              </label>
              <label className="text-xs font-medium">
                Sender name
                <input
                  name="senderName"
                  defaultValue={org.sender_name || ""}
                  className="settings-field"
                />
              </label>
              <label className="text-xs font-medium">
                Sender email
                <input
                  name="senderEmail"
                  type="email"
                  defaultValue={org.sender_email || ""}
                  className="settings-field"
                />
              </label>
              <button
                className="sm:col-span-2 rounded-full py-2.5 text-sm font-semibold text-white"
                style={{ background: C.ink }}
              >
                Save business profile
              </button>
            </form>
          </Panel>
          <Panel title="Integration health" icon={ShieldCheck}>
            <Connected
              label="Supabase"
              value={Boolean(
                env.NEXT_PUBLIC_SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY,
              )}
            />
            <Connected
              label="Stripe"
              value={Boolean(
                env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET,
              )}
            />
            <Connected
              label="Resend"
              value={Boolean(
                env.RESEND_API_KEY &&
                env.RESEND_WEBHOOK_SECRET &&
                env.RESEND_FROM_EMAIL,
              )}
            />
            <Connected
              label="Separate portal host"
              value={Boolean(env.NEXT_PUBLIC_PORTAL_URL)}
            />
            <Connected
              label="Automation scheduler"
              value={Boolean(env.CRON_SECRET)}
            />
            <a
              href={`/api/export/contacts?organizationId=${orgId}`}
              className="mt-5 inline-flex text-sm font-semibold underline underline-offset-4"
            >
              Export contacts CSV
            </a>
          </Panel>
          <Panel title="Team access" icon={Users}>
            <div className="space-y-3">
              {(members.data || []).map((member) => (
                <div
                  key={member.user_id}
                  className="flex items-center justify-between gap-3"
                >
                  <div>
                    <p className="text-sm font-semibold">
                      {member.profiles?.full_name ||
                        member.invited_email ||
                        "Team member"}
                    </p>
                    <p
                      className="text-xs capitalize"
                      style={{ color: C.muted }}
                    >
                      {member.role} · {member.status}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            {["owner", "admin"].includes(membership.role) ? (
              <form
                action={inviteTeamMember}
                className="mt-6 grid sm:grid-cols-[1fr_120px] gap-3"
              >
                <input type="hidden" name="organizationId" value={orgId} />
                <input
                  name="email"
                  type="email"
                  required
                  placeholder="teammate@example.com"
                  className="settings-field !mt-0"
                />
                <select name="role" className="settings-field !mt-0">
                  <option value="staff">Staff</option>
                  <option value="manager">Manager</option>
                  <option value="admin">Admin</option>
                </select>
                <button className="sm:col-span-2 rounded-full py-2.5 text-sm font-semibold border">
                  Invite team member
                </button>
              </form>
            ) : null}
          </Panel>
          <Panel title="Services" icon={Package}>
            <div className="space-y-2">
              {(services.data || []).map((service) => (
                <div
                  key={service.id}
                  className="flex justify-between py-2 text-sm"
                >
                  <span>{service.name}</span>
                  <span style={{ color: C.muted }}>
                    {service.duration_minutes} min · $
                    {Number(service.base_price || 0).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
            <form
              action={createService}
              className="mt-5 grid sm:grid-cols-2 gap-3"
            >
              <input type="hidden" name="organizationId" value={orgId} />
              <label className="text-xs">
                Name
                <input name="name" required className="settings-field" />
              </label>
              <label className="text-xs">
                Base price
                <input
                  name="price"
                  type="number"
                  min="0"
                  step="0.01"
                  className="settings-field"
                />
              </label>
              <label className="text-xs">
                Duration (minutes)
                <input
                  name="duration"
                  type="number"
                  min="1"
                  defaultValue="60"
                  className="settings-field"
                />
              </label>
              <label className="text-xs">
                Description
                <input name="description" className="settings-field" />
              </label>
              <button className="sm:col-span-2 rounded-full py-2.5 text-sm font-semibold border">
                Add service
              </button>
            </form>
          </Panel>
          <Panel title="Email templates" icon={Mail}>
            <div className="space-y-2">
              {(templates.data || []).map((template) => (
                <div key={template.id} className="py-2">
                  <p className="text-sm font-semibold">{template.name}</p>
                  <p className="text-xs" style={{ color: C.muted }}>
                    {template.subject}
                  </p>
                </div>
              ))}
            </div>
            <form action={createEmailTemplate} className="mt-5 grid gap-3">
              <input type="hidden" name="organizationId" value={orgId} />
              <label className="text-xs">
                Template name
                <input name="name" required className="settings-field" />
              </label>
              <label className="text-xs">
                Subject
                <input
                  name="subject"
                  required
                  placeholder="Hi {{client.first_name}}"
                  className="settings-field"
                />
              </label>
              <label className="text-xs">
                Message
                <textarea
                  name="body"
                  required
                  rows={4}
                  className="settings-field"
                />
              </label>
              <button className="rounded-full py-2.5 text-sm font-semibold border">
                Create template
              </button>
            </form>
          </Panel>
          <Panel title="Client questionnaires" icon={FileQuestion}>
            <div className="space-y-2">
              {(forms.data || []).map((form) => (
                <div
                  key={form.id}
                  className="flex justify-between py-2 text-sm"
                >
                  <span>{form.name}</span>
                  <span className="capitalize" style={{ color: C.muted }}>
                    {form.status}
                  </span>
                </div>
              ))}
            </div>
            <form action={createQuestionnaire} className="mt-5 grid gap-3">
              <input type="hidden" name="organizationId" value={orgId} />
              <label className="text-xs">
                Form name
                <input name="name" required className="settings-field" />
              </label>
              <label className="text-xs">
                Slug
                <input
                  name="slug"
                  required
                  placeholder="session-planning"
                  className="settings-field"
                />
              </label>
              {[1, 2, 3].map((number) => (
                <label key={number} className="text-xs">
                  Question {number}
                  <input
                    name={`question${number}`}
                    required={number === 1}
                    className="settings-field"
                  />
                </label>
              ))}
              <button className="rounded-full py-2.5 text-sm font-semibold border">
                Publish questionnaire
              </button>
            </form>
          </Panel>
          <section className="lg:col-span-2">
            <Panel title="Automations" icon={Bot}>
              <div className="grid md:grid-cols-2 gap-3">
                {(automations.data || []).map((automation) => (
                  <div
                    key={automation.id}
                    className="rounded-xl p-4"
                    style={{ background: C.bg }}
                  >
                    <div className="flex justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold">
                          {automation.name}
                        </p>
                        <p className="mt-1 text-xs" style={{ color: C.muted }}>
                          {automation.trigger_type}
                        </p>
                      </div>
                      <span
                        className="text-xs font-semibold"
                        style={{
                          color: automation.enabled ? "#376244" : C.muted,
                        }}
                      >
                        {automation.enabled ? "Live" : "Off"}
                      </span>
                    </div>
                    <form action={toggleAutomation} className="mt-3">
                      <input
                        type="hidden"
                        name="organizationId"
                        value={orgId}
                      />
                      <input
                        type="hidden"
                        name="automationId"
                        value={automation.id}
                      />
                      <input
                        type="hidden"
                        name="enable"
                        value={String(!automation.enabled)}
                      />
                      <button className="text-xs underline">
                        {automation.enabled
                          ? "Disable"
                          : "Enable production sends"}
                      </button>
                    </form>
                  </div>
                ))}
              </div>
              <form
                action={createAutomation}
                className="mt-6 grid md:grid-cols-3 gap-3"
              >
                <input type="hidden" name="organizationId" value={orgId} />
                <label className="text-xs">
                  Name
                  <input name="name" required className="settings-field" />
                </label>
                <label className="text-xs">
                  Trigger
                  <select name="trigger" className="settings-field">
                    <option value="inquiry.received">Inquiry received</option>
                    <option value="proposal.accepted">Proposal accepted</option>
                    <option value="contract.signed">Contract signed</option>
                    <option value="payment.received">Payment received</option>
                  </select>
                </label>
                <label className="text-xs">
                  Delay (minutes)
                  <input
                    name="delay"
                    type="number"
                    min="0"
                    defaultValue="0"
                    className="settings-field"
                  />
                </label>
                <label className="text-xs">
                  Email template
                  <select name="templateId" className="settings-field">
                    <option value="">No email</option>
                    {(templates.data || []).map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs md:col-span-2">
                  Optional task title
                  <input name="taskTitle" className="settings-field" />
                </label>
                <button
                  className="md:col-span-3 rounded-full py-2.5 text-sm font-semibold text-white"
                  style={{ background: C.ink }}
                >
                  Create automation in safe test mode
                </button>
              </form>
            </Panel>
          </section>
        </div>
      </div>
    </main>
  );
}
