"use client";
import PendingSubmit from "./PendingSubmit";
import {useState} from "react";
import {validateBuilder} from "./quote-builder.mjs";
const fresh=(kind="package",selected=false)=>({kind,name:"",description:"",quantity:"1",price:"",selected,catalogId:null,saveCatalog:false});
const money=c=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(c/100);
export default function StaffQuoteBuilder({catalog=[],requestId,proposalId=null,initialTitle="",initialDeposit="30",initialLines=null,submitLabel="Create proposal"}){
 const [lines,setLines]=useState(initialLines?.length?initialLines:[fresh("package",true)]),[title,setTitle]=useState(initialTitle),[depositPercent,setDeposit]=useState(String(initialDeposit));
 const patch=(index,patch)=>setLines(old=>old.map((l,i)=>i===index?{...l,...patch}:l));
 const choose=index=>setLines(old=>old.map((l,i)=>l.kind==="package"?{...l,selected:i===index}:l));
 const remove=index=>setLines(old=>{const next=old.filter((_,i)=>i!==index);if(!next.some(l=>l.kind==="package"&&l.selected)){const first=next.findIndex(l=>l.kind==="package");if(first>=0)next[first]={...next[first],selected:true};}return next});
 let result,error;try{result=validateBuilder({title,depositPercent,lines})}catch(e){error=e.message}
 return <div className="sm:col-span-2 space-y-4">
 <input type="hidden" name="builderRequestId" value={requestId}/><input type="hidden" name="builderPayload" value={JSON.stringify({title,depositPercent,lines})}/>{proposalId&&<input type="hidden" name="proposalId" value={proposalId}/>}
 <label className="block text-xs font-medium">Proposal title<input className="staff-field" required value={title} onChange={e=>setTitle(e.target.value)} placeholder="Portrait collection"/></label>
 <p className="text-xs">Add one or more package choices, then optional extras. The default package sets the starting price.</p>
 {lines.map((line,i)=><fieldset key={i} className="rounded-xl border p-3 space-y-2"><legend className="text-xs font-semibold">{line.kind==="package"?"Package":line.kind==="addon"?"Optional extra":"Required line"}</legend>
 <div className="flex items-center justify-between gap-2">{line.kind==="package"?<label className="text-xs"><input type="radio" checked={line.selected} onChange={()=>choose(i)}/> Default selection</label>:line.kind==="addon"?<label className="text-xs"><input type="checkbox" checked={line.selected} onChange={e=>patch(i,{selected:e.target.checked})}/> Preselect</label>:<span className="text-xs">Always included</span>}
 <button type="button" className="text-xs underline" disabled={lines.length===1} onClick={()=>remove(i)}>Remove</button></div>
 {catalog.some(x=>(x.details?.studioQuoteKind||"package")===line.kind)&&<label className="block text-xs">Reuse catalog item<select className="staff-field" value={line.catalogId||""} onChange={e=>{const item=catalog.find(x=>x.id===e.target.value);patch(i,item?{catalogId:item.id,name:item.name,description:item.description||"",price:String(item.price),saveCatalog:false}:{catalogId:null})}}><option value="">Custom line</option>{catalog.filter(x=>(x.details?.studioQuoteKind||"package")===line.kind).map(x=><option key={x.id} value={x.id}>{x.name} · {money(Math.round(Number(x.price)*100))}</option>)}</select></label>}
 <label className="block text-xs">Name<input required className="staff-field" value={line.name} onChange={e=>patch(i,{name:e.target.value})}/></label>
 <label className="block text-xs">Description<textarea className="staff-field" rows={2} value={line.description} onChange={e=>patch(i,{description:e.target.value})}/></label>
 <div className="grid grid-cols-2 gap-2"><label className="text-xs">Quantity<input type="number" min="0.01" step=".01" className="staff-field" disabled={line.kind==="package"} value={line.quantity} onChange={e=>patch(i,{quantity:e.target.value})}/></label><label className="text-xs">Unit price (USD)<input type="number" min="0" step=".01" required className="staff-field" value={line.price} onChange={e=>patch(i,{price:e.target.value})}/></label></div>
 {!line.catalogId&&line.kind!=="required"&&<label className="text-xs"><input type="checkbox" checked={line.saveCatalog} onChange={e=>patch(i,{saveCatalog:e.target.checked})}/> Save to reusable catalog (owner/admin)</label>}</fieldset>)}
 <div className="flex flex-wrap gap-2">{[["package","Add package"],["addon","Add optional extra"],["required","Add required line"]].map(([kind,label])=><button key={kind} type="button" disabled={lines.length>=30} className="border rounded-full px-3 py-2 text-xs" onClick={()=>setLines(old=>[...old,fresh(kind,kind==="required"||(kind==="package"&&!old.some(l=>l.kind==="package")))])}>{label}</button>)}</div>
 <label className="block text-xs">Deposit percentage<input type="number" required min="0" max="100" step=".01" className="staff-field" value={depositPercent} onChange={e=>setDeposit(e.target.value)}/></label>
 {result?<div className="rounded-xl bg-[#f5f0e7] p-3 text-sm space-y-1"><p>Starting total: <strong>{money(result.totalCents)}</strong></p><p>Deposit: {money(result.depositCents)}</p><p>Balance: {money(result.remainingCents)}</p></div>:<p className="text-xs text-gray-500">{error}</p>}
 <PendingSubmit disabled={!result} className="w-full rounded-full py-2.5 text-sm font-semibold bg-[#213029] text-white">{submitLabel}</PendingSubmit>
 </div>;
}
