// Slice B9 (user 2026-12-14, the premise-based retailer) against the local
// stack, at 360 dp (Redmi 14C) and on a tablet. A PREMISE_RETAILER (password
// and PIN) books a shop pickup from the shop it is paired with; Finance
// clears the transfer (a fixture: B8c's screen is proven in b8c/b8d); the
// shop owner puts it on the counter (the collector's code goes to the
// retailer's email), types the code the retailer reads out, and only then is
// the shop credited 100% of the wholesale value plus ₦100 a unit, and the
// attribution earned. The DSA sees the retailer, its pairing and the order.
// No screen shows a phone. The database's refusals (scope, gating, credit
// math, roles) are pgTAP 101 and tests/api/premise.spec.ts.
import { expect, test, type Browser, type Page } from "@playwright/test";
import { setFirstPassword, setPin, signIn, signInWithPassword, signOutFromShell, unlock } from "./support/flows";
import { SMALL_PHONE, expectNothingCut } from "./support/layout";
import { clearPremiseOrder, ensureGatewaySecret, latestCode, premiseDesk, premiseOrderCount, premiseState } from "./support/stack";

test.describe.configure({ mode: "serial" });
test.setTimeout(240_000);

const TABLET = { width: 1024, height: 768 };

async function enter(page: Page, email: string, shell: string, method: "password" | "code") {
  expect(await signIn(page, email)).toBe(method);
  await setPin(page);
  await expect(page.getByTestId(`shell-${shell}`)).toBeVisible({ timeout: 20_000 });
}

async function another(browser: Browser, viewport: { width: number; height: number }) {
  const ctx = await browser.newContext({ viewport });
  return ctx.newPage();
}

test.describe("at 360 dp", () => {
  test.use({ viewport: SMALL_PHONE });

  test("book a shop pickup, Finance clears, the owner hands it over with the code, the credit lands", async ({ page, browser }) => {
    await ensureGatewaySecret();
    const d = await premiseDesk("b9");

    // the retailer signs in with a password (never a code) and lands on Today
    await enter(page, d.retailer.email, "reseller", "password");
    await expect(page.getByTestId("shell-role")).toHaveText("Premise retailer");
    await expect(page.getByTestId("reseller-premise")).toContainText(d.premiseName, { timeout: 20_000 });
    await expect(page.getByTestId("reseller-premise")).toContainText(d.shopName);
    await expectNothingCut(page.getByTestId("reseller-earnings"));

    // Book: nearby shop pickup from the paired shop, one pack of three
    await page.getByTestId("reseller-book").click();
    await expect(page.getByTestId("book-mode-SHOP_PICKUP")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("book-mode-SHOP_PICKUP").click();
    await page.getByTestId(`book-shop-${d.shopId}`).click();
    await page.getByTestId("premise-step-PURERIGIN-COCONUT-OIL-200ML-plus").click();
    await expect(page.getByTestId("book-total")).toHaveText("₦12,000");
    await expectNothingCut(page.getByTestId("book-summary"));
    await page.getByTestId("book-place").click();

    // Orders: the queued order lands, awaiting Finance, with the transfer instruction
    await expect(page.getByTestId("tab-orders")).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => (await premiseState(d.retailer.id)).orderId, { timeout: 30_000 }).not.toBeNull();
    const { orderId } = await premiseState(d.retailer.id);
    const reference = "TR-" + orderId!.replace(/-/g, "").slice(0, 6).toUpperCase();
    const card = page.getByTestId(`reseller-order-${reference}`);
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId(`reseller-stage-${reference}`)).toContainText("Awaiting Finance");
    await expect(page.getByTestId(`reseller-hint-${reference}`)).toContainText(reference);
    await expectNothingCut(card);
    await expect(page.getByTestId("tab-orders")).not.toContainText(d.phone);

    // the shop owner (an emailed sign-in code) sees it waiting on Finance: nothing to hand over yet
    const shop = await another(browser, SMALL_PHONE);
    await enter(shop, d.owner.email, "shop", "code");
    await shop.getByTestId("tabbar-pickups").click();
    const pickup = shop.getByTestId(`pickup-${reference}`);
    await expect(pickup).toBeVisible({ timeout: 20_000 });
    await expect(shop.getByTestId(`pickup-state-${reference}`)).toContainText("Awaiting Finance");
    await expect(shop.getByTestId(`pickup-ready-${reference}`)).toHaveCount(0);
    await expect(shop.getByTestId(`pickup-earns-${reference}`)).toContainText("₦12,000");
    await expect(shop.getByTestId(`pickup-earns-${reference}`)).toContainText("₦300");

    // Finance clears it; the owner puts it on the counter and the retailer's code is emailed
    await clearPremiseOrder(orderId!, d.finance.id);
    await shop.getByTestId("tabbar-restock").click();
    await shop.getByTestId("tabbar-pickups").click();
    await expect(shop.getByTestId(`pickup-ready-${reference}`)).toBeVisible({ timeout: 30_000 });
    const sentAfter = Date.now() - 1000;
    await shop.getByTestId(`pickup-ready-${reference}`).click();
    await expect(shop.getByTestId(`pickup-state-${reference}`)).toContainText("On the counter", { timeout: 30_000 });
    const code = await latestCode(d.retailer.email, sentAfter);
    expect((await premiseState(d.retailer.id)).credits).toEqual([]);

    // a wrong code is refused and credits nothing; the right one hands it over
    await shop.getByTestId(`pickup-code-${reference}`).locator("input").fill(code === "000000" ? "111111" : "000000");
    await shop.getByTestId(`pickup-confirm-${reference}`).click();
    await expect(shop.getByTestId(`pickup-note-${reference}`)).toContainText("not right", { timeout: 20_000 });
    expect((await premiseState(d.retailer.id)).credits).toEqual([]);
    await shop.getByTestId(`pickup-code-${reference}`).locator("input").fill(code);
    await shop.getByTestId(`pickup-confirm-${reference}`).click();
    await expect(shop.getByTestId(`pickup-state-${reference}`)).toContainText("Collected", { timeout: 30_000 });
    await expect(shop.getByTestId(`pickup-credit-available-${d.shopId}`)).toContainText("₦12,300", { timeout: 20_000 });
    expect(await premiseState(d.retailer.id)).toMatchObject({ credits: ["HANDLING:300.00", "STOCK_REPLACEMENT:12000.00"], attribution: "EARNED" });
    await expectNothingCut(shop.getByTestId("pickup-credit"));
    await expect(shop.getByTestId("tab-pickups")).not.toContainText(d.phone);
    await shop.context().close();

    // the retailer's order is complete
    await page.getByTestId("tabbar-today").click();
    await page.getByTestId("tabbar-orders").click();
    await expect(page.getByTestId(`reseller-stage-${reference}`)).toContainText("Completed", { timeout: 30_000 });

    // the DSA sees the retailer, the pairing and the order
    const dsa = await another(browser, SMALL_PHONE);
    await enter(dsa, d.dsa.email, "field-manager", "password");
    await expect(dsa.getByTestId("dsa-retailers-count-value")).toHaveText("1", { timeout: 20_000 });
    await dsa.getByTestId("tabbar-retailers").click();
    await expect(dsa.getByTestId("dsa-retailer-list")).toContainText(d.premiseName, { timeout: 20_000 });
    await expect(dsa.getByTestId("dsa-retailer-list")).toContainText(d.shopName);
    await dsa.getByTestId("tabbar-orders").click();
    await expect(dsa.getByTestId(`dsa-order-stage-${reference}`)).toContainText("Completed", { timeout: 20_000 });
    await expectNothingCut(dsa.getByTestId(`dsa-order-${reference}`));
    await expect(dsa.getByTestId("tab-orders")).not.toContainText(d.phone);
    await dsa.context().close();
  });
});

test.describe("at 360 dp, a first-time retailer (G1, Redmi 14C walkthrough 2026-12-16)", () => {
  test.use({ viewport: SMALL_PHONE });

  test("the DSA registers a person with no account; they set a password, accept, set a PIN, sign out, then sign in from scratch", async ({ page, browser }) => {
    const d = await premiseDesk("b9g1");
    const email = `b9g1-kiosk-${Date.now()}@rtm.local`;
    const premiseName = `G1 Kiosk ${Date.now() % 100000}`;
    const password = "Teafair-kiosk-2026";

    // the DSA registers the newcomer at 360 dp: account-invite makes the account
    const dsa = await another(browser, SMALL_PHONE);
    await enter(dsa, d.dsa.email, "field-manager", "password");
    await dsa.getByTestId("tabbar-retailers").click();
    await expect(dsa.getByTestId("dsa-register")).toBeVisible({ timeout: 20_000 });
    await dsa.getByTestId("dsa-register-contact").locator("input").fill(email);
    await dsa.getByTestId("dsa-register-name").locator("input").fill(premiseName);
    await dsa.getByTestId("dsa-register-kind-SHOP").click();
    await dsa.getByTestId("dsa-register-address").locator("input").fill("12 First Road, Ikeja");
    await dsa.getByTestId("dsa-register-send").click();
    await expect(dsa.getByTestId("dsa-register-note")).toContainText("Registered.", { timeout: 20_000 });
    await dsa.context().close();

    // first sign-in: no password yet, so the emailed reset code sets one; then the invitation, never "No access yet"
    await setFirstPassword(page, email, password);
    await expect(page.getByTestId("onboarding")).toBeVisible({ timeout: 15_000 });
    await page.getByTestId("invitation-TEAFAIR").getByTestId("invitation-accept").click();
    const noAccess = page.getByTestId("access-no-access");
    await expect(noAccess.or(page.getByTestId("pin-set"))).toBeVisible({ timeout: 15_000 });
    await expect(noAccess).toHaveCount(0);
    await setPin(page);
    await expect(page.getByTestId("shell-reseller")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("shell-role")).toHaveText("Premise retailer");
    await expect(page.getByTestId("reseller-premise")).toContainText(premiseName, { timeout: 20_000 });

    // sign out, then a full sign-in from scratch: Email -> Password -> the 4-digit PIN
    await signOutFromShell(page);
    await page.getByLabel("Email", { exact: true }).fill(email);
    await page.getByTestId("sign-in-with-password").click();
    await expect(page.getByTestId("sign-in-password")).toBeVisible();
    await signInWithPassword(page, password);
    await unlock(page);
    await expect(page.getByTestId("shell-reseller")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("onboarding")).toHaveCount(0);
    await expect(page.getByTestId("reseller-premise")).toContainText(premiseName, { timeout: 20_000 });
    await expectNothingCut(page.getByTestId("reseller-earnings"));
  });
});

test.describe("at 360 dp, in Airplane Mode (Redmi 1.7, 2026-12-15)", () => {
  test.use({ viewport: SMALL_PHONE });

  test("a shop pickup booked offline from the saved shelf queues and is placed once on reconnect", async ({ page, context }) => {
    const d = await premiseDesk("b9off");
    const sentKeys: string[] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/rest/v1/rpc/place_premise_order") && r.method() === "POST") sentKeys.push((r.postDataJSON() as { p_idempotency_key: string }).p_idempotency_key);
    });
    await enter(page, d.retailer.email, "reseller", "password");

    // online once: the shelf is read and saved on the phone
    await page.getByTestId("tabbar-book").click();
    await expect(page.getByTestId("book-mode-SHOP_PICKUP")).toBeVisible({ timeout: 20_000 });
    await page.getByTestId("tabbar-today").click();

    // Airplane Mode: the saved shelf with its time; the order queues on the phone
    await context.setOffline(true);
    await page.getByTestId("tabbar-book").click();
    await expect(page.getByTestId("book-saved")).toContainText("Prices and stock as read at", { timeout: 20_000 });
    await expect(page.getByTestId("book-offline-empty")).toHaveCount(0);
    await page.getByTestId("book-mode-SHOP_PICKUP").click();
    await page.getByTestId(`book-shop-${d.shopId}`).click();
    await page.getByTestId("premise-step-PURERIGIN-COCONUT-OIL-200ML-plus").click();
    await expect(page.getByTestId("book-total")).toHaveText("₦12,000");
    await page.getByTestId("book-place").click();
    // placing opens Orders; Book keeps the confirmation
    await page.getByTestId("tabbar-book").click();
    await expect(page.getByTestId("book-placed")).toContainText("₦12,000");
    await expect(page.getByTestId("book-queued-offline")).toContainText("Offline — will send when connected");
    await expectNothingCut(page.getByTestId("book-queued-offline"));
    expect((await premiseState(d.retailer.id)).orderId).toBeNull();

    // back online: placed once, with the key made at enqueue
    await context.setOffline(false);
    await expect.poll(async () => (await premiseState(d.retailer.id)).orderId, { timeout: 40_000 }).not.toBeNull();
    await expect(page.getByTestId("book-queued-offline")).toHaveCount(0, { timeout: 20_000 });
    expect(new Set(sentKeys).size).toBe(1);
    expect(await premiseOrderCount(d.retailer.id)).toBe(1);
  });
});

test.describe("on a tablet", () => {
  test.use({ viewport: TABLET });

  test("the retailer's shelf and the DSA's registration form fit", async ({ page, browser }) => {
    const d = await premiseDesk("b9t");
    await enter(page, d.retailer.email, "reseller", "password");
    await page.getByTestId("tabbar-book").click();
    await expect(page.getByTestId("premise-item-PURERIGIN-COCONUT-OIL-200ML")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId("book-mode-STOCKIST_PICKUP")).toHaveCount(0);
    await expectNothingCut(page.getByTestId("tab-book"));

    const dsa = await another(browser, TABLET);
    await enter(dsa, d.dsa.email, "field-manager", "password");
    await dsa.getByTestId("tabbar-retailers").click();
    await expect(dsa.getByTestId("dsa-register")).toBeVisible({ timeout: 20_000 });
    await expectNothingCut(dsa.getByTestId("dsa-register"));
    await dsa.getByTestId("dsa-register-contact").locator("input").fill(d.owner.email);
    await dsa.getByTestId("dsa-register-name").locator("input").fill("Second Kiosk");
    await dsa.getByTestId("dsa-register-kind-SCHOOL").click();
    await dsa.getByTestId("dsa-register-address").locator("input").fill("4 School Road, Ikeja");
    await dsa.getByTestId("dsa-register-send").click();
    // the owner is already a member of the brand: the database's own words
    await expect(dsa.getByTestId("dsa-register-note")).toContainText("already a member", { timeout: 20_000 });

    // G1: a first-time retailer with no Teafair account is registered through account-invite
    await dsa.getByTestId("dsa-register-contact").locator("input").fill(`b9t-new-${Date.now()}@rtm.local`);
    await dsa.getByTestId("dsa-register-name").locator("input").fill("Brand New Kiosk");
    await dsa.getByTestId("dsa-register-kind-SHOP").click();
    await dsa.getByTestId("dsa-register-address").locator("input").fill("9 New Road, Ikeja");
    await dsa.getByTestId("dsa-register-send").click();
    await expect(dsa.getByTestId("dsa-register-note")).toContainText("Registered.", { timeout: 20_000 });
    await dsa.context().close();
  });
});
