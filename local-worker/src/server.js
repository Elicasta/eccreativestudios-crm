import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runJob } from "./jobs.js";
import { listLoadedModels, unloadOllama } from "./ollama.js";
import { readResources } from "./resources.js";
import { claimLane, inNightWindow, pickJob } from "./schedule.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const configPath = process.env.EC_AI_CONFIG || path.join(root, "..", "config.json");
const mockFlag = process.argv.includes("--mock");

function loadConfig() {
  const fallback = JSON.parse(fs.readFileSync(path.join(root, "..", "config.example.json"), "utf8"));
  if (!fs.existsSync(configPath)) return { ...fallback, mock: mockFlag || fallback.mock };
  return { ...fallback, ...JSON.parse(fs.readFileSync(configPath, "utf8")), mock: mockFlag };
}

const state = {
  config: loadConfig(),
  paused: false,
  draining: false,
  connected: false,
  lastHeartbeat: null,
  queue: [],
  running: null,
  errors: [],
  resources: null,
  loadedModels: [],
  chatWarmUntil: 0,
};

function logError(error) {
  state.errors.unshift({ at: new Date().toISOString(), message: String(error.message || error).slice(0, 300) });
  state.errors = state.errors.slice(0, 20);
}

async function crm(pathname, body) {
  if (state.config.mock) {
    if (pathname.endsWith("/heartbeat")) return { ok: true, data: { queueDepth: state.queue.length, settings: {} } };
    if (pathname.endsWith("/claim")) return { ok: true, data: { jobs: [] } };
    return { ok: true, data: {} };
  }
  const response = await fetch(`${state.config.crmUrl}${pathname}`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${state.config.workerToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(body || {}),
  });
  const json = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(json.error?.message || `CRM ${response.status}`);
  return json;
}

async function heartbeat() {
  state.resources = await readResources({ mock: state.config.mock });
  state.loadedModels = await listLoadedModels(state.config.ollamaUrl, state.config.mock);
  const night = inNightWindow(new Date(), state.config);
  const payload = {
    status: state.paused ? "paused" : state.running ? "busy" : "online",
    runningJobType: state.running?.job_type || null,
    gpu: {
      name: state.resources.gpuName,
      freeVramMb: state.resources.freeVramMb,
      totalVramMb: state.resources.totalVramMb,
      busy: state.resources.gpuBusy,
    },
    ram: { freeMb: state.resources.freeRamMb, totalMb: state.resources.totalRamMb },
    loadedModels: state.loadedModels,
    paused: state.paused,
    enabledJobTypes: state.config.enabledJobTypes,
    maxConcurrency: state.config.maxConcurrency,
    night,
  };
  const result = await crm("/api/ai-worker/heartbeat", payload);
  state.connected = true;
  state.lastHeartbeat = new Date().toISOString();
  if (result.data?.settings) {
    state.config.nightWindowStart = result.data.settings.nightWindowStart || state.config.nightWindowStart;
    state.config.nightWindowEnd = result.data.settings.nightWindowEnd || state.config.nightWindowEnd;
    state.config.maxImagesPerBrief = result.data.settings.maxImagesPerBrief || state.config.maxImagesPerBrief;
  }
}

async function loop() {
  if (state.paused || state.running) return;
  const night = inNightWindow(new Date(), state.config);
  const claimed = await crm("/api/ai-worker/claim", {
    workerName: "ec-ai-server",
    allowedTypes: state.config.enabledJobTypes,
    waitMs: night ? 2000 : 8000,
    claimLane: claimLane(new Date(), state.config),
  });
  const jobs = claimed.data?.jobs || [];
  state.queue = jobs;
  const job = pickJob(jobs, {
    night,
    enabled: state.config.enabledJobTypes,
    heavyBusy: Boolean(state.running),
    resources: state.resources,
    config: state.config,
  });
  if (!job) return;
  if (state.draining && job.job_type !== "concierge_reply") return;
  state.running = job;
  try {
    const result = await runJob(job, { config: state.config, night, mock: state.config.mock });
    if (job.job_type === "concierge_reply") {
      state.chatWarmUntil = Date.now() + 5 * 60 * 1000;
      await crm("/api/ai-worker/progress", { jobId: job.id, partialText: result.text });
    }
    await crm("/api/ai-worker/complete", { jobId: job.id, result });
  } catch (error) {
    logError(error);
    await crm("/api/ai-worker/fail", { jobId: job.id, error: error.message }).catch(() => null);
  } finally {
    state.running = null;
    if (Date.now() > state.chatWarmUntil) {
      await unloadOllama(state.config.ollamaUrl, state.config.dayTextModel);
      await unloadOllama(state.config.ollamaUrl, state.config.dayVisionModel);
    }
  }
}

function dashboardHtml() {
  return `<!doctype html>
<html><head><meta charset="utf-8"><title>EC AI Server</title>
<style>
body{font-family:Georgia,serif;background:#F5F0E7;color:#213029;margin:0;padding:24px}
.card{background:#fff;border:1px solid #DED5C8;border-radius:16px;padding:16px;margin:12px 0}
button{border-radius:999px;border:0;background:#213029;color:#fff;padding:8px 14px;margin-right:8px}
.muted{color:#737A75;font-size:13px}
</style></head>
<body>
<h1>EC AI Server</h1>
<p class="muted">Local dashboard. CRM secrets are never shown here.</p>
<div class="card" id="status">Loading…</div>
<div class="card">
<button onclick="post('/pause')">Pause</button>
<button onclick="post('/resume')">Resume</button>
<button onclick="post('/drain')">Drain</button>
</div>
<script>
async function refresh(){
  const data = await fetch('/status').then(r=>r.json());
  const gpu = data.resources || {};
  document.getElementById('status').innerHTML = \`
    <p><strong>CRM:</strong> \${data.connected ? 'connected' : 'offline'} · last heartbeat \${data.lastHeartbeat || '—'}</p>
    <p><strong>Night window:</strong> \${data.nightWindow || '11:00 PM–7:00 AM America/New_York'} · \${data.night ? 'open' : 'daytime realtime'}</p>
    <p><strong>GPU:</strong> \${gpu.gpuName || '—'} · free VRAM \${gpu.freeVramMb ?? '—'} MB</p>
    <p><strong>RAM:</strong> free \${gpu.freeRamMb ?? '—'} MB of \${gpu.totalRamMb ?? '—'} MB</p>
    <p><strong>Running:</strong> \${data.running ? data.running.type : 'idle'}</p>
    <p><strong>Queue:</strong></p>
    <ul>\${(data.queueDetail || data.queue || []).map(item => '<li>'+ (item.label || item) +'</li>').join('') || '<li>Empty</li>'}</ul>
  \`;
}
async function post(path){ await fetch(path,{method:'POST'}); refresh(); }
refresh(); setInterval(refresh, 2000);
</script>
</body></html>`;
}

const server = http.createServer(async (req, res) => {
  if (req.url === "/") {
    res.writeHead(200, { "content-type": "text/html" });
    res.end(dashboardHtml());
    return;
  }
  if (req.url === "/status") {
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        connected: state.connected,
        lastHeartbeat: state.lastHeartbeat,
        paused: state.paused,
        draining: state.draining,
        running: state.running ? { id: state.running.id, type: state.running.job_type } : null,
        queue: state.queue.map((job) => job.job_type),
        queueDetail: state.queue.map((job) => ({
          type: job.job_type,
          label: `${job.job_type.replaceAll("_", " ")} · ${job.eta_label || (job.lane === "batch" ? "queued for tonight" : "queued")}`,
        })),
        nightWindow: `${state.config.nightWindowStart || "23:00"}–${state.config.nightWindowEnd || "07:00"} ${state.config.timezone || "America/New_York"}`,
        resources: state.resources,
        loadedModels: state.loadedModels,
        errors: state.errors,
        night: inNightWindow(new Date(), state.config),
        enabledJobTypes: state.config.enabledJobTypes,
        maxConcurrency: state.config.maxConcurrency,
      }),
    );
    return;
  }
  if (req.method === "POST" && req.url === "/pause") state.paused = true;
  if (req.method === "POST" && req.url === "/resume") {
    state.paused = false;
    state.draining = false;
  }
  if (req.method === "POST" && req.url === "/drain") state.draining = true;
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: true }));
});

server.listen(state.config.dashboardPort || 8787, state.config.dashboardHost || "127.0.0.1", () => {
  console.log(`EC AI Server dashboard on http://${state.config.dashboardHost}:${state.config.dashboardPort}`);
});

setInterval(() => heartbeat().catch((error) => {
  state.connected = false;
  logError(error);
}), 15000);
if (!state.config.mock) setInterval(() => loop().catch(logError), 2500);
if (state.config.mock) {
  state.connected = true;
  state.lastHeartbeat = new Date().toISOString();
  state.queue = [
    { job_type: "concierge_reply", lane: "realtime", eta_label: "queued" },
    { job_type: "generate_brief", lane: "batch", eta_label: "queued for tonight" },
  ];
}
heartbeat().catch(logError);
