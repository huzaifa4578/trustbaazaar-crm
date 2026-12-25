import {describe,it,expect} from "vitest";
import {replyWindow,validateChatText,safeOrderPhone,eligibleTemplate,validateTemplateValues} from "./order-chat-model";
describe("order chat rules",()=>{
  const now=Date.parse("2026-12-25T16:00:00Z");
  it("allows replies only to an inbound after the order and within 24 hours",()=>{
    expect(replyWindow("2026-12-25T15:00:00Z","2026-12-25T14:00:00Z",now)).toBe(true);
    expect(replyWindow("2026-12-24T16:00:00Z","2026-12-24T14:00:00Z",now)).toBe(false);
    expect(replyWindow("2026-12-25T13:00:00Z","2026-12-25T14:00:00Z",now)).toBe(false);
    expect(replyWindow("2026-12-25T17:00:00Z","2026-12-25T14:00:00Z",now)).toBe(false);
  });
  it("accepts only canonical order phone and bounded text",()=>{
    expect(safeOrderPhone("+919876543210")).toBe("919876543210");
    expect(safeOrderPhone("9876543210")).toBeNull();
    expect(validateChatText("  hello  ")).toBe("hello");
    expect(validateChatText(" ")).toBeNull();
    expect(validateChatText("x".repeat(4097))).toBeNull();
  });
  it("only exposes approved simple utility order templates",()=>{
    const row={id:"1",name:"order_update",language:"en",body_text:"Order {{2}} for {{1}}",status:"APPROVED",category:"Utility"};
    expect(eligibleTemplate(row)?.variables).toEqual(["1","2"]);
    expect(eligibleTemplate({...row,category:"Marketing"})).toBeNull();
    expect(eligibleTemplate({...row,status:"PENDING"})).toBeNull();
    expect(eligibleTemplate({...row,name:"unrelated_offer"})).toBeNull();
    expect(eligibleTemplate({...row,header_type:"image"})).toBeNull();
    expect(eligibleTemplate({...row,buttons:[{type:"URL"}]})).toBeNull();
    expect(validateTemplateValues(["1"],["abc"])).toEqual(["abc"]);
    expect(validateTemplateValues(["1"],[])).toBeNull();
    expect(validateTemplateValues(["1"],["a\nb"])).toBeNull();
  });
});
