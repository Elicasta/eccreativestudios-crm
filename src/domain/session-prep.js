export const SESSION_PREP_STATUSES = [
  "locked",
  "unlocked",
  "collecting",
  "generating",
  "in_review",
  "published",
];

export const BRIEF_SECTIONS = [
  "concept",
  "shot_list",
  "mood_board",
  "color_palette",
  "wardrobe",
  "thank_you",
  "from_studio",
];

export const AI_JOB_TYPES = [
  "concierge_reply",
  "analyze_inspo",
  "embed",
  "generate_brief",
  "regenerate_section",
  "concept_image",
];

export const AI_JOB_PRIORITY = {
  concierge_reply: 10,
  analyze_inspo: 20,
  embed: 30,
  generate_brief: 40,
  regenerate_section: 40,
  concept_image: 90,
};

export const HEAVY_JOB_TYPES = new Set([
  "analyze_inspo",
  "generate_brief",
  "regenerate_section",
  "concept_image",
]);

export const DEFAULT_AI_SETTINGS = {
  provider: "local",
  cloudFallbackEnabled: false,
  textModel: "qwen3:8b",
  visionModel: "qwen2.5vl:7b",
  embeddingModel: "nomic-embed-text",
  imageEmbeddingModel: "nomic-embed-text",
  conceptImagesEnabled: false,
  heartbeatTimeoutMinutes: 5,
  nightWindowStart: "23:00",
  nightWindowEnd: "07:00",
  nightTimezone: "America/New_York",
  dayTextModel: "qwen3:8b",
  dayVisionModel: "qwen2.5vl:7b",
  nightTextModel: "qwen3:8b",
  nightVisionModel: "qwen2.5vl:7b",
  maxImagesPerBrief: 6,
  morningSummaryHour: 7,
  twoStepApproval: false,
  thankYou:
    "Thank you for choosing Emma Cast Creative to capture this season of your life. We do not take it lightly that you would entrust the care of your memories to us. We are so grateful you are here.",
  thankYouSignature: "Emma + Eli",
  conciergeFaq:
    "Wear comfortable clothes you feel like yourself in. Soft layers and natural textures photograph well. Arrive a few minutes early. Bring water, a hairbrush, and anything that matters to your family. Session timing follows the light we planned together.",
  conciergePolicies:
    "The concierge can help with wardrobe, timing, and what to bring. Prices, invoices, and booking changes are handled by Emma or Eli.",
};

export function isSessionPrepUnlocked({
  override,
  depositPaid,
  hasSessionDate,
} = {}) {
  if (override === "locked") return false;
  if (override === "unlocked") return true;
  return Boolean(depositPaid && hasSessionDate);
}

export function depositPaidFromInvoices(invoices = [], projectId) {
  const projectInvoices = invoices.filter(
    (invoice) => invoice.project_id === projectId && invoice.status === "paid",
  );
  if (projectInvoices.some((invoice) => invoice.kind === "deposit")) return true;
  const hasDepositInvoice = invoices.some(
    (invoice) => invoice.project_id === projectId && invoice.kind === "deposit",
  );
  return !hasDepositInvoice && projectInvoices.length > 0;
}

export function hasSessionDate({ project, appointments = [] } = {}) {
  if (project?.start_at) return true;
  return appointments.some(
    (item) =>
      item.project_id === project?.id && item.status === "scheduled" && item.starts_at,
  );
}

export function workerIsOnline(heartbeat, timeoutMinutes = 5, now = Date.now()) {
  if (!heartbeat?.last_seen_at) return false;
  const age = now - new Date(heartbeat.last_seen_at).getTime();
  return age <= timeoutMinutes * 60 * 1000;
}

export function localAiStatus(heartbeat, timeoutMinutes = 5, now = Date.now()) {
  if (!workerIsOnline(heartbeat, timeoutMinutes, now)) return "offline";
  if (heartbeat.status === "paused") return "paused";
  if (heartbeat.status === "busy" || heartbeat.running_job_type) return "busy";
  return "online";
}

export function sanitizeConciergeReply(text) {
  const value = String(text || "").trim();
  const priceLike =
    /\$\s?\d|\b\d+\s?(usd|dollars)\b|\bprice[sd]?\b|\bpackage cost\b|\bhow much\b/i;
  if (priceLike.test(value) && /\$\s?\d|\b\d{2,}\b/.test(value)) {
    return "Emma or Eli will follow up with you about pricing and booking details.";
  }
  return value.slice(0, 4000);
}

export function conciergeNeedsStaffFollowUp(text) {
  return /\b(price|pricing|cost|invoice|reschedule|cancel|booking|package)\b/i.test(
    String(text || ""),
  );
}

export function defaultBriefSections({ thankYou, signature } = {}) {
  return {
    concept: {
      title: "Our Concept",
      paragraphs: [
        "A natural, unhurried session shaped around the way your family already moves together.",
      ],
      moodWords: ["Warm", "Candid", "Soft"],
    },
    shot_list: { shots: [] },
    mood_board: { images: [], conceptTextures: [] },
    color_palette: { swatches: [], wardrobeGuidance: "" },
    wardrobe: { tips: [] },
    thank_you: {
      body:
        thankYou ||
        DEFAULT_AI_SETTINGS.thankYou,
      signature: signature || DEFAULT_AI_SETTINGS.thankYouSignature,
    },
    from_studio: { sessions: [] },
  };
}

export function nameForHex(hex) {
  const value = String(hex || "").replace("#", "");
  if (value.length !== 6) return "Studio tone";
  const r = parseInt(value.slice(0, 2), 16);
  const g = parseInt(value.slice(2, 4), 16);
  const b = parseInt(value.slice(4, 6), 16);
  if (r > 200 && g > 180 && b > 160) return "Warm linen";
  if (r > 140 && g < 90 && b < 70) return "Berry clay";
  if (g > r && g > b) return "Garden green";
  if (r > 180 && g > 140 && b < 120) return "Honey light";
  if (r < 60 && g < 60 && b < 60) return "Soft charcoal";
  return "Session tone";
}

export function publicAiSettings(settings = {}) {
  const merged = { ...DEFAULT_AI_SETTINGS, ...(settings.ai || {}), ...(settings.sessionPrep || {}) };
  return {
    provider: merged.provider === "cloud" ? "cloud" : "local",
    cloudFallbackEnabled: Boolean(merged.cloudFallbackEnabled),
    textModel: merged.textModel || DEFAULT_AI_SETTINGS.textModel,
    visionModel: merged.visionModel || DEFAULT_AI_SETTINGS.visionModel,
    embeddingModel: merged.embeddingModel || DEFAULT_AI_SETTINGS.embeddingModel,
    conceptImagesEnabled: Boolean(merged.conceptImagesEnabled),
    heartbeatTimeoutMinutes: Number(merged.heartbeatTimeoutMinutes || 5),
    nightWindowStart: merged.nightWindowStart || DEFAULT_AI_SETTINGS.nightWindowStart,
    nightWindowEnd: merged.nightWindowEnd || DEFAULT_AI_SETTINGS.nightWindowEnd,
    nightTimezone: merged.nightTimezone || DEFAULT_AI_SETTINGS.nightTimezone,
    dayTextModel: merged.dayTextModel || merged.textModel || DEFAULT_AI_SETTINGS.dayTextModel,
    dayVisionModel: merged.dayVisionModel || merged.visionModel || DEFAULT_AI_SETTINGS.dayVisionModel,
    nightTextModel: merged.nightTextModel || DEFAULT_AI_SETTINGS.nightTextModel,
    nightVisionModel: merged.nightVisionModel || DEFAULT_AI_SETTINGS.nightVisionModel,
    maxImagesPerBrief: Number(merged.maxImagesPerBrief || 6),
    morningSummaryHour: Number(merged.morningSummaryHour || 7),
    thankYou: merged.thankYou || DEFAULT_AI_SETTINGS.thankYou,
    thankYouSignature: merged.thankYouSignature || DEFAULT_AI_SETTINGS.thankYouSignature,
    conciergeFaq: merged.conciergeFaq || DEFAULT_AI_SETTINGS.conciergeFaq,
    conciergePolicies: merged.conciergePolicies || DEFAULT_AI_SETTINGS.conciergePolicies,
  };
}
