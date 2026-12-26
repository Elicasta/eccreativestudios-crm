import "server-only";

import { publicAiSettings } from "@/domain/session-prep";
import { getServerEnv } from "@/lib/env";

export function resolveAiRoute({ organization, heartbeat, now = Date.now() }) {
  const settings = publicAiSettings(organization?.settings || {});
  const timeout = settings.heartbeatTimeoutMinutes;
  const lastSeen = heartbeat?.last_seen_at
    ? now - new Date(heartbeat.last_seen_at).getTime()
    : Infinity;
  const localOnline = lastSeen <= timeout * 60 * 1000 && heartbeat?.status !== "offline";
  if (settings.provider === "local" && localOnline) {
    return { mode: "local", reason: "worker_online" };
  }
  const env = getServerEnv();
  const cloudReady = Boolean(env.AI_GATEWAY_API_KEY && env.AI_GATEWAY_MODEL);
  if (settings.cloudFallbackEnabled && cloudReady) {
    return { mode: "cloud", reason: localOnline ? "cloud_selected" : "local_offline_fallback" };
  }
  return { mode: "queue", reason: localOnline ? "await_worker" : "local_offline" };
}

export async function runCloudChat({ messages, model }) {
  const env = getServerEnv();
  if (!env.AI_GATEWAY_API_KEY) throw new Error("AI Gateway is not configured.");
  const response = await fetch("https://ai-gateway.vercel.sh/v1/chat/completions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.AI_GATEWAY_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      model: model || env.AI_GATEWAY_MODEL,
      messages,
      temperature: 0.4,
    }),
  });
  if (!response.ok) throw new Error("Cloud AI request failed.");
  const body = await response.json();
  return body.choices?.[0]?.message?.content || "";
}
