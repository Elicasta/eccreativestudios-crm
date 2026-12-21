import { describe, expect, it } from "vitest";
import { allowedWorkspaces, resolveWorkspace, workspaceHref } from "../../src/lib/workspaces";
const member = (id, role="owner") => ({organization_id:id,role,organizations:{id,name:id}});
describe("workspace isolation",()=>{
 const rows=[member("eccs"),member("story")];
 it("selects exact membership",()=>expect(resolveWorkspace(rows,"story").membership.organization_id).toBe("story"));
 it("denies unknown IDs",()=>expect(resolveWorkspace(rows,"unknown").kind).toBe("denied"));
 it("denies non-owner aggregate",()=>expect(resolveWorkspace([member("eccs"),member("story","staff")],"all").kind).toBe("denied"));
 it("allows owner aggregate",()=>expect(resolveWorkspace(rows,"all").kind).toBe("all"));
 it("rejects client-only membership",()=>expect(allowedWorkspaces([member("eccs","client")])).toEqual([]));
 it("preserves workspace in link",()=>expect(workspaceHref("/settings","story")).toBe("/settings?workspace=story"));
});
