"use client";

import { useEffect, useMemo, useState } from "react";
import { ImagePlus, MessageCircle, Sparkles } from "lucide-react";

import BriefDocument from "./BriefDocument";

const C = {
  ink: "#213029",
  bg: "#F5F0E7",
  line: "#DED5C8",
  muted: "#737A75",
};

export default function SessionPrepApp({
  project,
  state,
  inspo = [],
  brief,
  messages: initialMessages = [],
  preview = false,
  previewView = "prep",
}) {
  const [notes, setNotes] = useState(state?.notes || {});
  const [pinterest, setPinterest] = useState(state?.pinterest_url || "");
  const [messages, setMessages] = useState(initialMessages);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(state?.status || "locked");
  const unlocked = Boolean(state?.unlocked_at) && status !== "locked";
  const published = brief?.status === "published" || previewView === "brief";
  const curating = ["generating", "in_review"].includes(status) || previewView === "curating";

  useEffect(() => {
    if (preview || !project?.id) return undefined;
    const timer = setInterval(async () => {
      const response = await fetch(`/api/portal/concierge?projectId=${project.id}`);
      const body = await response.json();
      if (body?.data?.messages) setMessages(body.data.messages);
    }, 2000);
    return () => clearInterval(timer);
  }, [preview, project?.id]);

  const imageUrls = useMemo(
    () => inspo.map((item) => item.url || item.preview).filter(Boolean),
    [inspo],
  );
  const daysUntil = project?.start_at
    ? Math.max(0, Math.ceil((new Date(project.start_at).getTime() - Date.now()) / 86400000))
    : null;
  const checklist = [
    ["Deposit confirmed", Boolean(state?.unlocked_at)],
    ["Session date set", Boolean(project?.start_at)],
    ["Inspiration uploaded", inspo.length > 0],
    ["Notes saved", Boolean(notes.vibe || notes.wardrobe || notes.mustHave)],
    ["Brief requested", ["generating", "in_review", "published"].includes(status)],
    ["Brief published", brief?.status === "published" || previewView === "brief"],
  ];

  async function saveNotes(event) {
    event.preventDefault();
    if (preview) return;
    setBusy(true);
    await fetch("/api/portal/session-prep/notes", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId: project.id, pinterest, notes }),
    });
    setBusy(false);
  }

  async function uploadFiles(event) {
    const files = [...(event.target.files || [])].slice(0, 30);
    if (preview || !files.length) return;
    setBusy(true);
    for (const file of files) {
      const start = await fetch("/api/portal/session-prep/upload-url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          projectId: project.id,
          fileName: file.name,
          mimeType: file.type,
          size: file.size,
        }),
      });
      const started = await start.json();
      if (!start.ok) throw new Error(started.error?.message || "Upload failed");
      await fetch(started.data.signedUrl, {
        method: "PUT",
        headers: { "content-type": file.type },
        body: file,
      });
      await fetch("/api/portal/session-prep/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectId: project.id, fileId: started.data.fileId }),
      });
    }
    window.location.reload();
  }

  async function generateBrief() {
    if (preview) {
      setStatus("generating");
      return;
    }
    setBusy(true);
    await fetch("/api/portal/session-prep/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId: project.id }),
    });
    setStatus("generating");
    setBusy(false);
  }

  async function sendChat(event) {
    event.preventDefault();
    if (!draft.trim()) return;
    const text = draft.trim();
    setDraft("");
    setMessages((current) => [
      ...current,
      { id: `local-${Date.now()}`, role: "client", body_text: text, status: "complete" },
      { id: `wait-${Date.now()}`, role: "assistant", body_text: "", partial_text: "", status: "queued" },
    ]);
    if (preview) return;
    await fetch("/api/portal/concierge", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ projectId: project.id, message: text }),
    });
  }

  if (!unlocked && previewView !== "brief") {
    return (
      <section className="rounded-3xl bg-white p-8" style={{ border: `1px solid ${C.line}` }}>
        <p className="text-xs uppercase tracking-[0.24em]" style={{ color: C.muted }}>Session prep</p>
        <h1 className="mt-3 text-3xl font-semibold">This opens after your deposit and session date are set.</h1>
        <p className="mt-4 leading-7" style={{ color: C.muted }}>
          Once the studio confirms those details, you can share inspiration and start planning with EC Concierge.
        </p>
      </section>
    );
  }

  if (published && brief?.sections) {
    return (
      <div>
        <div className="brief-no-print mb-5 flex justify-end">
          <button
            onClick={() => window.print()}
            className="rounded-full px-5 py-2.5 text-sm font-semibold text-white"
            style={{ background: C.ink }}
          >
            Download PDF
          </button>
        </div>
        <BriefDocument brief={brief.sections} images={imageUrls} />
      </div>
    );
  }

  if (curating) {
    return (
      <section className="rounded-3xl bg-white p-10 text-center" style={{ border: `1px solid ${C.line}` }}>
        <Sparkles className="mx-auto h-8 w-8" style={{ color: C.muted }} />
        <h1 className="mt-4 text-3xl font-semibold">Your brief is being curated by our team</h1>
        <p className="mx-auto mt-4 max-w-lg leading-7" style={{ color: C.muted }}>
          We are reviewing your inspiration and shaping a photoshoot brief. You will get an email when it is ready in the portal.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      <section className="rounded-3xl p-7 text-white" style={{ background: C.ink }}>
        <p className="text-xs uppercase tracking-[0.24em] opacity-60">Session prep</p>
        <h1 className="mt-3 text-4xl font-semibold">Let's plan your session</h1>
        <p className="mt-3 max-w-xl leading-7 opacity-75">
          Share the feeling, wardrobe notes, and pictures you love. We will curate the brief with you.
        </p>
        {daysUntil !== null ? (
          <p className="mt-5 text-sm">
            {daysUntil} day{daysUntil === 1 ? "" : "s"} until your session
          </p>
        ) : null}
      </section>

      <section className="rounded-3xl bg-white p-6" style={{ border: `1px solid ${C.line}` }}>
        <h2 className="font-semibold">Prep checklist</h2>
        <ul className="mt-3 space-y-2 text-sm">
          {checklist.map(([label, done]) => (
            <li key={label} className="flex items-center gap-2">
              <span
                className="h-5 w-5 rounded-full grid place-items-center text-[11px] text-white"
                style={{ background: done ? C.ink : "#C8C1B6" }}
              >
                {done ? "✓" : ""}
              </span>
              {label}
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-3xl bg-white p-6" style={{ border: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-2">
          <ImagePlus className="h-4 w-4" />
          <h2 className="font-semibold">Inspiration</h2>
        </div>
        <p className="mt-2 text-sm" style={{ color: C.muted }}>
          Upload up to 30 images from your phone. JPEG, PNG, or WebP.
        </p>
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp"
          multiple
          onChange={uploadFiles}
          className="mt-4 block w-full text-sm"
        />
        <div className="mt-4 grid grid-cols-3 sm:grid-cols-5 gap-2">
          {inspo.map((item) => (
            <img key={item.id} src={item.url || item.preview} alt="" className="h-24 w-full rounded-xl object-cover" />
          ))}
        </div>
      </section>

      <form onSubmit={saveNotes} className="rounded-3xl bg-white p-6 grid gap-4" style={{ border: `1px solid ${C.line}` }}>
        <h2 className="font-semibold">Notes for the studio</h2>
        {[
          ["vibe", "Vibe"],
          ["wardrobe", "Wardrobe"],
          ["mustHave", "Must-have shots"],
          ["kidsPets", "Kids or pets"],
          ["locations", "Location ideas"],
        ].map(([key, label]) => (
          <label key={key} className="text-sm">
            {label}
            <textarea
              rows={2}
              value={notes[key] || ""}
              onChange={(event) => setNotes((current) => ({ ...current, [key]: event.target.value }))}
              className="mt-2 w-full rounded-xl border px-3 py-2"
              style={{ borderColor: C.line }}
            />
          </label>
        ))}
        <label className="text-sm">
          Pinterest board link
          <input
            value={pinterest}
            onChange={(event) => setPinterest(event.target.value)}
            className="mt-2 w-full rounded-xl border px-3 py-2"
            style={{ borderColor: C.line }}
          />
        </label>
        <button disabled={busy} className="rounded-full px-5 py-3 text-sm font-semibold text-white" style={{ background: C.ink }}>
          Save notes
        </button>
      </form>

      <section className="rounded-3xl bg-white p-6" style={{ border: `1px solid ${C.line}` }}>
        <div className="flex items-center gap-2">
          <MessageCircle className="h-4 w-4" />
          <h2 className="font-semibold">EC Concierge</h2>
        </div>
        <div className="mt-4 max-h-80 space-y-3 overflow-y-auto">
          {messages.map((message) => (
            <div key={message.id} className={`flex ${message.role === "client" ? "justify-end" : "justify-start"}`}>
              <div
                className="max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-6"
                style={{
                  background: message.role === "client" ? C.ink : C.bg,
                  color: message.role === "client" ? "white" : C.ink,
                }}
              >
                {message.body_text || message.partial_text || (message.status === "queued" || message.status === "streaming" ? "Typing…" : "")}
              </div>
            </div>
          ))}
        </div>
        <form onSubmit={sendChat} className="mt-4 flex gap-2">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask about wardrobe, timing, or what to bring"
            className="flex-1 rounded-full border px-4 py-3 text-sm"
            style={{ borderColor: C.line }}
          />
          <button className="rounded-full px-4 py-3 text-sm font-semibold text-white" style={{ background: C.ink }}>
            Send
          </button>
        </form>
      </section>

      <button
        onClick={generateBrief}
        disabled={busy || !inspo.length}
        className="w-full rounded-full px-5 py-3.5 text-sm font-semibold text-white disabled:opacity-50"
        style={{ background: C.ink }}
      >
        Create my photoshoot brief
      </button>
    </div>
  );
}
