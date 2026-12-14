// Slice B8d (user 2026-12-14, the consignment fulfilment centre) against the
// local stack, at 360 dp (Redmi 14C) and on a tablet. A depot order paid by
// bank transfer waits for two gates: the logistics manager sees it under
// Stock > Stockists, locked "Awaiting Finance" with no button; Finance clears
// the transfer; the LM releases the stock (audited); only then does the
// depot's STOCKIST confirm, dispatch and deliver it with the owner's emailed
// code, and the SLA's handling fee (₦100 a unit) accrues on that verified
// delivery. The LM reconciles today (provisional: no sign-off before close of
// business); the TENANT_ADMIN reads depots and COB and never releases. The
// database's own refusals (Finance never releases, the LM never clears or
// ships, no release before clearance, variance rules) are pgTAP 100.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { SMALL_PHONE, expectNothingCut } from "./support/layout";
import { clearanceState, consignmentDesk, consignmentState, ensureGatewaySecret, latestCode, tradeState } from "./support/stack";

test.describe.configure({ mode: "serial" });
// four people sign in, and the gateways' workers may boot cold: the whole loop is one test
test.setTimeout(240_000);

const TABLET = { width: 1024, height: 768 };

async function signInAs(page: Page, email: string, shell: string) {
  // staff sign in with a password (B8a), never an emailed code
  expect(await signIn(page, email)).toBe("password");
  await setPin(page);
  await expect(page.getByTestId(`shell-${shell}`)).toBeVisible({ timeout: 20_000 });
}

async function another(browser: Browser, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport });
  return ctx.newPage();
}

test.describe("at 360 dp", () => {
  test.use({ viewport: SMALL_PHONE });

  test("Finance clears, the LM releases, the stockist ships and the fee accrues; today's COB is provisional", async ({ page, browser }) => {
    await ensureGatewaySecret();
    const d = await consignmentDesk("b8d");
    const tid = d.warehouseId.slice(0, 8);
    await signInAs(page, d.lm.email, "logistics");

    // Stock > Stockists: the depot under its SLA, the order locked behind Finance
    await page.getByTestId("tabbar-stock").click();
    await page.getByTestId("stock-section-stockists").click();
    const card = page.getByTestId(`release-${d.reference}`);
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId(`release-stage-${d.reference}`)).toContainText("Awaiting Finance");
    await expect(page.getByTestId(`release-button-${d.reference}`)).toHaveCount(0);
    await expect(page.getByTestId(`depot-sla-${tid}`)).toContainText("₦100 a unit delivered");
    await expect(page.getByTestId(`depot-sla-${tid}`)).toContainText("0.5%");
    await expect(page.getByTestId(`depot-available-${tid}-PURERIGIN-COCONUT-OIL-200ML`)).toContainText("114");
    await expect(page.getByTestId("tab-stock")).not.toContainText(d.phone);
    await expectNothingCut(card);

    // Finance clears it with the bank's reference
    const fin = await another(browser, SMALL_PHONE);
    await signInAs(fin, d.finance.email, "finance");
    await expect(fin.getByTestId(`transfer-${d.reference}`)).toBeVisible({ timeout: 20_000 });
    const ref = `pw gtb ${d.orderId.slice(0, 8)}`;
    await fin.getByTestId(`transfer-ref-${d.reference}`).locator("input").fill(ref);
    await fin.getByTestId(`transfer-clear-${d.reference}`).click();
    await expect(fin.getByTestId(`transfer-cleared-${d.reference}`)).toContainText(ref.toUpperCase(), { timeout: 20_000 });
    expect((await clearanceState(d.orderId)).cleared).toBe(true);
    // Finance's own COB tab: read-only (no Run button)
    await fin.getByTestId("tabbar-cob").click();
    await expect(fin.getByTestId("cob-date")).toBeVisible({ timeout: 20_000 });
    await expect(fin.getByTestId("cob-run")).toHaveCount(0);
    await expectNothingCut(fin.getByTestId("tab-cob"));
    await fin.context().close();

    // the LM's card updates live (a realtime nudge, else the fallback poll): paid, and the release opens
    await expect(page.getByTestId(`release-stage-${d.reference}`)).toContainText(ref.toUpperCase(), { timeout: 45_000 });
    await page.getByTestId(`release-button-${d.reference}`).click();
    await expect(card).toHaveCount(0, { timeout: 20_000 });
    expect(await consignmentState(d.orderId)).toMatchObject({ released: true, audited: true, fee: null });

    // the stockist: the order is ready; confirm, dispatch, deliver with the owner's code
    const stk = await another(browser, SMALL_PHONE);
    await signInAs(stk, d.stockist.email, "stockist");
    await stk.getByTestId("tabbar-orders").click();
    await expect(stk.getByTestId(`trade-new-${d.reference}`)).toBeVisible({ timeout: 20_000 });
    await stk.getByTestId(`trade-confirm-${d.reference}`).click();
    await expect(stk.getByTestId(`trade-dispatch-${d.reference}`)).toBeVisible({ timeout: 30_000 });
    const sentAfter = Date.now() - 1000;
    await stk.getByTestId(`trade-dispatch-button-${d.reference}`).click();
    await expect(stk.getByTestId(`trade-transit-${d.reference}`)).toBeVisible({ timeout: 30_000 });
    const code = await latestCode(d.owner.email, sentAfter);
    expect((await consignmentState(d.orderId)).fee).toBeNull();
    await stk.getByTestId(`trade-code-${d.reference}`).locator("input").fill(code);
    await stk.getByTestId(`trade-deliver-${d.reference}`).click();
    await expect(stk.getByTestId(`trade-closed-${d.reference}`)).toContainText("Delivered", { timeout: 20_000 });
    expect((await tradeState(d.orderId)).status).toBe("DELIVERED");
    // the SLA fee: 6 units at ₦100, accrued only on the verified delivery
    expect((await consignmentState(d.orderId)).fee).toBe("600.00");
    await stk.context().close();

    // COB: the LM reconciles today so far; provisional, so no sign-off yet
    await page.getByTestId("stock-section-cob").click();
    await page.getByTestId("cob-day-today").click();
    await expect(page.getByTestId("cob-run")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("cob-run").click();
    await expect(page.getByTestId(`cob-status-${tid}`)).toContainText("provisional", { timeout: 20_000 });
    await expect(page.getByTestId(`cob-open-${tid}`)).toContainText("Provisional");
    await expect(page.getByTestId(`cob-sign-${tid}`)).toHaveCount(0);
    await expectNothingCut(page.getByTestId(`cob-depot-${tid}`));

    // the TENANT_ADMIN: Stockists and COB, read-only
    const ta = await another(browser, SMALL_PHONE);
    await signInAs(ta, d.admin.email, "read-only");
    await ta.getByTestId("tabbar-stockists").click();
    await expect(ta.getByTestId(`depot-${tid}`)).toBeVisible({ timeout: 20_000 });
    await expect(ta.getByTestId(`depot-available-${tid}-PURERIGIN-COCONUT-OIL-200ML`)).toContainText("114");
    await expect(ta.getByTestId("tab-stockists")).not.toContainText(d.phone);
    await expect(ta.locator('[data-testid^="release-button-"]')).toHaveCount(0);
    await ta.getByTestId("consignment-section-cob").click();
    await expect(ta.getByTestId("cob-date")).toBeVisible({ timeout: 20_000 });
    await expect(ta.getByTestId("cob-run")).toHaveCount(0);
    await expectNothingCut(ta.getByTestId("tab-stockists"));
    await ta.context().close();
  });
});

test.describe("on a tablet", () => {
  test.use({ viewport: TABLET });

  test("the LM's Stockists and COB sections, nothing cut", async ({ page }) => {
    const d = await consignmentDesk("b8d-tab");
    const tid = d.warehouseId.slice(0, 8);
    await signInAs(page, d.lm.email, "logistics");
    await page.getByTestId("tabbar-stock").click();
    await page.getByTestId("stock-section-stockists").click();
    await expect(page.getByTestId(`release-${d.reference}`)).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId(`depot-${tid}`)).toBeVisible();
    await expectNothingCut(page.getByTestId("tab-stock"));
    await page.getByTestId("stock-section-cob").click();
    await expect(page.getByTestId("cob-run")).toBeVisible({ timeout: 20_000 });
    await expectNothingCut(page.getByTestId("tab-stock"));
    expect((await consignmentState(d.orderId)).released).toBe(false);
  });
});
