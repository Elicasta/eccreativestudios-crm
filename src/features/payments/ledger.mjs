// Studio OS is the authoritative invoice and payment ledger.
// Amounts are integer cents. Browser totals, screenshots and AI claims are never trusted.

export const PAYMENT_PURPOSES = Object.freeze(["deposit", "remaining", "full"]);
export const STRIPE_METHODS = Object.freeze(["card", "link", "apple_pay", "google_pay"]);
export const LEDGER_METHODS = Object.freeze([
  ...STRIPE_METHODS,
  "zelle_verified",
  "pixieset_verified",
]);
export const HUMAN_PAYMENT_ROLES = Object.freeze(["owner", "admin"]);
export const AI_PAYMENT_ROLES = Object.freeze(["agent", "verifier"]);

const cents = (value) => Number.isSafeInteger(value) && value >= 0;
const text = (value, max = 200) =>
  typeof value === "string" && value.trim().length > 0 && value.trim().length <= max;

export function dollarsToCents(amount) {
  const value = Math.round(Number(amount) * 100);
  if (!Number.isSafeInteger(value) || value < 0) throw new Error("Invalid monetary amount");
  return value;
}

export function centsToDollars(amountCents) {
  if (!cents(amountCents)) throw new Error("Invalid monetary amount");
  return (amountCents / 100).toFixed(2);
}

export function remainingCents(totalCents, amountPaidCents) {
  if (!cents(totalCents) || !cents(amountPaidCents) || amountPaidCents > totalCents)
    throw new Error("Invalid invoice balance");
  return totalCents - amountPaidCents;
}

export function payableCents({
  totalCents,
  amountPaidCents,
  depositCents = 0,
  purpose = "remaining",
}) {
  if (!PAYMENT_PURPOSES.includes(purpose)) throw new Error("Unknown payment purpose");
  if (!cents(depositCents) || depositCents > totalCents) throw new Error("Invalid deposit");
  const remaining = remainingCents(totalCents, amountPaidCents);
  if (remaining <= 0) throw new Error("Invoice is already paid");
  if (purpose === "deposit") {
    if (amountPaidCents > 0) throw new Error("Deposit is already recorded");
    if (depositCents <= 0) throw new Error("This invoice has no reservation deposit");
    return Math.min(depositCents, remaining);
  }
  if (purpose === "full" && amountPaidCents === 0) return totalCents;
  return remaining;
}

export function assertCollectable({
  amountCents,
  totalCents,
  amountPaidCents,
  currency,
  invoiceCurrency = "USD",
}) {
  if (!cents(amountCents) || amountCents <= 0) throw new Error("Invalid payment amount");
  if (String(currency || "").toUpperCase() !== String(invoiceCurrency || "").toUpperCase())
    throw new Error("Payment currency does not match the invoice");
  if (amountCents > remainingCents(totalCents, amountPaidCents))
    throw new Error("Payment exceeds invoice balance");
  return remainingCents(totalCents, amountPaidCents) - amountCents;
}

export function receiptNumber(invoiceNumber, sequence) {
  if (!text(invoiceNumber, 80) || !Number.isSafeInteger(sequence) || sequence < 1)
    throw new Error("Invalid receipt identity");
  return `RCPT-${invoiceNumber}-${String(sequence).padStart(3, "0")}`;
}

export function isDemoBankReference(value) {
  return typeof value === "string" && /^DEMO-[A-Z0-9-]{1,80}$/.test(value);
}

export function isZelleHandle(value) {
  if (typeof value !== "string") return false;
  const handle = value.trim();
  return (
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(handle) ||
    /^\+?1?[\s.-]?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}$/.test(handle)
  );
}

export function stripeMethodFromWallet(walletType) {
  if (walletType === "apple_pay") return "apple_pay";
  if (walletType === "google_pay") return "google_pay";
  if (walletType === "link") return "link";
  return "card";
}

export function collectionChannels({ slug, pixiesetOpen = false, zelleReady = false, stripeReady = false }) {
  const channels = [];
  if (stripeReady) channels.push("stripe");
  if (zelleReady) channels.push("zelle");
  if (slug === "ec-creative-studios" && pixiesetOpen) channels.push("pixieset");
  return channels;
}

export function pixiesetCollectableCents({
  slug,
  remaining,
  stripeOrZellePaidCents = 0,
}) {
  if (slug !== "ec-creative-studios") return 0;
  if (!cents(remaining) || !cents(stripeOrZellePaidCents)) throw new Error("Invalid Pixieset balance");
  return remaining;
}

export function assertHumanPaymentActor(role) {
  if (AI_PAYMENT_ROLES.includes(role) || !HUMAN_PAYMENT_ROLES.includes(role))
    throw new Error("AI agents cannot approve payments, issue refunds or mark invoices paid");
  return true;
}

export function applyVerifiedPayment(ledger, payment) {
  if (!ledger || !payment) throw new Error("Invalid ledger payment");
  if (ledger.receipts.some((item) => item.reference === payment.reference)) {
    const existing = ledger.receipts.find((item) => item.reference === payment.reference);
    if (
      existing.amountCents !== payment.amountCents ||
      existing.provider !== payment.provider
    )
      throw new Error("Conflicting receipt");
    return ledger;
  }
  assertCollectable({
    amountCents: payment.amountCents,
    totalCents: ledger.totalCents,
    amountPaidCents: ledger.amountPaidCents,
    currency: payment.currency,
    invoiceCurrency: ledger.currency,
  });
  const amountPaidCents = ledger.amountPaidCents + payment.amountCents;
  return {
    ...ledger,
    amountPaidCents,
    status: amountPaidCents === ledger.totalCents ? "paid" : "partially_paid",
    receipts: [
      ...ledger.receipts,
      {
        reference: payment.reference,
        amountCents: payment.amountCents,
        provider: payment.provider,
        receiptNumber: receiptNumber(ledger.invoiceNumber, ledger.receipts.length + 1),
      },
    ],
  };
}

export function applyRefund(ledger, refund) {
  const payment = ledger.receipts.find((item) => item.reference === refund.paymentReference);
  if (!payment) throw new Error("Original payment not found");
  if (!cents(refund.amountCents) || refund.amountCents <= 0 || refund.amountCents > payment.amountCents)
    throw new Error("Invalid refund amount");
  if (ledger.refunds?.some((item) => item.reference === refund.reference)) return ledger;
  const amountPaidCents = Math.max(0, ledger.amountPaidCents - refund.amountCents);
  return {
    ...ledger,
    amountPaidCents,
    status: amountPaidCents === 0 ? "open" : amountPaidCents === ledger.totalCents ? "paid" : "partially_paid",
    refunds: [...(ledger.refunds || []), refund],
  };
}

export function clientClaimCannotSettle(report) {
  if (!report || report.status === "verified") return false;
  return true;
}
