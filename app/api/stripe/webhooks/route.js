import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { requireServerEnv } from "@/lib/env";
import { getStripe } from "@/lib/stripe";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export async function POST(request) {
  try {
    const signature = request.headers.get("stripe-signature");
    if (!signature)
      return jsonError("Missing Stripe signature.", 400, "missing_signature");
    const env = requireServerEnv("STRIPE_WEBHOOK_SECRET");
    const stripe = getStripe();
    const event = stripe.webhooks.constructEvent(
      await request.text(),
      signature,
      env.STRIPE_WEBHOOK_SECRET,
    );
    const supabase = createSupabaseAdminClient();
    const organizationId = event.data.object?.metadata?.organization_id || null;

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
        const paymentIntent = await stripe.paymentIntents.retrieve(
          String(session.payment_intent),
          { expand: ["latest_charge"] },
        );
        const chargeId =
          typeof paymentIntent.latest_charge === "string"
            ? paymentIntent.latest_charge
            : paymentIntent.latest_charge?.id || null;
        const { error: recordError } = await supabase.rpc(
          "record_verified_stripe_payment",
          {
            org_id: orgId,
            target_invoice_id: invoiceId,
            payment_intent_id: paymentIntent.id,
            charge_id: chargeId,
            amount_received: paymentIntent.amount_received / 100,
            currency_code: paymentIntent.currency,
            paid_timestamp: new Date(event.created * 1000).toISOString(),
          },
        );
        if (recordError) throw recordError;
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
