export function stripeKeyMode(secret = process.env.STRIPE_SECRET_KEY) {
  if (!secret) return "missing";
  if (secret.startsWith("sk_test_")) return "test";
  if (secret.startsWith("sk_live_")) return "live";
  return "unknown";
}

export function stagingStripeAllowed({
  staging = false,
  secret = process.env.STRIPE_SECRET_KEY,
  webhookSecret = process.env.STRIPE_WEBHOOK_SECRET,
} = {}) {
  if (!staging) return Boolean(secret);
  return stripeKeyMode(secret) === "test" && Boolean(webhookSecret);
}
