import {createECDH,createHash,createHmac,randomUUID} from "node:crypto";
import webpush from "web-push";
import {getCurrentAccount} from "@/lib/auth/account";
import {teamAdminClient} from "@/lib/auth/team-access-server";
import {configuredOrderWorkspace,isOrderViewerIsolated,orderViewerAccess} from "@/lib/auth/order-only-server";
import {hasOrderOnlyTag,orderOnlyGrant} from "@/lib/auth/order-only";
import {encrypt,decrypt} from "@/lib/whatsapp/encryption";
import {journeyRequest,journeyDashboard} from "@/lib/website-journey/server";
import {uuid} from "@/lib/website-journey/model";
import {alertCopy,orderEventKinds,validPushEndpoint,validPushSubscription,type AlertCounts,type PushSubscriptionData} from "./push-model";

const BUCKET="tbcrm-notify-devices-v1";
const MAX_DEVICES=40;
const LEASE_MS=90*86400000;
const MAX_LOOKBACK_MS=24*3600000;
const SUBJECT="https://crm.trustbaazaar.in";
type Db=ReturnType<typeof teamAdminClient>;
type Scope={userId:string;accountId:string;role:"owner"|"admin"|"agent"|"order";chat:boolean};
type Device={id:string;scope:Scope;sub:PushSubscriptionData;enabledAt:number;expiresAt:number};
type Cursor={since:number;assignments:string[]};
type Alert={title:string;body:string;href:string;tag:string;count?:number};

function keys(){
  // Separate, deterministic VAPID key derived from the existing high entropy
  // connector credential, with explicit purpose separation. Never expose the
  // connector token or private key. Token rotation requires re-enrolment.
  const token=process.env.TBCRM_WOO_FOLLOWUP_TOKEN??"";
  if(!/^[a-f0-9]{64}$/.test(token))throw Error("Push signing unavailable");
  const ecdh=createECDH("prime256v1");
  for(let i=0;i<8;i++){
    const candidate=createHmac("sha256",Buffer.from(token,"hex")).update("trustbaazaar-crm:web-push-vapid:v1:"+i).digest();
    try{
      ecdh.setPrivateKey(candidate);
      return {subject:SUBJECT,publicKey:ecdh.getPublicKey(undefined,"uncompressed").toString("base64url"),privateKey:candidate.toString("base64url")};
    }catch{/* Reject invalid scalar. */}
  }
  throw Error("Push signing unavailable");
}
export function publicPushKey(){return keys().publicKey;}
export async function currentPushScope():Promise<Scope|null>{
  const order=await orderViewerAccess();
  if(order)return {userId:order.userId,accountId:order.accountId,role:"order",chat:order.chatEnabled};
  try{
    const ctx=await getCurrentAccount();
    if(!["owner","admin","agent"].includes(ctx.role)||!await configuredOrderWorkspace(teamAdminClient(),ctx.accountId))return null;
    return {userId:ctx.userId,accountId:ctx.accountId,role:ctx.role as Scope["role"],chat:true};
  }catch{return null;}
}
async function validateScope(db:Db,scope:Scope):Promise<Scope|null>{
  const {data,error}=await db.auth.admin.getUserById(scope.userId);
  if(error||!data.user?.email_confirmed_at||!await configuredOrderWorkspace(db,scope.accountId)) return null;
  if(scope.role==="order"){
    const g=orderOnlyGrant(data.user.app_metadata);
    if(!g?.active||g.accountId!==scope.accountId||!await isOrderViewerIsolated(db,scope.userId,scope.accountId))return null;
    return {...scope,chat:g.chatEnabled};
  }
  if(hasOrderOnlyTag(data.user.app_metadata))return null;
  const {data:p,error:e}=await db.from("profiles").select("account_id,account_role").eq("user_id",scope.userId).maybeSingle();
  if(e||p?.account_id!==scope.accountId||!["owner","admin","agent"].includes(p.account_role))return null;
  return {...scope,role:p.account_role as Scope["role"]};
}
const nameFor=(endpoint:string)=>createHash("sha256").update(endpoint).digest("hex");
const same=(a:Scope,b:Scope)=>a.userId===b.userId&&a.accountId===b.accountId;
async function bucket(db:Db,create=false){
  let result=await db.storage.getBucket(BUCKET);
  if(result.error&&create){
    await db.storage.createBucket(BUCKET,{public:false,fileSizeLimit:32768,allowedMimeTypes:["application/json"]});
    result=await db.storage.getBucket(BUCKET);
  }
  if(result.error||!result.data||result.data.public!==false)return null;
  return db.storage.from(BUCKET);
}
type Bucket=NonNullable<Awaited<ReturnType<typeof bucket>>>;
async function read<T>(b:Bucket,path:string):Promise<T|null>{
  const {data,error}=await b.download(path);
  if(error||!data||data.size>32768)return null;
  try{return JSON.parse(decrypt(JSON.parse(await data.text()).encrypted)) as T;}catch{return null;}
}
async function save(b:Bucket,path:string,value:unknown){
  const json=JSON.stringify({encrypted:encrypt(JSON.stringify(value))});
  const {error}=await b.upload(path,json,{contentType:"application/json",cacheControl:"0",upsert:true});
  if(error)throw Error("Push storage unavailable");
}
function validDevice(d:Device|null):d is Device{
  return !!d&&uuid(d.id)&&uuid(d.scope?.userId)&&uuid(d.scope?.accountId)&&["owner","admin","agent","order"].includes(d.scope.role)&&
    !!validPushSubscription(d.sub)&&Number.isFinite(d.enabledAt)&&Number.isFinite(d.expiresAt);
}
async function assigned(scope:Scope):Promise<string[]>{
  if(scope.role!=="order"||!scope.chat)return [];
  const result=await journeyRequest("/assignments?accountId="+scope.accountId+"&memberId="+scope.userId);
  if(!Array.isArray(result.assignments))throw Error("Assignment lookup unavailable");
  return result.assignments.flatMap((x:Record<string,unknown>)=>uuid(x.conversation_id)&&x.member_id===scope.userId?[x.conversation_id as string]:[]).slice(0,100);
}
async function send(sub:PushSubscriptionData,alert:Alert){
  if(!validPushSubscription(sub)||!validPushEndpoint(sub.endpoint))throw Error("Unsupported push endpoint");
  // The web-push library implements RFC 8291 encryption and VAPID. Its
  // request details are sent by fetch with redirects explicitly forbidden.
  const r=webpush.generateRequestDetails(sub,JSON.stringify(alert),{vapidDetails:keys(),TTL:600,urgency:"normal"});
  if(r.endpoint!==sub.endpoint)throw Error("Push endpoint mismatch");
  const response=await fetch(r.endpoint,{method:r.method,headers:r.headers as Record<string,string>,body:r.body?new Uint8Array(r.body):undefined,redirect:"error",signal:AbortSignal.timeout(6000)});
  if(response.status===404||response.status===410)return "expired";
  if(!response.ok)throw Error("Push service unavailable");
  return "accepted";
}
export async function pushStatus(scope:Scope,endpoint:string){
  if(!validPushEndpoint(endpoint))return false;
  const b=await bucket(teamAdminClient());if(!b)return false;
  const d=await read<Device>(b,"devices/"+nameFor(endpoint)+".json");
  return validDevice(d)&&same(scope,d.scope)&&d.expiresAt>Date.now();
}
export async function enablePush(scope:Scope,sub:PushSubscriptionData){
  const db=teamAdminClient(),b=await bucket(db,true);
  if(!b)throw Error("Push storage unavailable");
  const name=nameFor(sub.endpoint)+".json";
  const list=await b.list("devices",{limit:MAX_DEVICES+1});
  if(list.error)throw Error("Push storage unavailable");
  if((list.data?.length??0)>=MAX_DEVICES&&!list.data?.some(x=>x.name===name))throw Error("Device limit reached");
  const existing=await read<Device>(b,"devices/"+name);
  const now=Date.now();
  if(validDevice(existing)&&same(existing.scope,scope)&&existing.expiresAt>now){
    await save(b,"devices/"+name,{...existing,scope,sub,expiresAt:now+LEASE_MS});
    return;
  }
  const baseline=await assigned(scope);
  const id=randomUUID();
  const d:Device={id,scope,sub,enabledAt:now,expiresAt:now+LEASE_MS};
  await save(b,"state/"+id+".json",{since:now,assignments:baseline});
  await save(b,"devices/"+name,d);
}
export async function disablePush(scope:Scope,endpoint:string){
  if(!validPushEndpoint(endpoint))return;
  const b=await bucket(teamAdminClient());if(!b)return;
  const path="devices/"+nameFor(endpoint)+".json";
  const d=await read<Device>(b,path);
  if(!validDevice(d)||!same(scope,d.scope))return;
  const {error}=await b.remove([path,"state/"+d.id+".json"]);
  if(error)throw Error("Push storage unavailable");
}
export async function testPush(scope:Scope,endpoint:string){
  if(!validPushEndpoint(endpoint))throw Error("Invalid device");
  const b=await bucket(teamAdminClient());if(!b)throw Error("Push storage unavailable");
  const d=await read<Device>(b,"devices/"+nameFor(endpoint)+".json");
  if(!validDevice(d)||!same(scope,d.scope)||d.expiresAt<=Date.now())throw Error("Enable this device first");
  return send(d.sub,{title:"Trustbaazaar CRM",body:"Test notification — your CRM device alerts are connected.",href:scope.role==="order"?"/order-viewer":"/notifications",tag:"tbcrm-test"});
}
async function counts(db:Db,scope:Scope,since:number,until:number,previous:string[],events:Awaited<ReturnType<typeof journeyDashboard>>["events"]){
  const newer=await assigned(scope);
  const start=new Date(since).toISOString(),end=new Date(until).toISOString();
  const result:AlertCounts={messages:0,orders:0,inquiries:0,assignments:0};
  if(scope.role==="order")result.assignments=newer.filter(id=>!previous.includes(id)).length;
  if(scope.chat&&(scope.role!=="order"||newer.length)){
    let q=db.from("messages").select("id,conversations!inner(account_id,assigned_agent_id)",{count:"exact",head:true})
      .eq("conversations.account_id",scope.accountId).eq("sender_type","customer").gte("created_at",start).lt("created_at",end);
    if(scope.role==="agent")q=q.eq("conversations.assigned_agent_id",scope.userId);
    if(scope.role==="order")q=q.in("conversation_id",newer);
    const {count,error}=await q;if(error)throw Error("Message activity unavailable");result.messages=count??0;
  }
  if(scope.role!=="order"){
    const {count,error}=await db.from("notifications").select("id",{count:"exact",head:true}).eq("account_id",scope.accountId).eq("user_id",scope.userId).gte("created_at",start).lt("created_at",end).is("read_at",null);
    if(error)throw Error("Assignment activity unavailable");result.assignments=count??0;
  }
  if(scope.role!=="agent"){
    const recent=events.filter(e=>{const t=Date.parse(e.createdAt);return t>=since&&t<until;});
    result.orders=recent.filter(e=>orderEventKinds.has(e.kind)).length;
    if(scope.role!=="order")result.inquiries=recent.filter(e=>e.kind==="inquiry").length;
  }
  return {counts:result,assignments:newer};
}
export async function recentActivity(scope:Scope){
  const now=Date.now(),db=teamAdminClient();
  const events=scope.role==="agent"?[]:(await journeyDashboard()).events;
  const baseline=await assigned(scope);
  return (await counts(db,scope,now-MAX_LOOKBACK_MS,now,baseline,events)).counts;
}
export async function runPushSweep(){
  const db=teamAdminClient(),b=await bucket(db);if(!b)return {checked:0,accepted:0};
  const {data,error}=await b.list("devices",{limit:MAX_DEVICES,sortBy:{column:"name",order:"asc"}});
  if(error)throw Error("Push storage unavailable");
  if(!data?.length)return {checked:0,accepted:0};
  const eventRows=(await journeyDashboard()).events;
  const until=Date.now();
  let checked=0,accepted=0;
  // Bound work and isolate notification failures from the order/WhatsApp workflow.
  const files=data.filter(x=>/^[a-f0-9]{64}\.json$/.test(x.name));
  for(let i=0;i<files.length;i+=8){
    await Promise.allSettled(files.slice(i,i+8).map(async file=>{
      const path="devices/"+file.name;
      const d=await read<Device>(b,path);
      if(!validDevice(d))return;
      const scope=await validateScope(db,d.scope);
      if(!scope||d.expiresAt<=until){await b.remove([path,"state/"+d.id+".json"]);return;}
      const statePath="state/"+d.id+".json";
      const cursor=await read<Cursor>(b,statePath);
      if(!cursor||!Number.isFinite(cursor.since)||!Array.isArray(cursor.assignments))return;
      if(cursor.since>=until)return;
      const since=Math.max(cursor.since,until-MAX_LOOKBACK_MS,d.enabledAt);
      const v=await counts(db,scope,since,until,cursor.assignments,eventRows);
      checked++;
      if(Object.values(v.counts).some(n=>n>0)){
        // Re-read the enrollment immediately before sending. A deleted or
        // replaced browser enrollment is never revived by cursor updates.
        const current=await read<Device>(b,path);
        if(!validDevice(current)||current.id!==d.id||!same(scope,current.scope))return;
        const status=await send(d.sub,{...alertCopy(v.counts,scope.role==="order"),tag:"tbcrm-activity",count:Object.values(v.counts).reduce((a,b)=>a+b,0)});
        if(status==="expired"){await b.remove([path,statePath]);return;}
        accepted++;
      }
      await save(b,statePath,{since:until,assignments:v.assignments});
    }));
  }
  return {checked,accepted};
}
