import { notFound } from "next/navigation";

import BriefDocument from "@/features/session-prep/BriefDocument";
import { DEMO_BRIEF, DEMO_IMAGES, DEMO_PREP } from "@/features/session-prep/demo-data";
import SessionPrepApp from "@/features/session-prep/SessionPrepApp";
import StaffSessionPrep from "@/features/session-prep/StaffSessionPrep";
import { publishEmailContent, unlockEmailContent } from "@/domain/session-prep-email";

export const dynamic = "force-dynamic";

const shell = { background: "#F5F0E7", color: "#213029" };

function StaffCard({ title, children }) {
  return (
    <main className="min-h-screen p-6" style={shell}>
      <div className="mx-auto max-w-4xl">
        <p className="text-xs uppercase tracking-[0.22em] opacity-60">EC Creative Studios</p>
        <h1 className="mt-2 text-3xl font-semibold">{title}</h1>
        <div className="mt-6">{children}</div>
      </div>
    </main>
  );
}

export default async function SessionPrepPreview({ searchParams }) {
  if (process.env.NODE_ENV === "production" && process.env.ENABLE_DEMO !== "true") notFound();
  const query = await searchParams;
  const view = query?.view || "prep";
  const unlockEmail = unlockEmailContent({
    firstName: "Maya",
    portalUrl: "https://portal.example.com/portal/session-prep",
    organizationName: "EC Creative Studios",
  });
  const publishEmail = publishEmailContent({
    firstName: "Maya",
    portalUrl: "https://portal.example.com/portal/briefs/demo",
    organizationName: "EC Creative Studios",
  });

  if (view === "email") return <main dangerouslySetInnerHTML={{ __html: unlockEmail.html }} />;
  if (view === "publish-email") return <main dangerouslySetInnerHTML={{ __html: publishEmail.html }} />;
  if (view === "brief" || view === "pdf") {
    return (
      <main>
        <div className="brief-no-print mx-auto flex max-w-5xl justify-end p-4">
          <span className="rounded-full bg-[#213029] px-4 py-2 text-sm text-white">Download PDF</span>
        </div>
        <BriefDocument brief={DEMO_BRIEF} images={DEMO_IMAGES} printMode={view === "pdf"} />
      </main>
    );
  }
  if (view === "unlock") {
    return (
      <StaffCard title="Maya Ellis · Berry Sweet Mama">
        <section className="rounded-2xl bg-white p-5" style={{ border: "1px solid #DDD4C7" }}>
          <p className="text-sm">Deposit invoice paid · Session date January 18, 2027</p>
          <p className="mt-2 text-sm">Session prep unlocked automatically. The client will receive “Let’s plan your session.”</p>
        </section>
        <div className="mt-5">
          <StaffSessionPrep
            contactId="22222222-2222-4222-8222-222222222222"
            organizationId="11111111-1111-4111-8111-111111111111"
            project={DEMO_PREP.project}
            state={{ ...DEMO_PREP.state, status: "unlocked" }}
            heartbeat={{ last_seen_at: new Date().toISOString(), status: "online" }}
            queueDepth={0}
          />
        </div>
      </StaffCard>
    );
  }
  if (view === "staff" || view === "review") {
    return (
      <StaffCard title="Brief review">
        <StaffSessionPrep
          contactId="22222222-2222-4222-8222-222222222222"
          organizationId="11111111-1111-4111-8111-111111111111"
          project={DEMO_PREP.project}
          state={{ ...DEMO_PREP.state, status: "in_review" }}
          brief={{ id: "brief", status: "in_review" }}
          sections={Object.entries(DEMO_BRIEF).map(([section_key, content], index) => ({
            id: String(index),
            section_key,
            content,
          }))}
          inspo={DEMO_IMAGES.map((url, index) => ({ id: String(index), url }))}
          heartbeat={{ last_seen_at: new Date().toISOString(), status: "online" }}
          queueDepth={1}
          jobs={[{ id: "1", job_type: "generate_brief", status: "pending", lane: "batch", eta_label: "queued for tonight" }]}
        />
        <section className="mt-5 rounded-2xl bg-white p-5" style={{ border: "1px solid #DDD4C7" }}>
          <h2 className="font-semibold">Overnight image candidates</h2>
          <div className="mt-3 grid grid-cols-3 gap-3">
            {DEMO_IMAGES.map((url) => (
              <div key={url}>
                <img src={url} alt="" className="h-28 w-full rounded-xl object-cover" />
                <p className="mt-2 text-xs underline">Use this image</p>
              </div>
            ))}
          </div>
          <div className="mt-4 flex gap-2">
            <span className="rounded-full border px-3 py-1.5 text-xs">Request changes</span>
            <span className="rounded-full border px-3 py-1.5 text-xs">Approve</span>
            <span className="rounded-full bg-[#213029] px-3 py-1.5 text-xs text-white">Publish to client</span>
          </div>
        </section>
      </StaffCard>
    );
  }
  if (view === "queue") {
    return (
      <StaffCard title="Review queue">
        <p className="text-sm opacity-70">Filter by assignee, soonest session date, and status.</p>
        <article className="mt-4 rounded-2xl bg-white p-5" style={{ border: "1px solid #DDD4C7" }}>
          <p className="font-semibold">Maya Ellis · Berry Sweet Mama</p>
          <p className="mt-1 text-xs opacity-60">In review · January 18, 2027 · Assigned to Emily</p>
        </article>
      </StaffCard>
    );
  }
  if (view === "morning") {
    return (
      <StaffCard title="Notifications">
        <article className="rounded-2xl bg-white p-5" style={{ border: "1px solid #DDD4C7" }}>
          <p className="font-semibold">Overnight AI summary</p>
          <p className="mt-2 text-sm">1 brief ready for review, 0 failures, 0 still queued.</p>
        </article>
      </StaffCard>
    );
  }
  if (view === "invite") {
    return (
      <StaffCard title="Invite a Brief Reviewer">
        <form className="rounded-2xl bg-white p-5 grid gap-3" style={{ border: "1px solid #DDD4C7" }}>
          <input defaultValue="emily@example.com" className="rounded-xl border px-3 py-2" />
          <select defaultValue="brief_reviewer" className="rounded-xl border px-3 py-2">
            <option value="brief_reviewer">Brief Reviewer</option>
            <option value="staff">Staff</option>
          </select>
          <button className="rounded-full border py-2 text-sm">Invite team member</button>
        </form>
      </StaffCard>
    );
  }
  if (view === "activity") {
    return (
      <StaffCard title="Activity log">
        <ul className="space-y-3 text-sm">
          <li>Emily edited the concept section</li>
          <li>Emily chose an overnight image candidate</li>
          <li>Emily approved the brief</li>
          <li>Eli published the photoshoot brief to the client portal</li>
        </ul>
      </StaffCard>
    );
  }

  if (view === "chat" || view === "chat-reply") {
    const typing = view === "chat";
    return (
      <main className="min-h-screen p-4" style={shell}>
        <section className="mx-auto max-w-md rounded-3xl bg-white p-5" style={{ border: "1px solid #DED5C8" }}>
          <p className="text-xs uppercase tracking-[0.22em] opacity-60">EC Concierge</p>
          <h1 className="mt-2 text-2xl font-semibold">Session questions</h1>
          <div className="mt-5 space-y-3">
            <div className="ml-auto max-w-[85%] rounded-2xl bg-[#213029] px-4 py-3 text-sm text-white">
              What should we wear for a garden picnic?
            </div>
            <div className="max-w-[85%] rounded-2xl bg-[#F5F0E7] px-4 py-3 text-sm">
              {typing ? "Typing…" : "Soft linen and cream layers will feel natural. Emma or Eli can help if you want to change the booking."}
            </div>
          </div>
        </section>
      </main>
    );
  }
  if (view === "candidates") {
    return (
      <StaffCard title="Choose overnight images">
        <div className="grid grid-cols-3 gap-3">
          {DEMO_IMAGES.map((url) => (
            <div key={url} className="rounded-2xl bg-white p-3" style={{ border: "1px solid #DDD4C7" }}>
              <img src={url} alt="" className="h-36 w-full rounded-xl object-cover" />
              <p className="mt-2 text-xs underline">Use this image</p>
            </div>
          ))}
        </div>
        <div className="mt-5 flex gap-2">
          <span className="rounded-full border px-3 py-1.5 text-xs">Request changes</span>
          <span className="rounded-full border px-3 py-1.5 text-xs">Approve</span>
          <span className="rounded-full bg-[#213029] px-3 py-1.5 text-xs text-white">Publish to client</span>
        </div>
      </StaffCard>
    );
  }

  const previewView = view === "curating" ? "curating" : "prep";
  const chatMessages =
    view === "chat"
      ? [
          { id: "1", role: "client", body_text: "What should we wear for a garden picnic?", status: "complete" },
          { id: "2", role: "assistant", body_text: "", partial_text: "", status: "streaming" },
        ]
      : view === "chat-reply"
        ? [
            { id: "1", role: "client", body_text: "What should we wear for a garden picnic?", status: "complete" },
            { id: "2", role: "assistant", body_text: "Soft linen and cream layers will feel natural. Emma or Eli can help if you want to change the booking.", status: "complete" },
          ]
        : [];

  return (
    <main className="min-h-screen p-4 sm:p-8" style={shell}>
      <div className="mx-auto max-w-3xl">
        <SessionPrepApp
          preview
          previewView={previewView}
          project={DEMO_PREP.project}
          state={view === "curating" ? { ...DEMO_PREP.state, status: "in_review" } : DEMO_PREP.state}
          brief={view === "curating" ? { status: "in_review" } : null}
          inspo={view === "home" ? [] : DEMO_IMAGES.map((url, index) => ({ id: String(index), url, preview: url }))}
          messages={chatMessages}
        />
      </div>
    </main>
  );
}
