import { describe, expect, it } from "vitest";

import { calendarWindow, studioDate } from "../../src/features/eccs/lib/dates.js";
import {
  buildDemoHref,
  isDemoMutation,
  parseDemoRoute,
} from "../../src/features/eccs/lib/demo-route.js";
import {
  inquiryFilterCounts,
  inquiryMatchesFilter,
} from "../../src/features/eccs/lib/inquiries.js";
import { formatStatus, statusTone } from "../../src/features/eccs/lib/status.js";
import { studioIdentity } from "../../src/features/eccs/lib/studio.js";
import {
  CONTRACT_TEMPLATE_NAMES,
  WEDDING_CONTRACT_MODULES,
  contractTemplateForSession,
} from "../../src/features/eccs/lib/templates.js";
import {
  canDeleteContract,
  canDeleteInvoice,
  canDeleteQuote,
  createInitialState,
  crmReducer,
} from "../../src/features/eccs/lib/crm.js";

describe("demo status labels", () => {
  it("turns raw lifecycle codes into readable labels", () => {
    expect(formatStatus("awaiting_schedule")).toBe("Awaiting Schedule");
    expect(formatStatus("planning")).toBe("Planning");
    expect(formatStatus("contract_pending")).toBe("Contract Pending");
    expect(formatStatus("portal_access")).toBe("Portal Access");
    expect(formatStatus("converted")).toBe("Converted");
    expect(formatStatus("partially_paid")).toBe("Partially Paid");
    expect(statusTone("paid")).toBe("done");
  });
});

describe("demo fixtures", () => {
  it("places the studio and sample leads in Miami with dates around today", () => {
    const state = createInitialState();
    const daniel = state.inquiries.find((entry) => entry.name === "Daniel Andersson");
    expect(state.studioSettings.studioLocation).toBe("Miami, FL");
    expect(studioIdentity(state.studioSettings).place).toContain("Miami, FL");
    expect(daniel.location).toBe("Coral Gables, FL");
    expect(daniel.phone.startsWith("(305)")).toBe(true);
    expect(state.inquiries.some((entry) => entry.phone.includes("214"))).toBe(false);
    expect(state.clients.some((entry) => entry.phone.includes("214"))).toBe(false);
    expect(daniel.desiredDate).toBe(studioDate(24));
    expect(state.availability.map((entry) => entry.date)).toEqual([
      studioDate(4),
      studioDate(8),
      studioDate(12),
    ]);
    expect(calendarWindow(1)[0].isToday).toBe(true);
    expect(calendarWindow(1)[0].key).toBe(studioDate(0));
  });

  it("uses one contract template list and a populated wedding agreement", () => {
    const state = createInitialState();
    expect(state.contractTemplates).toEqual(CONTRACT_TEMPLATE_NAMES);
    expect(state.contractTemplates).toContain("Wedding Photography Contract");
    expect(WEDDING_CONTRACT_MODULES.length).toBeGreaterThan(0);
    expect(contractTemplateForSession("Wedding")).toBe(
      "Wedding Photography Contract",
    );
    expect(contractTemplateForSession("Maternity Session")).toBe(
      "Maternity Session Contract",
    );
    const thomas = state.contracts.find((entry) =>
      entry.templateName.includes("Wedding"),
    );
    expect(thomas.templateName).toBe("Wedding Photography Contract");
  });
});

describe("safe deletes", () => {
  it("refuses signed contracts, accepted quotes, and paid invoices", () => {
    const state = createInitialState();
    const accepted = state.quotes.find((entry) => entry.status === "accepted");
    const signed = state.contracts.find((entry) => entry.status === "signed");
    const paid = state.invoices.find((entry) => entry.status === "paid");
    expect(canDeleteQuote(accepted)).toBe(false);
    expect(canDeleteContract(signed)).toBe(false);
    expect(canDeleteInvoice(paid)).toBe(false);
    expect(crmReducer(state, { type: "delete_quote", quoteId: accepted.id }).quotes).toHaveLength(state.quotes.length);
    expect(crmReducer(state, { type: "delete_contract", contractId: signed.id }).contracts).toHaveLength(state.contracts.length);
    expect(crmReducer(state, { type: "delete_invoice", invoiceId: paid.id }).invoices).toHaveLength(state.invoices.length);

    const sent = state.quotes.find((entry) => entry.status === "sent");
    const next = crmReducer(state, { type: "delete_quote", quoteId: sent.id });
    expect(next.quotes.some((entry) => entry.id === sent.id)).toBe(false);
  });
});

describe("inquiry filters", () => {
  it("keeps follow-up separate from in-progress leads", () => {
    const inquiries = [
      { status: "new" },
      { status: "approved" },
      { status: "follow_up" },
      { status: "sent" },
      { status: "converted" },
      { status: "lost" },
    ];
    const counts = inquiryFilterCounts(inquiries);
    expect(inquiryMatchesFilter(inquiries[1], "followup")).toBe(false);
    expect(counts.followup).toBe(2);
    expect(counts.approved).toBe(1);
    expect(
      counts.new + counts.approved + counts.followup + counts.converted + counts.lost,
    ).toBe(counts.all);
  });
});

describe("demo routes", () => {
  it("keeps /demo and deep links addressable", () => {
    expect(parseDemoRoute(new URL("http://localhost/demo"))).toMatchObject({
      active: true,
      app: "admin",
      page: "dashboard",
      clientId: null,
    });
    expect(buildDemoHref({ app: "admin", page: "dashboard" })).toBe("/demo");
    expect(
      buildDemoHref({
        app: "admin",
        page: "pipeline",
        clientId: "client_sarah",
      }),
    ).toBe("/demo/pipeline?client=client_sarah");
    expect(
      parseDemoRoute(
        new URL("http://localhost/demo/portal/messages?client=client_sarah"),
      ),
    ).toMatchObject({
      app: "client",
      page: "messages",
      clientId: "client_sarah",
    });
    expect(parseDemoRoute(new URL("http://localhost/login")).active).toBe(false);
    expect(
      buildDemoHref({
        app: "admin",
        page: "pipeline",
        workspace: "story",
        clientId: "client_thomas",
      }),
    ).toBe("/demo/pipeline?workspace=story&client=client_thomas");
    expect(
      parseDemoRoute(new URL("http://localhost/demo?workspace=all")),
    ).toMatchObject({ workspace: "all", page: "dashboard" });
  });

  it("blocks demo mutations and leaves reads alone", () => {
    expect(
      isDemoMutation({
        pathname: "/demo",
        method: "POST",
        url: "/api/push/subscribe",
      }),
    ).toBe(true);
    expect(
      isDemoMutation({
        pathname: "/demo/pipeline",
        method: "GET",
        url: "/api/link-preview?url=https://example.com",
      }),
    ).toBe(false);
    expect(
      isDemoMutation({
        pathname: "/",
        method: "POST",
        url: "/api/inquiries",
      }),
    ).toBe(false);
  });
});
