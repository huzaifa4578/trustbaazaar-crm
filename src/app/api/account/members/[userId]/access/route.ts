import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { accessForAccount, parseTeamAccess } from "@/lib/auth/team-access";
import { manageableMember, latestMembership, privateJsonRequest, teamAdminClient } from "@/lib/auth/team-access-server";
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from "@/lib/rate-limit";
export const dynamic = "force-dynamic";
const json=(data:object,status=200)=>NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
type Params={params:Promise<{userId:string}>};
export async function GET(_request:Request,{params}:Params) {
  try {
    const ctx=await requireRole("admin");
    const {userId}=await params;
    await manageableMember(ctx,userId);
    const admin=teamAdminClient();
    const membership=await latestMembership(admin,ctx.accountId,userId);
    const {data,error}=await admin.auth.admin.getUserById(userId);
    if(error||!data.user) return json({error:"Unable to read member access."},502);
    return json({access:accessForAccount(data.user.app_metadata,ctx.accountId,membership??"")});
  } catch(error){return toErrorResponse(error);}
}
export async function PATCH(request:Request,{params}:Params) {
  try {
    const ctx=await requireRole("admin");
    if(!privateJsonRequest(request)) return json({error:"Invalid request."},400);
    const limit=checkRateLimit("admin:teamAccess:"+ctx.userId,RATE_LIMITS.adminAction);
    if(!limit.success) return rateLimitResponse(limit);
    const {userId}=await params;
    await manageableMember(ctx,userId);
    const access=parseTeamAccess(await request.json().catch(()=>null));
    if(!access) return json({error:"Invalid access settings."},400);
    const admin=teamAdminClient();
    const membership=await latestMembership(admin,ctx.accountId,userId);
    if(!membership) return json({error:"Member has no accepted invitation. Join the workspace before setting extra permissions."},409);
    const {error}=await admin.auth.admin.updateUserById(userId,{app_metadata:{
      tbcrm_team_access:{...access,accountId:ctx.accountId,membershipId:membership},
    }});
    if(error) return json({error:"Access settings could not be saved."},502);
    return json({access});
  } catch(error){return toErrorResponse(error);}
}
