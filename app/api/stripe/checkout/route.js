import { jsonError, jsonOk, noStoreHeaders, routeError } from "@/lib/api";
import { centsFromAmount, checkoutSchema } from "@/domain/schemas";
import { getServerEnv } from "@/lib/env";
import { requireUser } from "@/lib/supabase/auth";
import { getStripe } from "@/lib/stripe";
import { isDocumentStaging } from "@/lib/document-staging";
import { paymentRouteForSlug } from "@/features/client-documents/workflow.mjs";

export async function POST(request) {
  try {
    const parsed = checkoutSchema.safeParse(await request.json());
    if (!parsed.success)
      return jsonError("Invalid checkout request.", 422, "validation_error");
    const input = parsed.data;
    const { supabase } = await requireUser();
    const { data: invoice, error } = await supabase
      .from("invoices")
      .select(
        "id, number, status, currency, balance_due, contact:contacts!inner(id, first_name, last_name, email)",
      )
      .eq("organization_id", input.organizationId)
      .eq("id", input.invoiceId)
      .is("deleted_at", null)
      .single();
    if (error || !invoice)
      return jsonError("Invoice not found.", 404, "not_found");
    if (isDocumentStaging()) {
    const {data:organization,error:organizationError}=await supabase.from("organizations").select("slug").eq("id",input.organizationId).is("deleted_at",null).single();
    if(organizationError||!organization)return jsonError("Organization not found.",404,"not_found");
    if(paymentRouteForSlug(organization.slug)==="pixieset")return jsonError("EC Creative Studios payments are handled by Pixieset. Contact the studio for your verified payment link.",409,"pixieset_payment_required");
    }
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

    const amount = centsFromAmount(invoice.balance_due);
    if (!Number.isSafeInteger(amount) || amount < 50)
      return jsonError(
        "The invoice balance is not valid for card payment.",
        422,
        "invalid_amount",
      );
    const env = getServerEnv();
    const appUrl = env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    const stripe = getStripe();
    const session = await stripe.checkout.sessions.create(
      {
        mode: "payment",
        customer_email: invoice.contact.email || undefined,
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: invoice.currency.toLowerCase(),
              unit_amount: amount,
              product_data: { name: `Invoice ${invoice.number}` },
            },
          },
        ],
        metadata: {
          organization_id: input.organizationId,
          invoice_id: invoice.id,
        },
        payment_intent_data: {
          metadata: {
            organization_id: input.organizationId,
            invoice_id: invoice.id,
          },
        },
        success_url: `${appUrl}/payments/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${appUrl}/payments/cancelled?invoice=${invoice.id}`,
      },
      {
        idempotencyKey: `checkout:${input.organizationId}:${input.invoiceId}:${input.idempotencyKey}`,
      },
    );
    return jsonOk(
      { checkoutUrl: session.url, sessionId: session.id },
      201,
      noStoreHeaders(),
    );
  } catch (error) {
    return routeError(error);
  }
}
