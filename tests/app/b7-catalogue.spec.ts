// Slice B7 (2026-12-06) against the local stack: the trade catalogue and the
// field checkout. An ASA builds an order of whole packs and cartons at 360 dp,
// picks the shop and Transfer on delivery, places it offline, and it lands
// once on reconnect; Monvelo shows the shop's own reason; no shop phone
// reaches the app. A shop owner orders for their own shop from Restock at
// 360 dp, the shop already chosen, and the order names the territory's TM
// (2026-12-08). The samples at 360 dp with nothing cut (the Monvelo consent
// step among them), and two columns on a tablet. Scope
// and the replies' contents are pgTAP 094's; the arithmetic is the unit tests'.
import { expect, test, type Page } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { SMALL_PHONE, expectNothingCut } from "./support/layout";
import { addAsaMembership, addMembership, catalogueTerritory, createPerson, shopOrderAgents, shopOrders } from "./support/stack";

test.describe.configure({ mode: "serial" });

const PR200 = "PURERIGIN-COCONUT-OIL-200ML";
const PR100 = "PURERIGIN-COCONUT-OIL-100ML";

/** An ASA of a fresh catalogue territory (reporting to its TM), signed in past the PIN, on the Orders tab. */
async function asaOnOrders(page: Page, label: string) {
  const asa = await createPerson(`${label}-asa`);
  const tm = await createPerson(`${label}-tm`);
  const t = await catalogueTerritory(label, asa.id);
  const tmTu = await addMembership(tm.id, "TM", { territoryId: t.territoryId });
  await addAsaMembership(asa.id, t.territoryId, t.areaId, tmTu);
  await signIn(page, asa.email);
  await setPin(page);
  await expect(page.getByTestId("tabbar-orders")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("tabbar-orders").click();
  await expect(page.getByTestId(`product-${PR200}`)).toBeVisible({ timeout: 20_000 });
  return { asa, ...t };
}

test("an ASA orders 2 cartons and a pack at 360 dp, offline, and it lands once with Transfer on delivery", async ({ page, context }) => {
  await page.setViewportSize(SMALL_PHONE);
  const replies: string[] = [];
  page.on("response", async (r) => {
    if (/\/rest\/v1\/rpc\/(get_trade_catalogue|get_field_order_shops)$/.test(r.url())) replies.push(await r.text());
  });
  const placed: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/rest/v1/rpc/place_trade_order") && r.method() === "POST") placed.push(r.postDataJSON() as Record<string, unknown>);
  });
  const { shopId, shopName, phone } = await asaOnOrders(page, "b7-order");
  const tab = page.getByTestId("tab-orders");

  // the shelf: PureRigin with its size, stock, trade price and the carton photo
  await expect(tab.getByTestId("catalogue-title")).toHaveText("Order");
  await expect(tab.getByTestId(`product-${PR200}-size`)).toHaveText("200ml");
  await expect(tab.getByTestId(`product-${PR200}-stock`)).toContainText("In stock");
  await expect(tab.getByTestId(`product-${PR100}-stock`)).toContainText("Low stock");
  await expect(tab.getByTestId(`product-${PR200}-price`)).toHaveText("₦12,000");
  await tab.getByTestId(`product-${PR200}-unit-carton`).click();
  await expect(tab.getByTestId(`product-${PR200}-size`)).toHaveText("Carton · 200ml × 12");
  await expect(tab.getByTestId(`product-${PR200}-price`)).toHaveText("₦48,000");
  await expect(tab.getByTestId(`product-${PR200}-thumb-img`)).toHaveAttribute("aria-label", /carton/);

  // steps of whole cartons and packs; the bar keeps the total
  await tab.getByTestId(`product-${PR200}-stepper-plus`).click();
  await tab.getByTestId(`product-${PR200}-stepper-plus`).click();
  await tab.getByTestId(`product-${PR100}-stepper-plus`).click();
  await expect(tab.getByTestId(`product-${PR200}-in-cart`)).toHaveText("In cart: 2 cartons · 24 units");
  await expect(page.getByTestId("cart-bar-items")).toHaveText("3 items · 30 units");
  await expect(page.getByTestId("cart-bar-total")).toHaveText("₦111,000");
  // 18 bottles of 100ml: a fourth pack of 6 does not fit
  await tab.getByTestId(`product-${PR100}-stepper-plus`).click();
  await tab.getByTestId(`product-${PR100}-stepper-plus`).click();
  await expect(tab.getByTestId(`product-${PR100}-stepper-plus`)).toBeDisabled();
  await tab.getByTestId(`product-${PR100}-stepper-minus`).click();
  await tab.getByTestId(`product-${PR100}-stepper-minus`).click();
  await expect(page.getByTestId("cart-bar-total")).toHaveText("₦111,000");
  await expectNothingCut(tab.getByTestId(`product-${PR200}`));

  // the shop, from the sheet: name and address, never a phone
  await tab.getByTestId("order-shop").click();
  await page.getByTestId(`shop-option-${shopId}`).click();
  await expect(page.getByTestId("shop-sheet")).toBeHidden();
  await expect(tab.getByTestId("order-shop-name")).toHaveText(shopName);
  expect(replies.length).toBeGreaterThan(1);
  for (const r of replies) expect(r).not.toContain(phone.slice(-8));
  await expect(page.getByText(phone.slice(-8))).toHaveCount(0);

  // the review: lines, the total, and how the shop pays
  await page.getByTestId("cart-bar").click();
  const cart = page.getByTestId("cart");
  await expect(cart.getByTestId("cart-total")).toHaveText("₦111,000", { timeout: 20_000 });
  await expect(cart.getByTestId(`cart-line-${PR200}-words`)).toHaveText("2 cartons · 24 units");
  // a shop with no owner account cannot be onboarded (2026-12-08); every other shop can
  await expect(cart.getByTestId("settle-MONVELO")).toContainText("the shop has no owner account", { timeout: 20_000 });
  await expect(cart.getByTestId("settle-MONVELO")).toBeDisabled();
  await cart.getByTestId("settle-TRANSFER_ON_DELIVERY").click();
  await expectNothingCut(cart);

  // offline: it queues, nothing reaches the database
  await context.setOffline(true);
  await expect(cart.getByTestId("cart-status")).toHaveText("Offline · it will queue");
  await cart.getByTestId("cart-submit").click();
  await expect(page.getByTestId("cart-queued")).toContainText(`Order for ${shopName} is in the queue`);
  await expect(page.getByTestId("cart-queued-status")).toHaveText("Queued");
  expect(await shopOrders(shopId)).toEqual([]);

  // back online: placed once, with the key made at enqueue on every try
  await context.setOffline(false);
  await expect.poll(async () => (await shopOrders(shopId)).length, { timeout: 40_000 }).toBe(1);
  // the confirmation follows the order's own entry (Redmi, 2026-12-10)
  await expect(page.getByTestId("cart-queued-status")).toHaveText("Sent", { timeout: 20_000 });
  await expect(page.getByTestId("cart-queued")).toContainText(`Order for ${shopName} is placed`);
  expect(await shopOrders(shopId)).toEqual([{ settlement_method: "TRANSFER_ON_DELIVERY", total_amount: "111000.00", channel: "FIELD_SALES" }]);
  expect(new Set(placed.map((b) => b.p_idempotency_key)).size).toBe(1);
  expect(placed[0]).toMatchObject({
    p_shop_id: shopId,
    p_lines: [{ sku_code: PR100, qty: 6 }, { sku_code: PR200, qty: 24 }],
    p_territory_id: null,
    p_settlement: "TRANSFER_ON_DELIVERY",
  });

  // the cart starts afresh for the next order
  await page.getByTestId("cart-new-order").click();
  await expect(page.getByTestId("cart-bar")).toHaveCount(0);
});

test("a shop owner orders for their own shop from Restock at 360 dp, offline from the saved shelf, and the order names the territory's TM", async ({ page, context }) => {
  await page.setViewportSize(SMALL_PHONE);
  const placed: Record<string, unknown>[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/rest/v1/rpc/place_trade_order") && r.method() === "POST") placed.push(r.postDataJSON() as Record<string, unknown>);
  });
  const owner = await createPerson("b7-owner");
  const tm = await createPerson("b7-owner-tm");
  await addMembership(owner.id, "RETAIL_SHOP_OWNER");
  const t = await catalogueTerritory("b7-owner", owner.id, owner.id);
  await addMembership(tm.id, "TM", { territoryId: t.territoryId });
  await signIn(page, owner.email);
  await setPin(page);
  await expect(page.getByTestId("tabbar-restock")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("tabbar-restock").click();
  await page.getByTestId("restock-browse").click();

  // the shelf orders: steppers, and the owner's one shop already chosen
  const shelf = page.getByTestId("catalogue-owner");
  await expect(shelf.getByTestId("catalogue-title")).toHaveText("Order", { timeout: 20_000 });
  await expect(shelf.getByTestId("catalogue-read-only")).toHaveCount(0);
  await expect(shelf.getByTestId("order-shop-name")).toHaveText(t.shopName, { timeout: 20_000 });
  await shelf.getByTestId("brand-Purerigin").click();
  await shelf.getByTestId(`product-${PR200}-unit-carton`).click();
  await shelf.getByTestId(`product-${PR200}-stepper-plus`).click();
  await expect(page.getByTestId("cart-bar-total")).toHaveText("₦48,000");
  await expectNothingCut(shelf.getByTestId(`product-${PR200}`));
  await expect(page.getByText(t.phone.slice(-8))).toHaveCount(0);

  // the review online: the shop, and Monvelo's consent step for a shop not yet in Monvelo,
  // whatever the hour (the cutoff or the supply day never hide it, 2026-12-09)
  await page.getByTestId("cart-bar").click();
  const cart = page.getByTestId("cart");
  await expect(cart.getByTestId("cart-total")).toHaveText("₦48,000", { timeout: 20_000 });
  await expect(cart.getByTestId("cart-shop")).toContainText(t.shopName);
  await cart.getByTestId("settle-MONVELO").click();
  const step = cart.getByTestId("monvelo-onboarding");
  await expect(step).toContainText("First, your Monvelo consent", { timeout: 20_000 });
  await expect(step.getByTestId("monvelo-onboarding-words")).toContainText("registered Monvelo partners");
  await expect(step.getByTestId("monvelo-onboarding-agree")).toBeVisible();
  await expect(cart.getByTestId("cart-submit")).toBeDisabled();
  await expectNothingCut(cart);
  await cart.getByTestId("settle-CASH_ON_DELIVERY").click();

  // Airplane Mode: the saved shelf, the cart kept, and the order queued on the phone
  await cart.getByTestId("cart-back").click();
  await page.getByTestId("catalogue-owner").getByTestId("catalogue-back").click();
  await expect(page.getByTestId("tab-restock")).toBeVisible();
  await context.setOffline(true);
  await page.getByTestId("restock-browse").click();
  const saved = page.getByTestId("catalogue-owner");
  await expect(saved.getByTestId("catalogue-saved")).toContainText("Prices and stock as read at", { timeout: 20_000 });
  await expect(saved.getByTestId("order-shop-name")).toHaveText(t.shopName);
  await expect(page.getByTestId("cart-bar-total")).toHaveText("₦48,000");
  await page.getByTestId("cart-bar").click();
  await expect(cart.getByTestId("cart-status")).toHaveText("Offline · it will queue");
  await expect(cart.getByTestId("settle-MONVELO")).toBeDisabled();
  await cart.getByTestId("cart-submit").click();
  await expect(page.getByTestId("cart-queued")).toContainText(`Order for ${t.shopName} is in the queue`);
  await expect(page.getByTestId("cart-queued-offline")).toContainText("Offline — will send when connected");
  expect(await shopOrders(t.shopId)).toEqual([]);
  await expectNothingCut(page.getByTestId("cart"));

  // back online: placed once
  await context.setOffline(false);
  await expect.poll(async () => (await shopOrders(t.shopId)).length, { timeout: 40_000 }).toBe(1);
  await expect(page.getByTestId("cart-queued-status")).toHaveText("Sent", { timeout: 20_000 });
  await expect(page.getByTestId("cart-queued")).toContainText(`Order for ${t.shopName} is placed`);
  await expect(page.getByTestId("cart-queued-offline")).toHaveCount(0);
  expect(await shopOrders(t.shopId)).toEqual([{ settlement_method: "CASH_ON_DELIVERY", total_amount: "48000.00", channel: "FIELD_SALES" }]);
  // the territory's TM is accountable; the owner placed it
  expect(await shopOrderAgents(t.shopId)).toEqual([{ teafair_agent_id: tm.id, placed_by: owner.id }]);
  expect(placed[0]).toMatchObject({ p_shop_id: t.shopId, p_lines: [{ sku_code: PR200, qty: 12 }], p_settlement: "CASH_ON_DELIVERY" });

  await page.getByTestId("cart-new-order").click();
  await expect(page.getByTestId("cart-bar")).toHaveCount(0);
});

test("an ASA sees the owner's-code consent step for an owned shop not yet in Monvelo (2026-12-09)", async ({ page }) => {
  await page.setViewportSize(SMALL_PHONE);
  const asa = await createPerson("b7-consent-asa");
  const tm = await createPerson("b7-consent-tm");
  const owner = await createPerson("b7-consent-owner");
  const t = await catalogueTerritory("b7-consent", asa.id, owner.id);
  const tmTu = await addMembership(tm.id, "TM", { territoryId: t.territoryId });
  await addAsaMembership(asa.id, t.territoryId, t.areaId, tmTu);
  await signIn(page, asa.email);
  await setPin(page);
  await page.getByTestId("tabbar-orders").click();
  const tab = page.getByTestId("tab-orders");
  await expect(tab.getByTestId(`product-${PR200}`)).toBeVisible({ timeout: 20_000 });
  await tab.getByTestId(`product-${PR200}-stepper-plus`).click();
  await tab.getByTestId("order-shop").click();
  await page.getByTestId(`shop-option-${t.shopId}`).click();
  // the sheet must be gone first, or it swallows the cart bar's tap (flaked twice, 2026-12-10)
  await expect(page.getByTestId("shop-sheet")).toBeHidden();
  await expect(tab.getByTestId("order-shop-name")).toHaveText(t.shopName);
  await page.getByTestId("cart-bar").click();
  const cart = page.getByTestId("cart");
  await expect(cart.getByTestId("settle-MONVELO")).toContainText("The shop's consent first", { timeout: 20_000 });
  await cart.getByTestId("settle-MONVELO").click();
  const step = cart.getByTestId("monvelo-onboarding");
  await expect(step).toContainText("First, the owner's Monvelo consent");
  await expect(step.getByTestId("monvelo-onboarding-send")).toHaveText(/Email the owner a code/);
  await expect(cart.getByTestId("cart-why")).toHaveText("Give the shop's Monvelo consent above, then place the order.");
  await expect(cart.getByTestId("cart-submit")).toBeDisabled();
  // no owner address on screen before a code is sent, and never a phone
  await expect(step).not.toContainText("@");
  await expect(page.getByText(t.phone.slice(-8))).toHaveCount(0);
  await expectNothingCut(cart);
});

test("the gallery's catalogue samples, nothing cut at 360 dp, 48 dp targets", async ({ page }) => {
  await page.setViewportSize(SMALL_PHONE);
  await page.goto("/gallery");
  await expect(page.getByTestId("catalogue-previews")).toContainText("Catalogue previews");
  await page.getByTestId("open-catalogue-preview").click();
  const preview = page.getByTestId("catalogue-preview");
  for (const s of ["shelf", "saved", "owner", "consent", "unavailable", "cart", "queued"]) {
    await page.getByTestId(`state-${s}`).click();
    await expectNothingCut(preview);
  }
  await page.getByTestId("state-shelf").click();
  for (const b of await preview.getByTestId(/-stepper-(plus|minus)$/).all()) {
    const box = await b.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(48);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(48);
  }
  await page.getByTestId("state-saved").click();
  await expect(preview.getByTestId("catalogue-saved")).toContainText("Prices and stock as read at");
  await page.getByTestId("state-cart").click();
  await preview.getByTestId("settle-MONVELO").click();
  await expect(preview.getByTestId("monvelo-checkout")).toContainText("of ₦200,000 room");
  // the selected way to pay has the dark fill of a selected pill (user, 2026-12-07)
  const fill = (id: string, child: boolean) =>
    page.getByTestId(id).evaluate((el, c) => getComputedStyle((c ? el.firstElementChild : el) as Element).backgroundColor, child);
  expect(await fill("settle-MONVELO", false)).toBe(await fill("state-cart", true));
  await expectNothingCut(preview);

  // a shop not onboarded yet: Monvelo is chosen, the consent comes first, the order waits (2026-12-08)
  await page.getByTestId("state-consent").click();
  const step = preview.getByTestId("monvelo-onboarding");
  await expect(step).toContainText("First, your Monvelo consent");
  await expect(step.getByTestId("monvelo-onboarding-words")).toContainText("registered Monvelo partners");
  await expect(step.getByTestId("monvelo-area-00000000-0000-4000-8000-0000000000a1")).toBeVisible();
  await expect(preview.getByTestId("cart-why")).toHaveText("Give the shop's Monvelo consent above, then place the order.");
  await expect(preview.getByTestId("cart-submit")).toBeDisabled();
  await step.getByTestId("monvelo-onboarding-agree").click();
  await expect(step.getByTestId("monvelo-onboarding-error")).toContainText("No connection");
  await expectNothingCut(preview);
});

test("on a tablet the shelf has two columns", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto("/catalogue-preview");
  const a = await page.getByTestId(`product-${PR200}`).boundingBox();
  const b = await page.getByTestId(`product-${PR100}`).boundingBox();
  expect(a && b).toBeTruthy();
  expect(Math.abs((a?.y ?? 0) - (b?.y ?? 1))).toBeLessThan(2);
  expect((b?.x ?? 0) > (a?.x ?? 0) + (a?.width ?? 0) - 1).toBe(true);
  await expectNothingCut(page.getByTestId("catalogue-preview"));
});
