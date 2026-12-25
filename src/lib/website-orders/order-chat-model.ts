export type ChatMessage={id:string;direction:"customer"|"outbound";text:string;at:string;status:string;author:string};
export type ChatTemplate={id:string;name:string;language:string;body:string;variables:string[]};
export type OrderChatState={connected:boolean;canSendText:boolean;consent:boolean;messages:ChatMessage[];templates:ChatTemplate[];adminInbox:string|null;notice:string};
export function replyWindow(lastInbound:unknown,orderCreated:unknown,now=Date.now()){
  const inbound=typeof lastInbound==="string"?Date.parse(lastInbound):NaN;
  const created=typeof orderCreated==="string"?Date.parse(orderCreated):NaN;
  return Number.isFinite(inbound)&&Number.isFinite(created)&&inbound>=created&&inbound<=now&&now-inbound<86400000;
}
export function validateChatText(value:unknown){
  if(typeof value!=="string")return null;
  const text=value.trim();
  return text.length>0&&text.length<=4096?text:null;
}
export function safeOrderPhone(value:unknown){
  return typeof value==="string"&&/^\+[1-9]\d{7,14}$/.test(value)?value.slice(1):null;
}
export function eligibleTemplate(value:unknown):ChatTemplate|null{
  if(!value||typeof value!=="object")return null;
  const r=value as Record<string,unknown>;
  if(typeof r.id!=="string"||typeof r.name!=="string"||typeof r.language!=="string"||typeof r.body_text!=="string"||
    String(r.status).toUpperCase()!=="APPROVED"||String(r.category).toLowerCase()!=="utility"||
    !/(order|shipping|shipment|dispatch|delivery|tracking|parcel|payment|purchase)/i.test(r.name)||
    (r.header_type&&r.header_type!=="text")||/\{\{/.test(String(r.header_content??""))||
    (r.buttons!=null&&(!Array.isArray(r.buttons)||r.buttons.length>0)))return null;
  const variables=[...new Set([...r.body_text.matchAll(/\{\{([A-Za-z0-9_]+)\}\}/g)].map(m=>m[1]))];
  if(variables.length>12)return null;
  if(variables.every(x=>/^\d+$/.test(x)))variables.sort((a,b)=>Number(a)-Number(b));
  return {id:r.id,name:r.name,language:r.language,body:r.body_text,variables};
}
export function validateTemplateValues(variables:string[],value:unknown):string[]|null{
  if(!Array.isArray(value)||value.length!==variables.length)return null;
  if(!value.every(x=>typeof x==="string"&&x.trim().length>0&&x.trim().length<=200&&!/[\n\r\t]/.test(x)))return null;
  return value.map(x=>(x as string).trim());
}
