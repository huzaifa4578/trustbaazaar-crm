// The Auth Admin API alone writes app_metadata. A department label or
// user_metadata value never grants an order-only session.
export const ORDER_ONLY_KEY = "tbcrm_order_only";
export type OrderOnlyGrant = { accountId: string; active: boolean; chatEnabled: boolean };
export function hasOrderOnlyTag(metadata: unknown): boolean {
  return !!metadata && typeof metadata === "object" &&
    (metadata as Record<string,unknown>)[ORDER_ONLY_KEY] != null;
}
export function orderOnlyGrant(metadata: unknown): OrderOnlyGrant | null {
  if (!hasOrderOnlyTag(metadata)) return null;
  const value = (metadata as Record<string,unknown>)[ORDER_ONLY_KEY];
  if (!value || typeof value !== "object") return null;
  const grant = value as Record<string,unknown>;
  if (typeof grant.accountId !== "string" || !grant.accountId || typeof grant.active !== "boolean") return null;
  return {accountId:grant.accountId,active:grant.active,chatEnabled:grant.chatEnabled===true};
}
export function orderOnlyRoute(path: string, method: string): "allow" | "redirect" | "deny" {
  if (path === "/order-viewer" && (method === "GET" || method === "HEAD")) return "allow";
  if ((path === "/api/order-chat" || path === "/api/assigned-support" || path === "/api/device-notifications") && (method === "GET" || method === "POST")) return "allow";
  if (path.startsWith("/api/") || !["GET","HEAD"].includes(method)) return "deny";
  return "redirect";
}
