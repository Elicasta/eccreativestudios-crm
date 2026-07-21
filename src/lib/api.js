import { NextResponse } from "next/server";

export function jsonOk(data, status = 200, headers) {
  return NextResponse.json({ ok: true, data }, { status, headers });
}

export function jsonError(
  message,
  status = 400,
  code = "bad_request",
  headers,
) {
  return NextResponse.json(
    { ok: false, error: { code, message } },
    { status, headers },
  );
}

export function noStoreHeaders(extra = {}) {
  return { "Cache-Control": "no-store, max-age=0", ...extra };
}

export function routeError(error) {
  console.error("API route failed", error);
  const status = Number(error?.status) || 500;
  const publicMessage =
    status >= 500 ? "The request could not be completed." : error.message;
  return jsonError(
    publicMessage,
    status,
    status === 403
      ? "forbidden"
      : status === 401
        ? "unauthorized"
        : "request_failed",
    noStoreHeaders(),
  );
}
