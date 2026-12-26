import Link from "next/link";
import { notFound } from "next/navigation";

import { signedFileUrl } from "@/lib/session-prep";
import { REVIEW_ROLES } from "@/lib/workspaces";
import { requireUser } from "@/lib/supabase/auth";

import {
  addReviewComment,
  chooseBriefImage,
  regenerateReviewSection,
  reviewBrief,
  runReviewJobNow,
  saveReviewSection,
} from "../actions";

export const dynamic = "force-dynamic";

export default async function ReviewBriefPage({ params }) {
  const { id } = await params;
  const { supabase, user } = await requireUser();
  const { data: brief } = await supabase
    .from("photoshoot_briefs")
    .select("id, organization_id, project_id, contact_id, status, review_status, change_request, assignee_id")
    .eq("id", id)
    .maybeSingle();
  if (!brief) notFound();
  const { data: membership } = await supabase
    .from("organization_members")
    .select("role")
    .eq("organization_id", brief.organization_id)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();
  if (!membership || !REVIEW_ROLES.includes(membership.role)) notFound();
  const [{ data: sections }, { data: comments }, { data: inspo }, { data: messages }, { data: jobs }] = await Promise.all([
    supabase.from("photoshoot_brief_sections").select("id, section_key, content").eq("brief_id", brief.id),
    supabase.from("brief_review_comments").select("id, body, created_at").eq("brief_id", brief.id).order("created_at"),
    supabase.from("session_prep_inspo").select("id, file_id, caption").eq("project_id", brief.project_id),
    supabase.from("concierge_messages").select("id, role, body_text, created_at").eq("project_id", brief.project_id).order("created_at"),
    supabase.from("ai_jobs").select("id, job_type, status, eta_label, lane, run_now").eq("project_id", brief.project_id).in("status", ["pending", "retry", "running"]),
  ]);
  const images = [];
  for (const item of inspo || []) images.push({ ...item, url: await signedFileUrl(item.file_id, 180) });
  const mood = (sections || []).find((section) => section.section_key === "mood_board");
  const candidates = mood?.content?.conceptTextures || mood?.content?.candidates || [];

  return (
    <main className="min-h-screen p-4 sm:p-8" style={{ background: "#F5F0E7", color: "#213029" }}>
      <div className="mx-auto max-w-4xl">
        <Link href="/reviews" className="text-sm underline">Back to queue</Link>
        <h1 className="mt-4 text-3xl font-semibold">Brief review</h1>
        <p className="mt-2 text-sm capitalize opacity-60">{brief.review_status.replaceAll("_", " ")}</p>
        {brief.change_request ? <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm">{brief.change_request}</p> : null}

        <section className="mt-6 grid grid-cols-3 gap-2">
          {images.map((item) => (
            <img key={item.id} src={item.url} alt={item.caption || ""} className="h-28 w-full rounded-xl object-cover" />
          ))}
        </section>

        {candidates.length && mood ? (
          <section className="mt-6">
            <h2 className="font-semibold">Overnight image candidates</h2>
            <div className="mt-3 grid grid-cols-2 gap-3">
              {candidates.map((candidate) => {
                const image = candidate.url || candidate;
                return (
                  <form key={image} action={chooseBriefImage} className="rounded-xl bg-white p-3">
                    <input type="hidden" name="briefId" value={brief.id} />
                    <input type="hidden" name="organizationId" value={brief.organization_id} />
                    <input type="hidden" name="sectionId" value={mood.id} />
                    <input type="hidden" name="image" value={image} />
                    <p className="text-xs">{candidate.label || "Candidate"}</p>
                    <button className="mt-2 text-xs underline">Use this image</button>
                  </form>
                );
              })}
            </div>
          </section>
        ) : null}

        <section className="mt-6 space-y-4">
          {(sections || []).map((section) => (
            <form key={section.id} action={saveReviewSection} className="rounded-2xl bg-white p-4">
              <input type="hidden" name="briefId" value={brief.id} />
              <input type="hidden" name="sectionId" value={section.id} />
              <input type="hidden" name="organizationId" value={brief.organization_id} />
              <p className="text-xs font-semibold uppercase">{section.section_key.replaceAll("_", " ")}</p>
              <textarea name="content" rows={5} defaultValue={JSON.stringify(section.content, null, 2)} className="mt-2 w-full rounded-xl border p-2 font-mono text-xs" />
              <button className="mt-2 text-xs underline">Save section</button>
            </form>
          ))}
        </section>

        <div className="mt-4 flex flex-wrap gap-2">
          {(sections || []).map((section) => (
            <form key={`regen-${section.id}`} action={regenerateReviewSection}>
              <input type="hidden" name="briefId" value={brief.id} />
              <input type="hidden" name="organizationId" value={brief.organization_id} />
              <input type="hidden" name="projectId" value={brief.project_id} />
              <input type="hidden" name="contactId" value={brief.contact_id} />
              <input type="hidden" name="sectionKey" value={section.section_key} />
              <button className="rounded-full border px-3 py-1.5 text-xs">Regenerate {section.section_key.replaceAll("_", " ")}</button>
            </form>
          ))}
          {(jobs || []).filter((job) => job.lane === "batch" && !job.run_now).map((job) => (
            <form key={job.id} action={runReviewJobNow}>
              <input type="hidden" name="briefId" value={brief.id} />
              <input type="hidden" name="jobId" value={job.id} />
              <button className="rounded-full border px-3 py-1.5 text-xs">Run now (fast)</button>
            </form>
          ))}
        </div>

        <section className="mt-8 rounded-2xl bg-white p-4">
          <h2 className="font-semibold">Concierge chat</h2>
          <div className="mt-3 space-y-2 text-sm">
            {(messages || []).map((message) => (
              <p key={message.id}><strong>{message.role}:</strong> {message.body_text}</p>
            ))}
          </div>
        </section>

        <section className="mt-6 rounded-2xl bg-white p-4">
          <h2 className="font-semibold">Internal comments</h2>
          {(comments || []).map((comment) => (
            <p key={comment.id} className="mt-2 text-sm">{comment.body}</p>
          ))}
          <form action={addReviewComment} className="mt-3">
            <input type="hidden" name="briefId" value={brief.id} />
            <input type="hidden" name="organizationId" value={brief.organization_id} />
            <textarea name="body" rows={3} className="w-full rounded-xl border p-2 text-sm" />
            <button className="mt-2 text-xs underline">Add comment</button>
          </form>
        </section>

        <div className="mt-6 grid gap-3 sm:grid-cols-3">
          <form action={reviewBrief}>
            <input type="hidden" name="briefId" value={brief.id} />
            <input type="hidden" name="decision" value="changes_requested" />
            <input name="note" placeholder="What should change?" className="mb-2 w-full rounded-xl border px-3 py-2 text-sm" />
            <button className="w-full rounded-full border py-2 text-sm">Request changes</button>
          </form>
          <form action={reviewBrief}>
            <input type="hidden" name="briefId" value={brief.id} />
            <input type="hidden" name="decision" value="approve" />
            <button className="w-full rounded-full border py-2 text-sm">Approve</button>
          </form>
          <form action={reviewBrief}>
            <input type="hidden" name="briefId" value={brief.id} />
            <input type="hidden" name="decision" value="publish" />
            <button className="w-full rounded-full py-2 text-sm text-white" style={{ background: "#213029" }}>Publish to client</button>
          </form>
        </div>
      </div>
    </main>
  );
}
