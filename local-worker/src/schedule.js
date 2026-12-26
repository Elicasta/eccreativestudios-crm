export const REALTIME = ["concierge_reply", "analyze_inspo"];
export const HEAVY = ["analyze_inspo", "embed", "generate_brief", "regenerate_section", "concept_image"];

export function parseHm(value) {
  const [h, m] = String(value || "00:00").split(":").map(Number);
  return h * 60 + m;
}

export function zonedMinutes(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return (
    Number(parts.find((part) => part.type === "hour")?.value || 0) * 60 +
    Number(parts.find((part) => part.type === "minute")?.value || 0)
  );
}

export function inNightWindow(date, config) {
  const now = zonedMinutes(date, config.timezone || "America/New_York");
  const start = parseHm(config.nightWindowStart || "23:00");
  const end = parseHm(config.nightWindowEnd || "07:00");
  if (start === end) return true;
  if (start < end) return now >= start && now < end;
  return now >= start || now < end;
}

export function claimLane(date, config) {
  return inNightWindow(date, config) ? "all" : "realtime";
}

export function qualityFor(job, night) {
  if (job.run_now) return "fast";
  if (night && !REALTIME.includes(job.job_type)) return "high";
  return "fast";
}

export function canClaimHeavy(resources, config) {
  if (!resources) return false;
  if (resources.gpuBusy) return false;
  if ((resources.freeVramMb ?? 0) < (config.minFreeVramMb || 2500)) return false;
  if ((resources.freeRamMb ?? 0) < (config.minFreeRamMb || 1800)) return false;
  return true;
}

export function pickJob(jobs, { night, enabled, heavyBusy, resources, config }) {
  const ranked = [...jobs]
    .filter((job) => enabled.includes(job.job_type))
    .filter((job) => job.run_now || night || REALTIME.includes(job.job_type) || job.lane === "realtime")
    .sort((a, b) => Number(b.run_now) - Number(a.run_now) || a.priority - b.priority);
  const chat = ranked.find((job) => job.job_type === "concierge_reply");
  if (chat) return chat;
  if (heavyBusy) return null;
  for (const job of ranked) {
    if (HEAVY.includes(job.job_type) && !canClaimHeavy(resources, config)) continue;
    return job;
  }
  return null;
}
