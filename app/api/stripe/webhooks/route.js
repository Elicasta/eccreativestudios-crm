import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { requireServerEnv } from "@/lib/env";
import { getStripe } from "@/lib/stripe";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { stripeMethodFromWallet } from "@/features/payments/ledger.mjs";
import { isDocumentStaging } from "@/lib/document-staging";
import { stripeKeyMode } from "@/lib/stripe-mode";

function metadataOf(object) {
  return object?.metadata || object?.payment_intent?.metadata || {};
}

export async function POST(request) {
  try {
    const signature = request.headers.get("stripe-signature");
    if (!signature)
      return jsonError("Missing Stripe signature.", 400, "missing_signature");
    const env = requireServerEnv("STRIPE_WEBHOOK_SECRET");
    if (isDocumentStaging() && stripeKeyMode() !== "test")
      return jsonError("Staging accepts Stripe test-mode events only.", 503, "stripe_test_mode_required");
    const stripe = getStripe();
    const event = stripe.webhooks.constructEvent(
      await request.text(),
      signature,
      env.STRIPE_WEBHOOK_SECRET,
    );
    if (isDocumentStaging() && event.livemode !== false)
      return jsonError("Live Stripe events are forbidden in staging.", 400, "live_event_blocked");
    const supabase = createSupabaseAdminClient();
    const organizationId =
      event.data.object?.metadata?.organization_id ||
      event.data.object?.payment_intent?.metadata?.organization_id ||
      null;

    const { error: eventInsertError } = await supabase
      .from("webhook_events")
      .insert({
        provider: "stripe",
        provider_event_id: event.id,
        event_type: event.type,
        organization_id: organizationId,
        payload: event,
      });
    if (eventInsertError?.code === "23505") {
      const { data: existingEvent } = await supabase
        .from("webhook_events")
        .select("status")
        .eq("provider", "stripe")
        .eq("provider_event_id", event.id)
        .single();
      if (existingEvent?.status === "processed")
        return jsonOk(
          { received: true, duplicate: true },
          200,
          noStoreHeaders(),
        );
    }
    if (eventInsertError && eventInsertError.code !== "23505")
      throw eventInsertError;

    try {
      if (event.type === "checkout.session.completed") {
        const session = event.data.object;
        const invoiceId = session.metadata?.invoice_id;
        const orgId = session.metadata?.organization_id;
        if (!invoiceId || !orgId || !session.payment_intent)
          throw new Error("Stripe checkout metadata is incomplete.");
        if (session.payment_status && session.payment_status !== "paid")
          throw new Error("Checkout session is not paid.");
        const paymentIntent = await stripe.paymentIntents.retrieve(
          String(session.payment_intent),
          { expand: ["latest_charge"] },
        );
        const charge =
          typeof paymentIntent.latest_charge === "string"
            ? null
            : paymentIntent.latest_charge;
        const chargeId =
          typeof paymentIntent.latest_charge === "string"
            ? paymentIntent.latest_charge
            : paymentIntent.latest_charge?.id || null;
        const wallet =
          charge?.payment_method_details?.card?.wallet?.type ||
          (paymentIntent.payment_method_types?.includes("link") ? "link" : null);
        const expected = Number(session.metadata?.amount_cents || 0);
        if (expected && paymentIntent.amount_received !== expected)
          throw new Error("Stripe amount does not match the checkout request.");
        const { error: recordError } = await supabase.rpc(
          "studio_record_stripe_payment",
          {
            org_id: orgId,
            target_invoice_id: invoiceId,
            payment_intent_id: paymentIntent.id,
            charge_id: chargeId,
            amount_received: paymentIntent.amount_received / 100,
            currency_code: paymentIntent.currency,
            paid_timestamp: new Date(event.created * 1000).toISOString(),
            method_name: stripeMethodFromWallet(wallet),
            payment_purpose: session.metadata?.purpose || "remaining",
          },
        );
        if (recordError) throw recordError;
      }
      if (
        event.type === "payment_intent.payment_failed" ||
        event.type === "checkout.session.async_payment_failed"
      ) {
        const object = event.data.object;
        const meta = metadataOf(object);
        if (meta.organization_id && meta.invoice_id) {
          const { error } = await supabase.rpc("studio_record_stripe_payment_failure", {
            org_id: meta.organization_id,
            target_invoice_id: meta.invoice_id,
            payment_intent_id: object.payment_intent || object.id,
            failure_message: object.last_payment_error?.message || event.type,
          });
          if (error) throw error;
        }
      }
      if (event.type === "checkout.session.expired") {
        const session = event.data.object;
        if (session?.id) {
          const { error } = await supabase.rpc("studio_expire_stripe_reservation", {
            session_id: session.id,
          });
          if (error) throw error;
        }
      }
      if (event.type === "charge.refunded" || event.type === "refund.updated" || event.type === "refund.created") {
        const object = event.data.object;
        const charge =
          event.type === "charge.refunded"
            ? object
            : object.charge
              ? await stripe.charges.retrieve(
                  typeof object.charge === "string" ? object.charge : object.charge.id,
                  { expand: ["refunds"] },
                )
              : null;
        const paymentIntentId =
          typeof (charge?.payment_intent || object.payment_intent) === "string"
            ? charge?.payment_intent || object.payment_intent
            : (charge?.payment_intent || object.payment_intent)?.id;
        let orgId = charge?.metadata?.organization_id || object.metadata?.organization_id || null;
        if (!orgId && paymentIntentId) {
          const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
          orgId = intent.metadata?.organization_id || null;
        }
        if (paymentIntentId && orgId) {
          const refunds =
            event.type === "charge.refunded"
              ? charge.refunds?.data?.length
                ? charge.refunds.data
                : (
                    await stripe.refunds.list({
                      charge: charge.id,
                      limit: 100,
                    })
                  ).data
              : [object];
          if (!refunds.length) throw new Error("Stripe refund evidence is incomplete.");
          for (const refund of refunds) {
            if (!refund?.id || !Number.isSafeInteger(refund.amount))
              throw new Error("Stripe refund evidence is incomplete.");
            const { error } = await supabase.rpc("studio_record_stripe_refund", {
              org_id: orgId,
              payment_intent_id: paymentIntentId,
              refund_id: refund.id,
              amount_refunded: refund.amount / 100,
              refund_status: refund.status || "succeeded",
            });
            if (error) throw error;
          }
        }
      }
      if (
        event.type === "charge.dispute.created" ||
        event.type === "charge.dispute.updated" ||
        event.type === "charge.dispute.closed"
      ) {
        const dispute = event.data.object;
        const paymentIntentId =
          typeof dispute.payment_intent === "string"
            ? dispute.payment_intent
            : dispute.payment_intent?.id;
        let orgId = dispute.metadata?.organization_id || null;
        if (!orgId && paymentIntentId) {
          const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
          orgId = intent.metadata?.organization_id || null;
        }
        if (paymentIntentId && orgId) {
          const { error } = await supabase.rpc("studio_record_stripe_dispute", {
            org_id: orgId,
            payment_intent_id: paymentIntentId,
            dispute_id: dispute.id,
            dispute_status: dispute.status,
            dispute_amount: Number.isSafeInteger(dispute.amount) ? dispute.amount / 100 : null,
          });
          if (error) throw error;
        }
      }
      await supabase
        .from("webhook_events")
        .update({
          status: "processed",
          processed_at: new Date().toISOString(),
          attempts: 1,
        })
        .eq("provider_event_id", event.id);
    } catch (processingError) {
      await supabase
        .from("webhook_events")
        .update({
          status: "failed",
          attempts: 1,
          last_error: String(processingError.message || processingError).slice(
            0,
            2000,
          ),
        })
        .eq("provider_event_id", event.id);
      throw processingError;
    }
    return jsonOk({ received: true }, 200, noStoreHeaders());
  } catch (error) {
    if (error?.type === "StripeSignatureVerificationError")
      return jsonError("Invalid Stripe signature.", 400, "invalid_signature");
    return routeError(error);
  }
}
