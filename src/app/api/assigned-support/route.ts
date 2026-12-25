import {NextResponse} from "next/server";
import {orderViewerAccess,requireOrderViewerManager,isOrderViewerIsolated} from "@/lib/auth/order-only-server";
import {teamAdminClient,privateJsonRequest} from "@/lib/auth/team-access-server";
import {orderOnlyGrant} from "@/lib/auth/order-only";
import {journeyRequest,allowedPhone} from "@/lib/website-journey/server";
import {uuid} from "@/lib/website-journey/model";
import {resolveContactSendTarget} from "@/lib/whatsapp/wa-identity";
import {sendMessageToConversation,SendMessageError} from "@/lib/whatsapp/send-message";
import {checkRateLimit,rateLimitResponse} from "@/lib/rate-limit";
import {validateChatText} from "@/lib/website-orders/order-chat-model";
export const dynamic="force-dynamic";
type Db=ReturnType<typeof teamAdminClient>;
const json=(body:object,status=200)=>NextResponse.json(body,{status,headers:{"Cache-Control":"private, no-store"}});
async function mapping(accountId:string,conversationId:string,memberId?:string){
  const r=await journeyRequest("/assignments?accountId="+accountId+(conversationId?"&conversationId="+conversationId:"&memberId="+memberId));
  if(!Array.isArray(r.assignments)||r.assignments.length>100)throw new Error("Assignment store unavailable");
  return r.assignments.filter((x:Record<string,unknown>)=>uuid(x.conversation_id)&&uuid(x.member_id)) as {conversation_id:string;member_id:string}[];
}
async function scopedConversation(db:Db,accountId:string,id:string){
  const {data,error}=await db.from("conversations").select("id,contact_id,last_message_at,last_message_text")
    .eq("account_id",accountId).eq("id",id).maybeSingle();
  if(error||!data)return null;
  const {data:contact,error:ce}=await db.from("contacts").select("id,name,phone,wa_user_id").eq("id",data.contact_id).eq("account_id",accountId).maybeSingle();
  if(ce||!contact)return null;
  const target=resolveContactSendTarget(contact);
  if(!target?.isPhone||!await allowedPhone("+"+target.target))return null;
  return {id:data.id,contactId:contact.id,phone:target.target,name:contact.name||"Customer",lastMessageAt:data.last_message_at};
}
async function eligibleMembers(db:Db,accountId:string){
  const members:{id:string;name:string}[]=[];
  for(let page=1;page<=20;page++){
    const {data,error}=await db.auth.admin.listUsers({page,perPage:100});
    if(error)throw new Error("Team unavailable");
    for(const u of data.users){
      const grant=orderOnlyGrant(u.app_metadata);
      if(grant?.accountId===accountId&&grant.active&&grant.chatEnabled&&u.email_confirmed_at&&await isOrderViewerIsolated(db,u.id,accountId))
        members.push({id:u.id,name:String(u.user_metadata.full_name||"Order support member").slice(0,100)});
    }
    if(data.users.length<100)return members;
  }
  throw new Error("Team unavailable");
}
async function latestInbound(db:Db,conversationId:string){
  const {data,error}=await db.from("messages").select("created_at").eq("conversation_id",conversationId).eq("sender_type","customer").order("created_at",{ascending:false}).limit(1).maybeSingle();
  if(error)throw new Error("Reply window unavailable");
  const t=Date.parse(data?.created_at??"");return Number.isFinite(t)&&t<=Date.now()&&Date.now()-t<86400000;
}
export async function GET(request:Request){
  const query=new URL(request.url).searchParams;
  try{
    if(query.get("admin")==="1"){
      const {ctx,admin}=await requireOrderViewerManager();const id=query.get("conversation");
      if(!uuid(id))return json({error:"Invalid conversation."},400);
      const row=await scopedConversation(admin,ctx.accountId,id);
      if(!row)return json({error:"Conversation not eligible for support assignment."},403);
      const [members,assigned]=await Promise.all([eligibleMembers(admin,ctx.accountId),mapping(ctx.accountId,id)]);
      return json({members,assigned:assigned[0]?.member_id??null});
    }
    const member=await orderViewerAccess();
    if(!member?.chatEnabled)return json({error:"Chat access disabled."},403);
    const limit=checkRateLimit("assigned-support:read:"+member.userId,{limit:20,windowMs:60000});if(!limit.success)return rateLimitResponse(limit);
    const db=teamAdminClient(),id=query.get("conversation");
    if(!id){
      const assigned=await mapping(member.accountId,"",member.userId);
      if(!assigned.length)return json({conversations:[]});
      // A member can list only explicitly assigned conversation IDs.
      const {data,error}=await db.from("conversations").select("id,last_message_at,contact_id").eq("account_id",member.accountId).in("id",assigned.map(a=>a.conversation_id)).order("last_message_at",{ascending:false,nullsFirst:false});
      if(error)throw new Error("Assigned list unavailable");
      const contactIds=(data??[]).map(x=>x.contact_id);
      const {data:contacts,error:ce}=contactIds.length?await db.from("contacts").select("id,name").eq("account_id",member.accountId).in("id",contactIds):{data:[],error:null};
      if(ce)throw new Error("Contacts unavailable");
      const names=new Map((contacts??[]).map(c=>[c.id,c.name]));
      return json({conversations:(data??[]).map(x=>({id:x.id,name:names.get(x.contact_id)||"Customer",at:x.last_message_at}))});
    }
    if(!uuid(id)||(await mapping(member.accountId,id))[0]?.member_id!==member.userId)return json({error:"Conversation is not assigned to you."},403);
    const row=await scopedConversation(db,member.accountId,id);if(!row)return json({error:"Conversation protected or unavailable."},403);
    const page=Math.max(0,Math.min(100,Number(query.get("page"))||0));
    if(!Number.isInteger(page))return json({error:"Invalid page."},400);
    const {data,error}=await db.from("messages").select("id,sender_type,sender_id,content_type,content_text,created_at,status")
      .eq("conversation_id",id).in("sender_type",["customer","agent","bot"]).order("created_at",{ascending:false}).order("id",{ascending:false}).range(page*100,page*100+99);
    if(error)throw new Error("Messages unavailable");
    const {data:config,error:cfgErr}=await db.from("whatsapp_config").select("status").eq("account_id",member.accountId).maybeSingle();
    if(cfgErr)throw new Error("WhatsApp setup unavailable");
    return json({name:row.name,phone:"+"+row.phone,canSend:config?.status==="connected"&&await latestInbound(db,id),hasMore:(data??[]).length===100,
      messages:(data??[]).reverse().map(m=>({id:m.id,direction:m.sender_type==="customer"?"customer":"outbound",
        author:m.sender_type==="customer"?"Customer":m.sender_type==="bot"?"Automation":m.sender_id===member.userId?"You":"Support team",
        text:typeof m.content_text==="string"&&["text","template","interactive"].includes(m.content_type)?m.content_text.slice(0,4096):"["+m.content_type+" — attachment available to admin]",at:m.created_at,status:m.status}))});
  }catch{return json({error:"Assigned support is temporarily unavailable."},503);}
}
export async function POST(request:Request){
  try{
    if(!privateJsonRequest(request)||request.headers.get("origin")!=="https://crm.trustbaazaar.in")return json({error:"Invalid request."},400);
    const body=await request.json().catch(()=>null);const id=body?.conversationId;
    if(!uuid(id))return json({error:"Invalid conversation."},400);
    if(body.action==="assign"){
      const {ctx,admin}=await requireOrderViewerManager();
      const memberId=body.memberId;
      if(memberId!==""&&!uuid(memberId))return json({error:"Invalid member."},400);
      const limit=checkRateLimit("assigned-support:assign:"+ctx.userId,{limit:30,windowMs:60000});if(!limit.success)return rateLimitResponse(limit);
      if(memberId){
        if(!await scopedConversation(admin,ctx.accountId,id))return json({error:"Protected or unavailable conversation."},403);
        const {data,error}=await admin.auth.admin.getUserById(memberId);
        const grant=orderOnlyGrant(data.user?.app_metadata);
        if(error||!data.user?.email_confirmed_at||!grant?.active||!grant.chatEnabled||grant.accountId!==ctx.accountId||!await isOrderViewerIsolated(admin,memberId,ctx.accountId))return json({error:"Member chat permission unavailable."},403);
      }else{
        const {data}=await admin.from("conversations").select("id").eq("account_id",ctx.accountId).eq("id",id).maybeSingle();
        if(!data)return json({error:"Conversation unavailable."},404);
      }
      const response=await journeyRequest("/assignments",{accountId:ctx.accountId,conversationId:id,memberId});
      return response.ok===true?json({ok:true}):json({error:"Assignment not saved."},503);
    }
    if(body.action!=="send")return json({error:"Invalid action."},400);
    const member=await orderViewerAccess();
    if(!member?.chatEnabled||(await mapping(member.accountId,id))[0]?.member_id!==member.userId)return json({error:"Conversation is not assigned to you."},403);
    const limit=checkRateLimit("assigned-support:send:"+member.userId,{limit:10,windowMs:60000});if(!limit.success)return rateLimitResponse(limit);
    const text=validateChatText(body.text);if(!text)return json({error:"Enter a message."},400);
    const db=teamAdminClient(),row=await scopedConversation(db,member.accountId,id);
    if(!row||!await latestInbound(db,id))return json({error:"Protected recipient or WhatsApp reply window closed."},409);
    await sendMessageToConversation(db,member.accountId,{conversationId:id,messageType:"text",contentText:text,senderId:member.userId,exactOrderPhone:row.phone});
    return json({ok:true});
  }catch(err){return json({error:err instanceof SendMessageError?"Send not confirmed. Check the admin Inbox before retrying.":"Action could not be verified."},503);}
}
