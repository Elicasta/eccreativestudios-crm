import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const middleware = fs.readFileSync(path.join(root, "middleware.js"), "utf8");
const portal = fs.readFileSync(
  path.join(root, "src/features/platform/ClientPortal.jsx"),
  "utf8",
);
const demo = fs.readFileSync(path.join(root, "app/demo/page.jsx"), "utf8");

describe("CRM and client portal isolation", () => {
  it("routes the portal hostname to a separate application surface", () => {
    expect(middleware).toContain("NEXT_PUBLIC_PORTAL_URL");
    expect(middleware).toContain('NextResponse.rewrite(new URL("/portal"');
    expect(middleware).toContain('path.startsWith("/portal")');
  });

  it("does not import CRM actions or navigation into the client portal", () => {
    expect(portal).not.toContain("ProductionWorkspace");
    expect(portal).not.toContain("moveOpportunity");
    expect(portal).not.toContain("Internal note");
    expect(portal).toContain("Client portal");
  });

  it("disables the local prototype in production by default", () => {
    expect(demo).toContain('process.env.NODE_ENV === "production"');
    expect(demo).toContain('process.env.ENABLE_DEMO !== "true"');
  });
});
