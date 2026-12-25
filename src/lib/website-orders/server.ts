import { journeyRequest } from "@/lib/website-journey/server";
import { createClient } from "@/lib/supabase/server";
import { accessForAccount } from "@/lib/auth/team-access";
import { hasOrderOnlyTag } from "@/lib/auth/order-only";
import { orderViewerAccess, requireOrderViewerManager } from "@/lib/auth/order-only-server";
import { latestMembership, teamAdminClient } from "@/lib/auth/team-access-server";
import { decodeOrderPage, decodeOrderDetail, toOrderOnlyPage, type OrderFilter } from "./model";

export async function websiteOrderAccess() {
  const supabase = await createClient();
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  const ownerEmail = process.env.TBCRM_WOO_OWNER_EMAIL?.trim().toLowerCase();
  if (userError || !user || !ownerEmail || !user.email_confirmed_at || hasOrderOnlyTag(user.app_metadata)) return null;
  const { data: profile, error: profileError } = await supabase.from("profiles")
    .select("account_id,account_role").eq("user_id",user.id).maybeSingle();
  if (profileError || !profile?.account_id) return null;
  const { data: account, error: accountError } = await supabase.from("accounts")
    .select("id,owner_user_id").eq("id",profile.account_id).maybeSingle();
  if (accountError || !account?.owner_user_id) return null;
  const role=profile.account_role;
  if (role==="owner") {
    if (account.owner_user_id!==user.id || user.email?.toLowerCase()!==ownerEmail) return null;
  } else {
    try {
      const admin=teamAdminClient();
      const {data,error}=await admin.auth.admin.getUserById(account.owner_user_id);
      if(error||!data.user?.email_confirmed_at||data.user.email?.toLowerCase()!==ownerEmail)return null;
      if(role!=="admin") {
        if(role!=="agent"&&role!=="viewer")return null;
        const membership=await latestMembership(admin,account.id,user.id);
        if(!membership||!accessForAccount(user.app_metadata,account.id,membership).websiteOrders)return null;
      }
    } catch {return null;}
  }
  return { supabase, accountId: account.id as string, canOpenAdmin: role==="owner"||role==="admin" };
}

async function readWebsiteOrderPage(filter:OrderFilter,page:number) {
  const token = process.env.TBCRM_WOO_FOLLOWUP_TOKEN ?? "";
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error("Connection unavailable");
  const url = new URL("https://trustbaazaar.in/wp-json/tbcrm-followup/v1/orders");
  url.searchParams.set("status",filter);
  url.searchParams.set("page",String(page));
  const response = await fetch(url, { headers: { "X-TBCRM-Order-Key":token, "Accept":"application/json" },
    cache:"no-store", redirect:"error", signal:AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error("Connection unavailable");
  return decodeOrderPage(await response.json());
}

async function orderPortalAccess(previewRequested:boolean) {
  if(await orderViewerAccess())return "member" as const;
  if(!previewRequested)return null;
  try { await requireOrderViewerManager();return "preview" as const; }
  catch{return null;}
}

export async function loadOrderOnlyPage(filter:OrderFilter,page:number,previewRequested=false) {
  // Revalidate access before using the private WordPress connection.
  const access=await orderPortalAccess(previewRequested);
  if(!access)return null;
  return {...toOrderOnlyPage(await readWebsiteOrderPage(filter,page)),adminPreview:access==="preview"};
}

export async function loadOrderOnlyDetail(id:number,previewRequested=false) {
  const access=await orderPortalAccess(previewRequested);
  if(!access)return null;
  if(!Number.isSafeInteger(id)||id<1)throw new Error("Invalid order");
  const token=process.env.TBCRM_WOO_FOLLOWUP_TOKEN??"";
  if(!/^[a-f0-9]{64}$/.test(token))throw new Error("Connection unavailable");
  const url=new URL("https://trustbaazaar.in/wp-json/tbcrm-followup/v1/orders/"+String(id));
  const response=await fetch(url,{headers:{"X-TBCRM-Order-Key":token,"Accept":"application/json"},
    cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error("Order details unavailable");
  const detail=decodeOrderDetail(await response.json(),id);
  // Website recipient routing is authoritative. On any missing/ambiguous
  // classification, show fulfillment details but disable contact actions.
  try{
    const route=await journeyRequest("/recipient/"+id);
    if((route.route==="customer"||route.route==="reseller")&&typeof route.phone==="string"&&/^\+[1-9]\d{7,14}$/.test(route.phone)){
      return {detail:{...detail,phone:route.phone,name:typeof route.name==="string"?route.name.slice(0,190):detail.name,
        whatsappConsent:route.consent===true,contactRoute:route.route as "customer"|"reseller",customerName:typeof route.customerName==="string"?route.customerName.slice(0,190):""},adminPreview:access==="preview"};
    }
  }catch{}
  return {detail:{...detail,phone:"",whatsappConsent:false,contactRoute:"blocked" as const},adminPreview:access==="preview"};
}

export async function loadWebsiteOrders(access: NonNullable<Awaited<ReturnType<typeof websiteOrderAccess>>>, filter: OrderFilter, page:number) {
  const result=await readWebsiteOrderPage(filter,page);
  // Exact canonical phone match, account-scoped. Never guess a recipient.
  const phones = [...new Set(result.orders.flatMap(o => o.phone ? [o.phone.slice(1)] : []))];
  const byPhone = new Map<string,string>();
  const byContact = new Map<string,string>();
  if (phones.length) {
    const {data: contacts, error: contactError} = await access.supabase.from("contacts").select("id,phone_normalized")
      .eq("account_id",access.accountId).in("phone_normalized",phones);
    if (contactError) throw new Error("Contact lookup unavailable");
    for (const c of contacts ?? []) if (c.phone_normalized && c.id) byPhone.set(c.phone_normalized,c.id);
    if (byPhone.size) {
      const {data: threads, error: threadError} = await access.supabase.from("conversations").select("id,contact_id")
        .eq("account_id",access.accountId).in("contact_id",[...byPhone.values()])
        .order("last_message_at",{ascending:false,nullsFirst:false}).limit(100);
      if (threadError) throw new Error("Inbox lookup unavailable");
      for (const c of threads ?? []) if (c.contact_id && !byContact.has(c.contact_id)) byContact.set(c.contact_id,c.id);
    }
  }
  return { ...result, orders: result.orders.map(o => {
    const contactId = byPhone.get(o.phone.slice(1));
    return {...o, conversationId:contactId ? byContact.get(contactId) ?? null : null,
      contactExists:!!contactId};
  })};
}



