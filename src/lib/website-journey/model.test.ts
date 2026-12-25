import {describe,it,expect} from "vitest";
import {autoTemplate,recipientAllowed,type JourneyEvent} from "./model";
const event:JourneyEvent={key:"a".repeat(64),kind:"order_confirmed",entityId:1,state:"pending",createdAt:"2026-12-25T00:00:00Z",notice:"",route:"customer",name:"Sample Customer",phone:"+919876543210",consent:true,customerName:"",number:"123",status:"processing",tracking:"",courier:"",detail:"",actionable:true};
describe("journey routing",()=>{
  it("never routes to blocked or unverified phones",()=>{
    expect(recipientAllowed({...event,route:"blocked"})).toBe(false);
    expect(autoTemplate({...event,route:"blocked"})).toBeNull();
    expect(autoTemplate({...event,phone:""})).toBeNull();
  });
  it("requires consent and live event eligibility",()=>{
    expect(autoTemplate({...event,consent:false})).toBeNull();
    expect(autoTemplate({...event,actionable:false})).toBeNull();
    expect(autoTemplate({...event,route:"inquiry"})).toBeNull();
  });
  it("uses separate reseller templates and customer name only",()=>{
    expect(autoTemplate({...event,route:"reseller",customerName:"End customer",name:"Reseller"})).toEqual({name:"tb_reseller_order_confirmation",params:["Reseller","123","End customer"],category:"utility"});
    expect(autoTemplate({...event,route:"reseller"})).toBeNull();
  });
  it("requires verified dispatch data and separate cart consent",()=>{
    expect(autoTemplate({...event,kind:"order_shipped"})).toBeNull();
    expect(autoTemplate({...event,kind:"order_delivered"})?.name).toBe("trustbaazaar_delivery_update");
    expect(autoTemplate({...event,kind:"cart_abandoned"})?.category).toBe("marketing");
    expect(autoTemplate({...event,kind:"cart_abandoned",route:"reseller",customerName:"End customer"})).toBeNull();
  });
});
