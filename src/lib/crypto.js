import "server-only";

import { createHash } from "node:crypto";

export function sha256(value) {
  return createHash("sha256").update(String(value)).digest("hex");
}

export function requestFingerprint(request) {
  const forwarded = request.headers
    .get("x-forwarded-for")
    ?.split(",")[0]
    ?.trim();
  return sha256(
    `${forwarded || "unknown"}:${request.headers.get("user-agent") || "unknown"}`,
  );
}
