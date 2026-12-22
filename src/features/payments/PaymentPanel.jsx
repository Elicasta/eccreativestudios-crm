"use client";
import { useState } from "react";
import {
  releaseZelleReservation,
  reportZellePayment,
  reserveZellePayment,
} from "@/app/portal/documents/actions";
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
  reservation = null,
  collectionBlocked = "",
}) {
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [requestId] = useState(() => crypto.randomUUID());
  const [fileId, setFileId] = useState("");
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
  const zellePurpose = depositDue ? "deposit" : paidCents === 0 ? "full" : "remaining";
  const zelleReserved = reservation?.channel === "zelle" && reservation?.status === "active";
  const stripeReserved = reservation?.channel === "stripe" && reservation?.status === "active";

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

  async function uploadConfirmation(file) {
    if (!file) return;
    setBusy("upload");
    setError("");
    try {
      const start = await fetch("/api/portal/files/upload-url", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          organizationId,
          invoiceId: invoice.id,
          fileName: file.name,
          mimeType: file.type,
          size: file.size,
        }),
      });
      const created = await start.json();
      if (!start.ok) throw new Error(created.error?.message || "Upload could not start.");
      const put = await fetch(created.data.signedUrl, {
        method: "PUT",
        headers: { "content-type": file.type },
        body: file,
      });
      if (!put.ok) throw new Error("The confirmation file did not upload.");
      const done = await fetch("/api/portal/files/complete", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ organizationId, fileId: created.data.fileId }),
      });
      const finished = await done.json();
      if (!done.ok) throw new Error(finished.error?.message || "The confirmation file could not be verified.");
      setFileId(created.data.fileId);
    } catch (uploadError) {
      setError(uploadError.message);
    } finally {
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
      {collectionBlocked && (
        <p className="text-sm" role="status">
          {collectionBlocked}
        </p>
      )}
      {reservation?.status === "active" && (
        <p className="text-sm">
          {reservation.channel === "stripe"
            ? "A card checkout is reserved for this invoice. Other payment methods stay closed until that checkout expires or settles."
            : "Zelle is reserved for this invoice. Card checkout stays closed until the studio verifies or rejects the report."}
        </p>
      )}
      {remaining > 0 && channels.includes("stripe") && !collectionBlocked && (!reservation || stripeReserved) && (
        <div className="space-y-2">
          {depositDue > 0 && (
            <button
              className="w-full rounded-full py-3 text-sm font-semibold text-white disabled:opacity-60"
              style={{ background: "#2f4635" }}
              disabled={Boolean(busy) || (stripeReserved && reservation.purpose !== "deposit")}
              onClick={() => startCheckout("deposit")}
            >
              {busy === "deposit" ? "Opening checkout…" : `Pay deposit ${money(depositDue, invoice.currency)}`}
            </button>
          )}
          <button
            className="w-full rounded-full py-3 text-sm font-semibold text-white disabled:opacity-60"
            style={{ background: "#213029" }}
            disabled={Boolean(busy) || (stripeReserved && reservation.purpose === "deposit")}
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
      {remaining > 0 && channels.includes("zelle") && zelle?.zelle_verified && !collectionBlocked && (!reservation || zelleReserved) && (
        <div className="rounded-xl border border-[#e6ded2] p-4 space-y-3">
          <h3 className="font-semibold">Pay with Zelle</h3>
          {!zelleReserved ? (
            <form action={reserveZellePayment} className="space-y-3">
              <input type="hidden" name="organizationId" value={organizationId} />
              <input type="hidden" name="invoiceId" value={invoice.id} />
              <input type="hidden" name="purpose" value={zellePurpose} />
              <p className="text-sm">Reserve Zelle first. Payment instructions appear only after this invoice is locked to Zelle.</p>
              <button className="w-full rounded-full border py-3 text-sm font-semibold">Reserve Zelle payment</button>
            </form>
          ) : (
            <>
              <p className="text-sm">
                Send {money(reservation.amount_cents, invoice.currency)} to <strong>{zelle.zelle_recipient_name}</strong> at{" "}
                <strong>{zelle.zelle_recipient_handle}</strong>. Include invoice reference <strong>{invoice.number}</strong>.
              </p>
              {zelle.zelle_instructions && <p className="text-sm opacity-80">{zelle.zelle_instructions}</p>}
              <form action={reportZellePayment} className="space-y-3">
                <input type="hidden" name="organizationId" value={organizationId} />
                <input type="hidden" name="invoiceId" value={invoice.id} />
                <input type="hidden" name="requestId" value={requestId} />
                <input type="hidden" name="purpose" value={reservation.purpose} />
                <input type="hidden" name="confirmationFile" value={fileId} />
                <label className="block text-sm">
                  Optional confirmation note
                  <input className="mt-1 w-full rounded-lg border px-3 py-2" name="confirmationNote" maxLength={500} />
                </label>
                <label className="block text-sm">
                  Optional confirmation upload
                  <input
                    className="mt-1 w-full text-sm"
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    onChange={(event) => uploadConfirmation(event.target.files?.[0])}
                  />
                </label>
                {fileId && <p className="text-xs">Confirmation file attached. It stays private to this workspace.</p>}
                <button className="w-full rounded-full border py-3 text-sm font-semibold" disabled={Boolean(pendingZelle) || busy === "upload"}>
                  {pendingZelle ? "Zelle report awaiting studio verification" : "I sent the Zelle payment"}
                </button>
              </form>
              {!pendingZelle && (
                <form action={releaseZelleReservation}>
                  <input type="hidden" name="invoiceId" value={invoice.id} />
                  <button className="text-xs underline">Release unused Zelle reservation</button>
                </form>
              )}
            </>
          )}
          <p className="text-xs opacity-70">A screenshot or client report never marks this invoice paid. The studio verifies the bank transaction first.</p>
        </div>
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
