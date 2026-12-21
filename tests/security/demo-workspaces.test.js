import { describe,it,expect } from "vitest";
import { createInitialState } from "../../src/features/eccs/lib/crm";
import { createDemoWorkspace,demoStorageKey } from "../../src/features/eccs/lib/demo-workspaces";
describe("synthetic workspace separation",()=>{
 it("uses independent keys",()=>expect(demoStorageKey("eccs")).not.toBe(demoStorageKey("story")));
 it("never mutates source",()=>{const b=createInitialState();const story=createDemoWorkspace(b,"story");expect(b.clients.length).toBeGreaterThan(story.clients.length);expect(story.clients[0].name).toContain("Demo");expect(story.quotes).toEqual([]);});
 it("uses reserved email domains",()=>{for(const id of ["eccs","story"]){const s=createDemoWorkspace(createInitialState(),id);expect([...s.clients,...s.inquiries].every(x=>x.email.endsWith("@example.com"))).toBe(true);}});
});
