export async function generateConceptImages({
  comfyUrl,
  prompt,
  pipeline = "auto",
  quality = "fast",
  count = 3,
  mock = false,
}) {
  if (mock) {
    return Array.from({ length: count }, (_, index) => ({
      label: `Concept candidate ${index + 1}`,
      pipeline: quality === "high" ? "qwen-image-or-sdxl-refiner" : "sdxl",
      prompt,
    }));
  }
  const workflow =
    quality === "high"
      ? pipeline === "sdxl"
        ? "sdxl-refiner-upscale"
        : "qwen-image-or-flux"
      : "sdxl-fast";
  const queued = await fetch(`${comfyUrl}/prompt`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      prompt: {
        note: `EC AI Server ${workflow}`,
        text: prompt,
      },
    }),
  });
  if (!queued.ok) throw new Error("ComfyUI is unavailable");
  return [{ label: "ComfyUI candidate", pipeline: workflow, prompt }];
}
