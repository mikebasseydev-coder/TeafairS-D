// Slice B8a (user 2026-12-11): staff sign in with a password; shop owners and
// POS agents keep the emailed code; a first or forgotten password is set with
// a reset code; a staff session that did not start with a password acts on
// nothing. Against the local stack, like B2.
import { expect, test } from "@playwright/test";
import { setPin, signIn, signInWithPassword } from "./support/flows";
import { addMembership, codeSessionFor, createPerson, invite, latestCode, testTerritory, warmAuthHooks } from "./support/stack";

test.describe.configure({ mode: "serial" });

test("staff asking for a code are moved to the password step, then sign in and reach the PIN", async ({ page }) => {
  const person = await createPerson("b8a-tm");
  await addMembership(person.id, "TM", { territoryId: await testTerritory() });
  await warmAuthHooks(1);
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(person.email);
  await page.getByTestId("sign-in-send").click();
  await expect(page.getByTestId("sign-in-password")).toBeVisible({ timeout: 12_000 });
  await expect(page.getByTestId("sign-in-notice")).toContainText("This account signs in with a password.");

  // a wrong password is named, and the field is cleared
  await page.getByLabel("Password", { exact: true }).fill("not-the-password-1");
  await page.getByTestId("sign-in-password-submit").click();
  await expect(page.getByTestId("sign-in-failure")).toContainText("That email and password do not match.");
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");

  await signInWithPassword(page);
  await setPin(page);
  await expect(page.getByTestId("tab-home")).toBeVisible();
});

test("staff go straight to the password from the email step", async ({ page }) => {
  const person = await createPerson("b8a-direct");
  await addMembership(person.id, "ZSM");
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(person.email);
  await page.getByTestId("sign-in-with-password").click();
  await expect(page.getByTestId("sign-in-password")).toBeVisible();
  await signInWithPassword(page);
  await setPin(page);
  await expect(page.getByTestId("tab-home")).toBeVisible();
});

test("a first or forgotten password is set with the emailed reset code, then signs in", async ({ page }) => {
  const person = await createPerson("b8a-reset");
  await addMembership(person.id, "ZSM");
  await warmAuthHooks(1);
  await page.goto("/");
  await page.getByLabel("Email", { exact: true }).fill(person.email);
  await page.getByTestId("sign-in-with-password").click();
  const sentAfter = Date.now() - 1000;
  await page.getByTestId("sign-in-reset-start").click();
  // a cold hook worker overruns Auth's 5 s: the app says busy; retry that once only
  const reset = page.getByTestId("sign-in-reset");
  const failure = page.getByTestId("sign-in-failure");
  await expect(reset.or(failure)).toBeVisible({ timeout: 12_000 });
  if (await failure.isVisible()) {
    await expect(failure).toHaveText("Sign-in is busy. Try again in a moment.");
    await page.getByTestId("sign-in-reset-start").click();
  }
  await expect(reset).toBeVisible({ timeout: 12_000 });

  // a weak or mismatched password is refused before anything is sent
  await page.getByLabel("Reset code").fill(await latestCode(person.email, sentAfter));
  await page.getByLabel("New password", { exact: true }).fill("short1");
  await page.getByLabel("Confirm password", { exact: true }).fill("short1");
  await page.getByTestId("sign-in-reset-submit").click();
  await expect(page.getByTestId("sign-in-input-error")).toHaveText("Use at least 12 characters.");
  await page.getByLabel("New password", { exact: true }).fill("Teafair-new-2026");
  await page.getByLabel("Confirm password", { exact: true }).fill("Teafair-new-2027");
  await page.getByTestId("sign-in-reset-submit").click();
  await expect(page.getByTestId("sign-in-input-error")).toHaveText("The two passwords do not match.");

  await page.getByLabel("Confirm password", { exact: true }).fill("Teafair-new-2026");
  await page.getByTestId("sign-in-reset-submit").click();
  await expect(page.getByTestId("sign-in-reset")).toBeHidden({ timeout: 15_000 });
  await setPin(page);
  await expect(page.getByTestId("tab-home")).toBeVisible();
});

test("a first-time invitee sets a password, sees the invitation, accepts, and reaches the PIN with no dead end", async ({ page }) => {
  const person = await createPerson("b8a-invitee");
  await invite(person.id);
  await warmAuthHooks(1);
  await page.goto("/");
  // the email step tells a first-timer what to tap
  await expect(page.getByTestId("sign-in-first-time")).toContainText("First time here?");
  await page.getByLabel("Email", { exact: true }).fill(person.email);
  await page.getByTestId("sign-in-with-password").click();
  await expect(page.getByTestId("sign-in-first-password-hint")).toContainText("No password yet");
  const sentAfter = Date.now() - 1000;
  await page.getByTestId("sign-in-reset-start").click();
  const reset = page.getByTestId("sign-in-reset");
  const failure = page.getByTestId("sign-in-failure");
  await expect(reset.or(failure)).toBeVisible({ timeout: 12_000 });
  if (await failure.isVisible()) {
    await expect(failure).toHaveText("Sign-in is busy. Try again in a moment.");
    await page.getByTestId("sign-in-reset-start").click();
  }
  await expect(reset).toBeVisible({ timeout: 12_000 });
  await page.getByLabel("Reset code").fill(await latestCode(person.email, sentAfter));
  await page.getByLabel("New password", { exact: true }).fill("Teafair-first-2026");
  await page.getByLabel("Confirm password", { exact: true }).fill("Teafair-first-2026");
  await page.getByTestId("sign-in-reset-submit").click();

  // the invitation, never "No access yet", before and after the accept
  await expect(page.getByTestId("onboarding")).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId("onboarding")).toContainText("Your manager added you");
  await page.getByTestId("invitation-TEAFAIR").getByTestId("invitation-accept").click();
  const noAccess = page.getByTestId("access-no-access");
  const pinGate = page.getByTestId("pin-set");
  await expect(noAccess.or(pinGate)).toBeVisible({ timeout: 15_000 });
  await expect(noAccess).toHaveCount(0);
  await setPin(page);
  // invite() adds a TENANT_ADMIN: its home is the read-only dashboard, with no tabs
  await expect(page.getByRole("button", { name: "Account" })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Read only")).toBeVisible();
  await expect(noAccess).toHaveCount(0);
});

test("a shop owner keeps the emailed code", async ({ page }) => {
  const person = await createPerson("b8a-owner");
  await addMembership(person.id, "RETAIL_SHOP_OWNER");
  expect(await signIn(page, person.email)).toBe("code");
});

test("a staff session that did not start with a password gets no tenant and acts on nothing", async () => {
  const person = await createPerson("b8a-stripped");
  await addMembership(person.id, "ZSM");
  const s = await codeSessionFor(person.email);
  expect(s.setupRequired).toBe(true);
  expect(s.tenantIds).toEqual([]);
  expect(s.rpcCode).toBe("42501");
});
