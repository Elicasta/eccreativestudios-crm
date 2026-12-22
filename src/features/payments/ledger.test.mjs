import { describe, expect, it } from "vitest";
import {
  applyRefund,
  applyVerifiedPayment,
  assertCollectable,
  assertHumanPaymentActor,
  clientClaimCannotSettle,
  collectionChannels,
  payableCents,
  pixiesetCollectableCents,
  receiptNumber,
  stripeMethodFromWallet,
} from "./ledger.mjs";

const invoice = {
  invoiceNumber: "DEMO-INV-1",
  currency: "USD",
  totalCents: 102000,
  amountPaidCents: 0,
  receipts: [],
  refunds: [],
};

describe("studio payment ledger", () => {
  it("computes deposit, remaining and full amounts from stored cents", () => {
    expect(payableCents({ totalCents: 102000, amountPaidCents: 0, depositCents: 30600, purpose: "deposit" })).toBe(30600);
    expect(payableCents({ totalCents: 102000, amountPaidCents: 30600, depositCents: 30600, purpose: "remaining" })).toBe(71400);
    expect(payableCents({ totalCents: 102000, amountPaidCents: 0, depositCents: 30600, purpose: "full" })).toBe(102000);
  });

  it("rejects a second deposit and overpayment", () => {
    expect(() => payableCents({ totalCents: 102000, amountPaidCents: 30600, depositCents: 30600, purpose: "deposit" })).toThrow();
    expect(() =>
      assertCollectable({
        amountCents: 71401,
        totalCents: 102000,
        amountPaidCents: 30600,
        currency: "USD",
      }),
    ).toThrow(/exceeds/);
  });

  it("records a receipt once and keeps Story Room off Pixieset", () => {
    const paid = applyVerifiedPayment(invoice, {
      reference: "pi_test_1",
      amountCents: 30600,
      provider: "stripe",
      currency: "USD",
    });
    expect(paid.status).toBe("partially_paid");
    expect(applyVerifiedPayment(paid, { reference: "pi_test_1", amountCents: 30600, provider: "stripe", currency: "USD" })).toBe(paid);
    expect(collectionChannels({ slug: "the-story-room", pixiesetOpen: true, stripeReady: true, zelleReady: true })).toEqual(["stripe", "zelle"]);
    expect(pixiesetCollectableCents({ slug: "the-story-room", remaining: 71400 })).toBe(0);
    expect(pixiesetCollectableCents({ slug: "ec-creative-studios", remaining: 71400, stripeOrZellePaidCents: 30600 })).toBe(71400);
  });

  it("never settles an invoice from a client Zelle claim", () => {
    expect(clientClaimCannotSettle({ status: "pending" })).toBe(true);
    expect(() => assertHumanPaymentActor("agent")).toThrow(/AI agents/);
    expect(() => assertHumanPaymentActor("staff")).toThrow();
    expect(assertHumanPaymentActor("owner")).toBe(true);
  });

  it("maps eligible wallets and issues unique receipts", () => {
    expect(stripeMethodFromWallet("apple_pay")).toBe("apple_pay");
    expect(stripeMethodFromWallet("google_pay")).toBe("google_pay");
    expect(stripeMethodFromWallet("link")).toBe("link");
    expect(receiptNumber("INV-9", 2)).toBe("RCPT-INV-9-002");
  });

  it("reopens a remaining balance after a verified refund", () => {
    const paid = applyVerifiedPayment(invoice, {
      reference: "pi_test_2",
      amountCents: 102000,
      provider: "stripe",
      currency: "USD",
    });
    const refunded = applyRefund(paid, {
      paymentReference: "pi_test_2",
      reference: "re_test_1",
      amountCents: 102000,
    });
    expect(refunded.status).toBe("open");
    expect(refunded.amountPaidCents).toBe(0);
  });
});
