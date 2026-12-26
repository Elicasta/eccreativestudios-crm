import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const sql = fs
  .readdirSync(path.join(root, "supabase/migrations"))
  .sort()
  .map((name) => fs.readFileSync(path.join(root, "supabase/migrations", name), "utf8"))
  .join("\n");
const middleware = fs.readFileSync(path.join(root, "middleware.js"), "utf8");
const portal = fs.readFileSync(path.join(root, "src/features/platform/ClientPortal.jsx"), "utf8");
const workerAuth = fs.readFileSync(path.join(root, "src/lib/ai/worker-auth.js"), "utf8");
const claim = fs.readFileSync(path.join(root, "app/api/ai-worker/claim/route.js"), "utf8");

describe("session prep security contract", () => {
  it("enables RLS and keeps clients on their own inspo and published briefs", () => {
    expect(sql).toContain("alter table public.session_prep_inspo enable row level security");
    expect(sql).toContain("session_prep_inspo_portal_select");
    expect(sql).toContain("photoshoot_briefs_portal_select");
    expect(sql).toContain("status = 'published' and public.is_portal_contact");
    expect(sql).toContain("public.is_portal_contact(organization_id, contact_id)");
  });

  it("keeps worker claim and enqueue service-role only", () => {
    expect(sql).toContain("claim_ai_jobs");
    expect(sql).toContain("grant execute on function public.claim_ai_jobs");
    expect(sql).toContain("revoke all on function public.enqueue_ai_job");
    expect(workerAuth).toContain("token_hash");
    expect(workerAuth).toContain("consume_rate_limit");
    expect(claim).toContain("requireAiWorker");
    expect(claim).not.toContain("SUPABASE_SERVICE_ROLE_KEY");
  });

  it("keeps staff CRM routes off the portal host", () => {
    expect(middleware).toContain("NEXT_PUBLIC_PORTAL_URL");
    expect(middleware).toContain('path.startsWith("/portal")');
    expect(middleware).toContain("/api/ai-worker");
    expect(portal).not.toContain("StaffSessionPrep");
    expect(portal).not.toContain("rotateAiWorkerToken");
  });
});
