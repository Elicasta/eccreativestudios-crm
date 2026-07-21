import "server-only";

import Stripe from "stripe";

import { requireServerEnv } from "@/lib/env";

let stripeClient;

export function getStripe() {
  if (stripeClient) return stripeClient;
  const env = requireServerEnv("STRIPE_SECRET_KEY");
  stripeClient = new Stripe(env.STRIPE_SECRET_KEY, {
    maxNetworkRetries: 2,
    timeout: 20_000,
  });
  return stripeClient;
}
