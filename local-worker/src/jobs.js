import { generateConceptImages } from "./comfy.js";
import { ollamaChat, ollamaEmbed } from "./ollama.js";
import { qualityFor } from "./schedule.js";

function modelsFor(config, quality) {
  return {
    text: quality === "high" ? config.nightTextModel : config.dayTextModel,
    vision: quality === "high" ? config.nightVisionModel : config.dayVisionModel,
  };
}

export async function runJob(job, { config, night, mock }) {
  const quality = qualityFor(job, night);
  const models = modelsFor(config, quality);
  const keepAlive = job.job_type === "concierge_reply" ? "5m" : "0";

  if (job.job_type === "concierge_reply") {
    const text = await ollamaChat({
      baseUrl: config.ollamaUrl,
      model: models.text,
      keepAlive,
      mock,
      messages: [
        {
          role: "system",
          content: `You are EC Concierge. ${job.payload?.policies || ""} FAQ: ${job.payload?.faq || ""} Never quote prices or change bookings. If asked, say Emma or Eli will follow up.`,
        },
        { role: "user", content: job.payload?.message || "" },
      ],
    });
    return { text, createTask: Boolean(job.payload?.createTask) };
  }

  if (job.job_type === "analyze_inspo") {
    const caption = await ollamaChat({
      baseUrl: config.ollamaUrl,
      model: models.vision,
      keepAlive: "0",
      mock,
      messages: [
        {
          role: "user",
          content: "Describe this inspiration image in one sentence for a photoshoot brief. Do not mention prices.",
        },
      ],
    });
    return { caption, analysis: { quality, summary: caption } };
  }

  if (job.job_type === "embed") {
    const embedding = await ollamaEmbed({
      baseUrl: config.ollamaUrl,
      model: config.embeddingModel,
      prompt: job.payload?.caption || job.payload?.title || "session inspiration",
      mock,
    });
    return { embedding };
  }

  if (job.job_type === "concept_image") {
    const images = await generateConceptImages({
      comfyUrl: config.comfyUrl,
      prompt: job.payload?.prompt || "soft natural photoshoot texture, linen and garden light",
      pipeline: config.imagePipeline,
      quality,
      count: quality === "high" ? 4 : 1,
      mock,
    });
    return { images, quality };
  }

  const drafts = quality === "high" ? 3 : 1;
  const candidates = [];
  for (let index = 0; index < drafts; index += 1) {
    const text = await ollamaChat({
      baseUrl: config.ollamaUrl,
      model: models.text,
      keepAlive: index === drafts - 1 ? "0" : "2m",
      mock,
      messages: [
        {
          role: "system",
          content:
            "Write a photoshoot brief as JSON with keys concept, shot_list, mood_board, color_palette, wardrobe, thank_you, from_studio. Keep it natural and unpriced.",
        },
        {
          role: "user",
          content: JSON.stringify({
            notes: job.payload?.notes || {},
            projectName: job.payload?.projectName,
            draft: index + 1,
          }),
        },
      ],
    });
    candidates.push(text);
  }
  let chosen = candidates[0];
  if (quality === "high" && candidates.length > 1) {
    chosen = await ollamaChat({
      baseUrl: config.ollamaUrl,
      model: models.text,
      keepAlive: "0",
      mock,
      messages: [
        {
          role: "system",
          content: "Pick the best photoshoot brief draft. Return only that draft JSON.",
        },
        { role: "user", content: candidates.join("\n\n---\n\n") },
      ],
    });
  }
  let sections;
  try {
    sections = JSON.parse(chosen);
  } catch {
    sections = {
      concept: {
        title: "Our Concept",
        paragraphs: [String(chosen).slice(0, 600)],
        moodWords: ["Warm", "Candid", "Soft"],
      },
      shot_list: { shots: [] },
      mood_board: { images: [], conceptTextures: [] },
      color_palette: { swatches: [], wardrobeGuidance: "" },
      wardrobe: { tips: [] },
      thank_you: { body: "Thank you for trusting us with this season.", signature: "Emma + Eli" },
      from_studio: { sessions: [] },
    };
  }
  return { sections, quality, drafts: candidates.length };
}
