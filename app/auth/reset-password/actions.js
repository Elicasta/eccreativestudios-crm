"use server";

import { redirect } from "next/navigation";

import { createSupabaseServerClient } from "@/lib/supabase/server";

export async function updatePassword(formData) {
  const password = String(formData.get("password") || "");
  const confirmation = String(formData.get("confirmation") || "");
  if (password.length < 10)
    redirect("/auth/reset-password?error=Use+at+least+10+characters.");
  if (password !== confirmation)
    redirect("/auth/reset-password?error=Passwords+do+not+match.");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.auth.updateUser({ password });
  if (error)
    redirect(`/auth/reset-password?error=${encodeURIComponent(error.message)}`);
  await supabase.auth.signOut();
  redirect("/login?message=Password+updated.+Sign+in+with+your+new+password.");
}
