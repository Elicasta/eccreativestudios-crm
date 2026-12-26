export async function ollamaChat({ baseUrl, model, messages, keepAlive = "0", mock = false }) {
  if (mock) {
    return `Mock reply from ${model}: I can help with wardrobe, timing, and what to bring. Emma or Eli will follow up on pricing or booking changes.`;
  }
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, messages, stream: false, keep_alive: keepAlive }),
  });
  if (!response.ok) throw new Error(`Ollama chat failed: ${response.status}`);
  const body = await response.json();
  return body.message?.content || "";
}

export async function ollamaEmbed({ baseUrl, model, prompt, mock = false }) {
  if (mock) return Array.from({ length: 8 }, (_, index) => (prompt.length + index) / 10);
  const response = await fetch(`${baseUrl}/api/embeddings`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model, prompt }),
  });
  if (!response.ok) throw new Error(`Ollama embed failed: ${response.status}`);
  const body = await response.json();
  return body.embedding || [];
}

export async function unloadOllama(baseUrl, model) {
  try {
    await fetch(`${baseUrl}/api/generate`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model, prompt: "", keep_alive: 0 }),
    });
  } catch {
    // Best-effort unload.
  }
}

export async function listLoadedModels(baseUrl, mock = false) {
  if (mock) return [];
  try {
    const response = await fetch(`${baseUrl}/api/ps`);
    const body = await response.json();
    return (body.models || []).map((model) => model.name);
  } catch {
    return [];
  }
}
