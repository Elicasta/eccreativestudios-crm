import {describe,it,expect} from "vitest";
import {documents,quoteTotals,createAcceptedSnapshot} from "./model.mjs";
describe("preview pricing",()=>{
 it("calculates selected package and add-ons in cents",()=>{const t=quoteTotals(documents.eccs,"luxe",["print"]);expect(t.total).toBe(102000);expect(t.deposit).toBe(30600);expect(t.remaining).toBe(71400)});
 it("does not charge duplicate extras",()=>expect(quoteTotals(documents.eccs,"luxe",["print","print"]).total).toBe(102000));
 it("rejects unknown or cross-brand selections",()=>{expect(()=>quoteTotals(documents.story,"luxe")).toThrow();expect(()=>quoteTotals(documents.eccs,"classic",["highlight"])).toThrow()});
 it("keeps accepted selections immutable",()=>{const extras=["print"];const s=createAcceptedSnapshot(documents.eccs,"luxe",extras);extras.push("studio");expect(s.total).toBe(102000);expect(s.extraIds).toEqual(["print"]);expect(Object.isFrozen(s.items[0])).toBe(true);expect(s.deposit+s.remaining).toBe(s.total)});
 it("prices story room independently",()=>expect(quoteTotals(documents.story,"heirloom",["highlight"]).total).toBe(180000));
});
