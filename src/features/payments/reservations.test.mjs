import { describe, expect, it } from "vitest";
import {
  applyDisputeEvent,
  applyRefundEvent,
  competingReservationBlocked,
  emailFailureMessage,
  pixiesetBlocksCompetingCollection,
  refundsToApply,
  reservationIdempotencyKey,
} from "./reservations.mjs";

describe("payment reservations and accounting", () => {
  it("derives Stripe idempotency from the reservation, not a click id", () => {
    expect(reservationIdempotencyKey("11111111-1111-4111-8111-111111111111")).toBe(
      "reserve:11111111-1111-4111-8111-111111111111",
    );
  });

  it("blocks a second tab or a competing purpose while a reservation is active", () => {
    const active = { status: "active", channel: "stripe", purpose: "deposit" };
    expect(competingReservationBlocked(active, "stripe", "deposit")).toBe(false);
    expect(competingReservationBlocked(active, "stripe", "full")).toBe(true);
    expect(competingReservationBlocked(active, "zelle", "deposit")).toBe(true);
  });

  it("blocks Stripe and Zelle while an unverified or positive-balance Pixieset invoice is active", () => {
    expect(
      pixiesetBlocksCompetingCollection({
        route: "pixieset",
        state: "open",
        external_reference: "DEMO-PX-1",
      }),
    ).toBe(true);
    expect(
      pixiesetBlocksCompetingCollection({
        route: "pixieset",
        state: "open",
        external_reference: "DEMO-PX-1",
        pixieset_balance_verified_at: "2026-12-22T00:00:00Z",
        pixieset_balance_cents: 10000,
      }),
    ).toBe(true);
    expect(pixiesetBlocksCompetingCollection({ route: "pixieset", state: "open", external_reference: "DEMO-PX-1", pixieset_balance_verified_at: "2026-12-22T00:00:00Z", pixieset_balance_cents: 0 })).toBe(false);
  });

  it("applies each refund id once, including pending-to-succeeded", () => {
    const start = { paymentAmountCents: 4000, amountPaidCents: 4000, refunds: [] };
    const pending = applyRefundEvent(start, { id: "re_1", amountCents: 1500, status: "pending" });
    expect(pending.amountPaidCents).toBe(4000);
    const succeeded = applyRefundEvent(pending, { id: "re_1", amountCents: 1500, status: "succeeded" });
    expect(succeeded.amountPaidCents).toBe(2500);
    expect(applyRefundEvent(succeeded, { id: "re_1", amountCents: 1500, status: "succeeded" }).amountPaidCents).toBe(2500);
    const second = applyRefundEvent(succeeded, { id: "re_2", amountCents: 1000, status: "succeeded" });
    expect(second.amountPaidCents).toBe(1500);
    expect(refundsToApply([{ id: "re_1", amount: 1500 }, { id: "re_2", amount: 1000 }, { id: "re_1", amount: 1500 }])).toHaveLength(2);
  });

  it("does not subtract a lost dispute twice or after a full refund", () => {
    const paid = { paymentAmountCents: 4000, amountPaidCents: 4000, refunds: [], disputeAmountAppliedCents: 0 };
    const lost = applyDisputeEvent(paid, { status: "lost", amountCents: 4000 });
    expect(lost.amountPaidCents).toBe(0);
    expect(applyDisputeEvent(lost, { status: "lost", amountCents: 4000 }).amountPaidCents).toBe(0);
    const refunded = applyRefundEvent(paid, { id: "re_full", amountCents: 4000, status: "succeeded" });
    expect(applyDisputeEvent(refunded, { status: "lost", amountCents: 4000 }).amountPaidCents).toBe(0);
    expect(applyDisputeEvent(lost, { status: "won", amountCents: 4000 }).amountPaidCents).toBe(4000);
  });

  it("explains staging and provider email failures", () => {
    expect(emailFailureMessage({ staging: true })).toMatch(/Staging email is disabled/);
    expect(emailFailureMessage({ resendConfigured: false })).toMatch(/Resend is not configured/);
    expect(emailFailureMessage({ resendConfigured: true, reason: "mailbox unavailable" })).toMatch(/mailbox unavailable/);
  });
});
