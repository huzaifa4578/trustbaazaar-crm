import { createClient } from "@/lib/supabase/server";
import { ForbiddenError, requireRole } from "./account";
import { teamAdminClient } from "./team-access-server";
import { hasOrderOnlyTag, orderOnlyGrant } from "./order-only";

type Admin = ReturnType<typeof teamAdminClient>;
// The configured WordPress bridge belongs to exactly this owner workspace.
export async function configuredOrderWorkspace(admin: Admin, accountId: string) {
  const email = process.env.TBCRM_WOO_OWNER_EMAIL?.trim().toLowerCase();
  if (!email) return false;
  const account = await admin.from("accounts").select("owner_user_id").eq("id",accountId).maybeSingle();
  if (account.error || !account.data?.owner_user_id) return false;
  const owner = await admin.auth.admin.getUserById(account.data.owner_user_id);
  return !owner.error && !!owner.data.user?.email_confirmed_at &&
    owner.data.user.email?.toLowerCase() === email && !hasOrderOnlyTag(owner.data.user.app_metadata);
}
// The member is NEVER added to the customer CRM. RLS continues to scope
// their ordinary Supabase access to a fresh personal account, not the business.
export async function isOrderViewerIsolated(admin: Admin, userId: string, businessAccountId: string) {
  const profile=await admin.from("profiles").select("account_id,account_role").eq("user_id",userId).maybeSingle();
  if(profile.error || !profile.data?.account_id || profile.data.account_id===businessAccountId ||
    profile.data.account_role!=="owner") return false;
  const account=await admin.from("accounts").select("owner_user_id").eq("id",profile.data.account_id).maybeSingle();
  if (account.error || account.data?.owner_user_id!==userId) return false;
  const other=await admin.from("profiles").select("user_id",{count:"exact",head:true})
    .eq("account_id",profile.data.account_id).neq("user_id",userId);
  return !other.error && other.count===0;
}
// Legacy flow media was historically keyed by uploader ID rather than workspace.
// Do not reuse a former CRM login with those files; a new login is required.
// The detach RPC also clears business notifications and assignments.
export async function hasLegacyFlowMedia(admin:Admin,userId:string) {
  const {data,error}=await admin.storage.from("flow-media").list(userId,{limit:1});
  return !!error || !!data?.length;
}
export async function hasOtherAccountNotifications(admin:Admin,userId:string) {
  const profile=await admin.from("profiles").select("account_id").eq("user_id",userId).maybeSingle();
  if(profile.error||!profile.data?.account_id)return true;
  const notifications=await admin.from("notifications").select("id",{count:"exact",head:true})
    .eq("user_id",userId).neq("account_id",profile.data.account_id);
  return !!notifications.error || notifications.count!==0;
}
export async function requireOrderViewerManager() {
  const ctx=await requireRole("admin");
  const admin=teamAdminClient();
  if(!await configuredOrderWorkspace(admin,ctx.accountId)) throw new ForbiddenError("Not the configured website order workspace.");
  return {ctx,admin};
}

export async function orderViewerAccess() {
  const supabase=await createClient();
  const {data:{user},error}=await supabase.auth.getUser();
  if(error||!user||!user.email_confirmed_at)return null;
  const grant=orderOnlyGrant(user.app_metadata);
  if(!grant?.active)return null;
  try {
    const admin=teamAdminClient();
    if(!await configuredOrderWorkspace(admin,grant.accountId) ||
      !await isOrderViewerIsolated(admin,user.id,grant.accountId)) return null;
    return {userId:user.id,accountId:grant.accountId,chatEnabled:grant.chatEnabled};
  } catch {return null;}
}

