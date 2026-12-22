import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { centsFromAmount, checkoutSchema } from "@/domain/schemas";
import { getServerEnv } from "@/lib/env";
import { requireUser } from "@/lib/supabase/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe";
import { isDocumentStaging } from "@/lib/document-staging";
import { stagingStripeAllowed } from "@/lib/stripe-mode";
import { dollarsToCents, payableCents } from "@/features/payments/ledger.mjs";

export async function POST(request) {
  try {
    const parsed = checkoutSchema.safeParse(await request.json());
    if (!parsed.success)
      return jsonError("Invalid checkout request.", 422, "validation_error");
    const input = parsed.data;
    if (isDocumentStaging() && !stagingStripeAllowed({ staging: true }))
      return jsonError(
        "Stripe test-mode keys are required before staging checkout can start.",
        503,
        "stripe_test_mode_required",
      );
    const { supabase } = await requireUser();
    const { data: invoice, error } = await supabase
      .from("invoices")
      .select(
        "id, number, status, currency, total, amount_paid, balance_due, contact_id, organization_id",
      )
      .eq("organization_id", input.organizationId)
      .eq("id", input.invoiceId)
      .is("deleted_at", null)
      .single();
    if (error || !invoice)
      return jsonError("Invoice not found.", 404, "not_found");
    const { data: contact } = await supabase
      .from("contacts")
      .select("id, first_name, last_name, email")
      .eq("id", invoice.contact_id)
      .eq("organization_id", input.organizationId)
      .maybeSingle();
    if (
      !["open", "partially_paid", "past_due"].includes(invoice.status) ||
      Number(invoice.balance_due) <= 0
    ) {
      return jsonError(
        "This invoice does not have a payable balance.",
        409,
        "invoice_not_payable",
      );
    }

    const { data: workflow } = await supabase
      .from("studio_invoice_workflows")
      .select("state, snapshot, route")
      .eq("invoice_id", invoice.id)
      .eq("organization_id", input.organizationId)
      .maybeSingle();
    if (workflow && workflow.state !== "open")
      return jsonError(
        "Studio approval is required before payment.",
        409,
        "invoice_not_open",
      );

    let amount;
    try {
      amount = payableCents({
        totalCents: dollarsToCents(invoice.total),
        amountPaidCents: dollarsToCents(invoice.amount_paid),
        depositCents: Number(workflow?.snapshot?.depositCents || 0),
        purpose: input.purpose,
      });
    } catch (amountError) {
      return jsonError(amountError.message, 409, "invalid_purpose");
    }
    if (!Number.isSafeInteger(amount) || amount < 50)
      return jsonError(
        "The invoice balance is not valid for card payment.",
        422,
        "invalid_amount",
      );
    if (amount > centsFromAmount(invoice.balance_due))
      return jsonError(
        "The requested amount exceeds the outstanding balance.",
        409,
        "overpayment_blocked",
      );

    const env = getServerEnv();
    const appUrl = isDocumentStaging() ? new URL(request.url).origin : (env.NEXT_PUBLIC_APP_URL || "http://localhost:3000");
    const stripe = getStripe();
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        customer_email: contact?.email || undefined,
        payment_method_types: ["card", "link"],
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: invoice.currency.toLowerCase(),
              unit_amount: amount,
              product_data: {
                name: `Invoice ${invoice.number} · ${input.purpose}`,
              },
            },
          },
        ],
        metadata: {
          organization_id: input.organizationId,
          invoice_id: invoice.id,
          purpose: input.purpose,
          amount_cents: String(amount),
        },
        payment_intent_data: {
          metadata: {
            organization_id: input.organizationId,
            invoice_id: invoice.id,
            purpose: input.purpose,
            amount_cents: String(amount),
          },
        },
        success_url: `${appUrl}/payments/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${appUrl}/payments/cancelled?invoice=${invoice.id}`,
      },
      {
        idempotencyKey: `checkout:${input.organizationId}:${input.invoiceId}:${input.purpose}:${input.idempotencyKey}`,
      },
    );
    try {
      const admin = createSupabaseAdminClient();
      await admin.from("studio_checkout_sessions").insert({
        organization_id: input.organizationId,
        invoice_id: invoice.id,
        purpose: input.purpose,
        amount_cents: amount,
        stripe_session_id: session.id,
        status: "open",
      });
    } catch {
      // Ledger uniqueness still lives on the verified webhook. A missing staging
      // table must not invent a paid invoice.
    }
    return jsonOk(
      { checkoutUrl: session.url, sessionId: session.id, amountCents: amount },
      201,
      noStoreHeaders(),
    );
  } catch (error) {
    return routeError(error);
  }
}
