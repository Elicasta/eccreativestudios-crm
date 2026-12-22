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
 const {error}=await supabase.rpc("studio_accept_quote",{target_proposal_id:id,expected_version:version,selected_optional_ids:ids});
 redirect("/portal/documents/quote/"+id+(error?"?error=Unable+to+accept.+Refresh+or+contact+the+studio.":""));
}
