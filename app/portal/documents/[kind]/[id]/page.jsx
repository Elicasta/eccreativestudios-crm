import {notFound} from "next/navigation";
import {requireUser} from "@/lib/supabase/auth";
import {isDocumentStaging} from "@/lib/document-staging";
import RealClientDocument from "@/features/client-documents/RealClientDocument";
export const dynamic="force-dynamic";
export const metadata={title:"Your studio documents",robots:{index:false,follow:false}};
export default async function Page({params,searchParams}){
 if(!isDocumentStaging())notFound();
 const {kind,id}=await params;
 if(!["quote","invoice"].includes(kind)||!/^[0-9a-f-]{36}$/i.test(id))notFound();
 const {supabase,user}=await requireUser();
 const quote=kind==="quote";
 const {data:doc,error}=await supabase.from(quote?"proposals":"invoices").select(quote?"id,organization_id,contact_id,number,title,status,currency,version,subtotal,discount_total,tax_total,total,terms,expires_at,studio_deposit_bps,studio_request_id":"id,organization_id,contact_id,number,status,currency,kind,subtotal,discount_total,tax_total,total,amount_paid,balance_due,due_at,memo").eq("id",id).is("deleted_at",null).maybeSingle();
 if(error||!doc||!(quote?["sent","viewed","accepted"]:["open","partially_paid","paid","past_due"]).includes(doc.status))notFound();
 const {data:member}=await supabase.from("client_portal_memberships").select("organization_id,contact_id").eq("user_id",user.id).eq("organization_id",doc.organization_id).eq("contact_id",doc.contact_id).eq("status","active").maybeSingle();
 if(!member)notFound();
 const [{data:org},{data:contact}]=await Promise.all([supabase.from("organizations").select("slug").eq("id",doc.organization_id).maybeSingle(),supabase.from("contacts").select("first_name,last_name").eq("organization_id",doc.organization_id).eq("id",doc.contact_id).maybeSingle()]);
 if(!contact||org?.slug!=="ec-creative-studios")notFound();
 const {data:items,error:itemsError}=await supabase.from(quote?"proposal_items":"invoice_items").select(quote?"id,name,description,quantity,unit_price,is_optional,is_selected,studio_choice_kind":"id,name,description,quantity,unit_price").eq("organization_id",doc.organization_id).eq(quote?"proposal_id":"invoice_id",doc.id).order("position");
 if(itemsError)throw new Error("Unable to load document items");
 const p=await searchParams;
 return <RealClientDocument kind={kind} doc={doc} items={items||[]} client={[contact.first_name,contact.last_name].filter(Boolean).join(" ")} error={p?.error}/>;
}
