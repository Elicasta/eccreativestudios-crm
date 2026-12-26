# EC AI Server

This is the dedicated local AI app for the Legion Go. It pulls jobs from the CRM over outbound HTTPS, runs them against Ollama and ComfyUI, and posts results back. The Legion does not need inbound ports, Tailscale Funnel, or the Supabase service-role key.

The machine is offline during this build, so the worker and tests run against mocks. Install on the Legion when it is back.

## What it does

- Priority: concierge chat, then inspo analysis, then embeddings, then briefs, then optional concept images.
- One GPU-heavy job at a time.
- Daytime realtime lane: chat and quick inspo tagging.
- Night window, default 11:00 PM-7:00 AM America/New_York: brief generation, section regeneration, portfolio embeddings, concept images.
- Night jobs use the high-quality preset: larger models if configured, multiple drafts, and a self-critique pass.
- Concept images stay off unless enabled. High-quality mode prefers Qwen-Image or FLUX if ComfyUI has them, otherwise SDXL with more steps.
- Resource guardrails: `nvidia-smi` free VRAM, free RAM, and GPU utilization. It backs off when Story Studio, ComfyUI, or VoiceStudio are busy.
- Chat keeps `qwen3:8b` warm for a few minutes. Other models unload with `keep_alive`.
- Dashboard on `http://127.0.0.1:8787`. Share that port on the tailnet yourself if you want. The dashboard never shows the worker token.

## Windows setup

1. Install Node.js 20 or newer.
2. Install Ollama and pull the models that fit 16 GB VRAM and 12.7 GB RAM:

```powershell
ollama pull qwen3:8b
ollama pull qwen2.5vl:7b
ollama pull nomic-embed-text
```

`gemma3:12b` is optional and only if it fits beside the other apps. Prefer 7-8B models.

3. Keep ComfyUI at `http://127.0.0.1:8188` if you want concept images. Qwen Image 2.1 can be used by the high-quality night pipeline when that workflow is installed.
4. Copy `config.example.json` to `config.json`. Set `crmUrl` to the staff CRM URL and `workerToken` to the token from CRM Settings. Rotate the token in Settings if it is ever exposed.
5. Start it:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

6. Install the logon task, which also restarts the app if it crashes:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-task.ps1
```

7. Open `http://127.0.0.1:8787` to pause, resume, drain, and watch GPU, RAM, queue, and errors.

## Mock test while the Legion is offline

```powershell
npm test
npm run mock
```

## Models

- Day text: `qwen3:8b`
- Day vision: `qwen2.5vl:7b`
- Night: same defaults, or a larger model if you confirm it fits
- Embeddings: `nomic-embed-text` on the vision caption. CLIP-style image embeddings are optional later if a small CLIP model fits.
- Images: ComfyUI, optional

## Security

The worker token can only claim and complete AI jobs for its organization. Image downloads use short-lived signed URLs. Do not put the service-role key on this machine.
