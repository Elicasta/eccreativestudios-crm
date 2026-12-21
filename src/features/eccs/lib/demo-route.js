export const ADMIN_PAGES = [
  "dashboard",
  "pipeline",
  "activity",
  "inquiries",
  "clients",
  "projects",
  "sessions",
  "calendar",
  "portal",
  "quotes",
  "contracts",
  "invoices",
  "payments",
  "addons",
  "clientMessages",
  "emails",
  "marketing",
  "social",
  "forms",
  "templates",
  "workflows",
  "settings",
  "branding",
  "team",
];

export const CLIENT_PAGES = [
  "overview",
  "documents",
  "details",
  "vision",
  "plan",
  "messages",
  "payments",
  "gallery",
];

const ADMIN_PAGE_SET = new Set(ADMIN_PAGES);
const CLIENT_PAGE_SET = new Set(CLIENT_PAGES);

export function parseDemoRoute(locationLike) {
  const url =
    typeof locationLike === "string"
      ? new URL(locationLike, "http://localhost")
      : locationLike;
  const path = String(url?.pathname || "/").replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(url?.search || "");
  const clientId = params.get("client") || null;
  const active = path === "/demo" || path.startsWith("/demo/");
  if (!active) {
    return {
      active: false,
      app: "admin",
      page: "dashboard",
      clientId,
    };
  }
  const rest = path.slice("/demo".length).replace(/^\//, "");
  const parts = rest.split("/").filter(Boolean);
  if (parts[0] === "portal") {
    const page = CLIENT_PAGE_SET.has(parts[1]) ? parts[1] : "overview";
    return { active: true, app: "client", page, clientId };
  }
  const page = ADMIN_PAGE_SET.has(parts[0]) ? parts[0] : "dashboard";
  return { active: true, app: "admin", page, clientId };
}

export function buildDemoHref({ app = "admin", page = "dashboard", clientId } = {}) {
  let path = "/demo";
  if (app === "client") {
    path = page && page !== "overview" ? `/demo/portal/${page}` : "/demo/portal";
  } else if (page && page !== "dashboard") {
    path = `/demo/${page}`;
  }
  if (!clientId) return path;
  return `${path}?client=${encodeURIComponent(clientId)}`;
}

export function isDemoMutation({ pathname = "", method = "GET", url = "", origin = "" }) {
  const path = String(pathname || "");
  if (!(path === "/demo" || path.startsWith("/demo/"))) return false;
  const verb = String(method || "GET").toUpperCase();
  if (verb === "GET" || verb === "HEAD" || verb === "OPTIONS") return false;
  const target = String(url || "");
  if (!target || target.startsWith("/")) return true;
  if (origin && target.startsWith(origin)) return true;
  return false;
}
