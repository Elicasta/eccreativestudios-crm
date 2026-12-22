"use client";
import { useState } from "react";
import { reportZellePayment } from "@/app/portal/documents/actions";
import { payableCents, dollarsToCents } from "./ledger.mjs";

const money = (cents, currency = "USD") =>
  new Intl.NumberFormat("en-US", { style: "currency", currency }).format(cents / 100);

export default function PaymentPanel({
  invoice,
  organizationId,
  depositCents = 0,
  channels = [],
  zelle = null,
  payments = [],
  pendingZelle = null,
  pixiesetNote = null,
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const totalCents = dollarsToCents(invoice.total);
  const paidCents = dollarsToCents(invoice.amount_paid);
  const remaining = Math.max(0, totalCents - paidCents);
  const depositDue =
    paidCents === 0 && depositCents > 0
      ? payableCents({
          totalCents,
          amountPaidCents: paidCents,
          depositCents,
          purpose: "deposit",
        })
      : 0;

  async function startCheckout(purpose) {
    setBusy(purpose);
    setError("");
    try {
      const response = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          organizationId,
          invoiceId: invoice.id,
          purpose,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error?.message || "Checkout could not start.");
      window.location.assign(body.data.checkoutUrl);
    } catch (checkoutError) {
      setError(checkoutError.message);
      setBusy("");
    }
  }

  return (
    <section className="mt-6 space-y-4" aria-label="Payment options">
      <div className="grid grid-cols-2 gap-3 text-sm">
        <div>
          <p className="text-xs uppercase tracking-widest opacity-60">Deposit</p>
          <strong>{depositCents ? money(depositCents, invoice.currency) : "None"}</strong>
          <p className="text-xs opacity-70">{paidCents > 0 ? "Recorded" : "Due"}</p>
        </div>
        <div>
          <p className="text-xs uppercase tracking-widest opacity-60">Outstanding</p>
          <strong>{money(remaining, invoice.currency)}</strong>
        </div>
      </div>
      {remaining > 0 && channels.includes("stripe") && (
        <div className="space-y-2">
          {depositDue > 0 && (
            <button
              className="w-full rounded-full py-3 text-sm font-semibold text-white disabled:opacity-60"
              style={{ background: "#2f4635" }}
              disabled={Boolean(busy)}
              onClick={() => startCheckout("deposit")}
            >
              {busy === "deposit" ? "Opening checkout…" : `Pay deposit ${money(depositDue, invoice.currency)}`}
            </button>
          )}
          <button
            className="w-full rounded-full py-3 text-sm font-semibold text-white disabled:opacity-60"
            style={{ background: "#213029" }}
            disabled={Boolean(busy)}
            onClick={() => startCheckout(paidCents === 0 ? "full" : "remaining")}
          >
            {busy
              ? "Opening secure checkout…"
              : paidCents === 0
                ? `Pay in full ${money(remaining, invoice.currency)}`
                : `Pay remaining ${money(remaining, invoice.currency)}`}
          </button>
          <p className="text-xs opacity-70">Card, Link, Apple Pay and Google Pay are offered by Stripe Checkout when eligible.</p>
        </div>
      )}
      {remaining > 0 && channels.includes("zelle") && zelle?.zelle_verified && (
        <form action={reportZellePayment} className="rounded-xl border border-[#e6ded2] p-4 space-y-3">
          <h3 className="font-semibold">Pay with Zelle</h3>
          <p className="text-sm">
            Send {money(depositDue || remaining, invoice.currency)} to <strong>{zelle.zelle_recipient_name}</strong> at{" "}
            <strong>{zelle.zelle_recipient_handle}</strong>. Include invoice reference <strong>{invoice.number}</strong>.
          </p>
          {zelle.zelle_instructions && <p className="text-sm opacity-80">{zelle.zelle_instructions}</p>}
          <input type="hidden" name="organizationId" value={organizationId} />
          <input type="hidden" name="invoiceId" value={invoice.id} />
          <input type="hidden" name="requestId" value={requestId} />
          <input type="hidden" name="purpose" value={depositDue ? "deposit" : paidCents === 0 ? "full" : "remaining"} />
          <label className="block text-sm">
            Optional confirmation note
            <input className="mt-1 w-full rounded-lg border px-3 py-2" name="confirmationNote" maxLength={500} />
          </label>
          <button className="w-full rounded-full border py-3 text-sm font-semibold" disabled={Boolean(pendingZelle)}>
            {pendingZelle ? "Zelle report awaiting studio verification" : "I sent the Zelle payment"}
          </button>
          <p className="text-xs opacity-70">A screenshot or client report never marks this invoice paid. The studio verifies the bank transaction first.</p>
        </form>
      )}
      {channels.includes("pixieset") && pixiesetNote && <p className="text-sm">{pixiesetNote}</p>}
      {pendingZelle && (
        <p className="text-sm">Zelle report pending verification for {money(pendingZelle.amount_cents, invoice.currency)}.</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-800">
          {error}
        </p>
      )}
      <div>
        <h3 className="font-semibold">Payment history</h3>
        {payments.length ? (
          <ul className="mt-2 space-y-2 text-sm">
            {payments.map((payment) => (
              <li key={payment.id} className="flex justify-between gap-3">
                <span>
                  {payment.receipt_number || payment.method} · {payment.status}
                  {payment.received_at ? ` · ${new Date(payment.received_at).toLocaleDateString("en-US")}` : ""}
                </span>
                <strong>{money(dollarsToCents(payment.amount), payment.currency)}</strong>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-sm opacity-70">No verified payments yet.</p>
        )}
      </div>
    </section>
  );
}
