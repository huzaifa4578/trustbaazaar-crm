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
    orders:result.orders.map(({number,status,createdAt,name,total,currency,paid,cod,courier,tracking})=>
      ({number,status,createdAt,name,total,currency,paid,cod,courier,tracking})),
  };
}
