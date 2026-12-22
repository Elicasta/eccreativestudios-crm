"use client";
import { useEffect,useState } from "react";
import {documents,quoteTotals,createAcceptedSnapshot,money} from "./model.mjs";
import styles from "./documents.module.css";
import WorkflowPanel from "./WorkflowPanel";
import {newWorkflow,workflowCommand,workflowLabel} from "./workflow.mjs";

import {initial,restoreDemo,storageKey} from "./demo-storage.mjs";
export default function ClientDocumentsPreview(){
 const [brand,setBrand]=useState("eccs");
 const [staff,setStaff]=useState(false);
 
 const [tab,setTab]=useState("quote");
 const [choices,setChoices]=useState(initial);
 const [hydrated,setHydrated]=useState(false);
 const [savedNotice,setSavedNotice]=useState(false);
 useEffect(()=>{let saved=initial();try{saved=restoreDemo(localStorage.getItem(storageKey))}catch{};const selected=new URLSearchParams(window.location.search).get("workspace")==="story"?"story":"eccs";setChoices(saved);setBrand(selected);setStaff(selected==="story");setTab(saved[selected].accepted?"invoice":"quote");setHydrated(true)},[]);
 useEffect(()=>{if(hydrated)try{localStorage.setItem(storageKey,JSON.stringify(choices))}catch{}},[choices,hydrated]);
 const doc=documents[brand], current=choices[brand];
 const totals=current.accepted||quoteTotals(doc,current.packageId,current.extras);
 const update=patch=>{setSavedNotice(false);setChoices(old=>({...old,[brand]:{...old[brand],...patch}}));};
 const accept=()=>{if(current.accepted)return;const accepted=createAcceptedSnapshot(doc,current.packageId,current.extras);update({accepted,workflow:newWorkflow(brand,doc.number,accepted)});setStaff(brand==="story");setTab("invoice")};
 const command=(input,actor)=>update({workflow:workflowCommand(current.workflow,input,actor)});
 return <main className={styles.root} style={{"--paper":doc.theme.paper,"--ink":doc.theme.ink,"--muted":doc.theme.muted,"--line":doc.theme.line,"--accent":doc.theme.accent,"--panel":doc.theme.panel}}>
   <nav className={styles.previewBar} aria-label="Preview controls">
     <a href={"/demo?workspace="+brand}>← CRM</a><span>PRIVATE DESIGN PREVIEW</span>
     <div className={styles.toggle}>{Object.entries(documents).map(([id,d])=><button key={id} aria-pressed={brand===id} onClick={()=>{setBrand(id);setStaff(id==="story");setTab(choices[id].accepted?"invoice":"quote");const url=new URL(window.location.href);url.searchParams.set("workspace",id);window.history.replaceState(null,"",url)}}>{d.brand}</button>)}</div>
     <button className={styles.reset} onClick={()=>setStaff(s=>!s)} aria-pressed={staff||brand==="story"} disabled={brand==="story"}>{brand==="story"?"Internal workspace":staff?"Client view":"Studio workflow"}</button><button className={styles.reset} onClick={()=>{setChoices(initial());setTab("quote")}}>Reset demo</button>
   </nav>
   <div className={styles.shell}>
    <header className={styles.header}><div><div className={styles.wordmark}>{doc.brand}</div><div className={styles.eyebrow}>{doc.eyebrow}</div></div><div className={styles.docNav}>{["quote","invoice"].map(t=><button key={t} aria-pressed={tab===t} disabled={t==="invoice"&&!current.accepted} onClick={()=>setTab(t)}>{t==="quote"?"Proposal":"Invoice"}</button>)}</div></header>
    <section className={styles.hero}>
      <p className={styles.eyebrow}>{tab==="quote"?(brand==="story"?"Internal quote draft":"A personal proposal"):(brand==="story"?"Internal invoice":"Your investment")} · {doc.number}</p>
      <h1>{tab==="quote"?doc.title:"Made for your story."}</h1>
      <p>{tab==="quote"?doc.intro:"A clear look at your selected experience and payment schedule."}</p>
      <div className={styles.byline}><span>Prepared for <strong>{doc.client}</strong></span><span>{doc.service}</span></div>
    </section>
    <div className={styles.columns}>
     <section className={styles.body}>
      {tab==="quote"?<>
       <h2>Choose your collection</h2><p className={styles.sub}>Find the right fit for the way you want to remember this.</p>
       <fieldset className={styles.packages} disabled={!!current.accepted}><legend className={styles.sr}>Choose one collection</legend>
       {doc.packages.map(p=><label key={p.id} className={styles.package} data-selected={current.packageId===p.id}>
        <div className={styles.packageTop}><input type="radio" name={"package-"+brand} value={p.id} checked={current.packageId===p.id} onChange={()=>update({packageId:p.id})}/><span>{p.recommended?"Studio recommendation":""}</span></div>
        <h3>{p.name}</h3><div className={styles.price}>{money(p.price)}</div><p>{p.description}</p><ul>{p.features.map(f=><li key={f}>{f}</li>)}</ul>
       </label>)}
       </fieldset>
       <h2>Make it yours</h2><p className={styles.sub}>Optional details to complete your experience.</p>
       <fieldset className={styles.extras} disabled={!!current.accepted}><legend className={styles.sr}>Optional add-ons</legend>{doc.extras.map(e=><label key={e.id} className={styles.extra}><input type="checkbox" checked={current.extras.includes(e.id)} onChange={event=>update({extras:event.target.checked?[...current.extras,e.id]:current.extras.filter(id=>id!==e.id)})}/><span><strong>{e.name}</strong><small>{e.description}</small></span><strong>{money(e.price)}</strong></label>)}</fieldset>
      </>:<>
        <p className={styles.eyebrow}>{current.accepted?(brand==="story"?"Internal invoice draft":"Demo proposal accepted"):"Illustrative invoice"}</p>
        <h2>Invoice details</h2><p className={styles.sub}>Billed to {doc.client} · {doc.service}</p>
        <div className={styles.lines}><div className={styles.lineHead}><span>Description</span><span>Amount</span></div>{totals.items.map(i=><div className={styles.line} key={i.id}><span>{i.name}</span><strong>{money(i.price)}</strong></div>)}<div className={styles.line}><strong>Total investment</strong><strong>{money(totals.total)}</strong></div></div>
        <section className={styles.payment}><h2>Payment schedule</h2><div className={styles.line}><span>Reservation deposit · 30%</span><strong>{money(totals.deposit)}</strong></div><div className={styles.line}><span>Remaining balance</span><strong>{money(totals.remaining)}</strong></div><p>{brand==="story"?"Payments are managed directly in Studio OS. This preview does not collect payments.":current.workflow&&["open","partially_paid","paid"].includes(current.workflow.status)?"Demo Pixieset handoff verified. No live payment link in this preview.":"Payment link available after the studio verifies the Pixieset handoff."}</p></section>
      </>}
     {(staff||brand==="story")&&<WorkflowPanel key={brand} brand={brand} workflow={current.workflow} onCommand={command}/>}
     </section>
     <aside className={styles.summary} aria-label="Investment summary" aria-live="polite">
      <p className={styles.eyebrow}>{tab==="quote"?"Your selections":"Invoice summary"}</p><h2>Your investment</h2>
      {totals.items.map(i=><div className={styles.summaryLine} key={i.id}><span>{i.name}</span><span>{money(i.price)}</span></div>)}
      <div className={styles.total}><span>Total</span><strong>{money(totals.total)}</strong></div>
      <div className={styles.summaryLine}><span>Reservation deposit</span><strong>{money(totals.deposit)}</strong></div><div className={styles.summaryLine}><span>Remaining balance</span><span>{money(totals.remaining)}</span></div>
      {tab==="quote"?<button className={styles.primary} onClick={current.accepted?()=>setTab("invoice"):accept}>{current.accepted?"View invoice":brand==="story"?"Create internal invoice":"Accept proposal"}</button>:<div className={styles.pending}>{current.accepted?workflowLabel(current.workflow):"Preview only · proposal not accepted"}</div>}
      {tab==="quote"&&!current.accepted&&<><button className={styles.reset} onClick={()=>{try{localStorage.setItem(storageKey,JSON.stringify(choices));setSavedNotice(true)}catch{setSavedNotice(false)}}}>Save choices</button>{savedNotice&&<p role="status" className={styles.note}>Choices saved.</p>}</>}
      <p className={styles.note}>{tab==="quote"?(brand==="story"?"Staff-only quote drafting and invoice approval.":"Accept when it feels right. Your selections will be saved for this demo."):"No real invoice was created. No payment has been collected."}</p>
     </aside>
    </div>
    <footer className={styles.footer}><span>{doc.brand}</span><span>Made with intention.</span><span>Sample data · no real client information</span></footer>
   </div>
 </main>;
}