"use client";
import {useState} from "react";
import {transferPayload,workflowLabel} from "./workflow.mjs";
import {money} from "./model.mjs";
import styles from "./documents.module.css";
export default function WorkflowPanel({brand,workflow,onCommand}){
 const [error,setError]=useState("");
 const [copied,setCopied]=useState(false);
 const [reference,setReference]=useState("");
 if(!workflow)return <section className={styles.payment}><h2>Studio workflow</h2><p>{brand==="story"?"Create an internal invoice draft for approval.":"Accept the demo proposal to create an invoice draft for approval."}</p></section>;
 const s=workflow;
 const run=(type,role,fields={})=>{setError("");try{onCommand({id:type+":"+s.events.length,type,...fields},{id:"demo-"+role,role,brand:s.brand})}catch(e){setError(e.message)}};
 const native=s.route==="native";
 const payload=!native&&["approved","transfer_review","open","partially_paid","paid"].includes(s.status)?transferPayload(s):null;
 return <section className={styles.payment}>
 <h2>{native?"Studio OS invoice workflow":"Pixieset transfer workflow"}</h2><p>Staff controls · Synthetic data only. No external actions are executed.</p>
 <div className={styles.line}><span>Status</span><strong>{workflowLabel(s)}</strong></div>
 <div className={styles.line}><span>Verified demo payments</span><strong>{money(s.amountPaid)}</strong></div>
 <div className={styles.line}><span>Outstanding balance</span><strong>{money(s.snapshot.total-s.amountPaid)}</strong></div>
 {s.status==="review"&&<button className={styles.primary} onClick={()=>run("approve","owner")}>{native?"Approve & issue internal invoice":"Approve for Grok transfer"}</button>}
 {payload&&<><h3>Approved transfer packet</h3><p>Grok can copy these exact approved amounts to a Pixieset draft. This packet contains no client contact details.</p><pre className={styles.packet}>{JSON.stringify(payload,null,2)}</pre><button className={styles.primary} onClick={async()=>{try{await navigator.clipboard.writeText(JSON.stringify(payload,null,2));setCopied(true)}catch{setError("Clipboard unavailable; select and copy the packet instead.")}}}>{copied?"Copied":"Copy demo transfer packet"}</button></>}
 {s.status==="approved"&&<><label className="block text-sm">Test draft reference<input className="block border rounded p-2 w-full" placeholder={"DEMO-PX-"+s.number} value={reference} onChange={event=>setReference(event.target.value)}/></label><button className={styles.primary} onClick={()=>run("report_transfer","agent",{reference:reference.trim()||"DEMO-PX-"+s.number})}>Simulate Grok reporting draft</button></>}
 {s.status==="transfer_review"&&<button className={styles.primary} onClick={()=>run("verify_transfer","owner",{reference:s.external.reference,amount:s.snapshot.total,currency:s.currency})}>Simulate owner verifying transfer</button>}
 {["open","partially_paid"].includes(s.status)&&<button className={styles.primary} onClick={()=>run("record_payment","verifier",{provider:s.route,currency:s.currency,amount:s.amountPaid===0&&s.snapshot.deposit>0?s.snapshot.deposit:s.snapshot.total-s.amountPaid,reference:"DEMO-RECEIPT-"+s.number+"-"+s.events.length})}>Simulate verified {s.amountPaid===0?"deposit":"balance"} receipt</button>}
 {error&&<p role="alert">{error}</p>}
 <h3>Audit trail</h3><ol>{s.events.map(e=><li key={e.sequence}>{e.type.replaceAll("_"," ")} · {e.role} · {e.status.replaceAll("_"," ")} · {e.occurredAt?new Date(e.occurredAt).toLocaleString():""} {e.externalReference?` · ${e.externalReference}`:""}</li>)}</ol>
 </section>;
}
