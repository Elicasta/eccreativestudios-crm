"use server";
import {notFound,redirect} from "next/navigation";
import {requireUser} from "@/lib/supabase/auth";
import {isDocumentStaging} from "@/lib/document-staging";
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function acceptStudioQuote(form){
 if(!isDocumentStaging())notFound();
 const id=String(form.get("proposalId")||""),version=Number(form.get("version")),ids=form.getAll("optionalId").map(String);
 if(!uuid.test(id)||!Number.isInteger(version)||version<1||ids.length>100||ids.some(x=>!uuid.test(x)))notFound();
 const {supabase}=await requireUser();
 const {data:quote}=await supabase.from("proposals").select("studio_request_id").eq("id",id).maybeSingle();
 const save=form.get("intent")==="save";
 if(save&&!quote?.studio_request_id)notFound();
 const {error}=quote?.studio_request_id?await supabase.rpc("studio_select_builder_quote",{target_proposal_id:id,expected_version:version,selected_optional_ids:ids,accept_quote:!save}):await supabase.rpc("studio_accept_quote",{target_proposal_id:id,expected_version:version,selected_optional_ids:ids});
 redirect("/portal/documents/quote/"+id+(error?"?error="+encodeURIComponent(error.code==="P0001"?error.message:"Unable to save or accept. Refresh or contact the studio."):""));
}
export async function reserveZellePayment(form){
 if(!isDocumentStaging())notFound();
 const invoiceId=String(form.get("invoiceId")||""),purpose=String(form.get("purpose")||"");
 if(!uuid.test(invoiceId)||!["deposit","remaining","full"].includes(purpose))notFound();
 const {supabase}=await requireUser();
 const {error}=await supabase.rpc("studio_reserve_invoice_payment",{target_invoice_id:invoiceId,payment_channel:"zelle",payment_purpose:purpose});
 redirect("/portal/documents/invoice/"+invoiceId+(error?"?error="+encodeURIComponent(error.code==="P0001"?error.message:"Unable to reserve Zelle for this invoice."):""));
}
export async function releaseZelleReservation(form){
 if(!isDocumentStaging())notFound();
 const invoiceId=String(form.get("invoiceId")||"");
 if(!uuid.test(invoiceId))notFound();
 const {supabase}=await requireUser();
 const {error}=await supabase.rpc("studio_release_zelle_reservation",{target_invoice_id:invoiceId});
 redirect("/portal/documents/invoice/"+invoiceId+(error?"?error="+encodeURIComponent(error.code==="P0001"?error.message:"Unable to release the Zelle reservation."):""));
}
export async function reportZellePayment(form){
 if(!isDocumentStaging())notFound();
 const organizationId=String(form.get("organizationId")||""),invoiceId=String(form.get("invoiceId")||""),requestId=String(form.get("requestId")||""),purpose=String(form.get("purpose")||""),note=String(form.get("confirmationNote")||"").trim(),fileId=String(form.get("confirmationFile")||"");
 if(![organizationId,invoiceId,requestId].every(x=>uuid.test(x))||!["deposit","remaining","full"].includes(purpose)||note.length>500||(fileId&&!uuid.test(fileId)))notFound();
 const {supabase}=await requireUser();
 const {error}=await supabase.rpc("studio_report_zelle_payment",{target_invoice_id:invoiceId,request_id:requestId,payment_purpose:purpose,confirmation_note:note||null,confirmation_file:fileId||null});
 redirect("/portal/documents/invoice/"+invoiceId+(error?"?error="+encodeURIComponent(error.code==="P0001"?error.message:"Unable to report the Zelle payment."):""));
}
