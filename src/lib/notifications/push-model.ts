// Only browser push providers that serve HTTPS subscription endpoints.
// No arbitrary URL fetches, custom ports, credentials, redirects or private hosts.
const providers = new Set(["fcm.googleapis.com","updates.push.services.mozilla.com","web.push.apple.com","api.push.apple.com"]);
export type PushSubscriptionData = {endpoint:string;keys:{p256dh:string;auth:string};expirationTime:null};
export function validPushEndpoint(value:unknown):value is string{
  if(typeof value!=="string"||value.length>2048)return false;
  try{
    const url=new URL(value);
    if(url.protocol!=="https:"||!providers.has(url.hostname)||url.port||url.username||url.password||url.hash)return false;
    if(url.hostname==="fcm.googleapis.com"&&!/^\/fcm\/send\/[A-Za-z0-9:_-]+$/.test(url.pathname))return false;
    if(url.hostname==="updates.push.services.mozilla.com"&&!url.pathname.startsWith("/wpush/"))return false;
    if(url.pathname==="/"||url.pathname.length<10||url.search)return false;
    return true;
  }catch{return false;}
}
export function validPushSubscription(value:unknown):PushSubscriptionData|null{
  if(!value||typeof value!=="object")return null;
  const x=value as Record<string,unknown>;const keys=x.keys as Record<string,unknown>|null;
  if(!validPushEndpoint(x.endpoint)||!keys||typeof keys.p256dh!=="string"||typeof keys.auth!=="string"||
    !/^[A-Za-z0-9_-]{87}$/.test(keys.p256dh)||!/^[A-Za-z0-9_-]{22}$/.test(keys.auth))return null;
  return {endpoint:x.endpoint,keys:{p256dh:keys.p256dh,auth:keys.auth},expirationTime:null};
}
export const orderEventKinds=new Set(["order_placed","order_confirmed","order_shipped","order_delivered","order_cancelled","order_refunded","payment_pending","payment_failed"]);
export type AlertCounts={messages:number;orders:number;inquiries:number;assignments:number};
export function alertCopy(counts:AlertCounts,isolated:boolean){
  const parts:string[]=[];
  if(counts.messages)parts.push(counts.messages+" new message"+(counts.messages===1?"":"s"));
  if(counts.orders)parts.push(counts.orders+" order update"+(counts.orders===1?"":"s"));
  if(counts.inquiries)parts.push(counts.inquiries+" website inquir"+(counts.inquiries===1?"y":"ies"));
  if(counts.assignments)parts.push(counts.assignments+" new assignment"+(counts.assignments===1?"":"s"));
  const href=isolated?(counts.messages||counts.assignments?"/order-viewer?assigned=1":"/order-viewer"):
    counts.messages?"/inbox":counts.assignments?"/notifications":"/website-orders?journey=1";
  return {title:"Trustbaazaar CRM",body:parts.join(" · ")||"Open CRM to view your updates.",href};
}
