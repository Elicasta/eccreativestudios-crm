import {describe,it,expect} from "vitest";
import {validateBuilder} from "./quote-builder.mjs";
const p={kind:"package",name:"Collection",quantity:"1",price:"895",selected:true};
const addon={kind:"addon",name:"Prints",quantity:"2",price:"62.50",selected:true};
const input={title:"Portraits",depositPercent:"30",lines:[p,addon]};
describe("quote builder",()=>{
 it("keeps cents and deposit exact",()=>{const r=validateBuilder(input);expect([r.totalCents,r.depositCents,r.remainingCents]).toEqual([102000,30600,71400]);});
 it("requires exactly one package",()=>{expect(()=>validateBuilder({...input,lines:[p,{...p,name:"Other"}]})).toThrow();expect(()=>validateBuilder({...input,lines:[addon]})).toThrow()});
 it("rejects invalid numeric values",()=>{expect(()=>validateBuilder({...input,depositPercent:"101"})).toThrow();expect(()=>validateBuilder({...input,lines:[{...p,price:"NaN"}]})).toThrow()});
});
