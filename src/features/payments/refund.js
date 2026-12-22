import "server-only";

import { requireOrganizationMembership } from "@/lib/supabase/auth";
import { getStripe } from "@/lib/stripe";
import { isDocumentStaging } from "@/lib/document-staging";
import { stripeKeyMode } from "@/lib/stripe-mode";
import { assertHumanPaymentActor } from "@/features/payments/ledger.mjs";

export async function refundStripePayment({
  organizationId,
  invoiceId,
  paymentIntentId,
  amountCents,
}) {
  const { supabase, membership } = await requireOrganizationMembership(
    organizationId,
    ["owner", "admin"],
  );
  assertHumanPaymentActor(membership.role);
  if (isDocumentStaging() && stripeKeyMode() !== "test")
    return { error: { message: "Staging refunds require Stripe test mode." } };
  if (!paymentIntentId || !Number.isSafeInteger(amountCents) || amountCents < 1)
    return { error: { message: "Invalid refund request." } };
  const { data: payment } = await supabase
    .from("payments")
    .select("id,invoice_id,amount,stripe_payment_intent_id,status")
    .eq("organization_id", organizationId)
    .eq("invoice_id", invoiceId)
    .eq("stripe_payment_intent_id", paymentIntentId)
    .maybeSingle();
  if (!payment || payment.status !== "succeeded")
    return { error: { message: "Verified Stripe payment not found." } };
  const stripe = getStripe();
  await stripe.refunds.create(
    {
      payment_intent: paymentIntentId,
      amount: amountCents,
      metadata: { organization_id: organizationId, invoice_id: invoiceId },
    },
    { idempotencyKey: `refund:${organizationId}:${paymentIntentId}:${amountCents}` },
  );
  return {};
}
