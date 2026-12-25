import type { Metadata } from "next";
import Link from "next/link";
import {DeviceNotifications,RecentCrmActivity} from "@/components/notifications/device-notifications";
import { AssignedChats } from "./assigned-chats";
import { OrderChat } from "./order-chat";
import { OrderViewerAccountActions } from "./account-actions";
import { loadOrderOnlyPage,loadOrderOnlyDetail } from "@/lib/website-orders/server";
import { orderStatuses, parseOrderFilter, parseOrderPage, parseOrderId,orderContactLinks, type OrderDetail } from "@/lib/website-orders/model";
export const dynamic="force-dynamic";
export const revalidate=0;
export const metadata:Metadata={title:"Website Orders | Trustbaazaar",robots:{index:false,follow:false,nocache:true}};
const labels:Record<string,string>={all:"All",pending:"Payment pending","on-hold":"On hold",processing:"Processing",completed:"Completed",failed:"Failed",cancelled:"Cancelled",refunded:"Refunded"};
const action="inline-flex items-center justify-center rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-muted";
const primary="inline-flex items-center justify-center rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:opacity-90";
function url(status:string,page:number,preview=false,id?:number){return "/order-viewer?status="+encodeURIComponent(status)+"&page="+page+(preview?"&preview=1":"")+(id?"&order="+id:"");}
function money(value:string,currency:string){try{return new Intl.NumberFormat("en-IN",{style:"currency",currency}).format(Number(value));}catch{return value+" "+currency;}}
function date(value:string){const d=new Date(value);return Number.isNaN(d.valueOf())?"Date unavailable":new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(d);}
function PreviewNotice(){return <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 text-sm"><strong>Admin preview</strong> · Same order view as an order-only member. Your owner session remains unchanged.</div>;}
function OrderDetails({order,back,preview}:{order:OrderDetail;back:string;preview:boolean}){
  const links=orderContactLinks(order.phone,order.whatsappConsent);
  const summary=["Order #"+order.number,"Status: "+(labels[order.status]||order.status),...order.items.slice(0,15).map(i=>i.name+" × "+i.quantity+(i.options.length?" ("+i.options.join(", ")+")":"")),"Total: "+money(order.total,order.currency),order.paid?"Payment: Paid":order.cod?"Payment: Cash on delivery":"Payment: Pending",order.tracking?(order.courier||"Tracking")+": "+order.tracking:""].filter(Boolean).join("\n");
  const a=order.address;
  const address=[a.address_1,a.address_2,[a.city,a.state,a.postcode].filter(Boolean).join(", "),a.country].filter(Boolean);
  return <div className="space-y-5">
    {preview&&<PreviewNotice/>}
    <Link prefetch={false} href={back} className={action}>← Back to orders</Link>
    <section className="rounded-xl border border-border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><p className="text-sm text-muted-foreground">Order details</p><h2 className="text-2xl font-bold">#{order.number}</h2><p className="text-xs text-muted-foreground">{date(order.createdAt)} · IST</p></div>
        <div className="text-right"><p className="text-2xl font-bold">{money(order.total,order.currency)}</p><p className="mt-1 rounded-full bg-primary/10 px-3 py-1 text-xs text-primary">{labels[order.status]||order.status}</p></div>
      </div>
    </section>
    <div className="grid gap-4 md:grid-cols-2">
      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h3 className="font-semibold">{order.contactRoute==="reseller"?"Reseller contact · customer protected":"Customer & contact"}</h3>
        {order.contactRoute==="reseller"&&<p className="text-xs text-muted-foreground">Delivery customer: {order.customerName||"Reseller customer"} · messages go to the reseller only.</p>}
        {order.contactRoute==="blocked"&&<p className="text-xs text-muted-foreground">Recipient not verified. Contact actions disabled.</p>}
        <p className="font-medium">{order.name||"Customer"}</p>
        <p className="text-sm text-muted-foreground">{order.phone||"No valid contact number recorded"}</p>
        <div className="flex flex-wrap gap-2">
          {links.call&&<a className={primary} href={links.call}>Call customer</a>}
          <a className={action} href="#customer-chat">Chat with customer</a>
        </div>
        <p className="text-xs text-muted-foreground">{order.whatsappConsent?"WhatsApp consent recorded. Use the shared customer chat below.":"WhatsApp consent is not recorded. You can still respond to customer-initiated messages in the shared chat."}</p>
      </section>
      <section className="rounded-xl border border-border bg-card p-5 space-y-3">
        <h3 className="font-semibold">Payment & shipping</h3>
        <p className="text-sm"><span className="text-muted-foreground">Payment method: </span>{order.paymentMethod||(order.cod?"Cash on delivery":"Not specified")}</p>
        <p className="text-sm"><span className="text-muted-foreground">Payment status: </span>{order.paid?"Paid":order.cod?"COD · verify any advance":"Not marked paid"}</p>
        <p className="text-sm"><span className="text-muted-foreground">Shipping charge: </span>{money(order.shippingTotal,order.currency)}</p>
        {order.tracking&&<p className="break-all text-sm"><span className="text-muted-foreground">{order.courier||"Tracking"}: </span>{order.tracking}</p>}
      </section>
      <section className="rounded-xl border border-border bg-card p-5 space-y-2 md:col-span-2">
        <h3 className="font-semibold">Delivery address</h3>
        {address.length?<div className="text-sm"><p className="font-medium">{[a.first_name,a.last_name].filter(Boolean).join(" ")}</p>{address.map((line,i)=><p key={i} className="break-words">{line}</p>)}</div>:<p className="text-sm text-muted-foreground">Address not available.</p>}
      </section>
    </div>
    <section className="rounded-xl border border-border bg-card p-5 space-y-3">
      <h3 className="font-semibold">Ordered products ({order.itemCount})</h3>
      {order.items.length===0?<p className="text-sm text-muted-foreground">No line items recorded.</p>:<ul className="divide-y divide-border">
        {order.items.map((item,i)=><li className="flex items-start justify-between gap-4 py-3" key={i}>
          <div className="min-w-0"><p className="font-medium break-words">{item.name||"Product"}</p>{item.options.length>0&&<p className="text-xs text-muted-foreground break-words">{item.options.join(" · ")}</p>}<p className="text-sm text-muted-foreground">Qty: {item.quantity}</p></div>
          <p className="font-semibold whitespace-nowrap">{money(item.total,order.currency)}</p>
        </li>)}
      </ul>}
      {order.itemCount>order.items.length&&<p className="text-xs text-muted-foreground">Showing the first {order.items.length} line items.</p>}
    </section>
    <div id="customer-chat"><OrderChat key={order.id} orderId={order.id} customer={order.name} summary={summary} preview={preview}/></div>
    <p className="text-xs text-muted-foreground">Orders and payment settings cannot be edited. Chat messages are sent manually and saved in the admin inbox.</p>
  </div>;
}
export default async function OrderViewerPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const params=await searchParams;
  const assigned=params.assigned==="1"&&params.preview!=="1";
  const status=parseOrderFilter(params.status),page=parseOrderPage(params.page);
  const id=parseOrderId(params.order),previewRequested=params.preview==="1";
  let list:Awaited<ReturnType<typeof loadOrderOnlyPage>>=null;
  let details:Awaited<ReturnType<typeof loadOrderOnlyDetail>>=null;
  let failed=false;
  try {
    if(id)details=await loadOrderOnlyDetail(id,previewRequested);
    else list=await loadOrderOnlyPage(status,page,previewRequested);
  }catch{failed=true;}
  const preview=details?.adminPreview||list?.adminPreview||false;
  const back=url(status,page,preview);
  return <div className="min-h-screen bg-background text-foreground">
    <header className="border-b border-border bg-card"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 md:px-8">
      <div><p className="text-sm font-semibold text-primary">Trustbaazaar</p><h1 className="text-xl font-bold">Website Orders</h1><p className="text-xs text-muted-foreground">Order details & customer follow-up</p></div>
      {!preview&&<div className="flex gap-2"><Link prefetch={false} className={action} href="/order-viewer">Orders</Link><Link prefetch={false} className={action} href="/order-viewer?assigned=1">Assigned chats</Link></div>}
      {preview?<Link className={action} href="/settings?tab=members">Back to team settings</Link>:<OrderViewerAccountActions/>}
    </div></header>
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8">
      {!preview&&(list||details)&&<details className="rounded-xl border border-border bg-card p-3"><summary className="cursor-pointer font-semibold text-sm">🔔 Device notifications</summary><div className="mt-3 space-y-3"><DeviceNotifications compact/><RecentCrmActivity/></div></details>}
      {assigned?<AssignedChats/>:details?<OrderDetails order={details.detail} back={back} preview={preview}/>:
      !list?<section className="rounded-xl border border-border bg-card p-6">
        <h2 className="text-lg font-semibold">{failed?"Order details temporarily unavailable":"Order access unavailable"}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{failed?"Please try again or go back to the orders list.":"Your account does not have active order-only access. Contact your administrator."}</p>
        {failed&&<a className={action+" mt-4"} href={url(status,page,previewRequested)}>Back to orders</a>}
      </section>:<>
        {preview&&<PreviewNotice/>}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-2xl font-bold">{list.total} orders</p><p className="text-sm text-muted-foreground">{labels[status]} · Page {list.page} of {Math.max(1,list.totalPages)} · IST</p></div>
          <a className={action} href={back}>Refresh orders</a>
        </div>
        <nav aria-label="Order status filter" className="flex flex-wrap gap-2">
          {orderStatuses.map(s=><Link prefetch={false} key={s} href={url(s,1,preview)} className={action+(s===status?" ring-2 ring-primary text-primary":"")} aria-current={s===status?"page":undefined}>{labels[s]}</Link>)}
        </nav>
        {list.orders.length===0&&<p className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground">No orders found.</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {list.orders.map(o=><article key={o.id} className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex flex-wrap justify-between gap-3">
              <div><p className="text-sm text-muted-foreground">Order #{o.number}</p><h2 className="font-semibold">{o.name||"Customer"}</h2></div>
              <div className="text-right"><p className="font-semibold">{money(o.total,o.currency)}</p><p className="text-xs text-muted-foreground">{date(o.createdAt)}</p></div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-primary/10 px-3 py-1 text-primary">{labels[o.status]||o.status}</span>
              <span className="rounded-full bg-muted px-3 py-1">{o.paid?"Paid":o.cod?"Cash on delivery":"Not marked paid"}</span>
            </div>
            {o.tracking&&<p className="mt-4 break-all text-sm text-muted-foreground">{o.courier||"Tracking"}: {o.tracking}</p>}
            <Link prefetch={false} href={url(status,page,preview,o.id)} className={primary+" mt-4 w-full"}>View order details & contact</Link>
          </article>)}
        </div>
        <nav aria-label="Order pages" className="flex justify-between gap-3">
          {page>1?<Link prefetch={false} className={action} href={url(status,page-1,preview)}>Previous</Link>:<span/>}
          {page<list.totalPages?<Link prefetch={false} className={action} href={url(status,page+1,preview)}>Next</Link>:<span/>}
        </nav>
      </>}
    </main>
  </div>;
}
