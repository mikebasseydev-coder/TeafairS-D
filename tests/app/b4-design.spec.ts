// The B4a–B4d dashboards in the Deliveries design language (user, 2026-12-05),
// checked on the gallery samples at 360 dp (Redmi 14C): one screen title with
// its status pill and no second heading; previews' sample and state rows and
// the period choices as one-line pill strips; tile heads with count chips
// and notes; tone bars along a tile's top that match its words (amber
// "Unavailable offline", red "Could not load"); nothing cut.
import { expect, test, type Locator, type Page } from "@playwright/test";
import { SMALL_PHONE, cutElements } from "./support/layout";

test.use({ viewport: SMALL_PHONE });

/** The tone of each tile's top bar, by tile testID. */
async function bars(region: Locator): Promise<Record<string, string>> {
  return region.evaluate((root) => {
    const out: Record<string, string> = {};
    root.querySelectorAll('[data-testid$="-accent"]').forEach((el) => {
      out[el.getAttribute("data-testid")!.replace(/-accent$/, "")] = el.getAttribute("data-tone") ?? "?";
    });
    return out;
  });
}

/** Every pill strip in the region: one line each, 36 dp pills in 48 dp targets. */
async function expectStrips(region: Locator, prefixes: string[]) {
  for (const p of prefixes) {
    const strip = region.getByTestId(`${p}-strip`);
    await expect(strip).toBeVisible();
    for (const r of await strip.getByRole("radio").all()) {
      expect((await r.boundingBox())!.height).toBeGreaterThanOrEqual(48);
      expect(Math.round((await r.locator(":scope > div").first().boundingBox())!.height)).toBe(36);
    }
  }
}

async function openPreview(page: Page, route: string, id: string) {
  await page.goto(`/${route}`);
  const preview = page.getByTestId(id);
  await expect(preview).toBeVisible();
  return preview;
}

test("B4c Today: one title with its live pill, strips, tone bars, nothing cut", async ({ page }) => {
  const preview = await openPreview(page, "field-preview", "field-preview");
  await expectStrips(preview, ["sample", "state"]);
  await expect(preview.getByRole("heading")).toHaveCount(1);
  await expect(preview.getByRole("heading")).toHaveText("Today");
  await expect(preview.getByTestId("today-live-badge")).toHaveText("Live, not cached");
  expect(await cutElements(preview)).toEqual([]);

  await preview.getByTestId("state-offline").click();
  await expect(preview.getByTestId("today-live-badge")).toHaveText("Offline");
  const off = await bars(preview);
  for (const t of ["tile-route", "tile-orders-today", "tile-shops-covered"]) {
    expect(off[t]).toBe("warning");
    await expect(preview.getByTestId(t)).toContainText("Unavailable offline");
  }
  // the queue is the phone's own: offline it still shows its count (amber while something waits to send)
  await expect(preview.getByTestId("tile-queue")).not.toContainText("Unavailable offline");
  await expect(preview.getByTestId("queue-pending")).toBeVisible();

  await preview.getByTestId("state-slice").click();
  expect((await bars(preview))["tile-orders-today"]).toBe("danger");
  await expect(preview.getByTestId("tile-orders-today")).toContainText("Could not load");
  expect(await cutElements(preview)).toEqual([]);
});

test("B4d Restock: count chips and notes in the tile heads, green while an order is on its way", async ({ page }) => {
  const preview = await openPreview(page, "restock-preview", "restock-preview");
  await expectStrips(preview, ["state"]);
  await expect(preview.getByRole("heading")).toHaveCount(1);
  await expect(preview.getByRole("heading")).toHaveText("Restock");
  const again = await preview.locator('[data-testid^="again-"]').count();
  await expect(preview.getByTestId("tile-buy-again-count")).toHaveText(String(again));
  await expect(preview.getByTestId("tile-buy-again-note")).toHaveText("today's price");
  const invoices = await preview.locator('[data-testid^="invoice-"]').count();
  await expect(preview.getByTestId("tile-invoices-count")).toHaveText(String(invoices));
  expect((await bars(preview))["tile-active-orders"]).toBe("success");
  expect(await cutElements(preview)).toEqual([]);

  await preview.getByTestId("state-offline").click();
  expect((await bars(preview))["tile-active-orders"]).toBe("warning");
  await expect(preview.getByTestId("tile-buy-again-count")).toHaveCount(0);
});

test("B4b Monvelo: each sample has one title, the period strip, and red for overdue", async ({ page }) => {
  const preview = await openPreview(page, "monvelo-preview", "monvelo-preview");
  for (const which of ["field", "tm", "portfolio"]) {
    await preview.getByTestId(`sample-${which}`).click();
    await expectStrips(preview, which === "field" ? ["sample", "state"] : ["sample", "state", "period"]);
    await expect(preview.getByRole("heading")).toHaveCount(1);
    expect(await cutElements(preview)).toEqual([]);
  }
  // the portfolio: Open requests counts its open statuses; overdue reads red with its badge
  const open = await preview.locator('[data-testid^="pipeline-"]').count();
  await expect(preview.getByTestId("tile-pipeline-count")).toHaveText(String(open));
  const b = await bars(preview);
  if (b["tile-overdue"]) expect(b["tile-overdue"]).toBe("danger");
  await preview.getByTestId("state-offline").click();
  await expect(preview.getByTestId("live-badge")).toHaveText("Offline");
  expect((await bars(preview))["tile-exposure"]).toBe("warning");
});

test("B4a dashboard sample: the period strip and the tone bars, nothing cut", async ({ page }) => {
  const preview = await openPreview(page, "dashboard-preview", "dashboard");
  await expectStrips(preview, ["bucket"]);
  for (const b of ["today", "7d"]) {
    const pill = preview.getByTestId(`bucket-${b}`);
    if (await pill.count()) await pill.click();
    expect(await cutElements(preview.getByTestId("dashboard-bento"))).toEqual([]);
  }
  const tones = await bars(preview);
  for (const tone of Object.values(tones)) expect(["warning", "danger", "success"]).toContain(tone);
});
