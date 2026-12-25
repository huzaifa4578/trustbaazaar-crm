export type JourneyEvent={key:string;kind:string;entityId:number;state:string;createdAt:string;notice:string;route:"customer"|"reseller"|"inquiry"|"blocked";name:string;phone:string;consent:boolean;customerName:string;number:string;status:string;tracking:string;courier:string;detail:string;actionable:boolean};
function record(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==="object"&&!Array.isArray(value);}
export function decodeEvent(value:unknown):JourneyEvent{
  if(!record(value)||typeof value.key!=="string"||!/^[a-f0-9]{64}$/.test(value.key)||
    !Number.isSafeInteger(value.entityId)||!["customer","reseller","inquiry","blocked"].includes(String(value.route))||
    !["key","kind","state","createdAt","notice","name","phone","customerName","number","status","tracking","courier","detail"].every(k=>typeof value[k]==="string"&&(value[k] as string).length<=2048)||
    typeof value.consent!=="boolean"||typeof value.actionable!=="boolean"||
    (value.phone!==""&&!/^\+[1-9]\d{7,14}$/.test(value.phone as string)))throw new Error("Invalid journey event");
  return value as unknown as JourneyEvent;
}
export function recipientAllowed(event:JourneyEvent){return event.route!=="blocked"&&/^\+[1-9]\d{7,14}$/.test(event.phone);}
export function autoTemplate(event:JourneyEvent):{name:string;params:string[];category:"utility"|"marketing"}|null{
  if(!recipientAllowed(event)||!event.consent||!event.actionable||event.route==="inquiry")return null;
  const r=event.route==="reseller";
  if(r&&!event.customerName)return null;
  const name=event.name||"Customer";
  const base=r?[name,event.number,event.customerName]:[name,event.number];
  const prefix=r?"tb_reseller_":"trustbaazaar_";
  switch(event.kind){
    case "order_confirmed":return {name:prefix+"order_confirmation",params:base,category:"utility"};
    case "payment_pending":case "payment_failed":return {name:prefix+"payment_pending",params:base,category:"utility"};
    case "order_shipped":return event.tracking?{name:prefix+"order_dispatched",params:[...base,event.courier||"Courier",event.tracking],category:"utility"}:null;
    case "order_delivered":return {name:prefix+"delivery_update",params:base,category:"utility"};
    case "order_cancelled":return {name:prefix+"order_cancelled",params:base,category:"utility"};
    case "order_refunded":return {name:prefix+"order_refunded",params:base,category:"utility"};
    case "cart_abandoned":return !r?{name:"trustbaazaar_cart_reminder",params:[name],category:"marketing"}:null;
    default:return null;
  }
}
export const uuid=(value:unknown):value is string=>typeof value==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
