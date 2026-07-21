import { NextResponse } from "next/server";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const pickMeta = (html, keys) => {
  for (const key of keys) {
    const propertyPattern = new RegExp(
      `<meta[^>]+(?:property|name)=["']${key}["'][^>]+content=["']([^"']+)["'][^>]*>`,
      "i",
    );
    const contentFirstPattern = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${key}["'][^>]*>`,
      "i",
    );
    const match =
      html.match(propertyPattern) || html.match(contentFirstPattern);
    if (match?.[1]) return decodeEntities(match[1].trim());
  }
  return "";
};

const pickTitle = (html) => {
  const metaTitle = pickMeta(html, ["og:title", "twitter:title"]);
  if (metaTitle) return metaTitle;
  const title = html.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim();
  return title ? decodeEntities(title) : "";
};

const decodeEntities = (value = "") =>
  value
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");

const absoluteUrl = (value, baseUrl) => {
  if (!value) return "";
  try {
    return new URL(value, baseUrl).toString();
  } catch {
    return "";
  }
};

const isPrivateAddress = (address) => {
  if (address === "::1" || address === "0.0.0.0") return true;
  if (
    address.startsWith("10.") ||
    address.startsWith("127.") ||
    address.startsWith("169.254.") ||
    address.startsWith("192.168.")
  )
    return true;
  const parts = address.split(".").map(Number);
  if (
    parts.length === 4 &&
    parts[0] === 172 &&
    parts[1] >= 16 &&
    parts[1] <= 31
  )
    return true;
  const normalized = address.toLowerCase();
  return (
    normalized.startsWith("fc") ||
    normalized.startsWith("fd") ||
    normalized.startsWith("fe80:") ||
    normalized === "::"
  );
};

const assertPublicUrl = async (value) => {
  const parsed = new URL(value);
  if (
    !["http:", "https:"].includes(parsed.protocol) ||
    parsed.username ||
    parsed.password ||
    parsed.port
  )
    throw new Error("Unsupported URL");
  if (
    parsed.hostname === "localhost" ||
    parsed.hostname.endsWith(".localhost") ||
    parsed.hostname.endsWith(".internal")
  )
    throw new Error("Private host");
  const addresses = isIP(parsed.hostname)
    ? [{ address: parsed.hostname }]
    : await lookup(parsed.hostname, { all: true, verbatim: true });
  if (
    !addresses.length ||
    addresses.some(({ address }) => isPrivateAddress(address))
  )
    throw new Error("Private host");
  return parsed;
};

const readLimitedText = async (response, maxBytes = 524288) => {
  const reader = response.body?.getReader();
  if (!reader) return "";
  let size = 0;
  const chunks = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new Error("Response too large");
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
};

const safeFetch = async (initialUrl) => {
  let current = initialUrl;
  for (let redirects = 0; redirects <= 3; redirects += 1) {
    const parsed = await assertPublicUrl(current);
    const response = await fetch(parsed.toString(), {
      headers: {
        "user-agent": "Mozilla/5.0 (compatible; ECCreativeStudioCRM/1.0)",
        accept: "text/html,application/xhtml+xml",
      },
      cache: "no-store",
      redirect: "manual",
      signal: AbortSignal.timeout(5000),
    });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("Invalid redirect");
      current = new URL(location, parsed).toString();
      continue;
    }
    return { response, parsed };
  }
  throw new Error("Too many redirects");
};

export async function GET(request) {
  const url = request.nextUrl.searchParams.get("url") || "";
  let parsed;

  try {
    parsed = await assertPublicUrl(url);
  } catch {
    return NextResponse.json({ error: "Invalid URL" }, { status: 400 });
  }

  if (!["http:", "https:"].includes(parsed.protocol)) {
    return NextResponse.json({ error: "Unsupported URL" }, { status: 400 });
  }

  try {
    const result = await safeFetch(parsed.toString());
    const response = result.response;
    parsed = result.parsed;

    if (!response.ok) {
      return NextResponse.json({
        url: parsed.toString(),
        domain: parsed.hostname.replace(/^www\./, ""),
      });
    }

    const contentType = response.headers.get("content-type") || "";
    if (
      !contentType.includes("text/html") &&
      !contentType.includes("application/xhtml+xml")
    )
      return NextResponse.json({
        url: parsed.toString(),
        domain: parsed.hostname.replace(/^www\./, ""),
      });
    const html = await readLimitedText(response);
    const image = absoluteUrl(
      pickMeta(html, ["og:image", "og:image:secure_url", "twitter:image"]),
      parsed.toString(),
    );
    const title = pickTitle(html);

    return NextResponse.json({
      url: parsed.toString(),
      domain: parsed.hostname.replace(/^www\./, ""),
      title,
      image,
    });
  } catch {
    return NextResponse.json({
      url: parsed.toString(),
      domain: parsed.hostname.replace(/^www\./, ""),
    });
  }
}
