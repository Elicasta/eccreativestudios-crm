import { describe,it,expect } from "vitest";
import { createInitialState } from "../../src/features/eccs/lib/crm";
import { createDemoWorkspace,demoStorageKey } from "../../src/features/eccs/lib/demo-workspaces";
describe("synthetic workspace separation",()=>{
 it("uses independent keys",()=>expect(demoStorageKey("eccs")).not.toBe(demoStorageKey("story")));
 it("never mutates source",()=>{const b=createInitialState();const story=createDemoWorkspace(b,"story");expect(b.clients.length).toBeGreaterThan(story.clients.length);expect(story.clients[0].name).toContain("Demo");expect(story.quotes).toEqual([]);});
 it("uses reserved email domains",()=>{for(const id of ["eccs","story"]){const s=createDemoWorkspace(createInitialState(),id);expect([...s.clients,...s.inquiries].every(x=>x.email.endsWith("@example.com"))).toBe(true);}});
 it("keeps both studios in Miami",()=>{
  const eccs=createDemoWorkspace(createInitialState(),"eccs");
  const story=createDemoWorkspace(createInitialState(),"story");
  expect(eccs.studioSettings.businessName).toBe("EC Creative Studios");
  expect(eccs.studioSettings.studioLocation).toBe("Miami, FL");
  expect(story.studioSettings.businessName).toBe("The Story Room");
  expect(story.studioSettings.studioLocation).toBe("Miami, FL");
  expect(story.inquiries[0].location).toBe("Miami, FL");
  for (const state of [eccs, story]) {
   const blob=JSON.stringify(state);
   expect(blob).not.toContain("Dallas");
   expect(blob).not.toContain("Plano");
   expect(blob).not.toContain("(214)");
  }
 });
});
