import { updatePassword } from "./actions";

export default async function ResetPasswordPage({ searchParams }) {
  const params = await searchParams;
  return (
    <main
      className="min-h-screen grid place-items-center px-6"
      style={{ background: "#F7F2E8", color: "#1F2A24" }}
    >
      <form
        action={updatePassword}
        className="w-full max-w-md rounded-3xl bg-white p-8 shadow-sm"
      >
        <p className="text-xs uppercase tracking-[0.2em] opacity-60">
          Account security
        </p>
        <h1 className="mt-2 text-3xl font-semibold">Choose a new password</h1>
        {params?.error ? (
          <p
            role="alert"
            className="mt-5 rounded-xl bg-red-50 p-3 text-sm text-red-800"
          >
            {params.error}
          </p>
        ) : null}
        <label className="block mt-7 text-sm font-medium">
          New password
          <input
            name="password"
            type="password"
            minLength={10}
            required
            autoComplete="new-password"
            className="mt-2 w-full rounded-xl px-4 py-3"
            style={{ border: "1px solid #D8D0C2" }}
          />
        </label>
        <label className="block mt-5 text-sm font-medium">
          Confirm password
          <input
            name="confirmation"
            type="password"
            minLength={10}
            required
            autoComplete="new-password"
            className="mt-2 w-full rounded-xl px-4 py-3"
            style={{ border: "1px solid #D8D0C2" }}
          />
        </label>
        <button
          className="mt-7 w-full rounded-full px-5 py-3.5 text-sm font-semibold text-white"
          style={{ background: "#1F2A24" }}
        >
          Update password
        </button>
      </form>
    </main>
  );
}
