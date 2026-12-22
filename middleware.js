import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";

const PUBLIC_PREFIXES = [
  "/login",
  "/auth",
  "/inquiry",
  "/payments",
  "/api/health",
  "/api/inquiries",
  "/api/stripe/webhooks",
  "/api/resend/webhooks",
  "/api/cron",
  "/demo",
  "/_next",
  "/icons",
  "/manifest.webmanifest",
  "/sw.js",
];

export async function middleware(request) {
  // The default preview stays synthetic and read-only. A separately configured
  // staging branch may use only the dedicated EC Studio OS database.
  const isPreview = process.env.VERCEL_ENV === "preview";
  const isStudioStaging = isPreview &&
    process.env.EC_STUDIO_OS_STAGING === "true" &&
    process.env.NEXT_PUBLIC_SUPABASE_URL === "https://rpvjxvwvoqjugjfjesfq.supabase.co";

  // Email, inquiry and scheduler providers stay disabled. Stripe test-mode
  // checkout and signed webhooks may run after test keys are installed.
  if (isStudioStaging) {
    const path = request.nextUrl.pathname;
    const stripePath = path.startsWith("/api/stripe/") || path.startsWith("/payments");
    if(request.method==="OPTIONS"&&!path.startsWith("/api")&&!path.startsWith("/payments")&&!path.startsWith("/inquiry"))return new NextResponse(null,{status:204,headers:{Allow:"GET, HEAD, POST, OPTIONS"}});
    const syntheticFilePath = request.method === "POST" && ["/api/portal/files/upload-url", "/api/portal/files/complete"].includes(path);
    if (!stripePath && !syntheticFilePath && (path.startsWith("/api/") || path === "/api" || path.startsWith("/inquiry"))) {
      return new NextResponse("Provider operations are disabled in EC Studio OS staging", { status: 503 });
    }
  }

  if (isPreview && !isStudioStaging) {
    const path = request.nextUrl.pathname;
    if (!["GET","HEAD"].includes(request.method)) return new NextResponse("Preview is read-only on the server",{status:405});
    if (path === "/") return NextResponse.redirect(new URL("/demo",request.url));
    if (
      path === "/demo" ||
      path.startsWith("/demo/") ||
      path.startsWith("/_next/") ||
      path.startsWith("/icons/") ||
      path === "/manifest.webmanifest" ||
      path === "/sw.js" ||
      path === "/favicon.ico"
    ) return NextResponse.next();
    return new NextResponse("Unavailable in the synthetic-data preview", {status:404});
  }
  const portalUrl = isStudioStaging ? undefined : process.env.NEXT_PUBLIC_PORTAL_URL;
  const portalHost = portalUrl ? new URL(portalUrl).host : null;
  const requestHost = request.headers.get("host");
  const isPortalHost = Boolean(portalHost && requestHost === portalHost);
  const path = request.nextUrl.pathname;
  const portalAllowed =
    path === "/" ||
    path.startsWith("/portal") ||
    path.startsWith("/login") ||
    path.startsWith("/auth") ||
    path.startsWith("/payments") ||
    path.startsWith("/api") ||
    path.startsWith("/_next") ||
    path.startsWith("/icons") ||
    path === "/manifest.webmanifest" ||
    path === "/sw.js";

  if (isPortalHost && !portalAllowed)
    return NextResponse.redirect(new URL("/", portalUrl));
  if (!isPortalHost && portalUrl && path.startsWith("/portal")) {
    const destination = new URL(portalUrl);
    destination.pathname = path.replace(/^\/portal/, "") || "/";
    destination.search = request.nextUrl.search;
    return NextResponse.redirect(destination);
  }

  if (
    !process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  ) {
    return NextResponse.next({ request });
  }

  const buildResponse = () =>
    isPortalHost && path === "/"
      ? NextResponse.rewrite(new URL("/portal", request.url))
      : NextResponse.next({ request });
  let response = buildResponse();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          response = buildResponse();
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const isPublic = PUBLIC_PREFIXES.some((prefix) =>
    request.nextUrl.pathname.startsWith(prefix),
  );

  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", request.nextUrl.pathname);
    return NextResponse.redirect(url);
  }

  if (user && request.nextUrl.pathname === "/login") {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
