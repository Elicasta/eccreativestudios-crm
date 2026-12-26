import Link from "next/link";
import { notFound } from "next/navigation";

import { REVIEW_ROLES, resolveWorkspace } from "@/lib/workspaces";
import { requireUser } from "@/lib/supabase/auth";

import { assignReviewer } from "./actions";

export const dynamic = "force-dynamic";

export default async function ReviewQueuePage({ searchParams }) {
  const query = await searchParams;
  const { supabase, user } = await requireUser();
  const { data: memberships } = await supabase
    .from("organization_members")
    .select("organization_id, role, user_id, organizations(id,name)")
    .eq("user_id", user.id)
    .eq("status", "active");
  const selected = resolveWorkspace(memberships || [], query?.workspace);
  if (selected.kind !== "single" || !REVIEW_ROLES.includes(selected.membership.role)) notFound();
  const orgId = selected.membership.organization_id;
  const status = query?.status || "";
  const assignee = query?.assignee || "";
  let briefsQuery = supabase
    .from("photoshoot_briefs")
    .select("id, project_id, contact_id, status, review_status, assignee_id, updated_at, projects(name, start_at), contacts(first_name, last_name)")
    .eq("organization_id", orgId)
    .order("updated_at", { ascending: false });
  if (status) briefsQuery = briefsQuery.eq("review_status", status);
  if (assignee === "me") briefsQuery = briefsQuery.eq("assignee_id", user.id);
  if (assignee === "unassigned") briefsQuery = briefsQuery.is("assignee_id", null);
  const { data: briefs } = await briefsQuery;
  const sorted = [...(briefs || [])].sort((a, b) => {
    const left = a.projects?.start_at ? new Date(a.projects.start_at).getTime() : Number.MAX_SAFE_INTEGER;
    const right = b.projects?.start_at ? new Date(b.projects.start_at).getTime() : Number.MAX_SAFE_INTEGER;
    return left - right;
  });
  const { data: reviewers } = await supabase
    .from("organization_members")
    .select("user_id, role, profiles(full_name)")
    .eq("organization_id", orgId)
    .eq("status", "active")
    .in("role", REVIEW_ROLES);

  return (
    <main className="min-h-screen p-4 sm:p-8" style={{ background: "#F5F0E7", color: "#213029" }}>
      <div className="mx-auto max-w-5xl">
        <p className="text-xs uppercase tracking-[0.22em] opacity-60">Session prep</p>
        <h1 className="mt-2 text-4xl font-semibold">Review queue</h1>
        <p className="mt-3 text-sm opacity-70">Overnight drafts land here for a reviewer to edit, approve, and publish.</p>
        {query?.error ? <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-800">{query.error}</p> : null}
        <form className="mt-6 flex flex-wrap gap-3">
          <select name="status" defaultValue={status} className="rounded-xl border px-3 py-2 text-sm">
            <option value="">All statuses</option>
            <option value="draft">Draft</option>
            <option value="in_review">In review</option>
            <option value="changes_requested">Changes requested</option>
            <option value="approved">Approved</option>
            <option value="published">Published</option>
          </select>
          <select name="assignee" defaultValue={assignee} className="rounded-xl border px-3 py-2 text-sm">
            <option value="">All assignees</option>
            <option value="me">Assigned to me</option>
            <option value="unassigned">Unassigned</option>
          </select>
          <button className="rounded-full border px-4 py-2 text-sm">Filter</button>
        </form>
        <div className="mt-6 space-y-3">
          {sorted.map((brief) => (
            <article key={brief.id} className="rounded-2xl bg-white p-5" style={{ border: "1px solid #DDD4C7" }}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Link href={`/reviews/${brief.id}`} className="font-semibold underline">
                    {brief.contacts?.first_name} {brief.contacts?.last_name} · {brief.projects?.name}
                  </Link>
                  <p className="mt-1 text-xs capitalize opacity-60">
                    {brief.review_status.replaceAll("_", " ")}
                    {brief.projects?.start_at ? ` · ${new Date(brief.projects.start_at).toLocaleDateString()}` : ""}
                  </p>
                </div>
                <form action={assignReviewer} className="flex gap-2">
                  <input type="hidden" name="briefId" value={brief.id} />
                  <select name="reviewerId" defaultValue={brief.assignee_id || ""} className="rounded-xl border px-2 py-1 text-xs">
                    <option value="">Unassigned</option>
                    {(reviewers || []).map((reviewer) => (
                      <option key={reviewer.user_id} value={reviewer.user_id}>
                        {reviewer.profiles?.full_name || reviewer.role}
                      </option>
                    ))}
                  </select>
                  <button className="text-xs underline">Assign</button>
                </form>
              </div>
            </article>
          ))}
          {!sorted.length ? <p className="text-sm opacity-60">No briefs match this filter.</p> : null}
        </div>
      </div>
    </main>
  );
}
