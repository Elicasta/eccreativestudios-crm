import { describe, expect, it } from "vitest";

import {
  claimLaneForNow,
  etaLabel,
  inNightWindow,
  jobLane,
  pickNextJob,
  qualityForJob,
} from "../../src/domain/ai-schedule.js";
import {
  conciergeNeedsStaffFollowUp,
  isSessionPrepUnlocked,
  localAiStatus,
  sanitizeConciergeReply,
} from "../../src/domain/session-prep.js";

describe("session prep unlock", () => {
  it("unlocks only when the deposit is paid and a session date exists", () => {
    expect(isSessionPrepUnlocked({ depositPaid: true, hasSessionDate: true })).toBe(true);
    expect(isSessionPrepUnlocked({ depositPaid: true, hasSessionDate: false })).toBe(false);
    expect(isSessionPrepUnlocked({ override: "unlocked", depositPaid: false, hasSessionDate: false })).toBe(true);
    expect(isSessionPrepUnlocked({ override: "locked", depositPaid: true, hasSessionDate: true })).toBe(false);
  });
});

describe("concierge guardrails", () => {
  it("never returns a priced reply", () => {
    expect(sanitizeConciergeReply("The session is $450.")).toMatch(/Emma or Eli/);
    expect(conciergeNeedsStaffFollowUp("Can we reschedule the booking?")).toBe(true);
  });
});

describe("local AI schedule", () => {
  it("holds batch jobs until the New York night window", () => {
    expect(jobLane("generate_brief")).toBe("batch");
    expect(jobLane("concierge_reply")).toBe("realtime");
    expect(inNightWindow(new Date("2026-12-27T04:30:00Z"))).toBe(true);
    expect(claimLaneForNow(new Date("2026-12-26T18:00:00Z"))).toBe("realtime");
    expect(etaLabel({ lane: "batch", status: "pending" }, false)).toBe("queued for tonight");
    expect(qualityForJob({ lane: "batch", run_now: true }, true)).toBe("fast");
  });

  it("lets chat go ahead of a brief", () => {
    const job = pickNextJob(
      [
        { job_type: "generate_brief", lane: "batch", priority: 40 },
        { job_type: "concierge_reply", lane: "realtime", priority: 10 },
      ],
      { night: false, enabledTypes: ["concierge_reply", "generate_brief"], heavyBusy: false },
    );
    expect(job.job_type).toBe("concierge_reply");
  });

  it("reports local AI offline after the heartbeat timeout", () => {
    expect(localAiStatus({ last_seen_at: new Date(Date.now() - 10 * 60 * 1000).toISOString() }, 5)).toBe("offline");
    expect(localAiStatus({ last_seen_at: new Date().toISOString(), status: "busy" }, 5)).toBe("busy");
  });
});
