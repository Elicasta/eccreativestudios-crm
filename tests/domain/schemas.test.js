import { describe, expect, it } from "vitest";

import {
  centsFromAmount,
  checkoutSchema,
  inquirySchema,
} from "../../src/domain/schemas";

describe("public inquiry validation", () => {
  const valid = {
    organization: "ec-creative-studios",
    form: "general-inquiry",
    idempotencyKey: "inquiry-key-123",
    firstName: "Avery",
    email: "avery@example.com",
    website: "",
  };

  it("accepts a minimal valid inquiry", () =>
    expect(inquirySchema.safeParse(valid).success).toBe(true));
  it("rejects malformed tenant slugs", () =>
    expect(
      inquirySchema.safeParse({ ...valid, organization: "../admin" }).success,
    ).toBe(false));
  it("rejects unknown payload fields", () =>
    expect(inquirySchema.safeParse({ ...valid, role: "owner" }).success).toBe(
      false,
    ));
  it("rejects an invalid email", () =>
    expect(
      inquirySchema.safeParse({ ...valid, email: "not-an-email" }).success,
    ).toBe(false));
  it("rejects a filled honeypot", () =>
    expect(
      inquirySchema.safeParse({ ...valid, website: "https://spam.example" })
        .success,
    ).toBe(false));
});

describe("payment input validation", () => {
  it("converts decimal currency to integer cents", () =>
    expect(centsFromAmount("129.99")).toBe(12999));
  it("rejects non-positive and non-numeric amounts", () => {
    expect(() => centsFromAmount(0)).toThrow();
    expect(() => centsFromAmount("nope")).toThrow();
  });
  it("requires UUID tenant and invoice identifiers", () =>
    expect(
      checkoutSchema.safeParse({
        organizationId: "x",
        invoiceId: "y",
        idempotencyKey: "checkout-key-123",
      }).success,
    ).toBe(false));
  it("defaults checkout purpose to the remaining balance", () =>
    expect(
      checkoutSchema.parse({
        organizationId: "11111111-1111-4111-8111-111111111111",
        invoiceId: "22222222-2222-4222-8222-222222222222",
        idempotencyKey: "checkout-key-123",
      }).purpose,
    ).toBe("remaining"));
});
