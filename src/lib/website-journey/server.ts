import {createHash,createHmac,timingSafeEqual} from "node:crypto";
import {teamAdminClient} from "@/lib/auth/team-access-server";
import {configuredOrderWorkspace} from "@/lib/auth/order-only-server";
import {addContactTags} from "@/lib/api/v1/contacts";
import {isUniqueViolation} from "@/lib/contacts/dedupe";
import {sendMessageToConversation} from "@/lib/whatsapp/send-message";
import {extractTemplateVariables} from "@/lib/whatsapp/template-validators";
import {resolveContactSendTarget} from "@/lib/whatsapp/wa-identity";
import {autoTemplate,decodeEvent,recipientAllowed,type JourneyEvent} from "./model";
type Db=ReturnType<typeof teamAdminClient>;
function token(){const t=process.env.TBCRM_WOO_FOLLOWUP_TOKEN??"";if(!/^[a-f0-9]{64}$/.test(t))throw new Error("Connector unavailable");return t;}
export async function journeyRequest(path:string,body?:object){
  if(!/^\/(events(?:\?mode=(?:pending|dashboard))?|claim|receipt|recipient\/[1-9]\d{0,15}|phone-check|assignments(?:\?[a-zA-Z0-9=&-]+)?)$/.test(path))throw new Error("Invalid connector path");
  const res=await fetch("https://trustbaazaar.in/wp-json/tbcrm-followup/v1/journey"+path,{method:body?"POST":"GET",
    headers:{"X-TBCRM-Order-Key":token(),"Content-Type":"application/json","Accept":"application/json"},
    ...(body?{body:JSON.stringify(body)}:{}),cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw new Error("Journey connector unavailable");
  return await res.json();
}
export function validPulse(headers:Headers){
  const ts=headers.get("x-tbj-timestamp")??"",sig=headers.get("x-tbj-signature")??"";
  if(!/^\d{10}$/.test(ts)||!/^[a-f0-9]{64}$/.test(sig)||Math.abs(Date.now()/1000-Number(ts))>120)return false;
  const hash=createHash("sha256").update(token()).digest("hex");
  const expected=createHmac("sha256",hash).update("tbj-pulse-v1:"+ts).digest();
  return timingSafeEqual(expected,Buffer.from(sig,"hex"));
}
async function workspace(db:Db){
  const email=process.env.TBCRM_WOO_OWNER_EMAIL?.trim().toLowerCase();
  if(!email)throw new Error("Workspace unavailable");
  for(let page=1;page<=20;page++){
    const {data,error}=await db.auth.admin.listUsers({page,perPage:100});
    if(error)throw new Error("Workspace unavailable");
    const owner=data.users.find(u=>u.email?.toLowerCase()===email&&u.email_confirmed_at);
    if(owner){
      const {data:account,error:accountError}=await db.from("accounts").select("id").eq("owner_user_id",owner.id).maybeSingle();
      if(accountError||!account||!await configuredOrderWorkspace(db,account.id))throw new Error("Workspace unavailable");
      return {accountId:account.id as string,userId:owner.id};
    }
    if(data.users.length<100)break;
  }
  throw new Error("Workspace unavailable");
}
export async function exactContact(db:Db,accountId:string,userId:string,phone:string,name:string){
  const digits=phone.slice(1);
  const lookup=async()=>{
    const {data,error}=await db.from("contacts").select("id,phone,wa_user_id").eq("account_id",accountId).eq("phone_normalized",digits).maybeSingle();
    if(error)throw new Error("Contact lookup failed");
    if(data){const target=resolveContactSendTarget(data);if(!target?.isPhone||target.target!==digits)throw new Error("Contact mismatch");}
    return data?.id as string|undefined;
  };
  let id=await lookup();
  if(!id){
    const {error}=await db.from("contacts").insert({account_id:accountId,user_id:userId,phone:digits,name:name||phone});
    if(error&&!isUniqueViolation(error))throw new Error("Contact creation failed");
    id=await lookup();
  }
  if(!id)throw new Error("Contact unavailable");
  return id;
}
async function thread(db:Db,accountId:string,userId:string,contactId:string){
  const lookup=async()=>{const {data,error}=await db.from("conversations").select("id").eq("account_id",accountId).eq("contact_id",contactId).maybeSingle();if(error)throw new Error("Chat lookup failed");return data?.id as string|undefined;};
  let id=await lookup();if(!id){const {error}=await db.from("conversations").insert({account_id:accountId,user_id:userId,contact_id:contactId});if(error&&!isUniqueViolation(error))throw new Error("Chat creation failed");id=await lookup();}
  if(!id)throw new Error("Chat unavailable");return id;
}
export async function allowedPhone(phone:string){
  if(!/^\+[1-9]\d{7,14}$/.test(phone))return false;
  try {return (await journeyRequest("/phone-check",{phone})).allowed===true;}catch{return false;}
}
export async function journeyDashboard(){
  const response=await journeyRequest("/events?mode=dashboard");
  if(!Array.isArray(response.events)||response.events.length>100)throw new Error("Invalid events");
  return {events:response.events.map(decodeEvent) as JourneyEvent[],sendEnabled:response.sendEnabled===true};
}
export async function runJourney(){
  const response=await journeyRequest("/events?mode=pending");
  if(!Array.isArray(response.events)||response.events.length>12)throw new Error("Invalid events");
  if(response.events.length===0)return {processed:0,synced:0,sent:0};
  const db=teamAdminClient(),{accountId,userId}=await workspace(db);
  let processed=0,synced=0,sent=0;
  for(const candidate of response.events.slice(0,3)){
    const event=decodeEvent(candidate);
    const claim=await journeyRequest("/claim",{key:event.key});
    if(claim.claimed!==true)continue;
    let state="failed",notice="Event processing failed; review before retry";
    try{
      const e=decodeEvent(claim.event);
      if(e.key!==event.key)throw new Error("Event mismatch");
      if(!recipientAllowed(e)){state="held";notice="Unknown or protected recipient; no contact or message";}
      else if(!e.actionable){state="skipped";notice="Event no longer applies";}
      else{
        const contactId=await exactContact(db,accountId,userId,e.phone,e.name);
        await addContactTags(db,accountId,userId,contactId,["Website",e.route==="reseller"?"Reseller":e.route==="inquiry"?"Website inquiry":"Marketplace customer",e.kind.replaceAll("_"," ")]);
        synced++;
        // No empty inbox conversation just for a cart or checkout. A real
        // inbound reply or approved outgoing message creates the thread.
        state="synced";notice="Contact synced to CRM";
        const plan=autoTemplate(e);
        if(claim.sendEnabled!==true){notice="Contact synced · outbound paused";}
        else if(!plan){notice="Contact synced · no eligible consent or automatic template";}
        else {
          const {data:config,error:configError}=await db.from("whatsapp_config").select("status").eq("account_id",accountId).maybeSingle();
          if(configError||config?.status!=="connected"){state="held";notice="Contact synced · WhatsApp disconnected";}
          else{
            const {data:rows,error}=await db.from("message_templates").select("name,language,body_text,status,category,header_type,header_content,buttons")
              .eq("account_id",accountId).eq("name",plan.name).eq("language","en_US");
            const row=rows?.length===1?rows[0]:null;
            if(error||!row||String(row.status).toUpperCase()!=="APPROVED"||String(row.category).toLowerCase()!==plan.category||
              extractTemplateVariables(row.body_text).join(",")!==plan.params.map((_,i)=>String(i+1)).join(",")||
              (row.header_type&&row.header_type!=="text")||/\{\{/.test(row.header_content||"")||(Array.isArray(row.buttons)&&row.buttons.length>0)){
                state="held";notice="Contact synced · approved template required: "+plan.name;
            }else if(!await allowedPhone(e.phone)){state="held";notice="Protected or unverified recipient; no message";}
            else{
              const conversationId=await thread(db,accountId,userId,contactId);
              // Mark ambiguous before the actual network send. Never retry
              // automatically when Meta may already have accepted a message.
              state="unknown";notice="Send not confirmed; check shared Inbox";
              await sendMessageToConversation(db,accountId,{conversationId,messageType:"template",templateName:plan.name,
                templateLanguage:"en_US",templateParams:plan.params,senderId:userId,exactOrderPhone:e.phone.slice(1)});
              state="sent";notice="Accepted by WhatsApp · delivery status in Inbox";sent++;
            }
          }
        }
      }
    }catch{if(state==="synced"){state="failed";notice="Contact synced but follow-up not verified";}}
    await journeyRequest("/receipt",{key:event.key,state,notice});
    processed++;
  }
  return {processed,synced,sent};
}
