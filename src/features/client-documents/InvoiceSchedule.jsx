export default function InvoiceSchedule({snapshot,currency="USD"}){
 if(!snapshot||![snapshot.depositCents,snapshot.remainingCents,snapshot.totalCents].every(c=>Number.isSafeInteger(c)&&c>=0)||snapshot.depositCents+snapshot.remainingCents!==snapshot.totalCents)return null;
 const money=c=>new Intl.NumberFormat("en-US",{style:"currency",currency}).format(c/100);
 return <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-xs rounded-lg border border-[#e6ded2] p-3 w-full"><dt>Reservation deposit</dt><dd className="text-right font-semibold">{money(snapshot.depositCents)}</dd><dt>Remaining after deposit</dt><dd className="text-right font-semibold">{money(snapshot.remainingCents)}</dd></dl>;
}
