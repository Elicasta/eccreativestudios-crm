import Link from "next/link";
import {isDocumentStaging} from "@/lib/document-staging";
import { redirect } from "next/navigation";

import ProductionWorkspace from "@/features/platform/ProductionWorkspace";
import { hasSupabaseEnv } from "@/lib/env";
import { requireUser } from "@/lib/supabase/auth";

import WorkspacePicker from "@/features/platform/WorkspacePicker";
import { allowedWorkspaces, resolveWorkspace, workspaceHref } from "@/lib/workspaces";
import { createOrganization } from "./actions";

export const dynamic = "force-dynamic";

function SetupRequired() {
  return (
    <main
      className="min-h-screen grid place-items-center px-6"
      style={{ background: "#F7F2E8", color: "#1F2A24" }}
    >
      <section className="max-w-2xl rounded-3xl bg-white p-8 sm:p-12 shadow-sm">
        <p className="text-xs uppercase tracking-[0.24em] opacity-60">
          Production foundation
        </p>
        <h1 className="mt-3 text-4xl font-semibold">
          Connect the secure backend to begin.
        </h1>
        <p className="mt-5 leading-7 opacity-70">
          The production workspace intentionally stays closed until Supabase is
          configured. This prevents the archived local demo data from being
          mistaken for real client records.
        </p>
        <div
          className="mt-7 rounded-2xl p-5 text-sm leading-7"
          style={{ background: "#F7F2E8" }}
        >
          Add <code>NEXT_PUBLIC_SUPABASE_URL</code>,{" "}
          <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>, and{" "}
          <code>SUPABASE_SERVICE_ROLE_KEY</code>, then apply the migrations in{" "}
          <code>supabase/migrations</code>.
        </div>
        {process.env.NODE_ENV !== "production" ? (
          <Link
            href="/demo"
            className="inline-flex mt-7 rounded-full px-5 py-3 text-sm font-semibold text-white"
            style={{ background: "#1F2A24" }}
          >
            Explore the local prototype
          </Link>
        ) : null}
      </section>
    </main>
  );
}

export default async function Page({ searchParams }) {
  if (!hasSupabaseEnv()) return <SetupRequired />;
  const params = await searchParams;
  const { supabase, user } = await requireUser();
  const { data: memberships, error: membershipError } = await supabase
    .from("organization_members")
    .select(
      "organization_id, role, organizations(id, name, slug, currency, timezone)",
    )
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("created_at");
  if (membershipError) throw new Error("Unable to load workspaces.");
  const workspaces = allowedWorkspaces(memberships || []);
  const selection = resolveWorkspace(workspaces, params?.workspace);
  if (selection.kind === "denied") redirect("/?error=Workspace+access+denied");
  if (selection.kind === "all") return <main className="min-h-screen bg-[#F7F2E8] p-6 text-[#1F2A24]"><div className="mx-auto max-w-4xl"><p className="text-xs tracking-widest">FROST</p><h1 className="my-4 text-3xl font-semibold">All Businesses</h1><div className="max-w-sm"><WorkspacePicker memberships={workspaces} selected="all" /></div><div className="mt-6 grid gap-4 sm:grid-cols-2">{workspaces.map(m => <Link key={m.organization_id} href={workspaceHref("/",m.organization_id)} className="rounded-2xl border bg-white p-6"><h2 className="text-xl font-semibold">{m.organizations.name}</h2><p className="mt-2 text-sm">Open workspace →</p></Link>)}</div></div></main>;
  const membership = selection.membership;
  if (membership?.role === "brief_reviewer") redirect("/reviews");
  if (!membership?.organizations) {
    const { data: portalMembership } = await supabase
      .from("client_portal_memberships")
      .select("contact_id")
      .eq("user_id", user.id)
      .eq("status", "active")
      .limit(1)
      .maybeSingle();
    if (portalMembership) redirect("/portal");
    return (
      <main
        className="min-h-screen grid place-items-center px-6"
        style={{ background: "#F7F2E8", color: "#1F2A24" }}
      >
        <form
          action={createOrganization}
          className="w-full max-w-lg rounded-3xl bg-white p-8 sm:p-10 shadow-sm"
        >
          <p className="text-xs uppercase tracking-[0.24em] opacity-60">
            Workspace setup
          </p>
          <h1 className="mt-2 text-3xl font-semibold">
            Create your organization
          </h1>
          {params?.error ? (
            <p
              role="alert"
              className="mt-5 rounded-xl bg-red-50 p-3 text-sm text-red-800"
            >
              {params.error}
            </p>
          ) : null}
          <label className="block mt-7 text-sm font-medium">
            Business name
            <input
              name="name"
              required
              className="mt-2 w-full rounded-xl px-4 py-3"
              style={{ border: "1px solid #D8D0C2" }}
            />
          </label>
          <label className="block mt-5 text-sm font-medium">
            Workspace URL
            <input
              name="slug"
              required
              pattern="[a-z0-9-]+"
              placeholder="ec-creative-studios"
              className="mt-2 w-full rounded-xl px-4 py-3"
              style={{ border: "1px solid #D8D0C2" }}
            />
          </label>
          <button
            className="mt-7 w-full rounded-full px-5 py-3.5 text-sm font-semibold text-white"
            style={{ background: "#1F2A24" }}
          >
            Create secure workspace
          </button>
        </form>
      </main>
    );
  }

  const organization = membership.organizations;
  const orgId = organization.id;
  const [
    contacts,
    opportunities,
    stages,
    projects,
    invoices,
    tasks,
    activity,
    sources,
  ] = await Promise.all([
    supabase
      .from("contacts")
      .select(
        "id, first_name, last_name, email, phone, kind, lifetime_value, next_follow_up_at, created_at",
      )
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("opportunities")
      .select(
        "id, contact_id, stage_id, title, service_interest, value, probability, expected_close_date, updated_at",
      )
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(300),
    supabase
      .from("pipeline_stages")
      .select("id, name, slug, position, probability, is_closed, is_won, color")
      .eq("organization_id", orgId)
      .order("position"),
    supabase
      .from("projects")
      .select("id, contact_id, name, status, start_at, end_at")
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .order("start_at")
      .limit(100),
    supabase
      .from("invoices")
      .select(
        "id, contact_id, number, status, total, amount_paid, balance_due, due_at, created_at",
      )
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .order("created_at", { ascending: false })
      .limit(200),
    supabase
      .from("tasks")
      .select(
        "id, contact_id, project_id, title, status, priority, due_at, created_at",
      )
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .order("due_at", { ascending: true, nullsFirst: false })
      .limit(200),
    supabase
      .from("activity_logs")
      .select("id, contact_id, action, summary, created_at")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: false })
      .limit(30),
    supabase
      .from("lead_sources")
      .select("id, name, slug")
      .eq("organization_id", orgId)
      .eq("is_active", true)
      .order("name"),
  ]);

  return (
    <ProductionWorkspace
      key={orgId}
      documentWorkflowEnabled={isDocumentStaging()}
      memberships={workspaces}
      organization={organization}
      role={membership.role}
      user={{ id: user.id, email: user.email }}
      data={{
        contacts: contacts.data || [],
        opportunities: opportunities.data || [],
        stages: stages.data || [],
        projects: projects.data || [],
        invoices: invoices.data || [],
        tasks: tasks.data || [],
        activity: activity.data || [],
        sources: sources.data || [],
      }}
      error={params?.error || null}
    />
  );
}
