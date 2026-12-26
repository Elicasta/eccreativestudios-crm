import {
  publishBrief,
  regenerateBriefSection,
  runAiJobNow,
  saveBriefSection,
  setSessionPrepOverride,
} from "@/app/contacts/[id]/session-prep-actions";
import { localAiStatus } from "@/domain/session-prep";

const C = { ink: "#213029", line: "#DDD4C7", muted: "#707873" };

export default function StaffSessionPrep({
  contactId,
  organizationId,
  project,
  state,
  brief,
  sections = [],
  inspo = [],
  heartbeat,
  queueDepth = 0,
  jobs = [],
}) {
  if (!project) return null;
  const ai = localAiStatus(heartbeat);
  return (
    <section className="rounded-2xl bg-white p-5 sm:p-6" style={{ border: `1px solid ${C.line}` }}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">Session prep</h2>
          <p className="mt-1 text-xs capitalize" style={{ color: C.muted }}>
            {state?.status || "locked"}
            {state?.unlock_override ? ` · override ${state.unlock_override}` : ""}
          </p>
        </div>
        <p className="text-xs font-semibold" style={{ color: ai === "offline" ? "#9A5A54" : "#376244" }}>
          Local AI: {ai} · queue {queueDepth}
        </p>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <form action={setSessionPrepOverride}>
          <input type="hidden" name="contactId" value={contactId} />
          <input type="hidden" name="projectId" value={project.id} />
          <input type="hidden" name="override" value="unlocked" />
          <button className="rounded-full border px-3 py-1.5 text-xs">Unlock</button>
        </form>
        <form action={setSessionPrepOverride}>
          <input type="hidden" name="contactId" value={contactId} />
          <input type="hidden" name="projectId" value={project.id} />
          <input type="hidden" name="override" value="locked" />
          <button className="rounded-full border px-3 py-1.5 text-xs">Lock</button>
        </form>
        <form action={setSessionPrepOverride}>
          <input type="hidden" name="contactId" value={contactId} />
          <input type="hidden" name="projectId" value={project.id} />
          <input type="hidden" name="override" value="" />
          <button className="rounded-full border px-3 py-1.5 text-xs">Use automatic rule</button>
        </form>
      </div>
      {jobs.length ? (
        <div className="mt-4 space-y-2">
          {jobs.map((job) => (
            <div key={job.id} className="flex items-center justify-between gap-2 text-xs">
              <span>{job.job_type.replaceAll("_", " ")} · {job.eta_label || job.status}</span>
              {job.lane === "batch" && !job.run_now && job.status !== "running" ? (
                <form action={runAiJobNow}>
                  <input type="hidden" name="contactId" value={contactId} />
                  <input type="hidden" name="jobId" value={job.id} />
                  <button className="underline">Run now (fast)</button>
                </form>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {inspo.length ? (
        <div className="mt-4 grid grid-cols-4 gap-2">
          {inspo.map((item) => (
            <img key={item.id} src={item.url} alt="" className="h-16 w-full rounded-lg object-cover" />
          ))}
        </div>
      ) : (
        <p className="mt-4 text-xs" style={{ color: C.muted }}>No inspiration uploaded yet.</p>
      )}
      {brief ? (
        <div className="mt-5 space-y-4">
          {sections.map((section) => (
            <form key={section.id} action={saveBriefSection} className="rounded-xl p-3" style={{ background: "#F5F0E7" }}>
              <input type="hidden" name="contactId" value={contactId} />
              <input type="hidden" name="sectionId" value={section.id} />
              <p className="text-xs font-semibold uppercase tracking-wide">{section.section_key.replaceAll("_", " ")}</p>
              <textarea
                name="content"
                rows={5}
                defaultValue={JSON.stringify(section.content, null, 2)}
                className="staff-field font-mono text-xs"
              />
              <div className="mt-2 flex gap-2">
                <button className="rounded-full px-3 py-1.5 text-xs text-white" style={{ background: C.ink }}>Save section</button>
              </div>
            </form>
          ))}
          <div className="flex flex-wrap gap-2">
            {sections.map((section) => (
              <form key={`regen-${section.id}`} action={regenerateBriefSection}>
                <input type="hidden" name="contactId" value={contactId} />
                <input type="hidden" name="organizationId" value={organizationId} />
                <input type="hidden" name="projectId" value={project.id} />
                <input type="hidden" name="sectionKey" value={section.section_key} />
                <button className="rounded-full border px-3 py-1.5 text-xs">Regenerate {section.section_key.replaceAll("_", " ")}</button>
              </form>
            ))}
          </div>
          <form action={publishBrief}>
            <input type="hidden" name="contactId" value={contactId} />
            <input type="hidden" name="briefId" value={brief.id} />
            <button className="w-full rounded-full py-2.5 text-sm font-semibold text-white" style={{ background: C.ink }}>
              Publish brief
            </button>
          </form>
        </div>
      ) : (
        <p className="mt-4 text-xs" style={{ color: C.muted }}>
          A draft appears here after the client shares inspiration. If Local AI is offline, you can still write the brief by hand once a draft row exists.
        </p>
      )}
    </section>
  );
}
