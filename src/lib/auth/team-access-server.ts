import { createClient } from "@supabase/supabase-js";
import { ForbiddenError, type AccountContext } from "./account";

const options = { auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false } };
export function teamAdminClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, options);
}
export function newTeamSession() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, options);
}
export function privateJsonRequest(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  return (!site || site === "same-origin") && request.headers.get("content-type")?.split(";")[0] === "application/json";
}
export async function manageableMember(ctx: AccountContext, userId: string) {
  if (ctx.userId === userId) throw new ForbiddenError("You cannot change your own access.");
  const { data, error } = await ctx.supabase.from("profiles").select("user_id,account_role")
    .eq("account_id", ctx.accountId).eq("user_id",userId).maybeSingle();
  if (error || !data || data.account_role === "owner") throw new ForbiddenError("Member not available for editing.");
  return data;
}
export async function latestMembership(admin: ReturnType<typeof teamAdminClient>, accountId: string, userId: string) {
  const {data,error} = await admin.from("account_invitations").select("id")
    .eq("account_id",accountId).eq("accepted_by_user_id",userId).not("accepted_at","is",null)
    .order("accepted_at",{ascending:false}).limit(1).maybeSingle();
  if (error) throw new Error("Unable to verify membership");
  return data?.id as string | undefined;
}
