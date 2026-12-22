"use server";
import {redirect,notFound} from "next/navigation";
import {requireOrganizationMembership} from "@/lib/supabase/auth";
import {isDocumentStaging} from "@/lib/document-staging";
import {isDemoReference} from "@/features/client-documents/packet.mjs";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function invoiceAction(form){
 if(!isDocumentStaging())notFound();
 const org=String(form.get("organizationId")||""),invoice=String(form.get("invoiceId")||""),id=String(form.get("requestId")||""),action=String(form.get("action")||"");
 if(![org,invoice,id].every(x=>uuid.test(x)))notFound();
 const {supabase}=await requireOrganizationMembership(org,["owner","admin"]);
 // Confirm invoice is in the selected workspace before RPC; RPC also checks authorization.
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
 }else notFound();
 redirect("/documents?workspace="+org+(result.error?"&error="+encodeURIComponent(result.error.code==="P0001"?result.error.message:"The action was not completed. Check the invoice status and try again."):""));
}
