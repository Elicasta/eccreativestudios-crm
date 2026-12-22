const DIGEST=Deno.env.get("EC_SESSION_VISION_PREVIEW_DIGEST")||"";
const encoder=new TextEncoder();
const hex=(b:ArrayBuffer)=>Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,"0")).join("");
const hash=async(b:Uint8Array)=>hex(await crypto.subtle.digest("SHA-256",b));
const json=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json","cache-control":"no-store"}});
const arrays=["sessionFeelings","momentsThatMatter","avoidFeelings","environments","colorsTextures","wardrobeDirection","nervousAbout"];
const strings=["avoidOther","inspirationLinks","stylingGuidance","movementPreference","meaningfulSeason","rememberYearsFromNow","oneImageFeeling","whyECCreative"];
Deno.serve(async(req)=>{
  if(Deno.env.get("SUPABASE_URL")!=="https://rpvjxvwvoqjugjfjesfq.supabase.co"||!/^([a-f0-9]{64})$/.test(DIGEST))return json({error:"Preview not configured"},503);
  if(req.method!=="POST")return json({error:"Method not allowed"},405);
  const supplied=await hash(encoder.encode(req.headers.get("x-ec-intake-key")||""));
  let diff=0;for(let i=0;i<DIGEST.length;i++)diff|=DIGEST.charCodeAt(i)^supplied.charCodeAt(i);
  if(diff)return json({error:"Unauthorized"},401);
  const url=Deno.env.get("SUPABASE_URL"), key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!key)return json({error:"Not configured"},503);
  const headers={apikey:key,authorization:"Bearer "+key,"content-type":"application/json"};
  const rpc=async(name:string,body:unknown)=>fetch(url+"/rest/v1/rpc/"+name,{method:"POST",headers,body:JSON.stringify(body)});
  try{
    if(Number(req.headers.get("content-length")||0)>4_000_000)return json({error:"Upload too large"},413);
    const bytes=await req.arrayBuffer();if(bytes.byteLength>4_000_000)return json({error:"Upload too large"},413);
    const form=await new Response(bytes,{headers:{"content-type":req.headers.get("content-type")||""}}).formData();
    const input=JSON.parse(String(form.get("payload")||"{}"));
    const email=typeof input.email==="string"?input.email.trim().toLowerCase():"";
    const id=String(input.submissionKey||"");
    if(!/^[a-z0-9._+-]{1,80}@example\.com$/.test(email)||!/^[a-f0-9-]{36}$/.test(id))return json({error:"Preview requires a test @example.com email and valid submission."},400);
    const allowed=await rpc("consume_rate_limit",{rate_key:"session-vision-preview",allowed_requests:30,window_seconds:60});
    if(!allowed.ok)return json({error:"Please try again later"},503);
    if(await allowed.json()!==true)return json({error:"Please slow down"},429);
    const payload:Record<string,unknown>={email,firstName:typeof input.firstName==="string"?input.firstName.trim().slice(0,80)||"Preview client":"Preview client",source:"website",service:"Session Vision (Preview)",isTest:true};
    for(const k of arrays){if(Array.isArray(input[k]))payload[k]=input[k].filter((v:unknown)=>typeof v==="string").slice(0,30).map((v:string)=>v.slice(0,120));}
    for(const k of strings){if(typeof input[k]==="string")payload[k]=input[k].slice(0,3000);}
    const files=form.getAll("images");if(files.length>3)return json({error:"Choose up to 3 images"},400);
    let total=0;const checked:{file:File;bytes:Uint8Array;path:string;type:string}[]=[];
    for(const file of files){
      if(!(file instanceof File))return json({error:"Invalid file"},400);
      total+=file.size;if(total>3_000_000||file.size===0)return json({error:"Images must total under 3 MB"},413);
      const b=new Uint8Array(await file.arrayBuffer());
      const isJpeg=b[0]===255&&b[1]===216&&b[2]===255;
      const isPng=b.length>=8&&[137,80,78,71,13,10,26,10].every((x,i)=>b[i]===x);
      const isWebp=b.length>=12&&String.fromCharCode(...b.slice(0,4))==="RIFF"&&String.fromCharCode(...b.slice(8,12))==="WEBP";
      const ext=isJpeg?"jpg":isPng?"png":isWebp?"webp":"";
      if(!ext)return json({error:"Only JPEG, PNG or WebP images are allowed"},400);
      const type=ext==="jpg"?"image/jpeg":"image/"+ext; checked.push({file,bytes:b,path:id+"/"+await hash(b)+"."+ext,type});
    }
    const attachments=[];
    for(const f of checked){
      const res=await fetch(url+"/storage/v1/object/session-vision-preview/"+f.path,{method:"POST",headers:{apikey:key,authorization:"Bearer "+key,"content-type":f.type,"x-upsert":"true"},body:f.bytes});
      if(!res.ok)return json({error:"Image storage unavailable. Retry your submission."},503);
      attachments.push({bucket:"session-vision-preview",path:f.path,name:f.file.name.slice(0,180),size:f.file.size,type:f.type});
    }
    payload.inspirationImages=attachments;
    const result=await rpc("submit_public_inquiry",{org_slug:"ec-creative-studios",inquiry_form_slug:"session-vision-preview",submission_key:"session-vision:"+id,payload});
    if(!result.ok)return json({error:"Intake could not be saved. Try again."},503);
    const data=await result.json();
    return json({success:true,submissionId:data.submissionId,duplicate:data.duplicate});
  }catch{return json({error:"Invalid or unavailable submission. Please retry."},400);}
});