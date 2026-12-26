import assert from "node:assert/strict";
import test from "node:test";

import { canClaimHeavy, claimLane, inNightWindow, pickJob, qualityFor } from "../src/schedule.js";

const config = {
  timezone: "America/New_York",
  nightWindowStart: "23:00",
  nightWindowEnd: "07:00",
  minFreeVramMb: 2500,
  minFreeRamMb: 1800,
};

test("night window wraps midnight in New York", () => {
  assert.equal(inNightWindow(new Date("2026-12-27T04:30:00Z"), config), true);
  assert.equal(inNightWindow(new Date("2026-12-26T18:00:00Z"), config), false);
});

test("daytime claims realtime lane only", () => {
  assert.equal(claimLane(new Date("2026-12-26T18:00:00Z"), config), "realtime");
  assert.equal(claimLane(new Date("2026-12-27T04:30:00Z"), config), "all");
});

test("chat goes ahead of a brief and heavy jobs wait for resources", () => {
  const jobs = [
    { job_type: "generate_brief", lane: "batch", priority: 40, run_now: false },
    { job_type: "concierge_reply", lane: "realtime", priority: 10, run_now: false },
  ];
  const picked = pickJob(jobs, {
    night: false,
    enabled: ["concierge_reply", "generate_brief"],
    heavyBusy: false,
    resources: { freeVramMb: 8000, freeRamMb: 4000, gpuBusy: false },
    config,
  });
  assert.equal(picked.job_type, "concierge_reply");
  assert.equal(
    canClaimHeavy({ freeVramMb: 1000, freeRamMb: 4000, gpuBusy: false }, config),
    false,
  );
});

test("run now uses fast quality even at night", () => {
  assert.equal(qualityFor({ job_type: "generate_brief", run_now: true }, true), "fast");
  assert.equal(qualityFor({ job_type: "generate_brief", run_now: false }, true), "high");
});
