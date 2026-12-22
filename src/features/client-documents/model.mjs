// Recovered document demo. All amounts are integer cents. This is not a payment integration.
export const documents = {
  eccs: {
    brand: "EC Creative Studios", eyebrow: "Photography · Miami", title: "Your session, shaped with intention.",
    intro: "A collection designed around the moments you want to remember. Choose the experience that feels right for you.",
    theme: { paper:"#faf7f2", ink:"#2c2420", muted:"#766557", line:"#e6ded2", accent:"#2f4635", panel:"#eee7dd" },
    client:"Alex & Jamie", number:"EC-PREVIEW-001", service:"Family portrait experience",
    packages:[
      {id:"classic",name:"Classic Memories",price:59500,description:"A relaxed, intentional portrait session.",features:["One-hour creative session","Location planning","Curated digital gallery"]},
      {id:"luxe",name:"Luxe Collection",price:89500,description:"More room to tell your story.",features:["Extended session","Styling guidance","Expanded digital gallery"],recommended:true},
      {id:"signature",name:"Signature Experience",price:125000,description:"A fully guided creative experience.",features:["Creative direction","Multiple styling looks","Extended coverage"]}
    ],
    extras:[{id:"extra-hour",name:"Additional coverage",description:"Make extra time for the moments that matter.",price:17500},{id:"studio",name:"Studio upgrade",description:"A curated indoor setting.",price:15000},{id:"print",name:"Fine art print collection",description:"Something beautiful to keep.",price:12500}],
  },
  story: {
    brand:"The Story Room",eyebrow:"Wedding & event podcast · Miami",title:"Your celebration. Their voices.",
    intro:"An intimate recording experience for the people you love. Choose the collection that fits your celebration.",
    theme:{paper:"#f6f1e9",ink:"#292521",muted:"#766a5c",line:"#ded3c5",accent:"#4c3c30",panel:"#e8dfd0"},
    client:"Jordan & Avery",number:"SR-PREVIEW-001",service:"Wedding story experience",
    packages:[
      {id:"essential",name:"The Essential Story",price:95000,description:"Capture the voices that make the day yours.",features:["Recording lounge setup","Hosted guest conversations","Private digital collection"]},
      {id:"heirloom",name:"The Heirloom",price:145000,description:"More stories, more time, more memories.",features:["Extended recording coverage","Hosted conversations","Edited private collection"],recommended:true},
      {id:"legacy",name:"The Legacy",price:210000,description:"A deeper record of your celebration.",features:["Extended lounge experience","Creative planning","Extended edited collection"]}
    ],
    extras:[{id:"extra-hour",name:"Additional recording hour",description:"Allow more guests to share their stories.",price:25000},{id:"highlight",name:"Highlight film",description:"A short edit of meaningful moments.",price:35000}],
  }
};
export function quoteTotals(document,packageId,extraIds=[]){
  const selected=document.packages.find(p=>p.id===packageId);
  if(!selected)throw new Error("Select a valid package");
  const unique=new Set(extraIds);
  if([...unique].some(id=>!document.extras.some(x=>x.id===id)))throw new Error("Unknown add-on");
  const extras=document.extras.filter(x=>unique.has(x.id));
  const items=[selected,...extras];
  if(items.some(x=>!Number.isSafeInteger(x.price)||x.price<0))throw new Error("Invalid catalog price");
  const total=items.reduce((sum,x)=>sum+x.price,0);
  if(!Number.isSafeInteger(total))throw new Error("Invalid total");
  const deposit=Math.round(total*30/100);
  return {items,total,deposit,remaining:total-deposit};
}
export function createAcceptedSnapshot(document,packageId,extraIds){
  return Object.freeze({...quoteTotals(document,packageId,extraIds),items:Object.freeze(quoteTotals(document,packageId,extraIds).items.map(x=>Object.freeze({id:x.id,name:x.name,price:x.price}))),packageId,extraIds:Object.freeze([...new Set(extraIds)])});
}
export const money = cents => new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(cents/100);
