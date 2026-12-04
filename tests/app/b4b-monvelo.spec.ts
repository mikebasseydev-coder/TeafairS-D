// Slice B4b (user go-ahead 2026-12-03): the live, uncached Monvelo
// dashboards against the local stack. The TM's figures come from one FUNDED
// financing in a territory made for the test; the arithmetic, the scopes and
// the masking are pgTAP 088's. Here: the wiring, the tiles and their states,
// offline and back, the period buttons, the read-only tab, a tenant without
// Monvelo, and the gallery samples.
import { expect, test, type Locator } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { SMALL_PHONE, expectNothingCut } from "./support/layout";
import { SUREACH_TENANT_ID, addAsaMembership, addMembership, createPerson, monveloTerritory } from "./support/stack";

test.describe.configure({ mode: "serial" });

const PORTFOLIO_TILES = ["exposure", "overdue", "refund", "pipeline", "period", "pledged", "lenders"];
const FIELD_TILES = ["holds", "shops", "pipeline", "pledged", "recruits", "nominations", "pairings"];

/** Each tile of a view, title and figures whole: no ellipsis, clamp or clipping. */
async function expectTilesWhole(view: Locator, tiles: readonly string[]) {
  for (const t of tiles) {
    await expect(view.getByTestId(`tile-${t}-title`)).toBeVisible();
    await expectNothingCut(view.getByTestId(`tile-${t}`));
  }
}

test("a TM reads the territory's book live, offline it shows no figure, and it reads again when back", async ({ page, context }) => {
  const person = await createPerson("b4b-tm");
  const { territoryId } = await monveloTerritory(person.id, 12345);
  await addMembership(person.id, "TM", { territoryId });
  await signIn(page, person.email);
  await setPin(page);
  await page.getByTestId("tabbar-monvelo").click();

  const tab = page.getByTestId("tab-monvelo");
  await expect(tab.getByTestId("tile-exposure")).toContainText("₦12,345", { timeout: 20_000 });
  await expect(tab.getByTestId("live-badge")).toHaveText("Live, not cached");
  await expect(tab.getByTestId("monvelo-read")).toContainText("Read");
  await expect(tab.getByTestId("tile-pipeline")).toContainText("Funded");
  await expect(tab.getByTestId("tile-lenders")).toContainText("Lender 1");
  await expect(tab.getByTestId("tile-lenders")).toContainText("names withheld");
  await expect(tab.getByTestId("tile-field-agents")).toContainText("No ZSA or ASA");
  await expectTilesWhole(tab, [...PORTFOLIO_TILES, "field-agents"]);

  // the period buttons are separate buttons and read again
  await tab.getByTestId("period-7").click();
  await expect(tab.getByTestId("period-7")).toHaveAttribute("aria-checked", "true");
  await expect(tab.getByTestId("tile-exposure")).toContainText("₦12,345");

  await context.setOffline(true);
  await expect(tab.getByTestId("monvelo-read")).toHaveText("Unavailable offline");
  for (const t of PORTFOLIO_TILES) await expect(tab.getByTestId(`tile-${t}`)).toContainText("Unavailable offline");
  await expect(tab.getByTestId("tile-field-agents")).toContainText("Unavailable offline");
  await expect(tab).not.toContainText("₦12,345");

  await context.setOffline(false);
  await expect(tab.getByTestId("tile-exposure")).toContainText("₦12,345", { timeout: 20_000 });
});

test("an ASA reads the field dashboard of their area", async ({ page }) => {
  const manager = await createPerson("b4b-asa-tm");
  const { territoryId, areaId } = await monveloTerritory(manager.id, 5000);
  const tmMembership = await addMembership(manager.id, "TM", { territoryId });
  const person = await createPerson("b4b-asa");
  await addAsaMembership(person.id, territoryId, areaId, tmMembership);
  await signIn(page, person.email);
  await setPin(page);
  await page.getByTestId("tabbar-monvelo").click();

  const tab = page.getByTestId("tab-monvelo");
  await expect(tab.getByTestId("monvelo-scope")).toContainText("Your area", { timeout: 20_000 });
  await expect(tab.getByTestId("tile-holds")).toContainText("0");
  await expect(tab.getByTestId("tile-pipeline")).toContainText("Funded");
  await expect(tab.getByTestId("tile-shops")).toContainText("0");
  await expect(tab.getByTestId("tile-recruits")).toContainText("0");
  await expectTilesWhole(tab, FIELD_TILES);
});

test("a TENANT_ADMIN reads the tenant's portfolio in its own tab, read-only", async ({ page }) => {
  const person = await createPerson("b4b-admin");
  await monveloTerritory(person.id, 777);
  await addMembership(person.id, "TENANT_ADMIN");
  await signIn(page, person.email);
  await setPin(page);
  await expect(page.getByTestId("tabbar-summary")).toBeVisible();
  await page.getByTestId("tabbar-monvelo").click();

  const tab = page.getByTestId("tab-monvelo");
  await expect(tab.getByTestId("monvelo-scope")).toContainText("every territory", { timeout: 20_000 });
  await expect(tab.getByTestId("read-only-badge")).toHaveText("Read only");
  await expect(tab.getByTestId("tile-exposure")).toContainText("₦");
  await expect(tab.getByTestId("card-territories")).toContainText("PW Monvelo");
  await expectTilesWhole(tab, PORTFOLIO_TILES);
  await expectNothingCut(tab.getByTestId("card-territories"));
});

test("a brand without Monvelo sees that it is not switched on", async ({ page }) => {
  const person = await createPerson("b4b-off");
  await addMembership(person.id, "TENANT_ADMIN", { tenantId: SUREACH_TENANT_ID });
  await signIn(page, person.email);
  await setPin(page);
  await page.getByTestId("tabbar-monvelo").click();
  await expect(page.getByTestId("monvelo-off")).toContainText("Monvelo is not switched on", { timeout: 20_000 });
});

test("the gallery opens the B4b samples, each state with separate buttons", async ({ page }) => {
  await page.goto("/gallery");
  await page.getByTestId("open-monvelo-preview").click();
  const preview = page.getByTestId("monvelo-preview");
  await expect(preview.getByTestId("tile-exposure")).toContainText("₦1,689,000");
  await expect(preview.getByTestId("tile-lenders")).toContainText("Lender 1");
  await preview.getByTestId("state-offline").click();
  await expect(preview.getByTestId("tile-exposure")).toContainText("Unavailable offline");
  await preview.getByTestId("state-slice").click();
  await expect(preview.getByTestId("tile-lenders")).toContainText("Could not load");
  await expect(preview.getByTestId("tile-exposure")).toContainText("₦1,689,000");
  await preview.getByTestId("sample-field").click();
  await preview.getByTestId("state-live").click();
  await expect(preview.getByTestId("tile-holds")).toContainText("15 min to decide");
  await preview.getByTestId("sample-tm").click();
  await expect(preview.getByTestId("tile-field-agents")).toContainText("Adaeze Okafor");
  // every button in the sample rows is at least 48 dp tall
  for (const b of await preview.getByRole("radio").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(48);
});

// Redmi 14C, 360 dp (user, 2026-12-03): the tenant name and every B4b tile
// title and figure show whole, never an ellipsis, a clamp or a clipped box.
test.describe("on a 360 dp phone", () => {
  test.use({ viewport: SMALL_PHONE });

  test("the header shows Sureach Nigeria Limited whole, with Switch and Account as separate buttons", async ({ page }) => {
    const person = await createPerson("b4b-360-header");
    await addMembership(person.id, "TENANT_ADMIN", { tenantId: SUREACH_TENANT_ID });
    await addMembership(person.id, "ZSM", { primary: false });
    await signIn(page, person.email);
    await setPin(page);
    await expect(page.getByTestId("shell-tenant")).toHaveText("Sureach Nigeria Limited", { timeout: 20_000 });
    await expectNothingCut(page.getByTestId("shell-header"));
    const sw = (await page.getByTestId("shell-switch").boundingBox())!;
    const acc = (await page.getByTestId("shell-account").boundingBox())!;
    expect(Math.round(acc.x - (sw.x + sw.width))).toBe(8);
    expect(sw.height).toBeGreaterThanOrEqual(48);
    expect(acc.height).toBeGreaterThanOrEqual(48);
    // the name has its own line, under the buttons, never beside or under one
    const name = (await page.getByTestId("shell-tenant").boundingBox())!;
    expect(name.y).toBeGreaterThanOrEqual(sw.y + sw.height);
  });

  test("a TM's live tiles show whole", async ({ page }) => {
    const person = await createPerson("b4b-360-tm");
    const { territoryId } = await monveloTerritory(person.id, 1_234_567);
    await addMembership(person.id, "TM", { territoryId });
    await signIn(page, person.email);
    await setPin(page);
    await page.getByTestId("tabbar-monvelo").click();
    const tab = page.getByTestId("tab-monvelo");
    await expect(tab.getByTestId("tile-pipeline")).toContainText("Funded", { timeout: 20_000 });
    await expectNothingCut(page.getByTestId("shell-header"));
    await expectTilesWhole(tab, [...PORTFOLIO_TILES, "field-agents"]);
  });

  test("every B4b sample view's tiles show whole, Open requests included", async ({ page }) => {
    await page.goto("/gallery");
    await page.getByTestId("open-monvelo-preview").click();
    const preview = page.getByTestId("monvelo-preview");
    await expect(preview.getByTestId("tile-pipeline")).toBeVisible();
    const views = [
      ["portfolio", PORTFOLIO_TILES],
      ["tm", [...PORTFOLIO_TILES, "field-agents"]],
      ["field", FIELD_TILES],
    ] as const;
    for (const [sample, tiles] of views) {
      await preview.getByTestId(`sample-${sample}`).click();
      await preview.getByTestId("state-live").click();
      await expect(preview.getByTestId("tile-pipeline-title")).toHaveText("Open requests");
      await expectTilesWhole(preview, tiles);
    }
    // all nine open statuses (Redmi 14C, 2026-12-03): the last row keeps the
    // tile's full bottom padding, so Android text rounding cannot clip it
    await preview.getByTestId("sample-portfolio").click();
    const pipeline = preview.getByTestId("tile-pipeline");
    await expect(pipeline.locator('[data-testid^="pipeline-"]')).toHaveCount(9);
    const tile = (await pipeline.boundingBox())!;
    const last = (await pipeline.getByTestId("pipeline-REFUND_DUE").boundingBox())!;
    expect(tile.y + tile.height - (last.y + last.height)).toBeGreaterThanOrEqual(16);
  });
});
