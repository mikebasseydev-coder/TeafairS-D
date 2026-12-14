// The role shells (Spec B §10), as data: which shell a role gets, and its
// tabs. A bottom bar holds at most five tabs. Routes (src/app) are named after
// the tabs; Spec C and D fill each tab with its domain screen.
import type { TenantRole } from "@/shared/tokens";

export type ShellKind = "field-manager" | "field-agent" | "logistics" | "stockist" | "finance" | "shop" | "pos" | "reseller" | "read-only";

export const SHELL_TABS = [
  "home",
  "team",
  "territories",
  "approvals",
  "chat",
  "monvelo",
  "today",
  "shops",
  "orders",
  "dispatch",
  "deliveries",
  "pickups",
  "codes",
  "lookup",
  "summary",
  "restock",
  // B8b: the STOCKIST's depot stock and Account (payout and verification)
  "stock",
  "profile",
  // B8c: Finance clears bank transfers before a Central/Regional warehouse ships
  "transfers",
  // B8d: the stockist depots' consignment stock and the daily close of business
  "stockists",
  "cob",
  // B9: the premise retailer books orders; the DSA and DSM register and pair retailers
  "book",
  "retailers",
] as const;
export type ShellTab = (typeof SHELL_TABS)[number];

/** The Monvelo agent shell: agent members, no tenant (Spec B §9.3, §10). */
export const AGENT_TABS = ["overview", "offers", "pledges", "fundings", "repayments"] as const;
export type AgentTab = (typeof AGENT_TABS)[number];

export const MAX_TABS = 5;

/** Exhaustive: a new role breaks the type check until it has a shell. */
const SHELL_BY_ROLE: Record<TenantRole, ShellKind> = {
  ZSM: "field-manager",
  ASM: "field-manager",
  TM: "field-manager",
  // B8a (user 2026-12-11): the DSM is the Direct Sales Manager (the direct and
  // affinity channel, within territories and zones), so a manager's home
  DSM: "field-manager",
  // B9: the Direct Sales Agent's premise retailer workspace, on the manager shell's frame
  DSA: "field-manager",
  ZSA: "field-agent",
  ASA: "field-agent",
  LOGISTICS_MANAGER: "logistics",
  // B8b (2026-12-12): the depot's workspace
  STOCKIST: "stockist",
  // B8c (2026-12-13): clears bank transfers; tenant-wide, password sign-in
  FINANCE_OFFICER: "finance",
  // B9 (2026-12-14): a premise-based retailer (no inventory), password and PIN
  PREMISE_RETAILER: "reseller",
  RETAIL_SHOP_OWNER: "shop",
  POS_AGENT: "pos",
  CLIENT_SERVICE_MANAGER: "read-only",
  TENANT_ADMIN: "read-only",
};

export function shellForRole(role: TenantRole): ShellKind {
  return SHELL_BY_ROLE[role];
}

/**
 * The tabs a role sees, in order; the first is where the shell opens.
 * The TM's Monvelo work (approvals, supply days, oversight) takes the
 * territories tab's place; ZSA and ASA add the Monvelo field dashboard; the
 * ASM has no Monvelo screen (§10); CSM and TENANT_ADMIN read the Monvelo
 * portfolio (B4b). B4d (2026-12-04): the shop owner opens on Restock; a POS
 * agent gets it too, last, only while they own a registered shop.
 */
export function tabsForRole(role: TenantRole, opts: { ownsShop?: boolean } = {}): ShellTab[] {
  switch (shellForRole(role)) {
    case "field-manager":
      if (role === "TM") return ["home", "team", "approvals", "monvelo", "chat"];
      // B9: the DSM and the DSA register and pair premise retailers; Orders is their retailers' orders
      if (role === "DSM") return ["home", "team", "retailers", "orders", "chat"];
      if (role === "DSA") return ["home", "retailers", "orders", "profile"];
      return ["home", "team", "territories", "approvals", "chat"];
    case "field-agent":
      return role === "ZSA" || role === "ASA" ? ["today", "shops", "orders", "monvelo"] : ["today", "shops", "orders"];
    case "logistics":
      // B8c: the Central/Regional warehouses' trade orders (Today, Orders,
      // Stock), the web orders' dispatch and delivery on one Deliveries tab,
      // and the Account (PIN, sign-out). B8d: Stock also holds the stockist
      // depots and the close of business (a section strip), within five tabs
      return ["today", "orders", "stock", "deliveries", "profile"];
    case "stockist":
      // B8b: Today, Orders, Stock, Account (the profile tab: payout and verification)
      return ["today", "orders", "stock", "profile"];
    case "finance":
      // B8d: Finance reads the depots' close-of-business reconciliation
      return ["transfers", "cob", "profile"];
    case "shop":
      // B9: Pickups is the counter for paired premise retailers, and the shop's stock credit
      return ["restock", "shops", "pickups", "monvelo"];
    case "reseller":
      // B9: Today (and earnings), Book Order, Orders, Account (payout, PIN)
      return ["today", "book", "orders", "profile"];
    case "pos":
      return opts.ownsShop ? ["codes", "lookup", "restock"] : ["codes", "lookup"];
    case "read-only":
      // B4b (2026-12-03): the Monvelo portfolio beside the summary
      // B8c: a TENANT_ADMIN clears bank transfers too (the CSM does not);
      // B8d: and reads the stockist depots and their close of business
      return role === "TENANT_ADMIN" ? ["summary", "monvelo", "transfers", "stockists"] : ["summary", "monvelo"];
  }
}

/** Where a shell opens: the last tab used in this tenant, if the role still has it. */
export function landingTab(tabs: readonly ShellTab[], last: ShellTab | undefined): ShellTab {
  return last && tabs.includes(last) ? last : tabs[0];
}
