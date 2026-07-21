import "server-only";

import { redirect } from "next/navigation";

import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function requireUser() {
  const supabase = await createSupabaseServerClient();
  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();
  if (error || !user) redirect("/login");
  return { supabase, user };
}

export async function requireOrganizationMembership(
  organizationId,
  allowedRoles = [],
) {
  const { supabase, user } = await requireUser();
  const { data: membership, error } = await supabase
    .from("organization_members")
    .select("organization_id, role, status")
    .eq("organization_id", organizationId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (
    error ||
    !membership ||
    (allowedRoles.length && !allowedRoles.includes(membership.role))
  ) {
    const accessError = new Error(
      "You do not have permission to access this organization.",
    );
    accessError.status = 403;
    throw accessError;
  }

  return { supabase, user, membership };
}
