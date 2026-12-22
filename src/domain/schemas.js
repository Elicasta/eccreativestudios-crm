import { z } from "zod";

export const inquirySchema = z
  .object({
    organization: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    form: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    idempotencyKey: z.string().min(12).max(160),
    firstName: z.string().trim().min(1).max(80),
    lastName: z.string().trim().max(80).optional(),
    email: z.email().max(254),
    phone: z.string().trim().max(40).optional(),
    service: z.string().trim().max(120).optional(),
    desiredDate: z.string().trim().max(80).optional(),
    location: z.string().trim().max(200).optional(),
    message: z.string().trim().max(5000).optional(),
    source: z.string().trim().max(80).optional(),
    website: z.string().max(0).optional(),
  })
  .strict();

export const checkoutSchema = z.object({
  organizationId: z.uuid(),
  invoiceId: z.uuid(),
  idempotencyKey: z.string().min(12).max(160),
  purpose: z.enum(["deposit", "remaining", "full"]).default("remaining"),
});

export const zelleReportSchema = z.object({
  organizationId: z.uuid(),
  invoiceId: z.uuid(),
  requestId: z.uuid(),
  purpose: z.enum(["deposit", "remaining", "full"]),
  confirmationNote: z.string().trim().max(500).optional(),
});

export function centsFromAmount(value) {
  const cents = Math.round(Number(value) * 100);
  if (!Number.isSafeInteger(cents) || cents < 1)
    throw new Error("Invalid monetary amount.");
  return cents;
}
