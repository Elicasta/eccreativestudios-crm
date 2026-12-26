export const STAFF_ROLES = ["owner", "admin", "manager", "staff"];
export const REVIEW_ROLES = [...STAFF_ROLES, "brief_reviewer"];
export function allowedWorkspaces(memberships = []) {
  return memberships.filter(m => m.organizations?.id && REVIEW_ROLES.includes(m.role));
}
export function resolveWorkspace(memberships, requested) {
  const permitted = allowedWorkspaces(memberships);
  if (requested === "all") return permitted.length > 1 && permitted.every(m => m.role === "owner") ? { kind: "all", memberships: permitted } : { kind: "denied" };
  if (requested) {
    const match = permitted.find(m => m.organization_id === requested);
    return match ? { kind: "single", membership: match } : { kind: "denied" };
  }
  return permitted.length ? { kind: "single", membership: permitted[0] } : { kind: "empty" };
}
export const workspaceHref = (path, id) => path + "?workspace=" + encodeURIComponent(id);
