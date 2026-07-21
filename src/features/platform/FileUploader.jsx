"use client";

import { useState } from "react";
import { Upload } from "lucide-react";

import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

export default function FileUploader({ organizationId, contactId, projectId }) {
  const [status, setStatus] = useState("");

  async function upload(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const file = form.elements.file.files?.[0];
    if (!file) return;
    setStatus("Preparing upload…");
    try {
      const response = await fetch("/api/files/upload-url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          organizationId,
          contactId,
          projectId: projectId || null,
          fileName: file.name,
          mimeType: file.type || "application/octet-stream",
          size: file.size,
          category: form.elements.category.value,
          visibility: form.elements.visibility.value,
        }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error?.message || "Upload could not start.");
      setStatus("Uploading…");
      const supabase = createSupabaseBrowserClient();
      const uploaded = await supabase.storage
        .from("crm-private")
        .uploadToSignedUrl(body.data.path, body.data.token, file, {
          contentType: file.type,
        });
      if (uploaded.error) throw uploaded.error;
      const completed = await fetch("/api/files/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ organizationId, fileId: body.data.fileId }),
      });
      if (!completed.ok)
        throw new Error("Upload finished, but verification failed.");
      setStatus("Upload complete.");
      form.reset();
      window.location.reload();
    } catch (error) {
      setStatus(error.message);
    }
  }

  return (
    <form onSubmit={upload} className="grid sm:grid-cols-2 gap-3">
      <label className="text-xs font-medium sm:col-span-2">
        Choose file
        <input
          name="file"
          type="file"
          required
          className="mt-2 block w-full text-sm"
        />
      </label>
      <select name="category" className="rounded-xl px-3 py-2 text-sm border">
        <option value="document">Document</option>
        <option value="deliverable">Deliverable</option>
        <option value="image">Image</option>
        <option value="questionnaire">Questionnaire</option>
        <option value="attachment">Attachment</option>
      </select>
      <select name="visibility" className="rounded-xl px-3 py-2 text-sm border">
        <option value="private">Team only</option>
        <option value="client">Visible to client</option>
      </select>
      <button
        className="sm:col-span-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white flex items-center justify-center gap-2"
        style={{ background: "#213029" }}
      >
        <Upload className="h-4 w-4" />
        Upload securely
      </button>
      {status ? (
        <p role="status" className="sm:col-span-2 text-xs opacity-70">
          {status}
        </p>
      ) : null}
    </form>
  );
}
