// Slice B8c (user 2026-12-13) against the local stack, at 360 dp (Redmi 14C)
// and on a tablet. The logistics manager signs in with a password and lands
// on the warehouse workspace; a bank transfer order sits read-only under
// "Awaiting Finance", with no button; a finance officer clears the transfer
// with the bank's reference (audited); the order unlocks, is confirmed and
// dispatched through the queue; the owner's six-digit code arrives by email;
// "Call shop" reads the number only when tapped; the right code delivers it
// and Stock shows the goods gone. The database's refusals (the warehouse never
// clears a payment, never ships an uncleared transfer, never reads a phone
// outside a live delivery, never sees another tenant) are pgTAP 099.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { SMALL_PHONE, expectNothingCut } from "./support/layout";
import { clearanceState, ensureGatewaySecret, latestCode, tradeState, warehouseDesk } from "./support/stack";

test.describe.configure({ mode: "serial" });
// two people sign in, and the gateways' workers may boot cold: the whole loop is one test
test.setTimeout(180_000);

const TABLET = { width: 1024, height: 768 };
const SKU = "PURERIGIN-COCONUT-OIL-200ML";

async function signInAs(page: Page, email: string, shell: string) {
  // staff sign in with a password (B8a), never an emailed code
  expect(await signIn(page, email)).toBe("password");
  await setPin(page);
  await expect(page.getByTestId(`shell-${shell}`)).toBeVisible({ timeout: 20_000 });
}

async function financePage(browser: Browser, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport });
  return ctx.newPage();
}

test.describe("at 360 dp", () => {
  test.use({ viewport: SMALL_PHONE });

  test("Finance's clearance unlocks a bank transfer order; the warehouse confirms, dispatches and delivers it with the owner's code", async ({ page, browser }) => {
    await ensureGatewaySecret();
    const d = await warehouseDesk("b8c");
    await signInAs(page, d.lm.email, "logistics");

    // the five tabs; Today counts what waits for Finance
    for (const t of ["today", "orders", "stock", "deliveries", "profile"]) await expect(page.getByTestId(`tabbar-${t}`)).toBeVisible();
    await expect(page.getByTestId("warehouse-stat-finance")).toBeVisible({ timeout: 20_000 });
    await expectNothingCut(page.getByTestId("tab-today"));

    // Stock: 120 on hand, 6 held for the order
    await page.getByTestId("tabbar-stock").click();
    await expect(page.getByTestId(`stock-available-${d.warehouseId}-${SKU}`)).toContainText("114", { timeout: 20_000 });
    await expectNothingCut(page.getByTestId("tab-stock"));

    // Orders: the transfer is locked, read-only, with no button and no phone
    await page.getByTestId("tabbar-orders").click();
    const locked = page.getByTestId(`trade-awaiting-${d.reference}`);
    await expect(locked).toBeVisible({ timeout: 20_000 });
    await expect(locked).toContainText("Awaiting Finance transfer approval");
    await expect(locked.getByRole("button")).toHaveCount(0);
    await expect(page.getByTestId(`trade-confirm-${d.reference}`)).toHaveCount(0);
    await expect(page.getByTestId("tab-orders")).not.toContainText(d.phone);
    await expectNothingCut(locked);

    // Finance clears it with the bank's reference
    const fin = await financePage(browser, SMALL_PHONE);
    await signInAs(fin, d.finance.email, "finance");
    const card = fin.getByTestId(`transfer-${d.reference}`);
    await expect(card).toBeVisible({ timeout: 20_000 });
    await expectNothingCut(fin.getByTestId("tab-transfers"));
    const ref = `pw gtb ${d.orderId.slice(0, 8)}`;
    await fin.getByTestId(`transfer-ref-${d.reference}`).locator("input").fill(ref);
    await fin.getByTestId(`transfer-clear-${d.reference}`).click();
    await expect(fin.getByTestId(`transfer-cleared-${d.reference}`)).toContainText(ref.toUpperCase(), { timeout: 20_000 });
    expect(await clearanceState(d.orderId)).toEqual({ cleared: true, audited: true });
    await fin.context().close();

    // the warehouse: unlocked, confirmed with no Refuse (a paid order is never refused here)
    await page.getByTestId("tabbar-today").click();
    await page.getByTestId("tabbar-orders").click();
    const fresh = page.getByTestId(`trade-new-${d.reference}`);
    await expect(fresh).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId(`trade-cleared-${d.reference}`)).toContainText("Finance cleared transfer");
    await expect(page.getByTestId(`trade-refuse-${d.reference}`)).toHaveCount(0);
    await page.getByTestId(`trade-confirm-${d.reference}`).click();
    await expect(page.getByTestId(`trade-dispatch-${d.reference}`)).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await tradeState(d.orderId)).status, { timeout: 20_000 }).toBe("CONFIRMED");

    // dispatch: the code goes to the owner's email, never to this screen
    const sentAfter = Date.now() - 1000;
    await page.getByTestId(`trade-dispatch-button-${d.reference}`).click();
    const transit = page.getByTestId(`trade-transit-${d.reference}`);
    await expect(transit).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId(`trade-code-state-${d.reference}`)).toHaveText(/Owner has the code/);
    const code = await latestCode(d.owner.email, sentAfter);
    await expect(page.getByTestId("tab-orders")).not.toContainText(code);
    await expectNothingCut(transit);

    // Call shop: fetched on tap, handed to the dialler, audited without the number
    const contact = page.waitForResponse((r) => r.url().endsWith("/rest/v1/rpc/get_active_delivery_contact"));
    await page.getByTestId(`trade-call-${d.reference}`).click();
    const reply = await contact;
    expect(reply.status()).toBe(200);
    expect(((await reply.json()) as { contact_phone: string }).contact_phone).toBe(d.phone);
    await expect(page.getByTestId("tab-orders")).not.toContainText(d.phone);
    const read = await tradeState(d.orderId);
    expect([read.contactReads, read.auditHasPhone]).toEqual([1, false]);

    // the code field stays above the keyboard; the right code delivers it
    await page.getByTestId(`trade-code-${d.reference}`).locator("input").fill(code);
    await page.getByTestId(`trade-deliver-${d.reference}`).click();
    await expect(page.getByTestId(`trade-closed-${d.reference}`)).toContainText("Delivered", { timeout: 20_000 });
    expect((await tradeState(d.orderId)).status).toBe("DELIVERED");

    // Stock: the six bottles left the warehouse (114 on hand, none held)
    await page.getByTestId("tabbar-stock").click();
    await expect(page.getByTestId(`stock-${d.warehouseId}-${SKU}`)).toContainText("114 on hand · 0 held for orders", { timeout: 20_000 });

    // Account: role and brand, PIN and sign-out, no payout
    await page.getByTestId("tabbar-profile").click();
    await expect(page.getByTestId("staff-account-role")).toHaveText("Logistics manager");
    await expect(page.getByTestId("payout-on-file")).toHaveCount(0);
    await expectNothingCut(page.getByTestId("tab-profile"));
  });
});

test.describe("on a tablet", () => {
  test.use({ viewport: TABLET });

  test("the Awaiting Finance lock and Finance's list, nothing cut", async ({ page, browser }) => {
    const d = await warehouseDesk("b8c-tab");
    await signInAs(page, d.lm.email, "logistics");
    await page.getByTestId("tabbar-orders").click();
    await expect(page.getByTestId(`trade-awaiting-${d.reference}`)).toBeVisible({ timeout: 20_000 });
    await expectNothingCut(page.getByTestId("tab-orders"));

    const fin = await financePage(browser, TABLET);
    await signInAs(fin, d.finance.email, "finance");
    await expect(fin.getByTestId(`transfer-${d.reference}`)).toBeVisible({ timeout: 20_000 });
    // a reference the database would refuse never leaves the phone
    await fin.getByTestId(`transfer-ref-${d.reference}`).locator("input").fill("ab");
    await expect(fin.getByTestId(`transfer-clear-${d.reference}`)).toBeDisabled();
    await expectNothingCut(fin.getByTestId("tab-transfers"));
    await fin.context().close();
    expect((await clearanceState(d.orderId)).cleared).toBe(false);
  });
});
