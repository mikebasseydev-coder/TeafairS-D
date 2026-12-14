// Slice B8b (user 2026-12-12) against the local stack, at 360 dp (Redmi 14C).
// A STOCKIST signs in with a password and lands on the four-tab workspace;
// confirms a trade order (B8d: paid by bank transfer, cleared by Finance and
// released by the logistics manager) and dispatches it through the queue; the shop
// owner's six-digit code arrives by email; a wrong code shows the gateway's
// words and the next try is a new request; the right code delivers it.
// "Call shop" (Addition 1) reads the number only when tapped, and its audit
// row holds none; once delivered the number is refused. Payout & verification
// (Addition 2) shows only last fours after a save. Every screen is checked
// with nothing cut. The database's own refusals are pgTAP 097 and 098.
import { expect, test, type Page, type Request } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { SMALL_PHONE, expectNothingCut } from "./support/layout";
import { ensureGatewaySecret, latestCode, stockistDepot, tradeState } from "./support/stack";

test.describe.configure({ mode: "serial" });
test.use({ viewport: SMALL_PHONE });

/** The keys each request to a gateway carried, in order. */
function recordGateway(page: Page, name: string): string[] {
  const seen: string[] = [];
  page.on("request", (r: Request) => {
    if (!r.url().endsWith(`/functions/v1/${name}`) || r.method() !== "POST") return;
    seen.push((r.postDataJSON() as { idempotency_key: string }).idempotency_key);
  });
  return seen;
}

async function signInStockist(page: Page, email: string) {
  // staff are moved to the password step (B8a); the helper signs in with the test password
  expect(await signIn(page, email)).toBe("password");
  await setPin(page);
  await expect(page.getByTestId("shell-stockist")).toBeVisible({ timeout: 20_000 });
}

test("a STOCKIST confirms, dispatches and delivers a paid, released trade order with the owner's emailed code, at 360 dp", async ({ page }) => {
  await ensureGatewaySecret();
  const d = await stockistDepot("b8b");
  const confirms = recordGateway(page, "trade-delivery-confirm");
  await signInStockist(page, d.stockist.email);

  // the four tabs, the depot's day on Today
  for (const t of ["today", "orders", "stock", "profile"]) await expect(page.getByTestId(`tabbar-${t}`)).toBeVisible();
  await expect(page.getByTestId("tab-today")).toBeVisible();
  await expect(page.getByTestId("stockist-stat-confirm")).toContainText("1");
  await expectNothingCut(page.getByTestId("tab-today"));

  // Stock: the depot's PureRigin, the 100ml under a carton is low
  await page.getByTestId("tabbar-stock").click();
  await expect(page.getByTestId("stock-state-PURERIGIN-COCONUT-OIL-100ML")).toHaveText(/Low/);
  await expect(page.getByTestId("stock-available-PURERIGIN-COCONUT-OIL-200ML")).toContainText("114");
  await expectNothingCut(page.getByTestId("tab-stock"));

  // Orders: the new order, with no phone anywhere on the card
  await page.getByTestId("tabbar-orders").click();
  const card = page.getByTestId(`trade-new-${d.reference}`);
  await expect(card).toBeVisible({ timeout: 20_000 });
  await expect(card).toContainText(d.shopName);
  await expect(page.getByTestId("tab-orders")).not.toContainText(d.phone);
  await expectNothingCut(page.getByTestId("tab-orders"));

  await page.getByTestId(`trade-confirm-${d.reference}`).click();
  await expect(page.getByTestId(`trade-dispatch-${d.reference}`)).toBeVisible({ timeout: 30_000 });
  await expect.poll(async () => (await tradeState(d.orderId)).status, { timeout: 20_000 }).toBe("CONFIRMED");

  const sentAfter = Date.now() - 1000;
  await page.getByTestId(`trade-tracking-${d.reference}`).locator("input").fill("Rider Musa");
  await page.getByTestId(`trade-dispatch-button-${d.reference}`).click();
  const transit = page.getByTestId(`trade-transit-${d.reference}`);
  await expect(transit).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId(`trade-code-state-${d.reference}`)).toHaveText(/Owner has the code/);
  await expectNothingCut(transit);
  const code = await latestCode(d.owner.email, sentAfter);

  // Call shop: the number is fetched on tap and handed to the dialler (a tel: navigation on the web), never shown
  const contact = page.waitForResponse((r) => r.url().endsWith("/rest/v1/rpc/get_active_delivery_contact"));
  await page.getByTestId(`trade-call-${d.reference}`).click();
  const reply = await contact;
  expect(reply.status()).toBe(200);
  expect(((await reply.json()) as { contact_phone: string }).contact_phone).toBe(d.phone);
  await expect(page.getByTestId(`trade-note-${d.reference}`)).toHaveCount(0);
  await expect(page.getByTestId("tab-orders")).not.toContainText(d.phone);
  const read = await tradeState(d.orderId);
  expect([read.contactReads, read.auditHasPhone]).toEqual([1, false]);

  // a wrong code: the gateway's words, and the field is emptied
  const wrong = code === "000000" ? "111111" : "000000";
  await page.getByTestId(`trade-code-${d.reference}`).locator("input").fill(wrong);
  await page.getByTestId(`trade-deliver-${d.reference}`).click();
  await expect(page.getByTestId(`trade-note-${d.reference}`)).toContainText("That code is not right. 4 tries left.", { timeout: 20_000 });
  await expect(page.getByTestId(`trade-code-${d.reference}`).locator("input")).toHaveValue("");

  // the right one, as a new request with a new key
  await page.getByTestId(`trade-code-${d.reference}`).locator("input").fill(code);
  await page.getByTestId(`trade-deliver-${d.reference}`).click();
  await expect(page.getByTestId(`trade-closed-${d.reference}`)).toContainText("Delivered", { timeout: 20_000 });
  expect(confirms.length).toBe(2);
  expect(new Set(confirms).size).toBe(2);
  expect((await tradeState(d.orderId)).status).toBe("DELIVERED");
});

test("Payout & verification: the first save needs all four, then only last fours are shown, at 360 dp", async ({ page }) => {
  const d = await stockistDepot("b8b-pay");
  await signInStockist(page, d.stockist.email);
  await page.getByTestId("tabbar-profile").click();
  const tab = page.getByTestId("tab-profile");
  await expect(page.getByTestId("payout-on-file")).toHaveText(/Not submitted/, { timeout: 20_000 });
  await expectNothingCut(tab);

  // the first save is refused in the app until all four are there
  await page.getByTestId("payout-input-phone").locator("input").fill("0803 123 4567");
  await page.getByTestId("payout-save").click();
  await expect(page.getByTestId("payout-form-error")).toContainText("The first save needs");

  await page.getByTestId("payout-input-bvn").locator("input").fill("22233344455");
  await page.getByTestId("payout-input-bank").locator("input").fill("058");
  await page.getByTestId("payout-input-account").locator("input").fill("0123456789");
  await page.getByTestId("payout-save").click();
  await expect(page.getByTestId("payout-saved")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("payout-phone")).toHaveText("+2348031234567");
  await expect(page.getByTestId("payout-bvn")).toHaveText("•••• 4455");
  await expect(page.getByTestId("payout-account")).toHaveText("•••• 6789");
  // the typed numbers are gone from the form and never on the screen
  await expect(page.getByTestId("payout-input-bvn").locator("input")).toHaveValue("");
  await expect(tab).not.toContainText("22233344455");
  await expect(tab).not.toContainText("0123456789");
  await expectNothingCut(tab);
});
