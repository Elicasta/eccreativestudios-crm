// Offline, deterministic Grok readiness harness. No network or provider credentials.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {documents,createAcceptedSnapshot} from "../src/features/client-documents/model.mjs";
import {newWorkflow,workflowCommand,transferPayload} from "../src/features/client-documents/workflow.mjs";
const actor=(brand,role)=>({brand,role,id:"test-"+role});
const cmd=(s,id,type,role,extra={})=>workflowCommand(s,{id,type,...extra},actor(s.brand,role));
const snapshot=createAcceptedSnapshot(documents.eccs,"luxe",["print"]);
const fresh=()=>newWorkflow("eccs",documents.eccs.number,snapshot);
const approved=()=>cmd(fresh(),"approval","approve","owner");
const packet=transferPayload(approved());
function verifyResponse(response){
 const keys=["testMode","status","target","idempotencyKey","externalReference","currency","totalCents","items"];
 assert(response&&typeof response==="object"&&!Array.isArray(response),"Result must be an object");
 assert.deepEqual(Object.keys(response).sort(),keys.sort(),"Unexpected/missing response fields");
 assert.equal(response.testMode,true,"Test mode required");
 assert.equal(response.status,"draft_simulated");
 assert.equal(response.target,packet.target);
 assert.equal(response.idempotencyKey,packet.idempotencyKey);
 assert.match(response.externalReference,/^DEMO-[A-Z0-9-]{1,80}$/,"Only simulated references are accepted");
 assert.equal(response.currency,packet.currency);
 assert.equal(response.totalCents,packet.totalCents);
 assert.deepEqual(response.items,packet.items);
 return true;
}
const exampleResponse={testMode:true,status:"draft_simulated",target:packet.target,idempotencyKey:packet.idempotencyKey,externalReference:"DEMO-PX-EC-PREVIEW-001",currency:packet.currency,totalCents:packet.totalCents,items:packet.items};
if(process.argv[2]==="--packet"){console.log(JSON.stringify({testMode:true,packet,expectedResponseShape:exampleResponse},null,2));process.exit(0)}
if(process.argv[2]==="--verify"){
 if(!process.argv[3])throw new Error("Supply the local Grok response JSON path");
 verifyResponse(JSON.parse(readFileSync(process.argv[3],"utf8")));console.log("PASS: synthetic Grok response matches approved transfer packet");process.exit(0);
}
let count=0;
const test=(name,fn)=>{fn();count++;console.log("PASS "+name)};
test("pricing exact in cents",()=>{assert.equal(packet.totalCents,102000);assert.equal(packet.depositCents,30600);assert.equal(packet.remainingCents,71400);assert.equal(packet.items.reduce((x,i)=>x+i.amountCents,0),packet.totalCents)});
test("unapproved packet denied",()=>assert.throws(()=>transferPayload(fresh())));
test("agent cannot approve",()=>assert.throws(()=>cmd(fresh(),"approval","approve","agent")));
test("cross-business role denied",()=>assert.throws(()=>workflowCommand(fresh(),{id:"approval",type:"approve"},actor("story","owner"))));
test("Story Room never transfers",()=>{const s=cmd(newWorkflow("story",documents.story.number,createAcceptedSnapshot(documents.story,"heirloom",[])),"approval","approve","owner");assert.equal(s.status,"open");assert.throws(()=>transferPayload(s));assert.throws(()=>cmd(s,"transfer","report_transfer","agent",{reference:"DEMO-PX-NONE"}))});
test("workflow rejects live transfer even outside harness",()=>assert.throws(()=>cmd(approved(),"live","report_transfer","agent",{reference:"LIVE-123"})));
test("packet schema includes line quantities, tax and discounts",()=>{assert.equal(packet.schemaVersion,1);assert.equal(packet.testMode,true);assert.equal(packet.subtotalCents-packet.discountCents+packet.taxCents,packet.totalCents);assert(packet.items.every(i=>i.quantity===1&&i.unitPriceCents===i.amountCents))});
const a=approved(),t=cmd(a,"report","report_transfer","agent",{reference:exampleResponse.externalReference});
test("transfer report replay safe",()=>assert.strictEqual(cmd(t,"report","report_transfer","agent",{reference:exampleResponse.externalReference}),t));
test("conflicting replay denied",()=>assert.throws(()=>cmd(t,"report","report_transfer","agent",{reference:"DEMO-DIFFERENT"})));
test("agent cannot verify",()=>assert.throws(()=>cmd(t,"verify","verify_transfer","agent",{reference:exampleResponse.externalReference,amount:packet.totalCents,currency:packet.currency})));
test("wrong verified amount denied",()=>assert.throws(()=>cmd(t,"verify","verify_transfer","owner",{reference:exampleResponse.externalReference,amount:1,currency:packet.currency})));
const open=cmd(t,"verify","verify_transfer","owner",{reference:exampleResponse.externalReference,amount:packet.totalCents,currency:packet.currency});
const pay={provider:"pixieset",currency:"USD",amount:30600,reference:"DEMO-RECEIPT-1"};
test("agent cannot mark paid",()=>assert.throws(()=>cmd(open,"pay","record_payment","agent",pay)));
const paid=cmd(open,"pay","record_payment","verifier",pay);
test("duplicate receipt replay does not increase amount paid",()=>{assert.strictEqual(cmd(paid,"pay","record_payment","verifier",pay),paid);assert.equal(paid.amountPaid,30600);assert.throws(()=>cmd(paid,"pay2","record_payment","verifier",pay));});
test("overpayment denied",()=>assert.throws(()=>cmd(paid,"overpay","record_payment","verifier",{...pay,amount:71401,reference:"DEMO-RECEIPT-2"})));
test("client Zelle report does not settle the invoice",()=>{const reported=workflowCommand(open,{id:"zelle",type:"report_zelle",amount:30600},{id:"client",role:"client",brand:"eccs"});assert.equal(reported.amountPaid,0);assert.equal(reported.status,"open");assert.throws(()=>workflowCommand(reported,{id:"verify-zelle",type:"verify_zelle",amount:30600,reference:"DEMO-ZELLE-1"},actor("eccs","agent")));});
test("Stripe receipt reduces the Pixieset collectable balance",()=>{const partial=cmd(open,"stripe-pay","record_payment","verifier",{provider:"stripe",currency:"USD",amount:30600,reference:"DEMO-STRIPE-1"});assert.equal(partial.amountPaid,30600);assert.throws(()=>cmd(partial,"px-over","record_payment","verifier",{provider:"pixieset",currency:"USD",amount:71401,reference:"DEMO-RECEIPT-OVER"}));});
test("exact synthetic Grok response accepted",()=>assert.equal(verifyResponse(exampleResponse),true));
test("Grok amount, live reference and unexpected data rejected",()=>{assert.throws(()=>verifyResponse({...exampleResponse,totalCents:102001}));assert.throws(()=>verifyResponse({...exampleResponse,externalReference:"LIVE-123"}));assert.throws(()=>verifyResponse({...exampleResponse,clientEmail:"no@example.com"}));});
console.log(count+" offline checks passed. No external calls were made.");
