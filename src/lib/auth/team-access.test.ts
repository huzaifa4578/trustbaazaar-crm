import { describe, expect, it } from "vitest";
import { accessForAccount, canUseWebsiteOrders, defaultTeamAccess, parseTeamAccess } from "./team-access";
const meta = { tbcrm_team_access: { accountId:"account-a", membershipId:"invite-a", department:"orders", websiteOrders:true } };
describe("team access",()=>{
  it("defaults to no order access and validates input",()=>{
    expect(accessForAccount({}, "account-a")).toEqual(defaultTeamAccess);
    expect(parseTeamAccess({department:"orders",websiteOrders:"true"})).toBeNull();
    expect(parseTeamAccess({department:"unknown",websiteOrders:true})).toBeNull();
  });
  it("does not reuse permission across accounts or memberships",()=>{
    expect(accessForAccount(meta,"account-a","invite-a").websiteOrders).toBe(true);
    expect(accessForAccount(meta,"account-b","invite-a").websiteOrders).toBe(false);
    expect(accessForAccount(meta,"account-a","invite-b").websiteOrders).toBe(false);
  });
  it("allows admins and checks explicit staff grants",()=>{
    expect(canUseWebsiteOrders("admin",{},"account-a")).toBe(true);
    expect(canUseWebsiteOrders("owner",{},"account-a")).toBe(true);
    expect(canUseWebsiteOrders("agent",{},"account-a")).toBe(false);
    expect(canUseWebsiteOrders("viewer",meta,"account-a")).toBe(true);
    expect(canUseWebsiteOrders("viewer",meta,"account-b")).toBe(false);
    expect(canUseWebsiteOrders(null,meta,"account-a")).toBe(false);
  });
});
