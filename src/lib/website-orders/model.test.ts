import { describe, expect, it } from "vitest";
import { decodeOrderPage, nextFollowUp, parseOrderFilter, parseOrderPage, safeOrderAdminLink } from "./model";
const sample = {id:3,number:"3",status:"processing",createdAt:"2026-12-25T10:00:00Z",name:"Example",phone:"+919876543210",
  total:"199.00",currency:"INR",paid:false,cod:true,whatsappConsent:false,courier:"",tracking:"",
  adminUrl:"https://trustbaazaar.in/wp-admin/admin.php?page=wc-orders&action=edit&id=3"};
describe("Website order follow-up", () => {
  it("bounds the page and allows only known filters", () => {
    expect(parseOrderPage("10000")).toBe(200);
    expect(parseOrderPage("no")).toBe(1);
    expect(parseOrderFilter("processing")).toBe("processing");
    expect(parseOrderFilter("bad")).toBe("all");
  });
  it("accepts only the website order admin URLs", () => {
    expect(safeOrderAdminLink(sample.adminUrl)).toBe(sample.adminUrl);
    expect(safeOrderAdminLink("https://evil.test/wp-admin/admin.php")).toBeNull();
    expect(safeOrderAdminLink("javascript:alert(1)")).toBeNull();
  });
  it("validates returned order data", () => {
    expect(decodeOrderPage({orders:[sample],page:1,total:1,totalPages:1}).orders).toHaveLength(1);
    expect(() => decodeOrderPage({orders:[{...sample,phone:"invalid"}],page:1,total:1,totalPages:1})).toThrow();
    expect(() => decodeOrderPage({orders:Array(26).fill(sample),page:1,total:26,totalPages:2})).toThrow();
  });
  it("never treats COD as unpaid follow-up or completed as verified delivered", () => {
    expect(nextFollowUp({...sample,status:"pending"})).toBe("Review current order status");
    expect(nextFollowUp({...sample,status:"pending",cod:false})).toBe("Verify pending payment");
    expect(nextFollowUp({...sample,status:"completed"})).toBe("Check actual delivery before review");
  });
});
