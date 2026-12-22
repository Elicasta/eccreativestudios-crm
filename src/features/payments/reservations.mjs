// Server-derived reservation helpers. Browser click IDs never authorize collection.

export const RESERVATION_CHANNELS = Object.freeze(["stripe", "zelle", "pixieset"]);
export const ACTIVE_RESERVATION = "active";

export function reservationIdempotencyKey(reservationId) {
  if (typeof reservationId !== "string" || !/^[0-9a-f-]{36}$/i.test(reservationId))
    throw new Error("Reservation id required");
  return `reserve:${reservationId}`;
}

export function competingReservationBlocked(active, channel, purpose) {
  if (!active || active.status !== ACTIVE_RESERVATION) return false;
  return active.channel !== channel || active.purpose !== purpose;
}

export function pixiesetBlocksCompetingCollection(workflow) {
  if (!workflow || workflow.route !== "pixieset" || !workflow.external_reference) return false;
  if (!["transfer_review", "open"].includes(workflow.state)) return false;
  if (workflow.pixieset_cancelled_at) return false;
  if (workflow.pixieset_balance_verified_at && workflow.pixieset_balance_cents != null && Number(workflow.pixieset_balance_cents) === 0) return false;
  return true;
}

export function refundsToApply(refunds = []) {
  const seen = new Set();
  const applied = [];
  for (const refund of refunds) {
    if (!refund?.id || seen.has(refund.id)) continue;
    seen.add(refund.id);
    applied.push({
      id: refund.id,
      amountCents: Number(refund.amount),
      status: refund.status || "succeeded",
    });
  }
  return applied;
}

export function applyRefundEvent(ledger, refund) {
  if (!refund?.id) throw new Error("Refund id required");
  const existing = (ledger.refunds || []).find((item) => item.id === refund.id);
  if (existing?.ledgerApplied) return ledger;
  if ((refund.status || "succeeded") !== "succeeded") {
    return {
      ...ledger,
      refunds: [
        ...(ledger.refunds || []).filter((item) => item.id !== refund.id),
        { ...refund, ledgerApplied: false },
      ],
    };
  }
  const already = (ledger.refunds || [])
    .filter((item) => item.ledgerApplied)
    .reduce((sum, item) => sum + item.amountCents, 0);
  if (already + refund.amountCents > ledger.paymentAmountCents)
    throw new Error("Invalid refund amount");
  const amountPaidCents = Math.max(0, ledger.amountPaidCents - refund.amountCents);
  return {
    ...ledger,
    amountPaidCents,
    refunds: [
      ...(ledger.refunds || []).filter((item) => item.id !== refund.id),
      { ...refund, ledgerApplied: true, status: "succeeded" },
    ],
  };
}

export function applyDisputeEvent(ledger, dispute) {
  const refunded = (ledger.refunds || [])
    .filter((item) => item.ledgerApplied)
    .reduce((sum, item) => sum + item.amountCents, 0);
  if (dispute.status === "lost" && !ledger.disputeAmountAppliedCents) {
    const reopen = Math.min(
      dispute.amountCents ?? ledger.paymentAmountCents,
      Math.max(ledger.paymentAmountCents - refunded, 0),
    );
    return {
      ...ledger,
      amountPaidCents: Math.max(0, ledger.amountPaidCents - reopen),
      disputeAmountAppliedCents: reopen,
      disputeStatus: "lost",
    };
  }
  if (["won", "warning_closed"].includes(dispute.status) && ledger.disputeAmountAppliedCents) {
    return {
      ...ledger,
      amountPaidCents: ledger.amountPaidCents + ledger.disputeAmountAppliedCents,
      disputeAmountAppliedCents: 0,
      disputeStatus: dispute.status,
    };
  }
  if (dispute.status === "lost" && ledger.disputeAmountAppliedCents) return { ...ledger, disputeStatus: "lost" };
  return { ...ledger, disputeStatus: dispute.status };
}

export function emailFailureMessage({ staging = false, resendConfigured = false, reason = "" } = {}) {
  if (staging) return "Staging email is disabled. The document was marked sent in Studio OS; no provider email was sent.";
  if (!resendConfigured) return "Resend is not configured, so the document email was not sent.";
  return reason ? `Email failed: ${reason}` : "The document email was not sent.";
}
