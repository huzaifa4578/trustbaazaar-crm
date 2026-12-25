export const orderStatuses = ["all", "pending", "on-hold", "processing", "completed", "failed", "cancelled", "refunded"] as const;
export type OrderFilter = (typeof orderStatuses)[number];

export function parseOrderFilter(value: unknown): OrderFilter {
  return orderStatuses.includes(value as OrderFilter) ? value as OrderFilter : "all";
}
export function parseOrderPage(value: unknown): number {
  const page = typeof value === "string" && /^\d+$/.test(value) ? Number(value) : 1;
  return Number.isSafeInteger(page) ? Math.max(1, Math.min(page, 200)) : 1;
}
export interface WebsiteOrder {
  id: number;
  number: string;
  status: string;
  createdAt: string;
  name: string;
  phone: string;
  total: string;
  currency: string;
  paid: boolean;
  cod: boolean;
  whatsappConsent: boolean;
  courier: string;
  tracking: string;
  adminUrl: string;
}
export interface OrderPage {
  orders: WebsiteOrder[];
  page: number;
  total: number;
  totalPages: number;
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
export function safeOrderAdminLink(value: string): string | null {
  try {
    const url = new URL(value);
    return url.origin === "https://trustbaazaar.in" &&
      !url.username && !url.password &&
      (url.pathname === "/wp-admin/admin.php" || url.pathname === "/wp-admin/post.php")
      ? url.toString() : null;
  } catch { return null; }
}
export function decodeOrderPage(value: unknown): OrderPage {
  if (!isRecord(value) || !Array.isArray(value.orders) || value.orders.length > 25 ||
    !Number.isSafeInteger(value.page) || !Number.isSafeInteger(value.total) || !Number.isSafeInteger(value.totalPages) ||
    (value.page as number) < 1 || (value.page as number) > 200 || (value.total as number) < 0 ||
    (value.totalPages as number) < 0 || (value.totalPages as number) > 200) throw new Error("Invalid order response");
  const orders = value.orders.map((row: unknown): WebsiteOrder => {
    if (!isRecord(row) || !Number.isSafeInteger(row.id) || (row.id as number) < 1 ||
      !["number","status","createdAt","name","phone","total","currency","courier","tracking","adminUrl"]
        .every(k => typeof row[k] === "string" && (row[k] as string).length <= 2048) ||
      !["paid","cod","whatsappConsent"].every(k => typeof row[k] === "boolean") ||
      (row.phone !== "" && !/^\+[1-9]\d{7,14}$/.test(row.phone as string)) ||
      !/^[A-Z]{3}$/.test(row.currency as string) || !/^\d+(?:\.\d+)?$/.test(row.total as string)) {
      throw new Error("Invalid order response");
    }
    return row as unknown as WebsiteOrder;
  });
  return { orders, page:value.page as number, total:value.total as number, totalPages:value.totalPages as number };
}
export function nextFollowUp(order: Pick<WebsiteOrder,"status"|"paid"|"cod"|"tracking">): string {
  if (["cancelled","refunded"].includes(order.status)) return "Closed – no routine follow-up";
  if (order.status === "failed") return "Check payment failure";
  if (order.status === "completed") return "Check actual delivery before review";
  if (!order.paid && !order.cod && ["pending","on-hold"].includes(order.status)) return "Verify pending payment";
  if (order.status === "processing") return order.tracking ? "Check courier tracking" : "Verify order and dispatch";
  return "Review current order status";
}


// Only these fields may cross the standalone order-only portal boundary.
export function toOrderOnlyPage(result: OrderPage) {
  return {
    page:result.page,total:result.total,totalPages:result.totalPages,
    orders:result.orders.map(({id,number,status,createdAt,name,total,currency,paid,cod,courier,tracking})=>
      ({id,number,status,createdAt,name,total,currency,paid,cod,courier,tracking})),
  };
}


const addressKeys = ["first_name","last_name","address_1","address_2","city","state","postcode","country"] as const;
export type OrderAddress = Record<(typeof addressKeys)[number],string>;
export type OrderDetail = Pick<WebsiteOrder,"id"|"number"|"status"|"createdAt"|"name"|"phone"|"total"|"currency"|"paid"|"cod"|"whatsappConsent"|"courier"|"tracking"> & {
  contactRoute?:"customer"|"reseller"|"blocked"; customerName?:string;
  paymentMethod:string; shippingTotal:string; address:OrderAddress;
  items:{name:string;quantity:number;total:string;options:string[]}[]; itemCount:number;
};
export function parseOrderId(value:unknown):number|null {
  if(typeof value!=="string"||!/^\d{1,16}$/.test(value))return null;
  const id=Number(value);
  return Number.isSafeInteger(id)&&id>0?id:null;
}
const isMoney=(x:unknown):x is string=>typeof x==="string"&&x.length<=64&&/^-?\d+(?:\.\d+)?$/.test(x);
const isText=(x:unknown):x is string=>typeof x==="string"&&x.length<=2048;
export function decodeOrderDetail(value:unknown, requestedId:number):OrderDetail {
  if(!isRecord(value)||value.id!==requestedId||
    !["number","status","createdAt","name","phone","currency","paymentMethod","courier","tracking"].every(k=>isText(value[k]))||
    !["paid","cod","whatsappConsent"].every(k=>typeof value[k]==="boolean")||
    !isMoney(value.total)||!isMoney(value.shippingTotal)||
    !/^[A-Z]{3}$/.test(value.currency as string)||
    (value.phone!==""&&!/^\+[1-9]\d{7,14}$/.test(value.phone as string))||
    !isRecord(value.address)||!addressKeys.every(k=>isText((value.address as Record<string,unknown>)[k]))||
    !Array.isArray(value.items)||value.items.length>200||
    !Number.isSafeInteger(value.itemCount)||(value.itemCount as number)<value.items.length) {
      throw new Error("Invalid order details");
  }
  const items=value.items.map(item=>{
    if(!isRecord(item)||!isText(item.name)||!Number.isSafeInteger(item.quantity)||(item.quantity as number)<0||
      !isMoney(item.total)||!Array.isArray(item.options)||item.options.length>8||!item.options.every(isText))throw new Error("Invalid order item");
    return {name:item.name,quantity:item.quantity as number,total:item.total,options:item.options as string[]};
  });
  const address=Object.fromEntries(addressKeys.map(k=>[k,(value.address as Record<string,unknown>)[k]])) as OrderAddress;
  // Never retain raw WooCommerce objects, admin links, payment credentials,
  // internal notes, contact IDs, or arbitrary metadata.
  return {id:requestedId,number:value.number as string,status:value.status as string,createdAt:value.createdAt as string,
    name:value.name as string,phone:value.phone as string,total:value.total as string,currency:value.currency as string,
    paid:value.paid as boolean,cod:value.cod as boolean,whatsappConsent:value.whatsappConsent as boolean,
    courier:value.courier as string,tracking:value.tracking as string,paymentMethod:value.paymentMethod as string,
    shippingTotal:value.shippingTotal as string,address,items,itemCount:value.itemCount as number};
}
export function orderContactLinks(phone:string, whatsappConsent:boolean) {
  if(!/^\+[1-9]\d{7,14}$/.test(phone))return {call:null,whatsapp:null};
  return {call:"tel:"+phone,whatsapp:whatsappConsent?"https://wa.me/"+phone.slice(1):null};
}
