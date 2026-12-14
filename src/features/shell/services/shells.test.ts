import { TENANT_ROLES } from "@/shared/tokens";
import { AGENT_TABS, MAX_TABS, SHELL_TABS, landingTab, shellForRole, tabsForRole } from "./shells";
import { TAB_COPY } from "./tab-copy";

describe("the role shells (Spec B §10)", () => {
  it.each([
    ["ZSM", "field-manager"],
    ["ASM", "field-manager"],
    ["TM", "field-manager"],
    ["DSM", "field-manager"],
    ["DSA", "field-manager"],
    ["ZSA", "field-agent"],
    ["ASA", "field-agent"],
    ["LOGISTICS_MANAGER", "logistics"],
    ["STOCKIST", "stockist"],
    ["FINANCE_OFFICER", "finance"],
    ["PREMISE_RETAILER", "reseller"],
    ["RETAIL_SHOP_OWNER", "shop"],
    ["POS_AGENT", "pos"],
    ["CLIENT_SERVICE_MANAGER", "read-only"],
    ["TENANT_ADMIN", "read-only"],
  ] as const)("%s lands on the %s shell", (role, kind) => {
    expect(shellForRole(role)).toBe(kind);
  });

  it("every role has 1 to 5 tabs, each a known tab with its words", () => {
    for (const role of TENANT_ROLES) {
      const tabs = tabsForRole(role);
      expect(tabs.length).toBeGreaterThanOrEqual(1);
      expect(tabs.length).toBeLessThanOrEqual(MAX_TABS);
      expect(new Set(tabs).size).toBe(tabs.length);
      for (const t of tabs) {
        expect(SHELL_TABS).toContain(t);
        expect(TAB_COPY[t].label.length).toBeGreaterThan(0);
      }
    }
    expect(AGENT_TABS.length).toBeLessThanOrEqual(MAX_TABS);
  });

  it("Monvelo: the TM, ZSA, ASA, shop owner, CSM and TENANT_ADMIN have it (B4b); the ASM, DSA and the others do not", () => {
    const has = (role: (typeof TENANT_ROLES)[number]) => tabsForRole(role).includes("monvelo");
    expect(["TM", "ZSA", "ASA", "RETAIL_SHOP_OWNER", "TENANT_ADMIN", "CLIENT_SERVICE_MANAGER"].every((r) => has(r as never))).toBe(true);
    expect(["ASM", "ZSM", "DSM", "DSA", "POS_AGENT", "LOGISTICS_MANAGER", "STOCKIST", "PREMISE_RETAILER"].some((r) => has(r as never))).toBe(
      false,
    );
  });

  it("the read-only roles see the summary and the Monvelo portfolio (B4b)", () => {
    expect(tabsForRole("TENANT_ADMIN")).toEqual(["summary", "monvelo", "transfers", "stockists"]);
    expect(tabsForRole("CLIENT_SERVICE_MANAGER")).toEqual(["summary", "monvelo"]);
  });

  it("a shell opens on its last tab, else its first", () => {
    const tabs = tabsForRole("ZSM");
    expect(landingTab(tabs, undefined)).toBe("home");
    expect(landingTab(tabs, "approvals")).toBe("approvals");
    // a tab this role no longer has (the role changed) falls back to the first
    expect(landingTab(tabs, "dispatch")).toBe("home");
  });
});

describe("B9: the DSM and the DSA run premise retailers; the retailer books", () => {
  it("DSM: home, team, retailers, orders and chat", () => {
    expect(tabsForRole("DSM")).toEqual(["home", "team", "retailers", "orders", "chat"]);
  });
  it("DSA: home, retailers, orders and account", () => {
    expect(tabsForRole("DSA")).toEqual(["home", "retailers", "orders", "profile"]);
  });
  it("PREMISE_RETAILER: today, book, orders and account", () => {
    expect(tabsForRole("PREMISE_RETAILER")).toEqual(["today", "book", "orders", "profile"]);
    expect(TAB_COPY.book.label).toBe("Book");
  });
});

describe("B4d: the restock home", () => {
  it("the shop owner opens on Restock", () => {
    expect(tabsForRole("RETAIL_SHOP_OWNER")).toEqual(["restock", "shops", "pickups", "monvelo"]);
    expect(landingTab(tabsForRole("RETAIL_SHOP_OWNER"), undefined)).toBe("restock");
  });

  it("a POS agent gets Restock, last, only while they own a shop", () => {
    expect(tabsForRole("POS_AGENT")).toEqual(["codes", "lookup"]);
    expect(tabsForRole("POS_AGENT", { ownsShop: false })).toEqual(["codes", "lookup"]);
    expect(tabsForRole("POS_AGENT", { ownsShop: true })).toEqual(["codes", "lookup", "restock"]);
  });

  it("no other role has it, whatever it owns", () => {
    for (const role of TENANT_ROLES) {
      if (role === "RETAIL_SHOP_OWNER" || role === "POS_AGENT") continue;
      expect(tabsForRole(role, { ownsShop: true })).not.toContain("restock");
    }
  });
});

describe("B8b: the STOCKIST runs a depot", () => {
  it("Today, Orders, Stock and Account", () => {
    expect(tabsForRole("STOCKIST")).toEqual(["today", "orders", "stock", "profile"]);
    expect(TAB_COPY.profile.label).toBe("Account");
  });
});

describe("B8c: the Central/Regional warehouse and Finance's gate", () => {
  it("the logistics manager: Today, Orders, Stock, web Deliveries and Account, within five tabs", () => {
    expect(tabsForRole("LOGISTICS_MANAGER")).toEqual(["today", "orders", "stock", "deliveries", "profile"]);
  });

  it("the finance officer clears transfers; a TENANT_ADMIN can too, the CSM cannot", () => {
    expect(tabsForRole("FINANCE_OFFICER")).toEqual(["transfers", "cob", "profile"]);
    expect(tabsForRole("TENANT_ADMIN")).toContain("transfers");
    expect(tabsForRole("CLIENT_SERVICE_MANAGER")).not.toContain("transfers");
    expect(TAB_COPY.transfers.label).toBe("Transfers");
  });
});
