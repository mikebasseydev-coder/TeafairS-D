// The steps the B2 and B3 app specs share: the emailed-code sign-in and the
// PIN pad. They drive the UI only; fixtures come from ./stack.
import { expect, type Page } from "@playwright/test";
import { latestCode, warmAuthHooks } from "./stack";

export const PIN = "2580";

export async function signIn(page: Page, email: string) {
  // the hooks' workers go cold between tests; boot them just before use
  await warmAuthHooks(1);
  await page.goto("/");
  await expect(page.getByTestId("sign-in-email")).toBeVisible();
  await page.getByLabel("Email").fill(email);
  const sentAfter = Date.now() - 1000;
  await page.getByTestId("sign-in-send").click();
  // Locally, Auth gives the email hook 5 s and an edge-runtime worker can boot
  // slower; the app then says "busy" (the right answer). Retry that once only:
  // any other failure still fails the test.
  const code = page.getByTestId("sign-in-code");
  const failure = page.getByTestId("sign-in-failure");
  await expect(code.or(failure)).toBeVisible({ timeout: 12_000 });
  if (await failure.isVisible()) {
    await expect(failure).toHaveText("Sign-in is busy. Try again in a moment.");
    await page.getByTestId("sign-in-send").click();
  }
  await expect(code).toBeVisible({ timeout: 12_000 });
  await page.getByLabel("Sign-in code").fill(await latestCode(email, sentAfter));
  await page.getByTestId("sign-in-verify").click();
  // verify runs the access-token hook: wait for it to leave the code step
  await expect(code).toBeHidden({ timeout: 12_000 });
}

export async function typePin(page: Page, pin: string) {
  const pad = page.getByTestId("pin-pad");
  for (const d of pin) await pad.getByRole("button", { name: d, exact: true }).click();
}

export async function submitPin(page: Page, pin: string) {
  await typePin(page, pin);
  await page.getByTestId("pin-submit").click();
}

/** A membership's first PIN: entered, then confirmed. */
export async function setPin(page: Page, pin = PIN) {
  await expect(page.getByTestId("pin-set")).toBeVisible();
  await submitPin(page, pin);
  await expect(page.getByTestId("pin-confirm")).toBeVisible();
  await submitPin(page, pin);
}

export async function unlock(page: Page, pin = PIN) {
  await expect(page.getByTestId("pin-unlock")).toBeVisible();
  await submitPin(page, pin);
}
