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
const WORKSPACES = new Set(["eccs", "story", "all"]);

export function parseDemoRoute(locationLike) {
  const url =
    typeof locationLike === "string"
      ? new URL(locationLike, "http://localhost")
      : locationLike;
  const path = String(url?.pathname || "/").replace(/\/+$/, "") || "/";
  const params = new URLSearchParams(url?.search || "");
  const clientId = params.get("client") || null;
  const requestedWorkspace = params.get("workspace");
  const workspace = WORKSPACES.has(requestedWorkspace) ? requestedWorkspace : "eccs";
  const active = path === "/demo" || path.startsWith("/demo/");
  if (!active) {
    return {
      active: false,
      app: "admin",
      page: "dashboard",
      clientId,
      workspace,
    };
  }
  if (workspace === "all") {
    return { active: true, app: "admin", page: "dashboard", clientId: null, workspace };
  }
  const rest = path.slice("/demo".length).replace(/^\//, "");
  const parts = rest.split("/").filter(Boolean);
  if (parts[0] === "portal") {
    const page = CLIENT_PAGE_SET.has(parts[1]) ? parts[1] : "overview";
    return { active: true, app: "client", page, clientId, workspace };
  }
  const page = ADMIN_PAGE_SET.has(parts[0]) ? parts[0] : "dashboard";
  return { active: true, app: "admin", page, clientId, workspace };
}

export function buildDemoHref({
  app = "admin",
  page = "dashboard",
  clientId,
  workspace = "eccs",
} = {}) {
  let path = "/demo";
  if (workspace !== "all") {
    if (app === "client") {
      path = page && page !== "overview" ? `/demo/portal/${page}` : "/demo/portal";
    } else if (page && page !== "dashboard") {
      path = `/demo/${page}`;
    }
  }
  const params = new URLSearchParams();
  if (workspace && workspace !== "eccs") params.set("workspace", workspace);
  if (clientId && workspace !== "all") params.set("client", clientId);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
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
