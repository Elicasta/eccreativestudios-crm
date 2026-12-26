import { redirect } from "next/navigation";

import SessionPrepApp from "@/features/session-prep/SessionPrepApp";
import { loadPortalMembership, signedFileUrl } from "@/lib/session-prep";
import { requireUser } from "@/lib/supabase/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export default async function SessionPrepPage() {
  const { supabase, user } = await requireUser();
  const membership = await loadPortalMembership(supabase, user.id);
  if (!membership) redirect("/portal");
  const { data: project } = await supabase
    .from("projects")
    .select("id,name,start_at,location,status")
    .eq("contact_id", membership.contact_id)
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!project) redirect("/portal");
  const admin = createSupabaseAdminClient();
  const { data: state } = await admin.rpc("evaluate_session_prep_unlock", {
    target_project_id: project.id,
  });
  const [{ data: inspo }, { data: brief }, { data: messages }] = await Promise.all([
    supabase
      .from("session_prep_inspo")
      .select("id, file_id, caption, position")
      .eq("project_id", project.id)
      .order("position"),
    supabase
      .from("photoshoot_briefs")
      .select("id, status")
      .eq("project_id", project.id)
      .maybeSingle(),
    supabase
      .from("concierge_messages")
      .select("id, role, body_text, partial_text, status, created_at")
      .eq("project_id", project.id)
      .order("created_at"),
  ]);
  const inspoWithUrls = [];
  for (const item of inspo || []) {
    inspoWithUrls.push({ ...item, url: await signedFileUrl(item.file_id, 300) });
  }
  let briefPayload = brief;
  if (brief?.status === "published") {
    const { data: sections } = await supabase
      .from("photoshoot_brief_sections")
      .select("section_key, content")
      .eq("brief_id", brief.id);
    briefPayload = {
      ...brief,
      sections: Object.fromEntries((sections || []).map((section) => [section.section_key, section.content])),
    };
  }
  return (
    <main className="min-h-screen p-4 sm:p-8" style={{ background: "#F5F0E7", color: "#213029" }}>
      <div className="mx-auto max-w-3xl">
        <SessionPrepApp
          project={project}
          state={state}
          inspo={inspoWithUrls}
          brief={briefPayload}
          messages={messages || []}
        />
      </div>
    </main>
  );
}
