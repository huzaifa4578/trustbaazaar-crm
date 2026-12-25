import type { AccountRole } from "./roles";
export const departments = ["general", "support", "orders", "product"] as const;
export type Department = (typeof departments)[number];
export type TeamAccess = { department: Department; websiteOrders: boolean };
export const departmentLabels: Record<Department,string> = {
  general: "General", support: "Customer support", orders: "Order follow-up", product: "Product inquiries",
};
export const defaultTeamAccess: TeamAccess = { department: "general", websiteOrders: false };
export function parseTeamAccess(value: unknown): TeamAccess | null {
  if (!value || typeof value !== "object") return null;
  const d = value as Record<string, unknown>;
  if (!departments.includes(d.department as Department) || typeof d.websiteOrders !== "boolean") return null;
  return { department: d.department as Department, websiteOrders: d.websiteOrders };
}
// Only trusted app_metadata is used, scoped to the membership and account.
export function accessForAccount(metadata: unknown, accountId: string, membershipId?: string): TeamAccess {
  if (!metadata || typeof metadata !== "object") return defaultTeamAccess;
  const a = (metadata as Record<string, unknown>).tbcrm_team_access;
  if (!a || typeof a !== "object") return defaultTeamAccess;
  const x = a as Record<string, unknown>;
  if (x.accountId !== accountId || (membershipId !== undefined && x.membershipId !== membershipId)) return defaultTeamAccess;
  return parseTeamAccess(x) ?? defaultTeamAccess;
}
export function canUseWebsiteOrders(role: AccountRole | null, metadata: unknown, accountId: string | null | undefined): boolean {
  return !!accountId && (role === "owner" || role === "admin" ||
    ((role === "agent" || role === "viewer") && accessForAccount(metadata, accountId).websiteOrders));
}
