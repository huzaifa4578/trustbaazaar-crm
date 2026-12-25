import {describe,expect,it} from "vitest";
import {decodeOrderDetail,orderContactLinks,parseOrderId} from "./model";
const detail={
  id:123,number:"123",status:"processing",createdAt:"2026-12-25T01:00:00Z",name:"Test",
  phone:"+919999999999",total:"100",currency:"INR",paid:false,cod:true,whatsappConsent:true,
  courier:"Test",tracking:"ABC",paymentMethod:"COD",shippingTotal:"80",
  address:{first_name:"Test",last_name:"User",address_1:"Example",address_2:"",city:"Surat",state:"GJ",postcode:"395001",country:"IN",email:"not included"},
  items:[{name:"Sample",quantity:1,total:"20",options:["Size: M"],secretCost:"10"}],itemCount:1,
  adminUrl:"private",transactionId:"private",internalNotes:"private"
};
describe("order details boundary",()=>{
  it("returns only allowed fulfillment and contact fields",()=>{
    const result=decodeOrderDetail(detail,123);
    expect(result.phone).toBe("+919999999999");
    expect(result.items[0].name).toBe("Sample");
    expect(result).not.toHaveProperty("adminUrl");
    expect(result).not.toHaveProperty("transactionId");
    expect(result).not.toHaveProperty("internalNotes");
    expect(result.address).not.toHaveProperty("email");
    expect(result.items[0]).not.toHaveProperty("secretCost");
  });
  it("rejects wrong order identifiers and invalid phones",()=>{
    expect(()=>decodeOrderDetail(detail,124)).toThrow();
    expect(()=>decodeOrderDetail({...detail,phone:"tel:javascript:evil"},123)).toThrow();
    expect(parseOrderId("123")).toBe(123);
    expect(parseOrderId("0")).toBeNull();
    expect(parseOrderId("123/other")).toBeNull();
  });
  it("builds only validated contact links and does not message unconsented customers",()=>{
    expect(orderContactLinks("+919999999999",true)).toEqual({call:"tel:+919999999999",whatsapp:"https://wa.me/919999999999"});
    expect(orderContactLinks("+919999999999",false)).toEqual({call:"tel:+919999999999",whatsapp:null});
    expect(orderContactLinks("javascript:evil",true)).toEqual({call:null,whatsapp:null});
  });
});
