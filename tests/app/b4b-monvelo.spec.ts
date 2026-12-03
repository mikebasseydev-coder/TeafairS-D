// Slice B4b (user go-ahead 2026-12-03): the live, uncached Monvelo
// dashboards against the local stack. The TM's figures come from one FUNDED
// financing in a territory made for the test; the arithmetic, the scopes and
// the masking are pgTAP 088's. Here: the wiring, the tiles and their states,
// offline and back, the period buttons, the read-only tab, a tenant without
// Monvelo, and the gallery samples.
import { expect, test } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { SUREACH_TENANT_ID, addAsaMembership, addMembership, createPerson, monveloTerritory } from "./support/stack";

test.describe.configure({ mode: "serial" });

const PORTFOLIO_TILES = ["exposure", "overdue", "refund", "pipeline", "period", "pledged", "lenders"];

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
