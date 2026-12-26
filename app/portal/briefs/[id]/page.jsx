import { notFound } from "next/navigation";

import BriefDocument from "@/features/session-prep/BriefDocument";
import { loadPortalMembership, signedFileUrl } from "@/lib/session-prep";
import { requireUser } from "@/lib/supabase/auth";

export const dynamic = "force-dynamic";

export default async function PortalBriefPage({ params }) {
  const { id } = await params;
  const { supabase, user } = await requireUser();
  const membership = await loadPortalMembership(supabase, user.id);
  if (!membership) notFound();
  const { data: brief } = await supabase
    .from("photoshoot_briefs")
    .select("id, status, project_id, contact_id")
    .eq("id", id)
    .eq("contact_id", membership.contact_id)
    .eq("status", "published")
    .maybeSingle();
  if (!brief) notFound();
  const { data: sections } = await supabase
    .from("photoshoot_brief_sections")
    .select("section_key, content")
    .eq("brief_id", brief.id);
  const { data: inspo } = await supabase
    .from("session_prep_inspo")
    .select("file_id")
    .eq("project_id", brief.project_id)
    .order("position");
  const images = [];
  for (const item of inspo || []) images.push(await signedFileUrl(item.file_id, 300));
  return (
    <main className="min-h-screen" style={{ background: "#F4EFE6" }}>
      <div className="brief-no-print mx-auto flex max-w-5xl justify-end p-4">
        <a href="/portal/session-prep" className="text-sm underline">Back to session prep</a>
      </div>
      <BriefDocument
        brief={Object.fromEntries((sections || []).map((section) => [section.section_key, section.content]))}
        images={images.filter(Boolean)}
      />
    </main>
  );
}
