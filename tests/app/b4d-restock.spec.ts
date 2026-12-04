// Slice B4d (user go-ahead 2026-12-04): the shop owner's restock home against
// the local stack, and the two shell cleanups. The figures' arithmetic, scope
// and tenant isolation are pgTAP 090's; here: the wiring, the tiles and their
// states, offline and back, no shop or buyer contact and no code on screen,
// the Restock tab for a POS agent only with a shop, the gallery's "Dashboard
// previews", the PIN gate's Sign out, and 360 dp with nothing cut.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { SMALL_PHONE, expectNothingCut } from "./support/layout";
import { addMembership, createPerson, shopWithOrders, testTerritory } from "./support/stack";

test.describe.configure({ mode: "serial" });

const TILES = ["active-orders", "delivery-code", "buy-again", "invoices"];
const SERVER_TILES = TILES;

async function expectTilesWhole(view: Locator) {
  for (const t of TILES) await expectNothingCut(view.getByTestId(`tile-${t}`));
}

/** An ACTIVE shop owner whose shop has one order on its way and one delivered. */
async function ownerWithOrders(label: string) {
  const person = await createPerson(label);
  await addMembership(person.id, "RETAIL_SHOP_OWNER");
  await shopWithOrders(person.id, await testTerritory());
  return person;
}

async function openRestock(page: Page, email: string) {
  await signIn(page, email);
  await setPin(page);
  const tab = page.getByTestId("tab-restock");
  await expect(tab.getByTestId("tile-active-orders")).toContainText("₦48,000", { timeout: 20_000 });
  return tab;
}

test("a shop owner opens on Restock: the order on its way live, buy again and invoices cached, no contact and no code", async ({ page, context }) => {
  const person = await ownerWithOrders("b4d-owner");
  const tab = await openRestock(page, person.email);

  await expect(page.getByTestId("tabbar-restock")).toBeVisible();
  await expect(tab.getByTestId("restock-shops")).toHaveText("Your 1 shop");
  await expect(tab.getByTestId("restock-live-badge")).toHaveText("Live, not cached");
  await expect(tab.getByTestId("active-count")).toHaveText("1");
  await expect(tab.getByTestId("tile-active-orders")).toContainText("On its way");
  await expect(tab.getByTestId("tile-active-orders")).toContainText("2 lines");
  // the cached read goes through restock-read, whose first boot can be slow locally
  await expect(tab.getByTestId("tile-buy-again")).toContainText("Purerigin Coconut Oil", { timeout: 20_000 });
  await expect(tab.getByTestId("tile-buy-again")).toContainText("Ask your field agent to reorder.");
  await expect(tab.getByTestId("restock-updated")).toContainText("Updated");
  await expect(tab.getByTestId("tile-invoices")).toContainText("₦12,000");
  await expect(tab.getByTestId("tile-invoices")).toContainText("paid");
  // Monvelo's tile: either no code waiting, or Monvelo off for the brand
  await expect(tab.getByTestId("tile-delivery-code")).toContainText(/No code waiting|not switched on/);
  // NDPA: no shop name or phone; never a six-digit code
  await expect(tab).not.toContainText("PW owner shop");
  await expect(tab).not.toContainText("+23481");
  expect(await tab.innerText()).not.toMatch(/\b\d{6}\b/);
  await expectTilesWhole(tab);

  await context.setOffline(true);
  await expect(tab.getByTestId("restock-read")).toHaveText("Unavailable offline");
  for (const t of SERVER_TILES) await expect(tab.getByTestId(`tile-${t}`)).toContainText("Unavailable offline");
  await expect(tab).not.toContainText("₦48,000");

  await context.setOffline(false);
  await expect(tab.getByTestId("tile-active-orders")).toContainText("₦48,000", { timeout: 40_000 });
  await expect(tab.getByTestId("tile-invoices")).toContainText("₦12,000", { timeout: 70_000 });
});

test("a POS agent who owns a shop gets Restock, last", async ({ page }) => {
  const territory = await testTerritory();
  const withShop = await createPerson("b4d-pos-shop");
  await addMembership(withShop.id, "POS_AGENT", { territoryId: territory });
  await shopWithOrders(withShop.id, territory);
  await signIn(page, withShop.email);
  await setPin(page);
  await expect(page.getByTestId("tabbar-restock")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("tabbar-restock").click();
  await expect(page.getByTestId("tab-restock").getByTestId("tile-active-orders")).toContainText("₦48,000", { timeout: 20_000 });
});

test("a POS agent with no shop keeps codes and lookup only", async ({ page }) => {
  const territory = await testTerritory();
  const noShop = await createPerson("b4d-pos-none");
  await addMembership(noShop.id, "POS_AGENT", { territoryId: territory });
  await signIn(page, noShop.email);
  await setPin(page);
  await expect(page.getByTestId("tabbar-codes")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("tabbar-restock")).toHaveCount(0);
});

test("a stale session is never a trap: Sign out beside Try again on the not-a-member screen", async ({ page }) => {
  // After a database reset or an ended membership, the app's stored session
  // still names the tenant and the database refuses it (42501). The browser
  // run keeps no session across a reload, so the refusal is given to the PIN
  // status read here, exactly as PostgREST sends it.
  await page.route("**/rest/v1/rpc/get_my_pin_status", (route) =>
    route.fulfill({
      status: 403,
      contentType: "application/json",
      body: JSON.stringify({ code: "42501", message: "not an active member of the selected tenant", details: null, hint: null }),
    }),
  );
  const person = await createPerson("b4d-stale");
  await addMembership(person.id, "RETAIL_SHOP_OWNER");
  await signIn(page, person.email);
  const gate = page.getByTestId("pin-gate");
  await expect(gate.getByTestId("pin-load-error")).toContainText("Not an active member of the selected tenant", { timeout: 20_000 });
  const retry = (await gate.getByTestId("pin-retry").boundingBox())!;
  const out = (await gate.getByTestId("pin-sign-out").boundingBox())!;
  expect(retry.height).toBeGreaterThanOrEqual(48);
  expect(out.height).toBeGreaterThanOrEqual(48);
  expect(Math.round(out.x - (retry.x + retry.width))).toBe(8);
  await gate.getByTestId("pin-sign-out").click();
  await expect(page.getByTestId("sign-in-email")).toBeVisible({ timeout: 20_000 });
});

test("the gallery's Dashboard previews open the restock samples, each state with separate buttons", async ({ page }) => {
  await page.goto("/gallery");
  const section = page.getByTestId("dashboard-previews");
  await expect(section).toContainText("Dashboard previews");
  await expect(section).not.toContainText(/B4/);
  await section.getByTestId("open-restock-preview").click();
  const preview = page.getByTestId("restock-preview");
  await expect(preview).not.toContainText(/B4/);
  await expect(preview.getByTestId("active-count")).toHaveText("4");
  await expect(preview.getByTestId("tile-active-orders")).toContainText("and 1 more");
  await expect(preview.getByTestId("code-waiting")).toHaveText("A code is waiting in your email");
  await expect(preview.getByTestId("restock-updated")).toHaveText("Updated 40 s ago");

  await preview.getByTestId("state-offline").click();
  for (const t of SERVER_TILES) await expect(preview.getByTestId(`tile-${t}`)).toContainText("Unavailable offline");

  await preview.getByTestId("state-slice").click();
  await expect(preview.getByTestId("tile-buy-again")).toContainText("Could not load");
  await expect(preview.getByTestId("tile-invoices")).toContainText("₦108,000");

  await preview.getByTestId("state-empty").click();
  await expect(preview.getByTestId("tile-active-orders")).toContainText("Nothing on its way.");
  await expect(preview.getByTestId("code-none")).toHaveText("No code waiting");
  await expect(preview.getByTestId("tile-buy-again")).toContainText("Nothing ordered yet.");

  const radios = await preview.getByRole("radio").all();
  for (const b of radios) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  const live = (await preview.getByTestId("state-live").boundingBox())!;
  const offline = (await preview.getByTestId("state-offline").boundingBox())!;
  expect(Math.round(offline.x - (live.x + live.width))).toBe(8);
});

// Redmi 14C, 360 dp: every B4d tile title, name and figure shows whole
test.describe("on a 360 dp phone", () => {
  test.use({ viewport: SMALL_PHONE });

  test("a shop owner's live restock tiles and the header show whole", async ({ page }) => {
    const person = await ownerWithOrders("b4d-360-owner");
    const tab = await openRestock(page, person.email);
    await expect(tab.getByTestId("tile-invoices")).toContainText("₦12,000", { timeout: 20_000 });
    await expectNothingCut(page.getByTestId("shell-header"));
    await expectTilesWhole(tab);
  });

  test("every restock sample shows whole", async ({ page }) => {
    await page.goto("/gallery");
    await page.getByTestId("open-restock-preview").click();
    const preview = page.getByTestId("restock-preview");
    await expect(preview.getByTestId("tile-active-orders")).toBeVisible();
    for (const state of ["live", "offline", "slice", "empty"]) {
      await preview.getByTestId(`state-${state}`).click();
      await expectTilesWhole(preview);
    }
  });
});
