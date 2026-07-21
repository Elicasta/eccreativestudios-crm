"use server";

import { redirect } from "next/navigation";

import { getServerEnv } from "@/lib/env";
import { createSupabaseServerClient } from "@/lib/supabase/server";

function safeNext(value) {
  return typeof value === "string" &&
    value.startsWith("/") &&
    !value.startsWith("//")
    ? value
    : "/";
}

function loginRedirect(message, type = "error") {
  redirect(`/login?${type}=${encodeURIComponent(message)}`);
}

export async function authenticate(formData) {
  const intent = String(formData.get("intent") || "password");
  const email = String(formData.get("email") || "")
    .trim()
    .toLowerCase();
  const password = String(formData.get("password") || "");
  const next = safeNext(String(formData.get("next") || "/"));

  if (!email) loginRedirect("Enter your email address.");

  const supabase = await createSupabaseServerClient();
  const env = getServerEnv();
  const callbackUrl = `${env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"}/auth/callback?next=${encodeURIComponent(next)}`;

  if (intent === "magic-link") {
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: callbackUrl },
    });
    if (error) loginRedirect(error.message);
    loginRedirect("Check your email for a secure sign-in link.", "message");
  }

  if (intent === "sign-up") {
    if (password.length < 10)
      loginRedirect("Use a password with at least 10 characters.");
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { emailRedirectTo: callbackUrl },
    });
    if (error) loginRedirect(error.message);
    loginRedirect(
      "Account created. Check your email to verify it before signing in.",
      "message",
    );
  }

  if (intent === "reset") {
    const resetUrl = `${env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"}/auth/callback?next=/auth/reset-password`;
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: resetUrl,
    });
    if (error) loginRedirect(error.message);
    loginRedirect("Password reset instructions are on the way.", "message");
  }

  if (!password) loginRedirect("Enter your password.");
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) loginRedirect("Email or password is incorrect.");
  redirect(next);
}

export async function signOut() {
  const supabase = await createSupabaseServerClient();
  await supabase.auth.signOut();
  redirect("/login");
}
