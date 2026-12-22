import {describe,it,expect} from "vitest";
import {initial,restoreDemo} from "./demo-storage.mjs";
import {documents,createAcceptedSnapshot} from "./model.mjs";
import {newWorkflow,workflowCommand} from "./workflow.mjs";
describe("isolated demo storage",()=>{
 it("restores acceptance and owner approval without contaminating Story Room",()=>{
  const saved=initial(),accepted=createAcceptedSnapshot(documents.eccs,saved.eccs.packageId,[]);
  saved.eccs.accepted=accepted;saved.eccs.workflow=workflowCommand(newWorkflow("eccs",documents.eccs.number,accepted),{id:"approve",type:"approve"},{id:"owner",role:"owner",brand:"eccs"});
  const restored=restoreDemo(JSON.stringify(saved));expect(restored.eccs.workflow.status).toBe("approved");expect(restored.story.accepted).toBeNull();expect(restored.eccs.workflow.events[0].occurredAt).toBe(saved.eccs.workflow.events[0].occurredAt);
 });
 it("falls back on malformed storage",()=>{expect(restoreDemo("{")).toEqual(initial());expect(restoreDemo("{}")).toEqual(initial())});
});
