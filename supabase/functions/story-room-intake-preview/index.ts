const DIGEST=Deno.env.get("EC_STORY_ROOM_PREVIEW_DIGEST")||"";
const hash=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),v=>v.toString(16).padStart(2,"0")).join("");
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
Deno.serve(async(req)=>{
  if(Deno.env.get("SUPABASE_URL")!=="https://rpvjxvwvoqjugjfjesfq.supabase.co"||!/^([a-f0-9]{64})$/.test(DIGEST))return json({error:"Preview not configured"},503);
  if(req.method!=="POST")return json({error:"Method not allowed"},405);
  const auth=req.headers.get("authorization")||"";
  const supplied=await hash(auth.startsWith("Bearer ")?auth.slice(7):"");
  let diff=0;for(let i=0;i<DIGEST.length;i++)diff|=DIGEST.charCodeAt(i)^supplied.charCodeAt(i);
  if(diff)return json({error:"Unauthorized"},401);
  const url=Deno.env.get("SUPABASE_URL"), key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!key)return json({error:"Not configured"},503);
  const rpc=async(name:string,body:unknown)=>fetch(url+"/rest/v1/rpc/"+name,{method:"POST",headers:{apikey:key,authorization:"Bearer "+key,"content-type":"application/json"},body:JSON.stringify(body)});
  try{
    if(Number(req.headers.get("content-length")||0)>8192)return json({error:"Too large"},413);
    const body=await req.text();if(body.length>8192)return json({error:"Too large"},413);
    const b=JSON.parse(body);const str=(v:unknown)=>typeof v==="string"?v.trim():"";
    const email=str(b.email).toLowerCase(),name=str(b.name),eventType=str(b.eventType),eventDate=str(b.eventDate);
    const date=new Date(eventDate+"T00:00:00Z");
    const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
    if(!/^[^@\s]{1,80}@example\.com$/.test(email)||!name||name.length>120||!["Wedding","Corporate event","Private celebration","Other"].includes(eventType)||!/^\d{4}-\d{2}-\d{2}$/.test(eventDate)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==eventDate||eventDate<today||b.inquiryConsent!==true)return json({error:"Invalid preview inquiry. Use a test email."},400);
    const rate=await rpc("consume_rate_limit",{rate_key:"story-room-preview",allowed_requests:30,window_seconds:60});
    if(!rate.ok)return json({error:"Unavailable"},503);
    if(await rate.json()!==true)return json({error:"Please slow down"},429);
    const submissionKey="story-room-preview:"+await hash(JSON.stringify([email,name,eventType,eventDate,b.promotionalConsent===true]));
    const payload={firstName:name.split(/\s+/)[0],lastName:name.split(/\s+/).slice(1).join(" "),name,email,service:eventType,eventType,eventDate,inquiryConsent:true,promotionalConsent:b.promotionalConsent===true,consentRecordedAt:new Date().toISOString(),consentSource:"story-room-website",source:"website",isTest:true};
    const result=await rpc("submit_public_inquiry",{org_slug:"the-story-room",inquiry_form_slug:"event-inquiry-preview",submission_key:submissionKey,payload});
    if(!result.ok)return json({error:"Could not save inquiry"},503);
    const saved=await result.json();return json({ok:true,submissionId:saved.submissionId,duplicate:saved.duplicate});
  }catch{return json({error:"Invalid inquiry or temporary error"},400);}
});