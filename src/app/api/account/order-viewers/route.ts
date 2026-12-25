import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { toErrorResponse } from "@/lib/auth/account";
import { ORDER_ONLY_KEY, orderOnlyGrant } from "@/lib/auth/order-only";
import { hasLegacyFlowMedia, hasOtherAccountNotifications, isOrderViewerIsolated, requireOrderViewerManager } from "@/lib/auth/order-only-server";
import { manageableMember, privateJsonRequest } from "@/lib/auth/team-access-server";
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
export const dynamic="force-dynamic";
const json=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function GET() {
  try {
    const {ctx,admin}=await requireOrderViewerManager();
    const limit=checkRateLimit("order-viewers:list:"+ctx.userId,RATE_LIMITS.adminAction);
    if(!limit.success)return rateLimitResponse(limit);
    const viewers: {userId:string;name:string;email:string;active:boolean;isolated:boolean;chatEnabled:boolean}[]=[];
    // Filter server-side; never return another workspace's identities.
    // If a large Auth project exceeds the scan budget, fail closed.
    for(let page=1;page<=20;page++) {
      const {data,error}=await admin.auth.admin.listUsers({page,perPage:100});
      if(error)return json({error:"Could not load order-only members."},502);
      for(const user of data.users) {
        const grant=orderOnlyGrant(user.app_metadata);
        if(grant?.accountId!==ctx.accountId)continue;
        const isolated=await isOrderViewerIsolated(admin,user.id,ctx.accountId);
        viewers.push({userId:user.id,name:typeof user.user_metadata.full_name==="string"?user.user_metadata.full_name:"Member",
          email:user.email??"",active:grant.active&&isolated,isolated,chatEnabled:grant.chatEnabled});
      }
      if(data.users.length<100)return json({viewers});
    }
    return json({error:"Order-only member list is too large to verify."},503);
  }catch(error){return toErrorResponse(error);}
}
export async function POST(request:Request) {
  try {
    const {ctx,admin}=await requireOrderViewerManager();
    if(!privateJsonRequest(request))return json({error:"Invalid request."},400);
    const limit=checkRateLimit("order-viewers:create:"+ctx.userId,{limit:5,windowMs:60000});
    if(!limit.success)return rateLimitResponse(limit);
    const body=await request.json().catch(()=>null);
    if(body?.mode==="convert") {
      if(typeof body.userId!=="string"||body.confirmed!==true)return json({error:"Confirm the member conversion."},400);
      const row=await manageableMember(ctx,body.userId);
      if(row.account_role!=="agent"&&row.account_role!=="viewer")return json({error:"Only agents and viewers may be converted; admin is protected."},400);
      const identity=await admin.auth.admin.getUserById(body.userId);
      if(identity.error||!identity.data.user?.email_confirmed_at)return json({error:"The member has no verified private login."},400);
      if(await hasLegacyFlowMedia(admin,body.userId))return json({error:"This login may retain legacy uploaded media. Create a fresh order-only login instead."},409);
      const existing=orderOnlyGrant(identity.data.user.app_metadata);
      if(existing&&existing.accountId!==ctx.accountId)return json({error:"Member belongs to another order workspace."},409);
      // Lock the application account before moving the member out of the CRM.
      // The portal only opens after the database confirms their isolation.
      const locked=await admin.auth.admin.updateUserById(body.userId,{app_metadata:{[ORDER_ONLY_KEY]:{accountId:ctx.accountId,active:false}}});
      if(locked.error)return json({error:"Could not prepare the conversion."},502);
      const moved=await ctx.supabase.rpc("remove_account_member",{p_user_id:body.userId});
      const isolated=await isOrderViewerIsolated(admin,body.userId,ctx.accountId);
      if(moved.error||!isolated||await hasOtherAccountNotifications(admin,body.userId)) {
        // Keep the portal disabled; restore normal login if still a shared member.
        if(!isolated) {
          const current=await ctx.supabase.from("profiles").select("account_id").eq("user_id",body.userId).maybeSingle();
          if(current.data?.account_id===ctx.accountId)await admin.auth.admin.updateUserById(body.userId,{app_metadata:{[ORDER_ONLY_KEY]:null}});
        }
        return json({error:"Conversion was not verified. Check both team lists before retrying; order access is disabled."},502);
      }
      const enabled=await admin.auth.admin.updateUserById(body.userId,{app_metadata:{[ORDER_ONLY_KEY]:{accountId:ctx.accountId,active:true}}});
      if(enabled.error)return json({error:"CRM membership removed. Enable the isolated member from Order-only members."},502);
      return json({ok:true});
    }
    const email=typeof body?.email==="string"?body.email.trim().toLowerCase():"";
    const name=typeof body?.name==="string"?body.name.trim():"";
    if(!name||name.length>100||email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||body?.verified!==true)
      return json({error:"Enter the member name and verified email."},400);
    const password=randomBytes(24).toString("base64url")+"aA9!";
    const nonce=randomBytes(24).toString("hex");
    let createdId:string|undefined;
    let success=false;
    try {
      const created=await admin.auth.admin.createUser({email,password,email_confirm:true,user_metadata:{full_name:name},
        app_metadata:{crm_provisioned:true,tbcrm_provision_nonce:nonce,[ORDER_ONLY_KEY]:{accountId:ctx.accountId,active:false}}});
      const user=created.data.user;
      if(created.error||!user)return json({error:"Unable to create login. If the email is already a CRM member, use Convert to order-only."},409);
      if(user.app_metadata.tbcrm_provision_nonce!==nonce)return json({error:"New identity could not be verified."},409);
      createdId=user.id;
      if(!await isOrderViewerIsolated(admin,user.id,ctx.accountId))throw new Error("Isolation not verified");
      const enabled=await admin.auth.admin.updateUserById(user.id,{app_metadata:{[ORDER_ONLY_KEY]:{accountId:ctx.accountId,active:true}}});
      if(enabled.error)throw new Error("Access not enabled");
      success=true;
      return json({email,password,userId:user.id},201);
    }catch {
      return json({error:"Order-only login setup failed; no password issued."},502);
    }finally {
      if(!success&&createdId) {
        const cleanup=await admin.auth.admin.deleteUser(createdId);
        if(cleanup.error)console.error("[order-viewer] new identity cleanup failed");
      }
    }
  }catch(error){return toErrorResponse(error);}
}
export async function PATCH(request:Request) {
  try {
    const {ctx,admin}=await requireOrderViewerManager();
    if(!privateJsonRequest(request))return json({error:"Invalid request."},400);
    const limit=checkRateLimit("order-viewers:access:"+ctx.userId,RATE_LIMITS.adminAction);
    if(!limit.success)return rateLimitResponse(limit);
    const body=await request.json().catch(()=>null);
    if(typeof body?.userId!=="string"||(typeof body?.active!=="boolean"&&typeof body?.chatEnabled!=="boolean")||body.userId===ctx.userId)return json({error:"Invalid member access."},400);
    const {data,error}=await admin.auth.admin.getUserById(body.userId);
    const grant=orderOnlyGrant(data.user?.app_metadata);
    if(error||!grant||grant.accountId!==ctx.accountId)return json({error:"Member not found."},404);
    const active=typeof body.active==="boolean"?body.active:grant.active;
    const chatEnabled=typeof body.chatEnabled==="boolean"?body.chatEnabled:grant.chatEnabled;
    if(active&&!await isOrderViewerIsolated(admin,body.userId,ctx.accountId))return json({error:"Member is not isolated from the main CRM; access cannot be enabled."},409);
    if(active && (await hasLegacyFlowMedia(admin,body.userId)||await hasOtherAccountNotifications(admin,body.userId)))
      return json({error:"Residual account data could not be ruled out. Use a new order-only login."},409);
    const update=await admin.auth.admin.updateUserById(body.userId,{app_metadata:{[ORDER_ONLY_KEY]:{accountId:ctx.accountId,active,chatEnabled}}});
    if(update.error)return json({error:"Access update failed."},502);
    return json({ok:true});
  }catch(error){return toErrorResponse(error);}
}
