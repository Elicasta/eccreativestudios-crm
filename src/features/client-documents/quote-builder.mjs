export function validateBuilder({title,depositPercent,lines}){
 const deposit=String(depositPercent).trim();if(!/^\d{1,3}(\.\d{1,2})?$/.test(deposit)||Number(deposit)>100)throw Error("Enter a deposit between 0 and 100%.");
 if(!title.trim()||title.length>180||!Array.isArray(lines)||!lines.length||lines.length>30)throw Error("Enter a title and 1–30 lines.");
 const clean=lines.map(l=>{
  const price=String(l.price).trim(),qty=String(l.quantity).trim();
  if(!["package","addon","required"].includes(l.kind)||!l.name.trim()||l.name.length>180||String(l.description||"").length>2000||!/^\d{1,7}(\.\d{1,2})?$/.test(price)||Number(price)>1000000||!/^\d{1,4}(\.\d{1,2})?$/.test(qty)||Number(qty)<=0||Number(qty)>1000||(l.kind==="package"&&Number(qty)!==1))throw Error("Check each line name, quantity and price.");
  return {kind:l.kind,name:l.name.trim(),description:String(l.description||"").trim(),quantity:Number(qty),unitPriceCents:Math.round(Number(price)*100),selected:l.kind==="required"||!!l.selected,catalogId:l.catalogId||null,saveCatalog:!!l.saveCatalog};
 });
 if(clean.filter(l=>l.kind==="package"&&l.selected).length!==1)throw Error("Choose exactly one default package.");
 const totalCents=clean.filter(l=>l.selected).reduce((s,l)=>s+Math.round(Math.round(l.quantity*100)*l.unitPriceCents/100),0);
 if(totalCents<=0)throw Error("Quote total must be positive.");
 const depositBps=Math.round(Number(deposit)*100),depositCents=Math.round(totalCents*depositBps/10000);
 return {title:title.trim(),lines:clean,depositBps,totalCents,depositCents,remainingCents:totalCents-depositCents};
}
