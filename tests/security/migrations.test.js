import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
const sql = fs
  .readdirSync(migrationsDir)
  .sort()
  .map((name) => fs.readFileSync(path.join(migrationsDir, name), "utf8"))
  .join("\n");

describe("database security contract", () => {
  it("enables RLS on identity, tenant, and backend-only tables", () => {
    expect(sql).toContain(
      "alter table public.profiles enable row level security",
    );
    expect(sql).toContain(
      "alter table public.organizations enable row level security",
    );
    expect(sql).toContain(
      "alter table public.organization_members enable row level security",
    );
    expect(sql).toContain(
      "alter table public.webhook_events enable row level security",
    );
    expect(sql).toContain(
      "alter table public.idempotency_keys enable row level security",
    );
    expect(sql).toContain(
      "alter table public.api_rate_limits enable row level security",
    );
  });

  it("keeps trusted payment and worker RPCs service-role only", () => {
    expect(sql).toMatch(
      /record_verified_stripe_payment[\s\S]+auth\.role\(\) <> 'service_role'/,
    );
    expect(sql).toContain(
      "revoke all on function public.record_verified_stripe_payment",
    );
    expect(sql).toContain(
      "revoke all on function public.claim_automation_runs",
    );
    expect(sql).toContain("revoke all on function public.consume_rate_limit");
    expect(sql).toContain("studio_verify_zelle_payment");
    expect(sql).toContain("Owner or admin verification required");
    expect(sql).toMatch(
      /studio_record_stripe_payment[\s\S]+grant execute on function public.studio_record_stripe_payment[\s\S]+to service_role/,
    );
  });

  it("isolates unified payment tables and keeps Zelle verification human-only", () => {
    expect(sql).toContain("alter table public.studio_payment_settings enable row level security");
    expect(sql).toContain("alter table public.studio_zelle_reports enable row level security");
    expect(sql).toContain("awaiting bank verification");
    expect(sql).toContain("Test mode requires a DEMO- bank reference");
    expect(sql).toContain("Pixieset collection is limited to EC Creative Studios");
    expect(sql).toContain("studio_payment_reservations");
    expect(sql).toContain("create or replace function studio_document_private.test_reference_guard()");
    expect(sql).toContain("Reserve Zelle before reporting a payment");
    expect(sql).toContain("ledger_applied");
  });

  it("has uniqueness boundaries for every external retry surface", () => {
    expect(sql).toContain("unique (provider, provider_event_id)");
    expect(sql).toContain("unique (organization_id, deduplication_key)");
    expect(sql).toContain("messages_idempotency_unique");
    expect(sql).toContain("unique (organization_id, idempotency_key)");
  });

  it("prevents assigned team members from being double booked", () => {
    expect(sql).toMatch(
      /exclude using gist[\s\S]+tstzrange\(starts_at, ends_at/,
    );
  });

  it("rejects cross-organization parent references and invalid assignees", () => {
    expect(sql).toContain(
      "create or replace function public.assert_parent_organization",
    );
    expect(sql).toContain("cross-organization reference rejected");
    expect(sql).toContain(
      "create or replace function public.assert_assigned_member",
    );
  });

  it("gives portal users only contact-scoped, client-safe records", () => {
    expect(sql).toContain("create policy contacts_portal_select");
    expect(sql).toContain("direction <> 'internal'");
    expect(sql).toContain("visibility = 'client'");
    expect(sql).toContain("public.is_portal_contact");
    expect(sql).not.toMatch(
      /messages_portal_select[\s\S]{0,250}direction = 'internal'/,
    );
  });

  it("keeps lifecycle transitions in role-checked database functions", () => {
    expect(sql).toContain("public.staff_create_proposal");
    expect(sql).toContain("public.staff_create_contract");
    expect(sql).toContain("public.staff_create_invoice");
    expect(sql).toContain("public.next_document_number");
    expect(sql).toContain("document_counters");
  });
});
