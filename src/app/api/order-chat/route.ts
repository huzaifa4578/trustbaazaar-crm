import {NextResponse} from "next/server";
import {orderViewerAccess,requireOrderViewerManager} from "@/lib/auth/order-only-server";
import {teamAdminClient,privateJsonRequest} from "@/lib/auth/team-access-server";
import {checkRateLimit,rateLimitResponse} from "@/lib/rate-limit";
import {loadOrderOnlyDetail} from "@/lib/website-orders/server";
import {parseOrderId,type OrderDetail} from "@/lib/website-orders/model";
import {eligibleTemplate,replyWindow,safeOrderPhone,validateChatText,validateTemplateValues,type ChatTemplate,type ChatMessage,type OrderChatState} from "@/lib/website-orders/order-chat-model";
import {sendMessageToConversation,SendMessageError} from "@/lib/whatsapp/send-message";
import {isUniqueViolation} from "@/lib/contacts/dedupe";
import {resolveContactSendTarget} from "@/lib/whatsapp/wa-identity";
import {orderOnlyGrant} from "@/lib/auth/order-only";

export const dynamic="force-dynamic";
export const runtime="nodejs";
type Admin=ReturnType<typeof teamAdminClient>;
type Access={db:Admin;accountId:string;userId:string;preview:boolean};
type Thread={contactId:string|null;conversationId:string|null};
const json=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});
const error=(message:string,status:number)=>json({error:message},status);
async function chatAccess(previewRequested:boolean):Promise<Access|null>{
  const member=await orderViewerAccess();
  if(member)return member.chatEnabled?{db:teamAdminClient(),accountId:member.accountId,userId:member.userId,preview:false}:null;
  if(!previewRequested)return null;
  try {
    const {ctx,admin}=await requireOrderViewerManager();
    return {db:admin,accountId:ctx.accountId,userId:ctx.userId,preview:true};
  } catch{return null;}
}
async function exactThread(access:Access,phone:string):Promise<Thread>{
  const {data:contact,error:contactError}=await access.db.from("contacts").select("id,phone,wa_user_id")
    .eq("account_id",access.accountId).eq("phone_normalized",phone).maybeSingle();
  if(contactError)throw new Error("Contact lookup failed");
  if(!contact)return {contactId:null,conversationId:null};
  const target=resolveContactSendTarget(contact);
  if(!target?.isPhone||target.target!==phone)throw new Error("Contact mismatch");
  const {data:conversation,error:convError}=await access.db.from("conversations").select("id")
    .eq("account_id",access.accountId).eq("contact_id",contact.id).maybeSingle();
  if(convError)throw new Error("Conversation lookup failed");
  return {contactId:contact.id,conversationId:conversation?.id??null};
}
// Only the actual order recipient may be provisioned; no fuzzy lookup,
// caller-supplied phone, contact ID, conversation ID or cross-account send.
async function ensureThread(access:Access,phone:string,order:OrderDetail):Promise<string>{
  let thread=await exactThread(access,phone);
  if(thread.conversationId)return thread.conversationId;
  const {data:account,error:accountError}=await access.db.from("accounts").select("owner_user_id").eq("id",access.accountId).single();
  if(accountError||!account?.owner_user_id)throw new Error("Account unavailable");
  if(!thread.contactId){
    const {error:createError}=await access.db.from("contacts").insert({account_id:access.accountId,user_id:account.owner_user_id,
      phone,name:order.name||phone});
    if(createError&&!isUniqueViolation(createError))throw new Error("Contact creation unavailable");
    thread=await exactThread(access,phone);
  }
  if(!thread.contactId)throw new Error("Customer match unavailable");
  if(!thread.conversationId){
    const {error:createError}=await access.db.from("conversations").insert({account_id:access.accountId,user_id:account.owner_user_id,contact_id:thread.contactId});
    if(createError&&!isUniqueViolation(createError))throw new Error("Conversation creation unavailable");
    thread=await exactThread(access,phone);
  }
  if(!thread.conversationId)throw new Error("Conversation unavailable");
  return thread.conversationId;
}
async function isConnected(access:Access){
  const {data,error}=await access.db.from("whatsapp_config").select("status,phone_number_id")
    .eq("account_id",access.accountId).maybeSingle();
  if(error)throw new Error("WhatsApp lookup failed");
  return data?.status==="connected"&&!!data.phone_number_id;
}
function orderDate(order:OrderDetail){
  const date=Date.parse(order.createdAt);
  if(!Number.isFinite(date)||date>Date.now())throw new Error("Order date unavailable");
  return new Date(date).toISOString();
}
async function latestInbound(access:Access,conversationId:string|null,after:string){
  if(!conversationId)return null;
  const {data,error}=await access.db.from("messages").select("created_at").eq("conversation_id",conversationId)
    .eq("sender_type","customer").gte("created_at",after).order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(error)throw new Error("Session lookup failed");
  return data?.created_at??null;
}
async function templates(access:Access):Promise<ChatTemplate[]>{
  const {data,error}=await access.db.from("message_templates").select("id,name,language,body_text,category,status,header_type,header_content,buttons")
    .eq("account_id",access.accountId).order("name").limit(250);
  if(error)throw new Error("Template lookup failed");
  return (data??[]).flatMap(row=>{const item=eligibleTemplate(row);return item?[item]:[];});
}
async function authorNames(access:Access,ids:string[]){
  const names=new Map<string,string>();
  if(!access.preview)return names;
  await Promise.all([...new Set(ids)].slice(0,12).map(async id=>{
    if(id===access.userId){names.set(id,"You");return;}
    const {data:profile}=await access.db.from("profiles").select("full_name").eq("user_id",id).eq("account_id",access.accountId).maybeSingle();
    if(profile){names.set(id,String(profile.full_name||"Team member").slice(0,100));return;}
    const {data,error}=await access.db.auth.admin.getUserById(id);
    if(!error&&orderOnlyGrant(data.user?.app_metadata)?.accountId===access.accountId){
      names.set(id,String(data.user?.user_metadata?.full_name||"Order support member").slice(0,100));
    }
  }));
  return names;
}
async function history(access:Access,thread:Thread,after:string):Promise<ChatMessage[]>{
  if(!thread.conversationId)return [];
  // Only customer-visible messages for this exact customer, since the order.
  // Do not expose contact records, internal notes, media URLs or customer
  // conversations that predate this order. Other media stays in Admin Inbox.
  const {data,error}=await access.db.from("messages").select("id,sender_type,sender_id,content_type,content_text,created_at,status")
    .eq("conversation_id",thread.conversationId).gte("created_at",after)
    .in("sender_type",["customer","agent","bot"]).order("created_at",{ascending:false}).order("id",{ascending:false}).limit(100);
  if(error)throw new Error("History lookup failed");
  const rows=data??[];
  const names=await authorNames(access,rows.flatMap(m=>m.sender_type==="agent"&&typeof m.sender_id==="string"?[m.sender_id]:[]));
  return rows.reverse().map(m=>({
    id:String(m.id),direction:m.sender_type==="customer"?"customer":"outbound",
    text:typeof m.content_text==="string"&&m.content_text.trim()&&["text","template","interactive"].includes(m.content_type)?m.content_text.slice(0,4096):
      ["image","video","document","audio","location","sticker"].includes(m.content_type)?"["+m.content_type+" — available in admin inbox]":"[Message]",
    at:String(m.created_at),status:String(m.status),
    author:m.sender_type==="customer"?"Customer":m.sender_type==="bot"?"Automation":m.sender_id===access.userId?"You":names.get(m.sender_id)||"Support team"
  }));
}
async function loadVerifiedOrder(access:Access,id:number){
  const record=await loadOrderOnlyDetail(id,access.preview);
  if(!record||record.adminPreview!==access.preview)return null;
  return record.detail;
}
export async function GET(request:Request){
  try{
    const url=new URL(request.url);
    const id=parseOrderId(url.searchParams.get("order"));
    if(!id)return error("Invalid order.",400);
    const access=await chatAccess(url.searchParams.get("preview")==="1");
    if(!access)return error("Customer chat has not been enabled for this member.",403);
    const limit=checkRateLimit("order-chat:read:"+access.userId,{limit:16,windowMs:60000});
    if(!limit.success)return rateLimitResponse(limit);
    const order=await loadVerifiedOrder(access,id);
    if(!order)return error("Order unavailable.",404);
    const phone=safeOrderPhone(order.phone);
    if(!phone)return json({connected:false,canSendText:false,consent:false,messages:[],templates:[],adminInbox:null,notice:"Customer has no verified order phone."} satisfies OrderChatState);
    const after=orderDate(order);
    const [thread,connected]=await Promise.all([exactThread(access,phone),isConnected(access)]);
    const [messages,lastInbound,approved]=await Promise.all([history(access,thread,after),latestInbound(access,thread.conversationId,after),
      connected&&order.whatsappConsent&&!access.preview?templates(access):Promise.resolve([])]);
    const canSendText=connected&&!access.preview&&replyWindow(lastInbound,after);
    const notice=!connected?"Business WhatsApp is not connected. Ask your admin to check WhatsApp settings.":
      access.preview?"Admin monitoring · Messages and replies also appear in the shared Inbox.":
      canSendText?"Customer reply window open. Messages are sent from Trustbaazaar Business WhatsApp.":
      order.whatsappConsent?"Use an approved order template to start or reopen the chat. Free-text replies open after the customer responds.":
      "Waiting for the customer to message Trustbaazaar. WhatsApp consent is not recorded for starting a new chat.";
    return json({connected,canSendText,consent:order.whatsappConsent,messages,templates:approved,notice,
      adminInbox:access.preview&&thread.conversationId?"/inbox?c="+encodeURIComponent(thread.conversationId):null} satisfies OrderChatState);
  }catch{return error("Chat unavailable. Please refresh or ask the administrator.",503);}
}
export async function POST(request:Request){
  try{
    if(!privateJsonRequest(request)||request.headers.get("origin")!=="https://crm.trustbaazaar.in")return error("Invalid request.",400);
    const access=await chatAccess(false);
    if(!access||access.preview)return error("Customer chat access is disabled.",403);
    const limit=checkRateLimit("order-chat:send:"+access.userId,{limit:10,windowMs:60000});
    if(!limit.success)return rateLimitResponse(limit);
    if(Number(request.headers.get("content-length")??0)>20000)return error("Message too large.",413);
    const body=await request.json().catch(()=>null);
    const id=parseOrderId(body?.order);
    if(!id||!["text","template"].includes(body?.kind))return error("Invalid message.",400);
    const order=await loadVerifiedOrder(access,id);
    if(!order)return error("Order unavailable.",404);
    const phone=safeOrderPhone(order.phone);
    if(!phone)return error("No verified order phone.",400);
    if(!await isConnected(access))return error("Business WhatsApp is not connected.",409);
    const after=orderDate(order);
    const thread=await exactThread(access,phone);
    if(body.kind==="text"){
      const content=validateChatText(body.text);
      if(!content)return error("Enter a message of up to 4096 characters.",400);
      if(!thread.conversationId||!replyWindow(await latestInbound(access,thread.conversationId,after),after))return error("Customer reply window is closed. Use an approved template, with consent, or wait for a customer reply.",409);
      await sendMessageToConversation(access.db,access.accountId,{conversationId:thread.conversationId,messageType:"text",contentText:content,senderId:access.userId,exactOrderPhone:phone});
    }else{
      if(!order.whatsappConsent)return error("Customer consent is required for starting a WhatsApp chat.",403);
      if(typeof body.templateId!=="string")return error("Choose an approved order template.",400);
      const template=(await templates(access)).find(t=>t.id===body.templateId);
      if(!template)return error("Template no longer available.",409);
      const values=validateTemplateValues(template.variables,body.values);
      if(!values)return error("Enter all template values.",400);
      const conversationId=await ensureThread(access,phone,order);
      await sendMessageToConversation(access.db,access.accountId,{conversationId,messageType:"template",templateName:template.name,
        templateLanguage:template.language,templateParams:values,senderId:access.userId,exactOrderPhone:phone});
    }
    return json({ok:true});
  }catch(err){
    if(err instanceof SendMessageError){
      if(err.code==="db_error")return error("The send may already have happened. Ask the admin to check the Inbox before retrying.",502);
      return error("WhatsApp could not send this message. Check the reply window or ask your admin to verify the connection.",err.status===502?502:409);
    }
    return error("Message could not be verified. Refresh the chat and check with the admin before retrying.",503);
  }
}
