// Slice B4c (user go-ahead 2026-12-04): the ZSA and ASA Today home against
// the local stack. The figures' arithmetic and scope are pgTAP 089's; here:
// the wiring, the tiles and their states, offline and back (the device's
// queue still counts), no shop or contact on screen, the gallery samples, and
// the 360 dp phone with nothing cut.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { SMALL_PHONE, expectNothingCut } from "./support/layout";
import { addAsaMembership, addMembership, createPerson, fieldDay, monveloTerritory } from "./support/stack";

test.describe.configure({ mode: "serial" });

const TILES = ["route", "orders-today", "shops-covered", "holds-today", "queue"];
const SERVER_TILES = ["route", "orders-today", "shops-covered", "holds-today"];

async function expectTilesWhole(view: Locator) {
  for (const t of TILES) await expectNothingCut(view.getByTestId(`tile-${t}`));
}

/** An ACTIVE ASA with a day of work: 2 of 5 stops, two orders (₦142,000), three shops. */
async function asaWithADay(label: string) {
  const manager = await createPerson(`${label}-tm`);
  const { territoryId, areaId } = await monveloTerritory(manager.id, 5000);
  const tm = await addMembership(manager.id, "TM", { territoryId });
  const person = await createPerson(label);
  await addAsaMembership(person.id, territoryId, areaId, tm);
  await fieldDay(person.id, territoryId, { stops: 5, visited: 2, orders: [42000, 100000], shops: 3 });
  return person;
}

async function openToday(page: Page, email: string) {
  await signIn(page, email);
  await setPin(page);
  const tab = page.getByTestId("tab-today");
  await expect(tab.getByTestId("tile-orders-today")).toContainText("₦142,000", { timeout: 20_000 });
  return tab;
}

test("an ASA's Today home reads their day live, offline it shows no figure but the queue, and it reads again when back", async ({ page, context }) => {
  const person = await asaWithADay("b4c-asa");
  const tab = await openToday(page, person.email);

  await expect(tab.getByTestId("today-scope")).toContainText("Your area");
  await expect(tab.getByTestId("today-live-badge")).toHaveText("Live, not cached");
  await expect(tab.getByTestId("today-read")).toContainText("Read");
  await expect(tab.getByTestId("route-progress")).toHaveText("2 of 5");
  await expect(tab.getByTestId("route-status")).toHaveText("In progress");
  await expect(tab.getByTestId("tile-orders-today")).toContainText("2");
  await expect(tab.getByTestId("tile-shops-covered")).toContainText("3");
  await expect(tab.getByTestId("tile-shops-covered")).toContainText("in your territory");
  await expect(tab.getByTestId("tile-holds-today")).toContainText("nothing held");
  await expect(tab.getByTestId("queue-pending")).toHaveText("0");
  // counts only (NDPA): no shop name or phone reaches the screen
  await expect(tab).not.toContainText("PW shop");
  await expect(tab).not.toContainText("+23480");
  await expectTilesWhole(tab);

  await context.setOffline(true);
  await expect(tab.getByTestId("today-read")).toHaveText("Unavailable offline");
  for (const t of SERVER_TILES) await expect(tab.getByTestId(`tile-${t}`)).toContainText("Unavailable offline");
  await expect(tab).not.toContainText("₦142,000");
  // the queue is the device's own: it still counts
  await expect(tab.getByTestId("queue-pending")).toHaveText("0");

  await context.setOffline(false);
  await expect(tab.getByTestId("tile-orders-today")).toContainText("₦142,000", { timeout: 20_000 });
  await expect(tab.getByTestId("route-progress")).toHaveText("2 of 5");
});

test("the gallery opens the B4c samples, each state with separate buttons", async ({ page }) => {
  await page.goto("/gallery");
  await page.getByTestId("open-field-preview").click();
  const preview = page.getByTestId("field-preview");
  await expect(preview.getByTestId("route-progress")).toHaveText("4 of 9");
  await expect(preview.getByTestId("tile-orders-today")).toContainText("₦142,000");
  await expect(preview.getByTestId("queue-attention")).toHaveText("1 needs attention");
  await expect(preview.getByTestId("tile-holds-today")).toContainText("15 min to decide");

  await preview.getByTestId("sample-zsa").click();
  await expect(preview.getByTestId("today-scope")).toHaveText("Your zone · Ekiti");
  await expect(preview.getByTestId("tile-shops-covered")).toContainText("in your zone");

  await preview.getByTestId("state-offline").click();
  for (const t of SERVER_TILES) await expect(preview.getByTestId(`tile-${t}`)).toContainText("Unavailable offline");
  await expect(preview.getByTestId("queue-pending")).toHaveText("3");

  // one slice failing fails its own tile only
  await preview.getByTestId("state-slice").click();
  await expect(preview.getByTestId("tile-orders-today")).toContainText("Could not load");
  await expect(preview.getByTestId("tile-shops-covered")).toContainText("27");
  await expect(preview.getByTestId("route-progress")).toBeVisible();

  await preview.getByTestId("state-noroute").click();
  await expect(preview.getByTestId("tile-route")).toContainText("No route is planned for you today.");
  await expect(preview.getByTestId("tile-route")).not.toContainText("Could not load");

  // separate buttons, 8 dp apart, every one at least 48 dp tall
  const radios = await preview.getByRole("radio").all();
  for (const b of radios) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  const live = (await preview.getByTestId("state-live").boundingBox())!;
  const offline = (await preview.getByTestId("state-offline").boundingBox())!;
  expect(Math.round(offline.x - (live.x + live.width))).toBe(8);
});

// Redmi 14C, 360 dp: every B4c tile title and figure shows whole
test.describe("on a 360 dp phone", () => {
  test.use({ viewport: SMALL_PHONE });

  test("an ASA's live Today tiles and the header show whole", async ({ page }) => {
    const person = await asaWithADay("b4c-360-asa");
    const tab = await openToday(page, person.email);
    await expectNothingCut(page.getByTestId("shell-header"));
    await expectTilesWhole(tab);
  });

  test("every B4c sample shows whole", async ({ page }) => {
    await page.goto("/gallery");
    await page.getByTestId("open-field-preview").click();
    const preview = page.getByTestId("field-preview");
    await expect(preview.getByTestId("tile-route")).toBeVisible();
    for (const role of ["asa", "zsa"]) {
      await preview.getByTestId(`sample-${role}`).click();
      for (const state of ["live", "offline", "slice", "noroute"]) {
        await preview.getByTestId(`state-${state}`).click();
        await expectTilesWhole(preview);
      }
    }
  });
});
