import type { Metadata } from "next";
import Link from "next/link";
import { OrderViewerAccountActions } from "./account-actions";
import { loadOrderOnlyPage } from "@/lib/website-orders/server";
import { orderStatuses, parseOrderFilter, parseOrderPage } from "@/lib/website-orders/model";
export const dynamic="force-dynamic";
export const revalidate=0;
export const metadata:Metadata={title:"Website Orders | Trustbaazaar",robots:{index:false,follow:false,nocache:true}};
const labels:Record<string,string>={all:"All",pending:"Payment pending","on-hold":"On hold",processing:"Processing",completed:"Completed",failed:"Failed",cancelled:"Cancelled",refunded:"Refunded"};
const action="inline-flex items-center rounded-lg border border-border bg-card px-3 py-2 text-sm font-medium hover:bg-muted";
function url(status:string,page:number){return "/order-viewer?status="+encodeURIComponent(status)+"&page="+page;}
function money(value:string,currency:string){try{return new Intl.NumberFormat("en-IN",{style:"currency",currency}).format(Number(value));}catch{return value+" "+currency;}}
function date(value:string){const d=new Date(value);return Number.isNaN(d.valueOf())?"Date unavailable":new Intl.DateTimeFormat("en-IN",{dateStyle:"medium",timeStyle:"short",timeZone:"Asia/Kolkata"}).format(d);}
export default async function OrderViewerPage({searchParams}:{searchParams:Promise<Record<string,string|string[]|undefined>>}) {
  const params=await searchParams;
  const status=parseOrderFilter(params.status),page=parseOrderPage(params.page);
  let result:Awaited<ReturnType<typeof loadOrderOnlyPage>>=null;
  let failed=false;
  try{result=await loadOrderOnlyPage(status,page);}catch{failed=true;}
  return <div className="min-h-screen bg-background text-foreground">
    <header className="border-b border-border bg-card"><div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 md:px-8">
      <div><p className="text-sm font-semibold text-primary">Trustbaazaar</p><h1 className="text-xl font-bold">Website Orders</h1><p className="text-xs text-muted-foreground">Read-only staff portal</p></div>
      <OrderViewerAccountActions/>
    </div></header>
    <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-8">
      {!result?<section className="rounded-xl border border-border bg-card p-6">
        <h2 className="text-lg font-semibold">{failed?"Orders temporarily unavailable":"Order access unavailable"}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{failed?"Please try again shortly.":"Your account does not have active order-only access. Contact your administrator."}</p>
        {failed&&<a className={action+" mt-4"} href={url(status,page)}>Try again</a>}
      </section>:<>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><p className="text-2xl font-bold">{result.total} orders</p><p className="text-sm text-muted-foreground">{labels[status]} · Page {result.page} of {Math.max(1,result.totalPages)} · IST</p></div>
          <a className={action} href={url(status,page)}>Refresh orders</a>
        </div>
        <nav aria-label="Order status filter" className="flex flex-wrap gap-2">
          {orderStatuses.map(s=><Link prefetch={false} key={s} href={url(s,1)} className={action+(s===status?" ring-2 ring-primary text-primary":"")} aria-current={s===status?"page":undefined}>{labels[s]}</Link>)}
        </nav>
        {result.orders.length===0&&<p className="rounded-xl border border-border bg-card p-8 text-center text-muted-foreground">No orders found.</p>}
        <div className="grid gap-3 md:grid-cols-2">
          {result.orders.map((o,i)=><article key={o.number+"-"+i} className="rounded-xl border border-border bg-card p-5 shadow-sm">
            <div className="flex flex-wrap justify-between gap-3">
              <div><p className="text-sm text-muted-foreground">Order #{o.number}</p><h2 className="font-semibold">{o.name||"Customer"}</h2></div>
              <div className="text-right"><p className="font-semibold">{money(o.total,o.currency)}</p><p className="text-xs text-muted-foreground">{date(o.createdAt)}</p></div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              <span className="rounded-full bg-primary/10 px-3 py-1 text-primary">{labels[o.status]||o.status}</span>
              <span className="rounded-full bg-muted px-3 py-1">{o.paid?"Paid":o.cod?"Cash on delivery":"Not marked paid"}</span>
            </div>
            {o.tracking&&<p className="mt-4 break-all text-sm text-muted-foreground">{o.courier||"Tracking"}: {o.tracking}</p>}
          </article>)}
        </div>
        <nav aria-label="Order pages" className="flex justify-between gap-3">
          {page>1?<Link prefetch={false} className={action} href={url(status,page-1)}>Previous</Link>:<span/>}
          {page<result.totalPages?<Link prefetch={false} className={action} href={url(status,page+1)}>Next</Link>:<span/>}
        </nav>
      </>}
    </main>
  </div>;
}
