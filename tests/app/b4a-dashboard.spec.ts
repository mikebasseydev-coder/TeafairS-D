// Slice B4a (user approval 2026-12-03): the live field-manager home and the
// read-only summary, read through `dashboard-read` against the local stack
// (like b2 and b3). The figures of a fresh person are zeros; this proves the
// wiring, the tiles and their states, not the arithmetic (pgTAP 087 does).
//
// Not here: the DSA home (a DSA needs a reporting line; its tabs are a unit
// test), and Redis (the API env drops UPSTASH_REDIS_*, so every read is a miss;
// the cache is proven by the gateway's Deno tests).
import { expect, test } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { addMembership, createPerson } from "./support/stack";

test.describe.configure({ mode: "serial" });

const MANAGER_TILES = ["sales", "pipeline", "dispatch", "waiting", "lowstock", "tickets", "team"];

test("a ZSM's home shows the seven tiles, live, and the period buttons refetch", async ({ page }) => {
  const person = await createPerson("b4a-zsm");
  await addMembership(person.id, "ZSM");
  await signIn(page, person.email);
  await setPin(page);

  await expect(page.getByTestId("tab-home")).toBeVisible();
  await expect(page.getByTestId("dashboard-updated")).toContainText("Updated", { timeout: 20_000 });
  for (const t of MANAGER_TILES) await expect(page.getByTestId(`tile-${t}`)).toBeVisible();
  await expect(page.getByTestId("tile-sales")).toContainText("₦0");
  await expect(page.getByTestId("tile-sales")).not.toContainText("Could not load");
  await expect(page.getByTestId("dashboard-context")).toContainText("Zonal sales manager");
  await expect(page.getByTestId("read-only-badge")).toHaveCount(0);

  // separate period buttons; the chosen one is announced as selected
  await page.getByTestId("bucket-7d").click();
  await expect(page.getByTestId("bucket-7d")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("dashboard-updated")).toContainText("Updated", { timeout: 20_000 });
  await expect(page.getByTestId("card-trend")).toContainText("7 days");
  await expect(page.getByTestId("card-reps")).toContainText("No field reps in your scope yet.");
});

test("a TENANT_ADMIN's summary is the same figures, read-only, with no 'Waiting on you'", async ({ page }) => {
  const person = await createPerson("b4a-admin");
  await addMembership(person.id, "TENANT_ADMIN");
  await signIn(page, person.email);
  await setPin(page);

  await expect(page.getByTestId("tab-summary")).toBeVisible();
  await expect(page.getByTestId("dashboard-updated")).toContainText("Updated", { timeout: 20_000 });
  await expect(page.getByTestId("read-only-badge")).toBeVisible();
  await expect(page.getByTestId("tile-waiting")).toHaveCount(0);
  for (const t of ["sales", "pipeline", "dispatch", "lowstock", "tickets", "team"]) await expect(page.getByTestId(`tile-${t}`)).toBeVisible();
  await expect(page.getByTestId("card-web")).toBeVisible();
});

test("offline: every tile says 'Unavailable offline' with no figure, and the home refetches when back", async ({ page, context }) => {
  const person = await createPerson("b4a-offline");
  await addMembership(person.id, "ZSM");
  await signIn(page, person.email);
  await setPin(page);
  await expect(page.getByTestId("dashboard-updated")).toContainText("Updated", { timeout: 20_000 });
  await expect(page.getByTestId("tile-sales")).toContainText("₦0");

  // the device's own state (expo-network), not a failed request: on the Redmi,
  // adb reverse keeps the stack reachable with Airplane Mode on
  await context.setOffline(true);
  await expect(page.getByTestId("dashboard-updated")).toHaveText("Unavailable offline");
  for (const t of MANAGER_TILES) await expect(page.getByTestId(`tile-${t}`)).toContainText("Unavailable offline");
  await expect(page.getByTestId("tile-sales")).not.toContainText("₦");
  await expect(page.getByTestId("card-trend")).toHaveCount(0);
  await expect(page.getByTestId("card-reps")).toHaveCount(0);

  await context.setOffline(false);
  await expect(page.getByTestId("dashboard-updated")).toContainText("Updated", { timeout: 20_000 });
  await expect(page.getByTestId("tile-sales")).toContainText("₦0");
});
