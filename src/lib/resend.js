import "server-only";

import { Resend } from "resend";

import { requireServerEnv } from "@/lib/env";

let resendClient;

export function getResend() {
  if (resendClient) return resendClient;
  const env = requireServerEnv("RESEND_API_KEY");
  resendClient = new Resend(env.RESEND_API_KEY);
  return resendClient;
}
