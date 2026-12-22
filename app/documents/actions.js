"use server";
import {redirect,notFound} from "next/navigation";
import {revalidatePath} from "next/cache";
import {requireOrganizationMembership} from "@/lib/supabase/auth";
import {isDocumentStaging} from "@/lib/document-staging";
import {isDemoReference} from "@/features/client-documents/packet.mjs";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function invoiceAction(form){
 if(!isDocumentStaging())notFound();
 const org=String(form.get("organizationId")||""),invoice=String(form.get("invoiceId")||""),id=String(form.get("requestId")||""),action=String(form.get("action")||"");
 if(![org,invoice,id].every(x=>uuid.test(x)))notFound();
 const {supabase}=await requireOrganizationMembership(org,["owner","admin"]);
 const {data:row}=await supabase.from("invoices").select("id").eq("id",invoice).eq("organization_id",org).is("deleted_at",null).maybeSingle();
 if(!row)notFound();
 let result;
 if(action==="enroll")result=await supabase.rpc("studio_start_invoice_workflow",{target_invoice_id:invoice,request_id:id});
 else if(["approve","report_transfer","verify_transfer"].includes(action)){
  const reference=String(form.get("reference")||"").trim();
  if(action!=="approve"&&!isDemoReference(reference))redirect("/documents?workspace="+org+"&error="+encodeURIComponent("Test mode requires a DEMO- reference."));
  const input=action==="approve"?{}:action==="report_transfer"?{reference}:{reference,amountCents:Number(form.get("amountCents")),currency:String(form.get("currency")||"").trim().toUpperCase()};
  if(action==="verify_transfer"&&(!Number.isSafeInteger(input.amountCents)||input.amountCents<=0))redirect("/documents?workspace="+org+"&error=Invalid+amount");
  result=await supabase.rpc("studio_invoice_command",{target_invoice_id:invoice,request_id:id,action_name:action,input});
 }else if(action==="verify_zelle"||action==="reject_zelle"){
  const reportId=String(form.get("reportId")||"");
  if(!uuid.test(reportId))notFound();
  const {data:report}=await supabase.from("studio_zelle_reports").select("id,invoice_id,organization_id,purpose").eq("id",reportId).eq("organization_id",org).eq("invoice_id",invoice).maybeSingle();
  if(!report)notFound();
  if(action==="verify_zelle"){
   const reference=String(form.get("reference")||"").trim();
   if(!isDemoReference(reference))redirect("/documents?workspace="+org+"&error="+encodeURIComponent("Test mode requires a DEMO- bank reference."));
   result=await supabase.rpc("studio_verify_zelle_payment",{report_id:reportId,request_id:id,bank_reference:reference,confirmed_amount_cents:Number(form.get("amountCents")),target_invoice_id:invoice,org_id:org});
  }else result=await supabase.rpc("studio_reject_zelle_payment",{report_id:reportId,request_id:id,reason:String(form.get("reason")||""),target_invoice_id:invoice,org_id:org});
 }else if(action==="refund_stripe"){
  if(String(form.get("paymentIntentId")||"").startsWith("pi_demo_"))redirect("/documents?workspace="+org+"&error=Use+the+simulation+controls+for+synthetic+payments");
  const {refundStripePayment}=await import("@/features/payments/refund");
  result=await refundStripePayment({organizationId:org,invoiceId:invoice,paymentIntentId:String(form.get("paymentIntentId")||""),amountCents:Number(form.get("amountCents"))});
 }else if(action==="verify_pixieset"){
  const cancelled=form.get("cancelled")==="on";
  const remaining=cancelled?0:Number(form.get("remainingCents"));
  if(!cancelled&&(!Number.isSafeInteger(remaining)||remaining<0))redirect("/documents?workspace="+org+"&error=Invalid+Pixieset+balance");
  result=await supabase.rpc("studio_verify_pixieset_collection",{target_invoice_id:invoice,remaining_cents:remaining,cancelled});
 }else if(["simulate_success","simulate_failure","simulate_refund","simulate_dispute_lost","simulate_dispute_won"].includes(action)){
  const kind=action==="simulate_success"?"payment_succeeded":action==="simulate_failure"?"payment_failed":action==="simulate_refund"?"refund":action==="simulate_dispute_lost"?"dispute_lost":"dispute_won";
  result=await supabase.rpc("studio_simulate_staging_payment_event",{target_invoice_id:invoice,event_kind:kind,amount_cents:Number(form.get("amountCents")||0)||null});
 }else notFound();
 revalidatePath("/documents");
 redirect("/documents?workspace="+org+(result?.error?"&error="+encodeURIComponent(result.error.code==="P0001"?result.error.message:result.error.message||"The action was not completed. Check the invoice status and try again."):"&saved="+encodeURIComponent(action)));
}
