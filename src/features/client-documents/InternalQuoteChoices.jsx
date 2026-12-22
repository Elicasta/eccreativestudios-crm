"use client";
import PendingSubmit from "./PendingSubmit";
import {useState} from "react";
export default function InternalQuoteChoices({action,contactId,proposalId,version,items,story}){
 const [selected,setSelected]=useState(items.filter(i=>i.is_optional&&i.is_selected).map(i=>i.id));
 const sum=items.filter(i=>!i.is_optional||selected.includes(i.id)).reduce((s,i)=>s+Math.round(Number(i.quantity)*Number(i.unit_price)*100),0);
 return <form action={action} className="w-full border rounded-xl p-3 space-y-2 text-xs">
 <input type="hidden" name="contactId" value={contactId}/><input type="hidden" name="proposalId" value={proposalId}/><input type="hidden" name="version" value={version}/>
 <strong>{story?"Internal package choices":"Simulated client choices · QA only"}</strong>
 {items.filter(i=>i.is_optional).map(i=><label key={i.id} className="block"><input type={i.studio_choice_kind==="package"?"radio":"checkbox"} name={i.studio_choice_kind==="package"?"packageChoice":"extra"} checked={selected.includes(i.id)} onChange={event=>setSelected(old=>i.studio_choice_kind==="package"?[...old.filter(id=>!items.some(x=>x.id===id&&x.studio_choice_kind==="package")),i.id]:event.target.checked?[...old,i.id]:old.filter(id=>id!==i.id))}/> {i.name} · {new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(i.quantity)*Number(i.unit_price))}</label>)}
 {selected.map(id=><input type="hidden" name="optionalId" value={id} key={id}/>)}
 <p>Total: {new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(sum/100)}</p>
 <PendingSubmit name="intent" value="save" className="rounded-full px-3 py-2 border">Save choices</PendingSubmit> <PendingSubmit name="intent" value="accept" className="rounded-full px-3 py-2 border">{story?"Accept internally":"Simulate acceptance"}</PendingSubmit>
 </form>;
}
