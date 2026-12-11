// The steps the B2 and B3 app specs share: the sign-in and the PIN pad. They
// drive the UI only; fixtures come from ./stack.
import { expect, type Page } from "@playwright/test";
import { TEST_PASSWORD, latestCode, warmAuthHooks } from "./stack";

export const PIN = "2580";

/**
 * Signs in the way the person would: "Email me a code" first. Shop owners and
 * POS agents get the code; staff are refused one by the email hook (B8a) and
 * moved to the password step, where the test password signs them in.
 * Returns which way it went.
 */
export async function signIn(page: Page, email: string): Promise<"code" | "password"> {
  // the hooks' workers go cold between tests; boot them just before use
  await warmAuthHooks(1);
  await page.goto("/");
  await expect(page.getByTestId("sign-in-email")).toBeVisible();
  await page.getByLabel("Email", { exact: true }).fill(email);
  const sentAfter = Date.now() - 1000;
  await page.getByTestId("sign-in-send").click();
  // Locally, Auth gives the email hook 5 s and an edge-runtime worker can boot
  // slower; the app then says "busy" (the right answer). Retry that once only:
  // any other failure still fails the test.
  const code = page.getByTestId("sign-in-code");
  const password = page.getByTestId("sign-in-password");
  const failure = page.getByTestId("sign-in-failure");
  await expect(code.or(password).or(failure)).toBeVisible({ timeout: 12_000 });
  if (await failure.isVisible()) {
    await expect(failure).toHaveText("Sign-in is busy. Try again in a moment.");
    await page.getByTestId("sign-in-send").click();
  }
  await expect(code.or(password)).toBeVisible({ timeout: 12_000 });
  if (await password.isVisible()) {
    await signInWithPassword(page);
    return "password";
  }
  await page.getByLabel("Sign-in code").fill(await latestCode(email, sentAfter));
  await page.getByTestId("sign-in-verify").click();
  // verify runs the access-token hook: wait for it to leave the code step
  await expect(code).toBeHidden({ timeout: 12_000 });
  return "code";
}

/** On the password step: the test password, then wait for the step to go. */
export async function signInWithPassword(page: Page, pw = TEST_PASSWORD) {
  const step = page.getByTestId("sign-in-password");
  const failure = page.getByTestId("sign-in-failure");
  const busy = "Sign-in is busy. Try again in a moment.";
  for (let attempt = 0; attempt < 2; attempt++) {
    await page.getByLabel("Password", { exact: true }).fill(pw);
    await page.getByTestId("sign-in-password-submit").click();
    // signed in (the step goes) or refused (a failure shows)
    await expect.poll(async () => !(await step.isVisible()) || (await failure.isVisible()), { timeout: 15_000 }).toBe(true);
    if (!(await step.isVisible())) return;
    // the access-token hook can overrun Auth's 5 s on a cold worker: retry "busy" once only
    if (attempt === 0 && (await failure.textContent()) === busy) continue;
    break;
  }
  await expect(step).toBeHidden({ timeout: 12_000 });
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
