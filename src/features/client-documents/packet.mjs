// The same test-only packet is used for previews and persisted invoices.
export const isDemoReference=value=>typeof value==="string"&&/^DEMO-[A-Z0-9-]{1,80}$/.test(value);
export function buildTransferPacket({idempotencyKey,documentNumber,currency,items,subtotalCents,discountCents,taxCents,totalCents,depositCents,remainingCents}){
 const cents=n=>Number.isSafeInteger(n)&&n>=0;
 if(!idempotencyKey||!documentNumber||currency!=="USD"||![subtotalCents,discountCents,taxCents,totalCents,depositCents,remainingCents].every(cents)||totalCents<=0||subtotalCents-discountCents+taxCents!==totalCents||depositCents+remainingCents!==totalCents||!Array.isArray(items)||!items.length)throw new Error("Invalid approved invoice amounts");
 const lines=items.map(({name,quantity,unitPriceCents,amountCents})=>{
  if(typeof name!=="string"||!name.trim()||!Number.isFinite(quantity)||quantity<=0||!cents(unitPriceCents)||!cents(amountCents)||Math.round(quantity*unitPriceCents+1e-8)!==amountCents)throw new Error("Invalid approved invoice line");
  return {name,quantity,unitPriceCents,amountCents};
 });
 if(lines.reduce((a,x)=>a+x.amountCents,0)!==subtotalCents)throw new Error("Invoice lines do not match subtotal");
 return {schemaVersion:1,testMode:true,target:"pixieset",operation:"create_invoice_draft",idempotencyKey,documentNumber,currency,items:lines,subtotalCents,discountCents,taxCents,totalCents,depositCents,remainingCents,requiresHumanVerification:true};
}
