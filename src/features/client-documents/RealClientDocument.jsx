"use client";
import {useState} from "react";
import {acceptStudioQuote} from "@/app/portal/documents/actions";
import PaymentPanel from "@/features/payments/PaymentPanel";
import styles from "./documents.module.css";
const cents=n=>Math.round(Number(n)*100);
const price=(c,currency)=>new Intl.NumberFormat("en-US",{style:"currency",currency}).format(c/100);
export default function RealClientDocument({kind,doc,items,client,error,brand="EC Creative Studios",payment=null,organizationId=null}){
 const quote=kind==="quote", canAccept=quote&&["sent","viewed"].includes(doc.status)&&(!doc.expires_at||Date.parse(doc.expires_at)>Date.now());
 const canChoose=canAccept&&Number(doc.tax_total)===0&&Number(doc.discount_total)===0;
 const [selected,setSelected]=useState(items.filter(i=>i.is_optional&&i.is_selected).map(i=>i.id));
 const chosen=items.filter(i=>!quote||!i.is_optional||selected.includes(i.id));
 const total=canChoose?chosen.reduce((sum,i)=>sum+cents(Number(i.quantity)*Number(i.unit_price)),0):cents(doc.total);
 const money=n=>price(n,doc.currency);
 const story=brand==="The Story Room";
 return <main className={styles.root} style={{"--paper":story?"#f6f1e9":"#faf7f2","--ink":story?"#292521":"#2c2420","--muted":story?"#766a5c":"#766557","--line":story?"#ded3c5":"#e6ded2","--accent":story?"#4c3c30":"#2f4635","--panel":story?"#e8dfd0":"#eee7dd"}}>
 <div className={styles.shell}>
 <header className={styles.header}><div><div className={styles.wordmark}>{brand}</div><div className={styles.eyebrow}>{story?"Wedding & event podcast · Miami":"Photography · Miami"}</div></div><a href="/portal" className="underline text-sm">Back to portal</a></header>
 <section className={styles.hero}><p className={styles.eyebrow}>{quote?(story?"Internal quote":"A personal proposal"):"Your invoice"} · {doc.number}</p><h1>{quote?(story?"Your celebration. Their voices.":"Your session, shaped with intention."):"Made for your story."}</h1><p>{quote?doc.title:"Your selected experience and payment details."}</p><div className={styles.byline}><span>Prepared for <strong>{client}</strong></span><span>{doc.status.replaceAll("_"," ")}</span></div></section>
 {error&&<p role="alert" className="bg-red-50 text-red-800 p-3">{error}</p>}
 <form action={acceptStudioQuote} className={styles.columns}><section className={styles.body}>
 <h2>{quote?"Your collection":"Invoice details"}</h2>
 <div className={styles.lines}>{items.filter(i=>!quote||canChoose||!i.is_optional||selected.includes(i.id)).map(i=><label className={styles.extra} key={i.id}>{quote&&i.is_optional&&canChoose&&<input type={i.studio_choice_kind==="package"?"radio":"checkbox"} name={i.studio_choice_kind==="package"?"packageChoice":"optionalId"} value={i.id} checked={selected.includes(i.id)} onChange={e=>setSelected(old=>i.studio_choice_kind==="package"?[...old.filter(id=>!items.some(x=>x.id===id&&x.studio_choice_kind==="package")),i.id]:e.target.checked?[...old,i.id]:old.filter(x=>x!==i.id))}/>}<span><strong>{i.name}</strong><small>{i.description||""}{Number(i.quantity)!==1?" · Qty "+i.quantity:""}</small></span><strong>{money(cents(Number(i.quantity)*Number(i.unit_price)))}</strong></label>)}</div>
 {quote&&canChoose&&items.filter(i=>i.studio_choice_kind==="package"&&selected.includes(i.id)).map(i=><input key={i.id} type="hidden" name="optionalId" value={i.id}/>)}
 {quote&&canAccept&&!canChoose&&selected.map(id=><input key={id} type="hidden" name="optionalId" value={id}/>)}
 {quote&&doc.terms&&<section className={styles.payment}><h2>Terms</h2><p className="whitespace-pre-wrap">{doc.terms}</p></section>}
 {!quote&&doc.memo&&<p className={styles.sub}>{doc.memo}</p>}
 {!quote&&payment&&<PaymentPanel invoice={doc} organizationId={organizationId} depositCents={payment.depositCents} channels={payment.channels} zelle={payment.zelle} payments={payment.payments} pendingZelle={payment.pendingZelle} pixiesetNote={payment.pixiesetNote} reservation={payment.reservation} collectionBlocked={payment.collectionBlocked}/>}
 </section><aside className={styles.summary} aria-live="polite"><p className={styles.eyebrow}>Your investment</p><h2>{quote?"Proposal summary":"Invoice summary"}</h2>{chosen.map(i=><div key={i.id} className={styles.summaryLine}><span>{i.name}</span><span>{money(cents(Number(i.quantity)*Number(i.unit_price)))}</span></div>)}
 {Number(doc.discount_total)!==0&&<div className={styles.summaryLine}><span>Discount</span><span>−{money(cents(doc.discount_total))}</span></div>}
 {Number(doc.tax_total)!==0&&<div className={styles.summaryLine}><span>Tax</span><span>{money(cents(doc.tax_total))}</span></div>}
 <div className={styles.total}><span>Total</span><strong>{money(total)}</strong></div>
 {quote&&doc.studio_deposit_bps!=null&&<><div className={styles.summaryLine}><span>Reservation deposit</span><strong>{money(Math.round(total*doc.studio_deposit_bps/10000))}</strong></div><div className={styles.summaryLine}><span>Remaining balance</span><strong>{money(total-Math.round(total*doc.studio_deposit_bps/10000))}</strong></div></>}
 {canAccept?<><input type="hidden" name="proposalId" value={doc.id}/><input type="hidden" name="version" value={doc.version}/><button className={styles.primary} type="submit" name="intent" value="accept">Accept proposal</button>{doc.studio_request_id&&<button className={styles.reset} type="submit" name="intent" value="save">Save choices</button>}<p className={styles.note}>Your choices will be saved when you accept.</p></>:quote?<div className={styles.pending}>{doc.status==="accepted"?"Proposal accepted":"Proposal unavailable"}</div>:<><div className={styles.summaryLine}><span>Paid</span><span>{money(cents(doc.amount_paid))}</span></div><div className={styles.summaryLine}><span>Balance due</span><strong>{money(cents(doc.balance_due))}</strong></div><div className={styles.pending}>{doc.status==="paid"?"Paid":"Choose a payment method below. Studio OS updates only after verified reconciliation."}</div></>}
 </aside></form><footer className={styles.footer}><span>{brand}</span><span>Made with intention.</span></footer>
 </div></main>;
}
