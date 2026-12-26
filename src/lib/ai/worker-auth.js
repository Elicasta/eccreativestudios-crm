import "server-only";

import { sha256 } from "@/lib/crypto";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export function readWorkerToken(request) {
  const header = request.headers.get("authorization") || "";
  if (!header.startsWith("Bearer ")) return "";
  return header.slice(7).trim();
}

export async function requireAiWorker(request) {
  const token = readWorkerToken(request);
  if (!token || token.length < 24) {
    const error = new Error("Unauthorized.");
    error.status = 401;
    throw error;
  }
  const admin = createSupabaseAdminClient();
  const { data: credential } = await admin
    .from("ai_worker_credentials")
    .select("id, organization_id, revoked_at")
    .eq("token_hash", sha256(token))
    .is("revoked_at", null)
    .maybeSingle();
  if (!credential) {
    const error = new Error("Unauthorized.");
    error.status = 401;
    throw error;
  }
  const { data: allowed } = await admin.rpc("consume_rate_limit", {
    rate_key: `ai-worker:${credential.id}`,
    allowed_requests: 120,
    window_seconds: 60,
  });
  if (allowed === false) {
    const error = new Error("Please slow down.");
    error.status = 429;
    throw error;
  }
  await admin
    .from("ai_worker_credentials")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", credential.id);
  return { admin, credential, organizationId: credential.organization_id };
}

export function mintWorkerToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const token = `ecw_${Buffer.from(bytes).toString("base64url")}`;
  return { token, tokenHash: sha256(token), tokenPrefix: token.slice(0, 10) };
}
