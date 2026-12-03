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
    expect(["ASM", "ZSM", "DSM", "DSA", "POS_AGENT", "LOGISTICS_MANAGER"].some((r) => has(r as never))).toBe(
      false,
    );
  });

  it("the read-only roles see the summary and the Monvelo portfolio (B4b)", () => {
    expect(tabsForRole("TENANT_ADMIN")).toEqual(["summary", "monvelo"]);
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

describe("B4a: the DSA (Direct Sales Manager) gets a manager's home", () => {
  it("home, team, orders and chat", () => {
    expect(tabsForRole("DSA")).toEqual(["home", "team", "orders", "chat"]);
  });
});
