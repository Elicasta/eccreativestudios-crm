"use client";

import { useRef, useState } from "react";
import { ArrowRight, CheckCircle2 } from "lucide-react";

export default function InquiryForm({ organization, form }) {
  const key = useRef(
    typeof crypto !== "undefined"
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`,
  );
  const [state, setState] = useState({ status: "idle", message: "" });

  async function submit(event) {
    event.preventDefault();
    setState({ status: "loading", message: "" });
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const response = await fetch("/api/inquiries", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          organization: organization.slug,
          form: form.slug,
          idempotencyKey: key.current,
          ...fields,
        }),
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(
          body.error?.message || "We could not send your inquiry.",
        );
      setState({
        status: "success",
        message:
          form.confirmation_message ||
          "Thank you. Your inquiry is safely in our inbox.",
      });
      event.currentTarget.reset();
    } catch (error) {
      setState({ status: "error", message: error.message });
    }
  }

  if (state.status === "success")
    return (
      <div className="rounded-3xl bg-white p-8 sm:p-12 text-center shadow-sm">
        <CheckCircle2
          className="mx-auto h-10 w-10"
          style={{ color: "#55765D" }}
        />
        <h2 className="mt-5 text-2xl font-semibold">Inquiry received</h2>
        <p className="mt-3 leading-7 opacity-70">{state.message}</p>
      </div>
    );

  return (
    <form
      onSubmit={submit}
      className="rounded-3xl bg-white p-6 sm:p-9 shadow-sm"
    >
      <div className="grid sm:grid-cols-2 gap-5">
        <label className="text-sm font-medium">
          First name
          <input
            name="firstName"
            required
            maxLength={80}
            autoComplete="given-name"
            className="inquiry-field"
          />
        </label>
        <label className="text-sm font-medium">
          Last name
          <input
            name="lastName"
            maxLength={80}
            autoComplete="family-name"
            className="inquiry-field"
          />
        </label>
        <label className="text-sm font-medium">
          Email
          <input
            name="email"
            type="email"
            required
            maxLength={254}
            autoComplete="email"
            className="inquiry-field"
          />
        </label>
        <label className="text-sm font-medium">
          Phone
          <input
            name="phone"
            type="tel"
            maxLength={40}
            autoComplete="tel"
            className="inquiry-field"
          />
        </label>
        <label className="text-sm font-medium sm:col-span-2">
          What can we create together?
          <select name="service" className="inquiry-field">
            <option>Portrait session</option>
            <option>Wedding</option>
            <option>Family session</option>
            <option>Brand photography</option>
            <option>Other</option>
          </select>
        </label>
        <label className="text-sm font-medium">
          Preferred date
          <input name="desiredDate" type="date" className="inquiry-field" />
        </label>
        <label className="text-sm font-medium">
          Location
          <input name="location" maxLength={200} className="inquiry-field" />
        </label>
        <label className="text-sm font-medium sm:col-span-2">
          Tell us a little about your vision
          <textarea
            name="message"
            rows={5}
            maxLength={5000}
            className="inquiry-field resize-y"
          />
        </label>
        <label className="hidden" aria-hidden="true">
          Website
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {state.status === "error" ? (
        <p
          role="alert"
          className="mt-5 rounded-xl bg-red-50 p-3 text-sm text-red-800"
        >
          {state.message}
        </p>
      ) : null}
      <button
        disabled={state.status === "loading"}
        className="mt-7 w-full rounded-full px-6 py-4 text-sm font-semibold text-white flex items-center justify-center gap-2 disabled:opacity-60"
        style={{ background: "#1F2A24" }}
      >
        {state.status === "loading" ? "Sending…" : "Send inquiry"}
        <ArrowRight className="h-4 w-4" />
      </button>
      <p className="mt-4 text-center text-xs opacity-50">
        Your information is shared only with {organization.name}.
      </p>
      <style jsx>{`
        .inquiry-field {
          display: block;
          width: 100%;
          margin-top: 0.5rem;
          border: 1px solid #d8d0c2;
          border-radius: 0.8rem;
          padding: 0.8rem 0.9rem;
          outline: none;
          background: #fff;
        }
        .inquiry-field:focus {
          box-shadow: 0 0 0 2px #9caf9e;
        }
      `}</style>
    </form>
  );
}
