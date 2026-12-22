import PendingSubmit from "@/features/client-documents/PendingSubmit";
import InvoiceSchedule from "@/features/client-documents/InvoiceSchedule";
import {loadWorkspaceMemberships} from "@/lib/supabase/workspace-memberships";
import {buildTransferPacket} from "@/features/client-documents/packet.mjs";
import Link from "next/link";
import {notFound} from "next/navigation";
import {requireUser,requireOrganizationMembership} from "@/lib/supabase/auth";
import {isDocumentStaging} from "@/lib/document-staging";
import {invoiceAction} from "./actions";
import {money} from "@/features/client-documents/model.mjs";
export const dynamic="force-dynamic";
export const metadata={title:"Studio document workflow",robots:{index:false,follow:false}};
const format=value=>money(Math.round(Number(value)*100));
const btn="rounded-lg bg-[#2f4635] text-white px-4 py-3 text-sm font-semibold";
const inputClass="w-full rounded-lg border border-[#e6ded2] bg-white px-3 py-2";
function Command({org,invoice,action,label,children}){
 return <form action={invoiceAction} className="mt-4 space-y-3"><input type="hidden" name="organizationId" value={org}/><input type="hidden" name="invoiceId" value={invoice}/><input type="hidden" name="requestId" value={crypto.randomUUID()}/><input type="hidden" name="action" value={action}/>{children}<PendingSubmit className={btn}>{label}</PendingSubmit></form>;
}
export default async function Documents({searchParams}){
 if(!isDocumentStaging())notFound();
 const params=await searchParams;
 const {supabase,user}=await requireUser();
 const members=await loadWorkspaceMemberships(supabase,user.id,["owner","admin"]);
 const permitted=(members||[]).filter(m=>["ec-creative-studios","the-story-room"].includes(m.organizations?.slug));
 if(!permitted.length)notFound();
 const current=params?.workspace?permitted.find(m=>m.organization_id===params.workspace):permitted[0];
 if(!current)notFound();
 const org=current.organization_id, native=current.organizations.slug==="the-story-room";
 await requireOrganizationMembership(org,["owner","admin"]);
 const [invoices,workflows,events,contacts,proposals]=await Promise.all([
 supabase.from("invoices").select("id,number,contact_id,status,kind,total,amount_paid,balance_due,currency").eq("organization_id",org).is("deleted_at",null).order("created_at",{ascending:false}).limit(100),
 supabase.from("studio_invoice_workflows").select("invoice_id,route,state,snapshot,external_reference").eq("organization_id",org),
 supabase.from("studio_invoice_events").select("id,invoice_id,command,actor_role,resulting_state,created_at,payload").eq("organization_id",org).order("id",{ascending:false}).limit(500),
 supabase.from("contacts").select("id,first_name,last_name").eq("organization_id",org).is("deleted_at",null).order("first_name").limit(100),
 supabase.from("proposals").select("id,number,title,contact_id,status,total").eq("organization_id",org).is("deleted_at",null).order("created_at",{ascending:false}).limit(50)
 ]);
 if([invoices,workflows,events,contacts,proposals].some(x=>x.error))throw new Error("Unable to load document workflow");
 const byId=Object.fromEntries((workflows.data||[]).map(w=>[w.invoice_id,w]));
 const names=Object.fromEntries((contacts.data||[]).map(c=>[c.id,[c.first_name,c.last_name].filter(Boolean).join(" ")]));
 return <main className="min-h-screen bg-[#faf7f2] text-[#2c2420] px-5 py-8"><div className="max-w-5xl mx-auto space-y-8">
 <header className="flex flex-wrap items-center justify-between gap-4"><Link href={"/?workspace="+org} className="text-sm underline">← CRM</Link><div className="flex flex-wrap gap-2">{permitted.map(m=><Link key={m.organization_id} href={"/documents?workspace="+m.organization_id} className={"px-3 py-2 rounded-lg text-sm "+(org===m.organization_id?"bg-[#2f4635] text-white":"border border-[#e6ded2]")}>{m.organizations.name}</Link>)}</div></header>
 <div><p className="text-xs uppercase tracking-widest text-[#766557]">Private database staging · provider execution disabled</p><h1 className="font-serif text-4xl sm:text-5xl mt-3">{native?"Internal documents":"Client document workflow"}</h1><p className="mt-3 text-[#766557]">{native?"Approve invoices and manage payments in Studio OS. No Pixieset transfer.":"Approve invoice drafts, prepare the transfer packet, and verify the Pixieset copy before payment reconciliation."}</p></div>
 {params?.error&&<p className="bg-red-50 text-red-800 p-3 rounded" role="alert">{params.error}</p>}
 <section className="border border-[#e6ded2] rounded-xl p-5 bg-white"><h2 className="font-serif text-2xl">Quotes</h2>{proposals.data?.length?proposals.data.map(p=><div key={p.id} className="flex flex-wrap items-center justify-between border-b py-3 gap-2"><div><Link className="underline" href={"/contacts/"+p.contact_id}>{p.number} · {p.title}</Link><p className="text-xs text-[#766557]">{p.status} · {names[p.contact_id]}</p></div><strong>{format(p.total)}</strong></div>):<p className="text-sm mt-3">No quotes yet. Open a contact to create one using the existing CRM quote builder.</p>}
 <div className="mt-4 flex flex-wrap gap-2">{(contacts.data||[]).slice(0,12).map(c=><Link key={c.id} className="rounded-lg border px-3 py-2 text-sm" href={"/contacts/"+c.id}>{names[c.id]}</Link>)}</div></section>
 <section><h2 className="font-serif text-2xl mb-3">Invoices</h2>{!invoices.data?.length&&<div className="p-5 rounded-xl border bg-white">No invoices yet. Create a draft from the contact’s signed contract, then return here to approve it.</div>}
 <div className="space-y-4">{invoices.data?.map(i=>{const w=byId[i.id];return <article key={i.id} className="rounded-xl bg-white border border-[#e6ded2] p-5"><div className="flex justify-between gap-3 flex-wrap"><div><h3 className="font-serif text-2xl">{i.number}</h3><p className="text-sm text-[#766557]">{names[i.contact_id]} · {i.kind} · {i.status}</p></div><div className="text-right"><strong>{format(i.total)}</strong><p className="text-sm">Outstanding {format(i.balance_due)}</p></div></div>
 {!w&&i.status==="draft"&&<Command org={org} invoice={i.id} action="enroll" label="Start approval workflow"/>}
 {w&&<><InvoiceSchedule snapshot={w.snapshot} currency={i.currency}/><p className="mt-4 text-sm font-semibold">Workflow: {w.state.replaceAll("_"," ")}</p><p className="text-xs text-[#766557]">Stored approved snapshot · {w.route}</p>
 {w.state==="review"&&<Command org={org} invoice={i.id} action="approve" label={native?"Approve and issue internal invoice":"Approve transfer packet"}/>}
 {!native&&w.state!=="review"&&<details className="mt-4"><summary className="cursor-pointer">Approved transfer packet</summary><pre className="mt-2 whitespace-pre-wrap break-all bg-[#faf7f2] p-3 rounded text-xs">{JSON.stringify(buildTransferPacket({...w.snapshot,idempotencyKey:i.id+":v1",depositCents:w.snapshot.depositCents??0,remainingCents:w.snapshot.remainingCents??w.snapshot.totalCents}),null,2)}</pre></details>}
 {w.state==="approved"&&<Command org={org} invoice={i.id} action="report_transfer" label="Record external draft"><label className="block text-sm">Pixieset invoice reference<input className={inputClass} name="reference" required maxLength={160}/></label></Command>}
 {w.state==="transfer_review"&&<Command org={org} invoice={i.id} action="verify_transfer" label="Verify against Pixieset"><label className="block text-sm">External invoice reference<input className={inputClass} name="reference" required placeholder={w.external_reference}/></label><label className="block text-sm">Exact total in cents ({format(i.total)})<input className={inputClass} name="amountCents" required type="number" min="1" step="1"/></label><label className="block text-sm">Currency<input className={inputClass} name="currency" required defaultValue={i.currency}/></label></Command>}
 {w.state==="open"&&<p className="mt-4 text-sm">Ready for verified payment reconciliation; live provider operations are disabled in staging.</p>}
 <details className="mt-4"><summary className="text-sm cursor-pointer">Audit history</summary><ul className="mt-2 space-y-2 text-xs">{events.data.filter(e=>e.invoice_id===i.id).map(e=><li key={e.id}>{e.command.replaceAll("_"," ")} · {e.actor_role} {e.payload?.reference?` · ${e.payload.reference}`:""} · {new Date(e.created_at).toLocaleString("en-US",{timeZone:"America/New_York"})}</li>)}</ul></details>
 </>}
 </article>})}</div></section>
 </div></main>;
}
