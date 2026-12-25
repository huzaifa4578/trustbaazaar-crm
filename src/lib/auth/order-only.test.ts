import { describe, expect, it } from "vitest";
import { hasOrderOnlyTag, orderOnlyGrant, orderOnlyRoute } from "./order-only";
const meta={tbcrm_order_only:{accountId:"workspace",active:true}};
describe("isolated order viewer policy",()=>{
  it("recognizes a server-issued tag, including inactive and malformed grants",()=>{
    expect(hasOrderOnlyTag(meta)).toBe(true);
    expect(hasOrderOnlyTag({tbcrm_order_only:{active:false}})).toBe(true);
    expect(orderOnlyGrant({tbcrm_order_only:{active:false}})).toBeNull();
    expect(hasOrderOnlyTag({tbcrm_order_only:null})).toBe(false);
    expect(hasOrderOnlyTag({department:"orders"})).toBe(false);
  });
  it("never interprets a general CRM role or a department as an order-only grant",()=>{
    expect(orderOnlyGrant({role:"viewer",department:"orders"})).toBeNull();
    expect(orderOnlyGrant({tbcrm_team_access:{websiteOrders:true}})).toBeNull();
    expect(orderOnlyGrant(meta)).toEqual({accountId:"workspace",active:true,chatEnabled:false});
  });
  it("allows only the portal and dedicated order chat API",()=>{
    expect(orderOnlyRoute("/order-viewer","GET")).toBe("allow");
    expect(orderOnlyRoute("/order-viewer","HEAD")).toBe("allow");
    expect(orderOnlyRoute("/order-viewer","POST")).toBe("deny");
    expect(orderOnlyRoute("/api/order-chat","GET")).toBe("allow");
    expect(orderOnlyRoute("/api/order-chat","POST")).toBe("allow");
    expect(orderOnlyRoute("/api/assigned-support","GET")).toBe("allow");
    expect(orderOnlyRoute("/api/assigned-support","POST")).toBe("allow");
    expect(orderOnlyRoute("/api/website-automation/monitor","GET")).toBe("deny");
    expect(orderOnlyRoute("/api/order-chat","DELETE")).toBe("deny");
    expect(orderOnlyRoute("/api/order-chat/other","GET")).toBe("deny");
    expect(orderOnlyGrant({tbcrm_order_only:{accountId:"workspace",active:true,chatEnabled:true}})?.chatEnabled).toBe(true);
    for(const path of ["/dashboard","/inbox","/contacts","/settings","/website-orders","/join/token","/broadcasts","/automations","/agents","/flows"])
      expect(orderOnlyRoute(path,"GET")).toBe("redirect");
    for(const path of ["/api/account/members","/api/whatsapp/send","/api/media/chat-media/file"])
      expect(orderOnlyRoute(path,"GET")).toBe("deny");
  });
});


