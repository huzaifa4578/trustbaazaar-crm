import { describe, expect, it } from "vitest";
import { toOrderOnlyPage, type WebsiteOrder } from "./model";
describe("Order-only response",()=>{
  it("excludes direct contact identifiers and admin links",()=>{
    const order:WebsiteOrder={id:1,number:"10",status:"processing",createdAt:"2026-01-01",name:"Test Customer",
      phone:"+919999999999",total:"50",currency:"INR",paid:true,cod:false,whatsappConsent:true,
      courier:"Test",tracking:"ABC",adminUrl:"https://trustbaazaar.in/wp-admin/admin.php"};
    const result=toOrderOnlyPage({orders:[order],page:1,total:1,totalPages:1});
    expect(Object.keys(result.orders[0]).sort()).toEqual(["id","number","status","createdAt","name","total","currency","paid","cod","courier","tracking"].sort());
  });
});

