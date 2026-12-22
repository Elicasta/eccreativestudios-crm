import {notFound} from "next/navigation";
import {requireUser} from "@/lib/supabase/auth";
import {isDocumentStaging} from "@/lib/document-staging";
import RealClientDocument from "@/features/client-documents/RealClientDocument";
import {collectionChannelsForSlug} from "@/features/client-documents/workflow.mjs";
import {stagingStripeAllowed} from "@/lib/stripe-mode";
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
 const [{data:org},{data:contact}]=await Promise.all([supabase.from("organizations").select("slug,name").eq("id",doc.organization_id).maybeSingle(),supabase.from("contacts").select("first_name,last_name").eq("organization_id",doc.organization_id).eq("id",doc.contact_id).maybeSingle()]);
 if(!contact||!["ec-creative-studios","the-story-room"].includes(org?.slug))notFound();
 const {data:items,error:itemsError}=await supabase.from(quote?"proposal_items":"invoice_items").select(quote?"id,name,description,quantity,unit_price,is_optional,is_selected,studio_choice_kind":"id,name,description,quantity,unit_price").eq("organization_id",doc.organization_id).eq(quote?"proposal_id":"invoice_id",doc.id).order("position");
 if(itemsError)throw new Error("Unable to load document items");
 let payment=null;
 if(!quote){
  const [{data:workflow},{data:settings},{data:payments},{data:reports},{data:reservation}]=await Promise.all([
   supabase.from("studio_invoice_workflows").select("state,route,snapshot,external_reference,pixieset_balance_cents,pixieset_balance_verified_at,pixieset_cancelled_at").eq("invoice_id",doc.id).maybeSingle(),
   supabase.from("studio_payment_settings").select("zelle_recipient_name,zelle_recipient_handle,zelle_instructions,zelle_verified,zelle_enabled,stripe_enabled").eq("organization_id",doc.organization_id).maybeSingle(),
   supabase.from("payments").select("id,amount,currency,status,method,received_at,receipt_number,purpose").eq("invoice_id",doc.id).eq("organization_id",doc.organization_id).order("created_at"),
   supabase.from("studio_zelle_reports").select("id,status,amount_cents,purpose").eq("invoice_id",doc.id).eq("status","pending").maybeSingle(),
   supabase.from("studio_payment_reservations").select("id,channel,purpose,amount_cents,status,checkout_url").eq("invoice_id",doc.id).eq("status","active").maybeSingle()
  ]);
  const pixiesetBlocked=org.slug==="ec-creative-studios"&&workflow?.route==="pixieset"&&workflow?.external_reference&&["transfer_review","open"].includes(workflow?.state)&&!workflow?.pixieset_cancelled_at&&(!workflow?.pixieset_balance_verified_at||workflow?.pixieset_balance_cents==null||Number(workflow?.pixieset_balance_cents)>0);
  const channels=collectionChannelsForSlug(org.slug).filter(channel=>channel!=="stripe"||(settings?.stripe_enabled!==false&&stagingStripeAllowed({staging:true})));
  payment={depositCents:Number(workflow?.snapshot?.depositCents||0),channels:workflow?.state==="open"||!workflow?channels.filter(channel=>channel!=="pixieset"||workflow?.state==="open"):[],zelle:settings,payments:payments||[],pendingZelle:reports,reservation:reservation||null,collectionBlocked:pixiesetBlocked?"An external Pixieset invoice is active. Card and Zelle stay closed until the studio verifies a zero Pixieset balance or cancellation.":"",pixiesetNote:org.slug==="ec-creative-studios"?(Number(doc.balance_due)>0?"Pixieset remains available only for the outstanding Studio OS balance after the external invoice is verified.":"This invoice is paid in Studio OS. Do not collect again through Pixieset."):null};
 }
 const p=await searchParams;
 return <RealClientDocument kind={kind} doc={doc} items={items||[]} client={[contact.first_name,contact.last_name].filter(Boolean).join(" ")} error={p?.error} brand={org.name} payment={payment} organizationId={doc.organization_id}/>;
}
