import { notFound } from "next/navigation";

import { createSupabaseAdminClient } from "@/lib/supabase/admin";

import InquiryForm from "./InquiryForm";

export const dynamic = "force-dynamic";

export default async function PublicInquiryPage({ params }) {
  const route = await params;
  let supabase;
  try {
    supabase = createSupabaseAdminClient();
  } catch {
    notFound();
  }
  const { data: organization } = await supabase
    .from("organizations")
    .select("id, name, slug, branding")
    .eq("slug", route.organization)
    .is("deleted_at", null)
    .maybeSingle();
  if (!organization) notFound();
  const { data: form } = await supabase
    .from("forms")
    .select("id, name, slug, confirmation_message, settings")
    .eq("organization_id", organization.id)
    .eq("slug", route.form)
    .eq("status", "published")
    .maybeSingle();
  if (!form) notFound();
  return (
    <main
      className="min-h-screen px-5 py-10 sm:py-16"
      style={{ background: "#F7F2E8", color: "#1F2A24" }}
    >
      <div className="mx-auto max-w-2xl">
        <div className="text-center mb-9">
          <p className="text-xs uppercase tracking-[0.26em] opacity-60">
            {organization.name}
          </p>
          <h1 className="mt-4 text-4xl sm:text-5xl font-semibold">
            Let’s make something meaningful.
          </h1>
          <p className="mt-4 leading-7 opacity-65">
            Share a few details and we’ll follow up personally.
          </p>
        </div>
        <InquiryForm organization={organization} form={form} />
      </div>
    </main>
  );
}
