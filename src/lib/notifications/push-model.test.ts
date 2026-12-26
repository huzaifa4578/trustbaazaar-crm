import {describe,it,expect} from "vitest";
import {alertCopy,validPushEndpoint,validPushSubscription} from "./push-model";
describe("CRM browser push scope and privacy",()=>{
  const google="https://fcm.googleapis.com/fcm/send/abc123";
  it("allows only genuine HTTPS push providers",()=>{
    expect(validPushEndpoint(google)).toBe(true);
    expect(validPushEndpoint("https://web.push.apple.com/0123456789abc")).toBe(true);
    expect(validPushEndpoint("https://updates.push.services.mozilla.com/wpush/v2/0123456789")).toBe(true);
    for(const value of ["http://fcm.googleapis.com/fcm/send/a","https://fcm.googleapis.com.evil.example/fcm/send/a","https://localhost/fcm/send/a","https://127.0.0.1/fcm/send/a","https://fcm.googleapis.com:444/fcm/send/a","https://fcm.googleapis.com/fcm/send/a?redirect=true","https://user@fcm.googleapis.com/fcm/send/a","https://fcm.googleapis.com/arbitrary/upload"])expect(validPushEndpoint(value)).toBe(false);
  });
  it("validates subscription lengths and does not preserve injected properties",()=>{
    const value=validPushSubscription({endpoint:google,keys:{p256dh:"A".repeat(87),auth:"B".repeat(22)},userId:"not trusted",expirationTime:0});
    expect(value).toEqual({endpoint:google,keys:{p256dh:"A".repeat(87),auth:"B".repeat(22)},expirationTime:null});
    expect(validPushSubscription({endpoint:google,keys:{p256dh:"A",auth:"B"}})).toBeNull();
  });
  it("directs isolated members to the isolated portal and does not expose content",()=>{
    const counts={messages:2,orders:1,inquiries:0,assignments:1};
    expect(alertCopy(counts,true)).toEqual({title:"Trustbaazaar CRM",body:"2 new messages · 1 order update · 1 new assignment",href:"/order-viewer?assigned=1"});
    expect(alertCopy({...counts,messages:0,assignments:0},true).href).toBe("/order-viewer");
    expect(alertCopy(counts,false).href).toBe("/inbox");
  });
});
