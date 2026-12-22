import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { checkoutSchema } from "@/domain/schemas";
import { getServerEnv } from "@/lib/env";
import { requireUser } from "@/lib/supabase/auth";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/stripe";
import { isDocumentStaging } from "@/lib/document-staging";
import { stagingStripeAllowed } from "@/lib/stripe-mode";
import { reservationIdempotencyKey } from "@/features/payments/reservations.mjs";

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

    const { data: reservation, error: reserveError } = await supabase.rpc(
      "studio_reserve_invoice_payment",
      {
        target_invoice_id: invoice.id,
        payment_channel: "stripe",
        payment_purpose: input.purpose,
      },
    );
    if (reserveError || !reservation)
      return jsonError(
        reserveError?.message || "The invoice payment could not be reserved.",
        409,
        "reservation_failed",
      );
    if (reservation.checkout_url && reservation.stripe_session_id)
      return jsonOk(
        {
          checkoutUrl: reservation.checkout_url,
          sessionId: reservation.stripe_session_id,
          amountCents: reservation.amount_cents,
          reservationId: reservation.id,
        },
        200,
        noStoreHeaders(),
      );

    const env = getServerEnv();
    const appUrl = isDocumentStaging()
      ? new URL(request.url).origin
      : env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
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
              unit_amount: reservation.amount_cents,
              product_data: {
                name: `Invoice ${invoice.number} · ${reservation.purpose}`,
              },
            },
          },
        ],
        metadata: {
          organization_id: input.organizationId,
          invoice_id: invoice.id,
          purpose: reservation.purpose,
          amount_cents: String(reservation.amount_cents),
          reservation_id: reservation.id,
        },
        payment_intent_data: {
          metadata: {
            organization_id: input.organizationId,
            invoice_id: invoice.id,
            purpose: reservation.purpose,
            amount_cents: String(reservation.amount_cents),
            reservation_id: reservation.id,
          },
        },
        success_url: `${appUrl}/payments/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${appUrl}/payments/cancelled?invoice=${invoice.id}`,
      },
      { idempotencyKey: reservationIdempotencyKey(reservation.id) },
    );
    const admin = createSupabaseAdminClient();
    const { data: attached, error: attachError } = await admin.rpc(
      "studio_attach_checkout_session",
      {
        reservation_id: reservation.id,
        session_id: session.id,
        session_url: session.url,
        session_expires_at: session.expires_at
          ? new Date(session.expires_at * 1000).toISOString()
          : reservation.expires_at,
      },
    );
    if (attachError || !attached?.checkout_url)
      return jsonError(
        attachError?.message || "Checkout session could not be persisted.",
        500,
        "session_persist_failed",
      );
    return jsonOk(
      {
        checkoutUrl: attached.checkout_url,
        sessionId: attached.stripe_session_id,
        amountCents: attached.amount_cents,
        reservationId: attached.id,
      },
      201,
      noStoreHeaders(),
    );
  } catch (error) {
    return routeError(error);
  }
}
