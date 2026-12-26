export const REALTIME_JOB_TYPES = ["concierge_reply", "analyze_inspo"];
export const BATCH_JOB_TYPES = [
  "embed",
  "generate_brief",
  "regenerate_section",
  "concept_image",
];

export function jobLane(jobType, runNow = false) {
  if (runNow) return "realtime";
  return REALTIME_JOB_TYPES.includes(jobType) ? "realtime" : "batch";
}

export function parseHm(value) {
  const [hours, minutes] = String(value || "00:00").split(":").map(Number);
  return hours * 60 + minutes;
}

export function zonedMinutes(date, timeZone = "America/New_York") {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === "hour")?.value || 0);
  const minute = Number(parts.find((part) => part.type === "minute")?.value || 0);
  return hour * 60 + minute;
}

export function inNightWindow(
  date = new Date(),
  { start = "23:00", end = "07:00", timeZone = "America/New_York" } = {},
) {
  const now = zonedMinutes(date, timeZone);
  const from = parseHm(start);
  const to = parseHm(end);
  if (from === to) return true;
  if (from < to) return now >= from && now < to;
  return now >= from || now < to;
}

export function claimLaneForNow(date, settings = {}, runNowPending = false) {
  if (runNowPending) return "all";
  return inNightWindow(date, {
    start: settings.nightWindowStart,
    end: settings.nightWindowEnd,
    timeZone: settings.nightTimezone,
  })
    ? "all"
    : "realtime";
}

export function qualityForJob(job, night) {
  if (job?.run_now || job?.quality === "fast") return "fast";
  if (night && (job?.lane === "batch" || BATCH_JOB_TYPES.includes(job?.job_type)))
    return "high";
  return job?.quality || "fast";
}

export function etaLabel(job, night) {
  if (job?.status === "running") return "running";
  if (job?.run_now) return "run now";
  if (job?.lane === "batch" && !night) return "queued for tonight";
  if (job?.lane === "batch" && night) return "queued for overnight batch";
  return "queued";
}

export function pickNextJob(jobs, { night, enabledTypes, heavyBusy }) {
  const allowed = jobs
    .filter((job) => enabledTypes.includes(job.job_type))
    .filter((job) => job.run_now || night || job.lane === "realtime" || REALTIME_JOB_TYPES.includes(job.job_type))
    .sort((a, b) => {
      if (Boolean(b.run_now) !== Boolean(a.run_now)) return a.run_now ? -1 : 1;
      return (a.priority || 50) - (b.priority || 50);
    });
  for (const job of allowed) {
    const heavy = ["analyze_inspo", "generate_brief", "regenerate_section", "concept_image", "embed"].includes(
      job.job_type,
    );
    if (heavy && heavyBusy) continue;
    if (job.job_type === "concierge_reply") return job;
    if (!heavyBusy) return job;
  }
  return allowed.find((job) => job.job_type === "concierge_reply") || null;
}

export function morningSummaryDue(date, { hour = 7, timeZone = "America/New_York" } = {}) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Number(parts.find((part) => part.type === "hour")?.value || 0) === hour;
}
