import {documents,createAcceptedSnapshot,quoteTotals} from "./model.mjs";
import {newWorkflow,workflowCommand} from "./workflow.mjs";
export const storageKey="studio-document-demo:v2";
export const initial=()=>({eccs:{packageId:"luxe",extras:[],accepted:null,workflow:null},story:{packageId:"heirloom",extras:[],accepted:null,workflow:null}});
export function restoreDemo(raw){
 const result=initial(); if(!raw)return result;
 let parsed;try{parsed=JSON.parse(raw)}catch{return result}
 for(const brand of Object.keys(result))try{
  const saved=parsed[brand],doc=documents[brand];
  if(!doc.packages.some(p=>p.id===saved.packageId)||!Array.isArray(saved.extras)||new Set(saved.extras).size!==saved.extras.length||!saved.extras.every(id=>doc.extras.some(e=>e.id===id)))continue;
  quoteTotals(doc,saved.packageId,saved.extras);
  const next={packageId:saved.packageId,extras:saved.extras,accepted:null,workflow:null};
  if(saved.accepted){
   next.accepted=createAcceptedSnapshot(doc,next.packageId,next.extras);
   let state=newWorkflow(brand,doc.number,next.accepted);
   const entries=Object.values(saved.workflow.commands);
   if(entries.length>100)continue;
   for(const entry of entries){const [command,id,role]=JSON.parse(entry);state=workflowCommand(state,command,{id,role,brand});}
   state.events=state.events.map((event,index)=>{const prior=saved.workflow.events?.[index]?.occurredAt;return typeof prior==="string"&&Number.isFinite(Date.parse(prior))?{...event,occurredAt:prior}:event});
   next.workflow=state;
  }
  result[brand]=next;
 }catch{}
 return result;
}
