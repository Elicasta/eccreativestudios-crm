import { jsonError, jsonOk, noStoreHeaders } from "@/lib/api";
import { getServerEnv } from "@/lib/env";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const env = getServerEnv();
  const configured = Boolean(
    env.NEXT_PUBLIC_SUPABASE_URL &&
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
    env.SUPABASE_SERVICE_ROLE_KEY,
  );
  if (!configured)
    return jsonError(
      "Service is not configured.",
      503,
      "not_configured",
      noStoreHeaders(),
    );
  try {
    const supabase = createSupabaseAdminClient();
    const { error } = await supabase
      .from("organizations")
      .select("id", { head: true, count: "exact" })
      .limit(1);
    if (error) throw error;
    return jsonOk(
      { status: "healthy", database: "reachable" },
      200,
      noStoreHeaders(),
    );
  } catch {
    return jsonError(
      "Service is temporarily unavailable.",
      503,
      "unhealthy",
      noStoreHeaders(),
    );
  }
}
