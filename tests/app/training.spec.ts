// Account → Training guide & sandbox (user, 2026-12-15) against the local
// stack, at 360 dp (Redmi 14C) and on a tablet. A premise retailer opens its
// guide from the header's Account sheet: its chain (the DSA above, no team
// below), password + PIN, the steps and guardrails; then practises a shop
// pickup in the sandbox under the SANDBOX banner. Nothing in the sandbox
// reaches the server: no RPC, no gateway call, and no order is written.
import { expect, test, type Page } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { SMALL_PHONE, expectNothingCut } from "./support/layout";
import { premiseDesk, premiseOrderCount } from "./support/stack";

test.setTimeout(180_000);

async function openGuide(page: Page, email: string) {
  expect(await signIn(page, email)).toBe("password");
  await setPin(page);
  await expect(page.getByTestId("shell-reseller")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("shell-account").click();
  await page.getByTestId("account-training").click();
  await expect(page.getByTestId("training-role")).toHaveText("Premise retailer", { timeout: 20_000 });
}

test.describe("at 360 dp", () => {
  test.use({ viewport: SMALL_PHONE });

  test("a premise retailer reads its guide and practises a shop pickup; nothing is sent", async ({ page }) => {
    const d = await premiseDesk("trn");
    await openGuide(page, d.retailer.email);
    await expect(page.getByTestId("training-upline")).toContainText("Direct Sales Agent");
    await expect(page.getByTestId("training-downline")).toContainText("No team");
    await expect(page.getByTestId("training-auth")).toContainText("Email and password, then your 4-digit PIN");
    await expect(page.getByTestId("training-steps")).toContainText("Book");
    await expect(page.getByTestId("training-guardrails")).toContainText("Customers pay Teafair directly");
    await expectNothingCut(page.getByTestId("training-chain"));

    // from here on, nothing may reach the server
    const writes: string[] = [];
    page.on("request", (r) => {
      if (/\/rest\/v1\/rpc\/|\/functions\/v1\//.test(r.url()) && r.method() === "POST") writes.push(new URL(r.url()).pathname);
    });
    await page.getByTestId("training-start-sandbox").click();
    await expect(page.getByTestId("sandbox-banner")).toContainText("SANDBOX — NO LIVE STOCK OR MONEY MOVED");
    await expect(page.getByTestId("sandbox-progress")).toContainText("1 of 3");

    // a wrong answer explains and holds; the right one moves on
    await page.getByTestId("sandbox-option-1").click();
    await expect(page.getByTestId("sandbox-feedback")).toContainText("Not quite");
    await expect(page.getByTestId("sandbox-next")).toBeDisabled();
    await page.getByTestId("sandbox-option-0").click();
    await expect(page.getByTestId("sandbox-feedback")).toContainText("Right");
    await expectNothingCut(page.getByTestId("sandbox-step"));
    await page.getByTestId("sandbox-next").click();
    await expect(page.getByTestId("sandbox-progress")).toContainText("2 of 3");
    await page.getByTestId("sandbox-option-0").click();
    await page.getByTestId("sandbox-next").click();
    await page.getByTestId("sandbox-option-0").click();
    await page.getByTestId("sandbox-next").click();
    await expect(page.getByTestId("sandbox-done")).toContainText("No live stock or money moved");
    await expect(page.getByTestId("sandbox-banner")).toBeVisible();
    await expectNothingCut(page.getByTestId("sandbox-done"));

    await page.getByTestId("sandbox-finish").click();
    await expect(page.getByTestId("training-chain")).toBeVisible();
    expect(writes).toEqual([]);
    expect(await premiseOrderCount(d.retailer.id)).toBe(0);
  });
});

test.describe("on a tablet", () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test("the guide and the sandbox fit", async ({ page }) => {
    const d = await premiseDesk("trnt");
    await openGuide(page, d.retailer.email);
    await expectNothingCut(page.getByTestId("training-sandbox"));
    await page.getByTestId("training-start-sandbox").click();
    await expectNothingCut(page.getByTestId("sandbox-step"));
  });
});
