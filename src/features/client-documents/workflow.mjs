import {buildTransferPacket,isDemoReference} from "./packet.mjs";
// Provider-neutral document workflow. Persistence, identity and verified receipts
// must be supplied by a trusted server adapter. The demo uses synthetic actors.
export const routes=Object.freeze({eccs:"pixieset",story:"native"});
export const paymentRouteForSlug=slug=>slug==="ec-creative-studios"?"pixieset":slug==="the-story-room"||slug==="story-room"?"native":null;
export const collectionChannelsForSlug=slug=>slug==="ec-creative-studios"?["stripe","zelle","pixieset"]:slug==="the-story-room"||slug==="story-room"?["stripe","zelle"]:[];
const requireValue=(test,message)=>{if(!test)throw new Error(message)};
const validText=x=>typeof x==="string"&&x.trim().length>0&&x.length<=200;
const allowed=(role,expected)=>requireValue(expected.includes(role),"Not authorized");
const clone=x=>JSON.parse(JSON.stringify(x));
export function newWorkflow(brand,number,snapshot){
 requireValue(Object.hasOwn(routes,brand)&&validText(number),"Unknown workspace or document");
 requireValue(Number.isSafeInteger(snapshot.total)&&snapshot.total>0&&Number.isSafeInteger(snapshot.deposit)&&snapshot.deposit>=0&&Number.isSafeInteger(snapshot.remaining)&&snapshot.remaining>=0&&snapshot.deposit+snapshot.remaining===snapshot.total,"Invalid invoice amounts");
 requireValue(Array.isArray(snapshot.items)&&snapshot.items.length>0&&snapshot.items.every(x=>validText(x.name)&&Number.isSafeInteger(x.price)&&x.price>=0)&&snapshot.items.reduce((a,x)=>a+x.price,0)===snapshot.total,"Invalid invoice lines");
 return {brand,number,version:1,route:routes[brand],currency:"USD",snapshot:clone(snapshot),status:"review",amountPaid:0,external:null,receipts:[],events:[],commands:{}};
}
export function workflowCommand(state,command,actor){
 requireValue(state&&Object.hasOwn(routes,state.brand)&&routes[state.brand]===state.route,"Invalid workflow");
 requireValue(validText(command.id)&&validText(command.type)&&validText(actor.id)&&actor.brand===state.brand,"Invalid or cross-workspace command");
 const {type,id}=command;
 const fingerprint=JSON.stringify([command,actor.id,actor.role]);
 if(Object.hasOwn(state.commands,id)){requireValue(state.commands[id]===fingerprint,"Conflicting idempotency key");return state}
 const s=clone(state), role=actor.role;
 const transition=(from,to)=>{requireValue(s.status===from,"Invalid workflow transition");s.status=to};
 switch(type){
 case "approve":
  allowed(role,["owner","admin"]);transition("review",s.route==="pixieset"?"approved":"open");break;
 case "report_transfer":
  allowed(role,["agent","owner","admin"]);requireValue(s.route==="pixieset","No Pixieset transfer for this workspace");
  requireValue(isDemoReference(command.reference),"DEMO- transfer reference required");transition("approved","transfer_review");s.external={reference:command.reference};break;
 case "verify_transfer":
  allowed(role,["owner","admin"]);requireValue(s.route==="pixieset"&&s.external,"No reported transfer");
  requireValue(command.reference===s.external.reference&&command.amount===s.snapshot.total&&command.currency===s.currency,"Transfer does not match approved invoice");
  transition("transfer_review","open");break;
 case "record_payment":
  allowed(role,["verifier"]);requireValue(["open","partially_paid"].includes(s.status),"Invoice is not payable");
  requireValue(["stripe","zelle","pixieset","native"].includes(command.provider)&&command.currency===s.currency&&isDemoReference(command.reference),"Invalid payment evidence");
  requireValue(command.provider!=="pixieset"||s.route==="pixieset","Pixieset collection is limited to EC Creative Studios");
  requireValue(command.provider!=="native"||s.route==="native","Native demo receipts stay on the Story Room ledger");
  requireValue(!s.receipts.some(r=>r.reference===command.reference),"Payment receipt already recorded");
  requireValue(Number.isSafeInteger(command.amount)&&command.amount>0&&command.amount<=s.snapshot.total-s.amountPaid,"Invalid payment amount");
  s.amountPaid+=command.amount;s.receipts.push({reference:command.reference,amount:command.amount,provider:command.provider});s.status=s.amountPaid===s.snapshot.total?"paid":"partially_paid";break;
 case "report_zelle":
  allowed(role,["client","owner","admin"]);requireValue(["open","partially_paid"].includes(s.status),"Invoice is not payable");
  requireValue(Number.isSafeInteger(command.amount)&&command.amount>0&&command.amount<=s.snapshot.total-s.amountPaid,"Invalid payment amount");
  s.pendingZelle={amount:command.amount,reference:command.reference||null,status:"pending"};break;
 case "verify_zelle":
  allowed(role,["owner","admin"]);requireValue(s.pendingZelle&&s.pendingZelle.status==="pending","No pending Zelle report");
  requireValue(isDemoReference(command.reference),"DEMO- bank reference required");
  requireValue(command.amount===s.pendingZelle.amount,"Verified amount must match the report");
  s.amountPaid+=command.amount;s.receipts.push({reference:command.reference,amount:command.amount,provider:"zelle"});
  s.pendingZelle={...s.pendingZelle,status:"verified"};s.status=s.amountPaid===s.snapshot.total?"paid":"partially_paid";break;
 default:throw new Error("Unknown command");
 }
 // Use an array of immutable audit events and a per-document command ledger.
 Object.defineProperty(s.commands,id,{value:fingerprint,enumerable:true,writable:true,configurable:true});
 s.events.push({sequence:s.events.length+1,type,actor:actor.id,role,status:s.status,occurredAt:new Date().toISOString(),externalReference:command.reference||null});
 return s;
}
export function transferPayload(s){
 requireValue(s.route==="pixieset"&&["approved","transfer_review","open","partially_paid","paid"].includes(s.status),"Owner approval required");
 return buildTransferPacket({idempotencyKey:s.number+":v"+s.version,documentNumber:s.number,currency:s.currency,items:s.snapshot.items.map(({name,price})=>({name,quantity:1,unitPriceCents:price,amountCents:price})),subtotalCents:s.snapshot.total,discountCents:0,taxCents:0,totalCents:s.snapshot.total,depositCents:s.snapshot.deposit,remainingCents:s.snapshot.remaining});
}
export const workflowLabel=s=>!s?"Not issued":({review:"Awaiting studio approval",approved:"Approved · Ready for Grok",transfer_review:"Transfer reported · Verify in Pixieset",open:s.route==="native"?"Open · Studio OS":"Open · Pixieset verified",partially_paid:"Partially paid",paid:"Paid"})[s.status];
