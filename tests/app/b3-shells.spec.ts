// Slice B3 (Spec B §10, §11): each role lands on its shell; the tablet shows
// list and detail side by side; a person with two memberships switches, and
// the first tenant's place in the app is gone from the second. Runs against
// the local stack, like b2-auth (see that file's header).
//
// Not here: the field agent shells (DSA, ZSA, ASA need reporting lines and
// areas) and the Monvelo agent shell (an agent row needs KYC and settlement
// details); their mapping is a unit test, and "the switch is refused while the queue holds entries" (the
// queue is B4; the refusal is a unit test until then).
import { expect, test } from "@playwright/test";
import { setPin, signIn, unlock } from "./support/flows";
import { SUREACH_TENANT_ID, addMembership, createPerson, testTerritory } from "./support/stack";

test.describe.configure({ mode: "serial" });

const SHELLS = [
  { role: "ZSM", kind: "field-manager", label: "Zonal sales manager", tabs: ["home", "team", "territories", "approvals", "chat"] },
  // the TM keeps Monvelo in place of territories (Spec B §10)
  { role: "TM", kind: "field-manager", label: "Territory manager", tabs: ["home", "team", "approvals", "monvelo", "chat"] },
  { role: "LOGISTICS_MANAGER", kind: "logistics", label: "Logistics manager", tabs: ["today", "orders", "stock", "deliveries", "profile"] },
  // B8b (2026-12-12): a STOCKIST with no depot yet still gets its four tabs
  { role: "STOCKIST", kind: "stockist", label: "Stockist", tabs: ["today", "orders", "stock", "profile"] },
  // B4d (2026-12-04): the shop owner opens on Restock; a POS agent with no shop has no Restock tab
  { role: "RETAIL_SHOP_OWNER", kind: "shop", label: "Shop owner", tabs: ["restock", "shops", "pickups", "monvelo"] },
  { role: "POS_AGENT", kind: "pos", label: "POS agent", tabs: ["codes", "lookup"] },
  { role: "TENANT_ADMIN", kind: "read-only", label: "Brand administrator", tabs: ["summary", "monvelo", "transfers", "stockists"] },
  { role: "FINANCE_OFFICER", kind: "finance", label: "Finance officer", tabs: ["transfers", "cob", "profile"] },
] as const;

for (const s of SHELLS) {
  test(`a ${s.role} lands on the ${s.kind} shell`, async ({ page }) => {
    const person = await createPerson(s.role.toLowerCase());
    let reportsTo: string | undefined;
    if (s.role === "LOGISTICS_MANAGER") {
      // a logistics manager reports to someone in the tenant
      const manager = await createPerson("lm-manager");
      reportsTo = await addMembership(manager.id, "ZSM");
    }
    const territoryId = s.role === "TM" || s.role === "POS_AGENT" || s.role === "STOCKIST" ? await testTerritory() : undefined;
    await addMembership(person.id, s.role, { reportsTo, territoryId });

    await signIn(page, person.email);
    await setPin(page);
    await expect(page.getByTestId(`shell-${s.kind}`)).toBeVisible();
    await expect(page.getByTestId("shell-tenant")).toHaveText("Teafair");
    await expect(page.getByTestId("shell-role")).toHaveText(s.label);
    // it opens on its first tab
    await expect(page.getByTestId(`tab-${s.tabs[0]}`)).toBeVisible();

    if (s.tabs.length > 1) {
      for (const t of s.tabs) await expect(page.getByTestId(`tabbar-${t}`)).toBeVisible();
      await expect(page.getByRole("tab")).toHaveCount(s.tabs.length);
    } else {
      // one tab needs no bar
      await expect(page.getByTestId(`tabbar-${s.tabs[0]}`)).toBeHidden();
    }
    // one membership: nothing to switch to
    await expect(page.getByTestId("shell-switch")).toHaveCount(0);
  });
}

test("a list tab is one column on a phone and list and detail on a tablet", async ({ page }, info) => {
  const person = await createPerson("panes");
  await addMembership(person.id, "ZSM");
  await signIn(page, person.email);
  await setPin(page);
  await page.getByTestId("tabbar-team").click();
  const tab = page.getByTestId("tab-team");
  await expect(tab).toBeVisible();
  const list = tab.getByTestId("list-pane");
  await expect(list).toBeVisible();

  if (info.project.name.startsWith("tablet")) {
    const detail = tab.getByTestId("detail-pane");
    await expect(detail).toBeVisible();
    const l = (await list.boundingBox())!;
    const d = (await detail.boundingBox())!;
    // side by side: the detail starts where the list ends, on the same row
    expect(Math.abs(d.x - (l.x + l.width))).toBeLessThanOrEqual(2);
    expect(Math.abs(d.y - l.y)).toBeLessThanOrEqual(2);
    await expect(detail).toContainText("Select a person to see their day.");
  } else {
    await expect(tab.getByTestId("detail-pane")).toHaveCount(0);
  }
});

test("a person with two memberships switches tenant, and each tenant keeps its own place", async ({ page }) => {
  test.setTimeout(180_000);
  const person = await createPerson("switch");
  await addMembership(person.id, "ZSM", { primary: true });
  await addMembership(person.id, "POS_AGENT", { tenantId: SUREACH_TENANT_ID, primary: false, territoryId: await testTerritory(SUREACH_TENANT_ID) });

  await signIn(page, person.email);
  await setPin(page);
  await expect(page.getByTestId("shell-field-manager")).toBeVisible();
  await expect(page.getByTestId("shell-tenant")).toHaveText("Teafair");
  await page.getByTestId("tabbar-approvals").click();
  await expect(page.getByTestId("tab-approvals")).toBeVisible();

  // to SUREACH: its own PIN, its own shell, and not TEAFAIR's place. The
  // switch is its own bordered button (user ruling 2026-12-03), not a link.
  await expect(page.getByRole("button", { name: /^Switch tenant/ })).toHaveText("Switch");
  await page.getByTestId("shell-switch").click();
  await expect(page.getByTestId("switch-TEAFAIR")).toContainText("Current");
  await page.getByTestId("switch-SUREACH").click();
  await setPin(page);
  await expect(page.getByTestId("shell-pos")).toBeVisible();
  await expect(page.getByTestId("shell-tenant")).toHaveText("Sureach Nigeria Limited");
  await expect(page.getByTestId("shell-role")).toHaveText("POS agent");
  // the whole name shows beside Switch and Account (Redmi 360 dp check, 2026-12-03): wrapped, never clamped
  const title = page.getByTestId("shell-tenant");
  expect(await title.evaluate((el) => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  const sw = (await page.getByTestId("shell-switch").boundingBox())!;
  const acc = (await page.getByTestId("shell-account").boundingBox())!;
  expect(Math.round(acc.x - (sw.x + sw.width))).toBe(8);
  await expect(page.getByTestId("tab-codes")).toBeVisible();
  await expect(page.getByTestId("tabbar-approvals")).toHaveCount(0);
  await page.getByTestId("tabbar-lookup").click();
  await expect(page.getByTestId("tab-lookup")).toBeVisible();

  // back to TEAFAIR: unlock with its PIN, and its shell opens where it was left
  await page.getByTestId("shell-switch").click();
  await expect(page.getByTestId("switch-SUREACH")).toContainText("Current");
  await page.getByTestId("switch-TEAFAIR").click();
  await unlock(page);
  await expect(page.getByTestId("shell-field-manager")).toBeVisible();
  await expect(page.getByTestId("shell-tenant")).toHaveText("Teafair");
  await expect(page.getByTestId("tab-approvals")).toBeVisible();

  // SUREACH again: still on Lookup (device check 2.8), then back to TEAFAIR
  await page.getByTestId("shell-switch").click();
  await page.getByTestId("switch-SUREACH").click();
  await unlock(page);
  await expect(page.getByTestId("shell-tenant")).toHaveText("Sureach Nigeria Limited");
  await expect(page.getByTestId("tab-lookup")).toBeVisible();
  await page.getByTestId("shell-switch").click();
  await page.getByTestId("switch-TEAFAIR").click();
  await unlock(page);
  await expect(page.getByTestId("tab-approvals")).toBeVisible();

  // a fresh start (the device's force-stop, device check 2.7). On web the
  // session lives in memory, so a reload signs out; the tenant stores persist.
  // Auth sends one code a minute per address: wait that out first.
  await page.waitForTimeout(61_000);
  await page.reload();
  await signIn(page, person.email);
  await unlock(page);
  await expect(page.getByTestId("shell-tenant")).toHaveText("Teafair");
  await expect(page.getByTestId("tab-approvals")).toBeVisible();

  // and SUREACH still opens on Lookup (device check 2.8)
  await page.getByTestId("shell-switch").click();
  await page.getByTestId("switch-SUREACH").click();
  await unlock(page);
  await expect(page.getByTestId("shell-tenant")).toHaveText("Sureach Nigeria Limited");
  await expect(page.getByTestId("tab-lookup")).toBeVisible();
});
