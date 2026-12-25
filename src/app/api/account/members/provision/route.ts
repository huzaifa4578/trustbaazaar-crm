import { randomBytes, createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { isAccountRole } from "@/lib/auth/roles";
import { parseTeamAccess } from "@/lib/auth/team-access";
import { newTeamSession, privateJsonRequest, teamAdminClient } from "@/lib/auth/team-access-server";
import { checkRateLimit, rateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
const json = (data: object, status=200) => NextResponse.json(data,{status,headers:{"Cache-Control":"no-store"}});
export async function POST(request: Request) {
  try {
    const ctx = await requireRole("admin");
    if (!privateJsonRequest(request)) return json({error:"Invalid request."},400);
    const limit = checkRateLimit("admin:provision:"+ctx.userId,{limit:5,windowMs:60000});
    if (!limit.success) return rateLimitResponse(limit);
    const body = await request.json().catch(()=>null);
    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const role = body?.role;
    const access = parseTeamAccess(body?.access);
    if (!email || email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !name || name.length>100 ||
        !isAccountRole(role) || role==="owner" || !access || body?.verified!==true)
      return json({error:"Enter the member's name, verified email, role and access."},400);
    const admin = teamAdminClient(), member = newTeamSession();
    const password = randomBytes(24).toString("base64url")+"aA9!";
    const nonce = randomBytes(24).toString("hex");
    const hash = createHash("sha256").update(randomBytes(32)).digest("hex");
    let newUserId: string | undefined, invitationId: string | undefined;
    let success = false;
    try {
      // Auth refuses duplicate email; never reset or move an existing identity.
      const {data,error} = await admin.auth.admin.createUser({
        email,password,email_confirm:true,user_metadata:{full_name:name},
        app_metadata:{crm_provisioned:true,tbcrm_provision_nonce:nonce},
      });
      if (error || !data.user) return json({error:"Could not create this login. For an existing email, use an invitation link instead."},409);
      if (data.user.app_metadata.tbcrm_provision_nonce!==nonce) return json({error:"New login could not be verified."},409);
      newUserId = data.user.id;
      const signIn = await member.auth.signInWithPassword({email,password});
      if (signIn.error || signIn.data.user?.id!==newUserId) throw new Error("Login failed");
      const invite = await ctx.supabase.from("account_invitations").insert({
        account_id:ctx.accountId,created_by_user_id:ctx.userId,role,token_hash:hash,label:name.slice(0,80),
        expires_at:new Date(Date.now()+300000).toISOString(),
      }).select("id").single();
      if (invite.error || !invite.data) throw new Error("Invite failed");
      invitationId=invite.data.id;
      const joined = await member.rpc("redeem_invitation",{p_token_hash:hash});
      if (joined.error || joined.data!==ctx.accountId) throw new Error("Join failed");
      const profile=await member.from("profiles").select("account_id,account_role").eq("user_id",newUserId).single();
      if (profile.error || profile.data?.account_id!==ctx.accountId || profile.data?.account_role!==role) throw new Error("Membership failed");
      const saved=await admin.auth.admin.updateUserById(newUserId,{app_metadata:{
        tbcrm_team_access:{...access,accountId:ctx.accountId,membershipId:invitationId},
      }});
      if (saved.error) throw new Error("Access failed");
      success=true;
      return json({email,password,userId:newUserId},201);
    } catch {
      return json({error:"Member setup failed. Check the team list before retrying; no password was issued."},502);
    } finally {
      await member.auth.signOut({scope:"local"}).catch(()=>undefined);
      if (!success) {
        if (invitationId) await ctx.supabase.from("account_invitations").delete().eq("id",invitationId).eq("account_id",ctx.accountId).is("accepted_at",null);
        if (newUserId) {
          const cleanup=await admin.auth.admin.deleteUser(newUserId);
          if (cleanup.error) console.error("[team provision] new login cleanup failed");
        }
      }
    }
  } catch (error) { return toErrorResponse(error); }
}
