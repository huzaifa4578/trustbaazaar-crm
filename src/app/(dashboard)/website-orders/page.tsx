import Link from "next/link";
import {JourneyDashboard} from "@/components/website-journey/journey-dashboard";
import { websiteOrderAccess, loadWebsiteOrders } from "@/lib/website-orders/server";
import { nextFollowUp, orderStatuses, parseOrderFilter, parseOrderPage, safeOrderAdminLink } from "@/lib/website-orders/model";

export const dynamic = "force-dynamic";
export const revalidate = 0;
const labels: Record<string,string> = { all:"All orders", pending:"Payment pending", "on-hold":"On hold", processing:"Processing",
  completed:"Completed", failed:"Failed", cancelled:"Cancelled", refunded:"Refunded" };
const button = "inline-flex items-center rounded-md border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-muted";
function orderLink(status:string,page:number) {
  return "/website-orders?status=" + encodeURIComponent(status) + "&page=" + page;
}
function money(total:string,currency:string) {
  try { return new Intl.NumberFormat("en-IN",{style:"currency",currency}).format(Number(total)); }
  catch { return total+" "+currency; }
}
function timestamp(value:string) {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? "Date unavailable" :
    new Intl.DateTimeFormat("en-IN",{dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Kolkata"}).format(date);
}
export default async function WebsiteOrdersPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const access = await websiteOrderAccess();
  if (!access) return <section className="mx-auto max-w-3xl rounded-xl border border-border bg-card p-6">
    <h2 className="text-xl font-semibold">Website Orders</h2><p className="mt-2 text-sm text-muted-foreground">You do not have Website Orders access. Ask your account administrator to grant it.</p>
  </section>;
  const params = await searchParams;
  if(params.journey==="1"&&access.canOpenAdmin)return <JourneyDashboard/>;
  const status = parseOrderFilter(params.status);
  const page = parseOrderPage(params.page);
  let result: Awaited<ReturnType<typeof loadWebsiteOrders>>;
  try { result = await loadWebsiteOrders(access,status,page); }
  catch { return <section className="mx-auto max-w-3xl rounded-xl border border-border bg-card p-6">
    <h2 className="text-xl font-semibold">Website connection unavailable</h2>
    <p className="mt-2 text-sm text-muted-foreground">No order data is shown. Check WooCommerce CRM Order Follow-up, its private key and the CRM environment.</p>
    <Link className={button+" mt-4"} href="/website-orders">Try again</Link>
  </section>; }
  return <section className="mx-auto max-w-6xl space-y-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-2xl font-semibold">Website order follow-up</h2>
        <p className="mt-1 text-sm text-muted-foreground">Live read-only WooCommerce orders · No messages sent automatically</p></div>
      <div className="flex gap-2">{access.canOpenAdmin&&<Link href="/website-orders?journey=1" className={button}>Journey automation</Link>}<a href={orderLink(status,page)} className={button}>Refresh orders</a></div>
    </div>
    <nav aria-label="Order status filter" className="flex flex-wrap gap-2">
      {orderStatuses.map(s=><Link key={s} prefetch={false} href={orderLink(s,1)} aria-current={status===s?"page":undefined}
        className={button+(status===s?" ring-2 ring-primary text-primary":"")}>{labels[s]}</Link>)}
    </nav>
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>{result.total} order{result.total===1?"":"s"} · {labels[status]}</span>
      <span>Page {result.page} / {Math.max(1,result.totalPages)} · IST</span>
    </div>
    {result.orders.length===0 && <p className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground">No orders on this page.</p>}
    <div className="grid gap-3 lg:grid-cols-2">
      {result.orders.map(order=>{
        const adminUrl=safeOrderAdminLink(order.adminUrl);
        const payment=order.paid?"Paid":order.cod?"COD · verify advance if applicable":"Not marked paid";
        return <article key={order.id} className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <div className="flex flex-wrap justify-between gap-2">
            <div><p className="text-sm text-muted-foreground">Order #{order.number}</p><h3 className="font-semibold">{order.name||"Customer"}</h3></div>
            <div className="text-right"><p className="font-semibold">{money(order.total,order.currency)}</p><p className="text-xs text-muted-foreground">{timestamp(order.createdAt)}</p></div>
          </div>
          <div className="my-3 flex flex-wrap gap-2 text-xs">
            <span className="rounded-full bg-primary/10 px-2 py-1 text-primary">{labels[order.status]||order.status}</span>
            <span className="rounded-full bg-muted px-2 py-1">{payment}</span>
            <span className="rounded-full bg-muted px-2 py-1">{order.whatsappConsent?"WhatsApp consent recorded":"WhatsApp consent not recorded"}</span>
          </div>
          <p className="text-sm">Next step: <strong>{nextFollowUp(order)}</strong></p>
          {order.tracking && <p className="mt-1 break-all text-xs text-muted-foreground">{order.courier} · {order.tracking}</p>}
          {order.phone && <p className="mt-1 text-xs text-muted-foreground">{order.phone}</p>}
          <div className="mt-4 flex flex-wrap gap-2">
            {order.conversationId ? <Link className={button} href={"/inbox?c="+encodeURIComponent(order.conversationId)}>Open CRM chat</Link> :
              <Link className={button} href="/contacts">{order.contactExists?"Find contact in CRM":"Open CRM contacts"}</Link>}
            {access.canOpenAdmin && <Link prefetch={false} className={button} href={"/order-viewer?preview=1&order="+order.id}>Order details & customer chat</Link>}
            {access.canOpenAdmin && adminUrl && <a className={button} href={adminUrl} target="_blank" rel="noopener noreferrer">Open WooCommerce order</a>}
          </div>
        </article>;
      })}
    </div>
    <nav aria-label="Order pages" className="flex justify-between gap-3">
      {page>1?<Link prefetch={false} className={button} href={orderLink(status,page-1)}>Previous page</Link>:<span/>}
      {page<result.totalPages?<Link prefetch={false} className={button} href={orderLink(status,page+1)}>Next page</Link>:<span/>}
    </nav>
  </section>;
}


