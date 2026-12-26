import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { allowedWorkspaces, REVIEW_ROLES, STAFF_ROLES } from "../../src/lib/workspaces.js";

const root = process.cwd();
const sql = fs
  .readdirSync(path.join(root, "supabase/migrations"))
  .sort()
  .map((name) => fs.readFileSync(path.join(root, "supabase/migrations", name), "utf8"))
  .join("\n");
const invite = fs.readFileSync(path.join(root, "app/settings/actions.js"), "utf8");
const staffSelect = sql.match(/create policy %I_member_select[\s\S]+?;/)?.[0] || sql;

describe("brief reviewer permissions", () => {
  it("adds a Brief Reviewer role that can enter the review workspace", () => {
    expect(sql).toContain("alter type public.app_role add value if not exists 'brief_reviewer'");
    expect(REVIEW_ROLES).toContain("brief_reviewer");
    expect(STAFF_ROLES).not.toContain("brief_reviewer");
    expect(allowedWorkspaces([{ role: "brief_reviewer", organizations: { id: "eccs" } }])).toHaveLength(1);
    expect(invite).toContain("brief_reviewer");
  });

  it("lets a Brief Reviewer publish briefs without reading invoices or payments", () => {
    expect(sql).toContain("staff_review_brief");
    expect(sql).toContain("photoshoot_briefs_reviewer_update");
    expect(sql).toContain("'invoices'");
    expect(sql).toContain("'payments'");
    expect(staffSelect).toContain("owner");
    expect(staffSelect).not.toContain("brief_reviewer");
    expect(sql).not.toMatch(/create policy invoices_reviewer/);
    expect(sql).not.toMatch(/create policy payments_reviewer/);
  });

  it("keeps worker tokens and settings away from Brief Reviewers", () => {
    expect(sql).toContain("ai_worker_credentials_admin_select");
    expect(sql).toMatch(/ai_worker_credentials_admin_select[\s\S]{0,180}owner/);
    expect(sql).not.toMatch(/ai_worker_credentials_admin_select[\s\S]{0,180}brief_reviewer/);
  });
});
