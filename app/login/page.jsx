import Link from "next/link";

import { hasSupabaseEnv } from "@/lib/env";

import { authenticate } from "./actions";

export const metadata = { title: "Sign in · EC Creative Studios" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }) {
  const params = await searchParams;
  const configured = hasSupabaseEnv();
  const notice = params?.message || params?.error;

  return (
    <main
      className="min-h-screen grid lg:grid-cols-[1.05fr_0.95fr]"
      style={{ background: "#F7F2E8", color: "#1F2A24" }}
    >
      <section
        className="hidden lg:flex p-14 xl:p-20 flex-col justify-between"
        style={{ background: "#1F2A24", color: "#F7F2E8" }}
      >
        <div className="text-xs tracking-[0.3em] uppercase opacity-70">
          EC Creative Studios
        </div>
        <div className="max-w-xl">
          <p className="text-sm uppercase tracking-[0.25em] opacity-60">
            Client Experience OS
          </p>
          <h1 className="mt-5 text-5xl xl:text-6xl leading-[1.05] font-semibold">
            Every relationship, thoughtfully managed.
          </h1>
          <p className="mt-6 text-lg leading-8 opacity-75">
            Leads, projects, payments, communication, and delivery—one calm home
            for the entire client lifecycle.
          </p>
        </div>
        <p className="text-sm opacity-50">
          Private workspace · Protected by organization-level access controls
        </p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <div className="lg:hidden text-xs tracking-[0.28em] uppercase opacity-70 mb-12">
            EC Creative Studios
          </div>
          <p className="text-xs uppercase tracking-[0.2em] opacity-60">
            Welcome back
          </p>
          <h2 className="mt-2 text-3xl font-semibold">
            Sign in to your workspace
          </h2>
          <p className="mt-3 text-sm leading-6 opacity-65">
            Use your password or request a secure magic link.
          </p>

          {!configured ? (
            <div
              className="mt-8 rounded-2xl border p-5 bg-white/60"
              style={{ borderColor: "#D8D0C2" }}
            >
              <p className="font-medium">Backend setup required</p>
              <p className="mt-2 text-sm leading-6 opacity-70">
                Add the Supabase public URL and anonymous key to your
                environment before authentication can start.
              </p>
              <Link
                href="/demo"
                className="inline-flex mt-4 text-sm underline underline-offset-4"
              >
                Open the archived prototype
              </Link>
            </div>
          ) : (
            <form action={authenticate} className="mt-8 space-y-5">
              <input type="hidden" name="next" value={params?.next || "/"} />
              {notice ? (
                <div
                  role="status"
                  className="rounded-xl px-4 py-3 text-sm"
                  style={{
                    background: params?.error ? "#FCE8E6" : "#E8F2EA",
                    color: params?.error ? "#8A2C26" : "#1F5D36",
                  }}
                >
                  {notice}
                </div>
              ) : null}
              <label className="block text-sm font-medium">
                Email address
                <input
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  className="mt-2 w-full rounded-xl bg-white px-4 py-3 outline-none focus:ring-2"
                  style={{ border: "1px solid #D8D0C2" }}
                />
              </label>
              <label className="block text-sm font-medium">
                Password
                <input
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  minLength={10}
                  className="mt-2 w-full rounded-xl bg-white px-4 py-3 outline-none focus:ring-2"
                  style={{ border: "1px solid #D8D0C2" }}
                />
              </label>
              <button
                name="intent"
                value="password"
                className="w-full rounded-full px-5 py-3.5 text-sm font-semibold text-white"
                style={{ background: "#1F2A24" }}
              >
                Sign in
              </button>
              <button
                name="intent"
                value="magic-link"
                formNoValidate
                className="w-full rounded-full px-5 py-3.5 text-sm font-semibold"
                style={{ border: "1px solid #B8AA95" }}
              >
                Email me a magic link
              </button>
              <div className="flex items-center justify-between gap-4 text-sm">
                <button
                  name="intent"
                  value="reset"
                  formNoValidate
                  className="underline underline-offset-4"
                >
                  Forgot password?
                </button>
                <button
                  name="intent"
                  value="sign-up"
                  className="underline underline-offset-4"
                >
                  Create account
                </button>
              </div>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}
