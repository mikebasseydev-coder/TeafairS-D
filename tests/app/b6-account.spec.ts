// Slice B6 (user go-ahead 2026-12-05) against the local stack: the manager
// Account and the Action Inbox for the ZSM, TM and ASA, opened from the
// header's Account button without a sixth tab. A TM sees their identity,
// credential, footprint and Monvelo count, and no phone number reaches the
// app; the inbox shows unread and read updates, a new one arrives through
// realtime, and Mark all read goes through the queue once; the display name
// is refused as the database refuses it and saved; a DSA keeps the sheet;
// the samples at 360 dp with nothing cut. Scope and the replies' contents
// are pgTAP 093's; the parsing and the words are the unit tests'.
import { expect, test, type Page, type Request } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { SMALL_PHONE, cutElements, expectNothingCut } from "./support/layout";
import { addMembership, createPerson, notify, profileName, setProfile, testTerritory, unreadCount } from "./support/stack";

test.describe.configure({ mode: "serial" });

/** A TM in the test territory with a known name and a phone on the profile, signed in past the PIN. */
async function tmSignedIn(page: Page, label: string) {
  const tm = await createPerson(label);
  await addMembership(tm.id, "TM", { territoryId: await testTerritory() });
  const phone = `+23480${String(Date.now()).slice(-8)}`;
  await setProfile(tm.id, "Tunde Bakare", phone);
  await signIn(page, tm.email);
  await setPin(page);
  await expect(page.getByTestId("tab-home")).toBeVisible({ timeout: 20_000 });
  return { ...tm, phone };
}

/** The bodies of every call to an RPC, in order. */
function recordRpc(page: Page, name: string): Record<string, unknown>[] {
  const seen: Record<string, unknown>[] = [];
  page.on("request", (r: Request) => {
    if (r.url().endsWith(`/rest/v1/rpc/${name}`) && r.method() === "POST") seen.push(r.postDataJSON() as Record<string, unknown>);
  });
  return seen;
}

test("a TM opens Account from the header: identity, credential and footprint, no sixth tab and no phone", async ({ page }) => {
  await page.setViewportSize(SMALL_PHONE);
  const replies: string[] = [];
  page.on("response", async (r) => {
    if (r.url().endsWith("/rest/v1/rpc/get_manager_account")) replies.push(await r.text());
  });
  const tm = await tmSignedIn(page, "b6-tm-account");
  await notify(tm.id, { kind: "SUPPORT_TICKET_ACTIVITY", title: "New support message", body: "Ticket TK-4H7QW2 needs a reply.", reference: "TK-4H7QW2" });

  // the bar keeps the TM's five tabs; Account is the header button
  expect(await page.getByTestId(/^tabbar-/).count()).toBeLessThanOrEqual(5);
  await page.getByTestId("shell-account").click();
  const account = page.getByTestId("account");
  await expect(account).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("account-name")).toHaveText("Tunde Bakare");
  await expect(page.getByTestId("account-email")).toHaveText(tm.email);
  await expect(page.getByTestId("account-role-pill")).toHaveText("TM");
  await expect(page.getByTestId("account-tenant-pill")).toHaveText("TEAFAIR");
  await expect(page.getByTestId("account-scope")).toHaveText("Territory manager · Playwright territory");
  await expect(page.getByTestId("credential-name")).toHaveText("Tunde Bakare");
  await expect(page.getByTestId("credential-verified")).toContainText("Verified live by Teafair at");
  await expect(page.getByTestId("stat-decisions")).toContainText("Approvals");
  await expect(page.getByTestId("stat-team")).toContainText("Team");
  await expect(page.getByTestId("account-inbox-count")).toHaveText("1");
  await expectNothingCut(account);

  // the phone on the profile never reaches the app
  expect(replies.length).toBeGreaterThan(0);
  const digits = tm.phone.slice(-8);
  for (const r of replies) expect(r).not.toContain(digits);
  await expect(page.getByText(digits)).toHaveCount(0);

  // Back lands on Home
  await page.getByTestId("account-back").click();
  await expect(page.getByTestId("tab-home")).toBeVisible();
});

test("the inbox: unread and read states, a new update through realtime, Mark all read queued once", async ({ page }) => {
  await page.setViewportSize(SMALL_PHONE);
  const marks = recordRpc(page, "mark_notifications_read");
  const tm = await tmSignedIn(page, "b6-tm-inbox");
  const hold = await notify(tm.id, {
    kind: "MONVELO_HOLD",
    title: "Monvelo claim held for you",
    body: "Request MV-K7M2QXBA is blocked only by the exposure cap.",
    reference: "MV-K7M2QXBA",
    expiresAt: new Date(Date.now() + 12 * 60_000),
  });
  const ticket = await notify(tm.id, { kind: "SUPPORT_TICKET_ACTIVITY", title: "New support message", body: "Ticket TK-4H7QW2 needs a reply." });
  // another tenant's row and a tenant-less row never show here
  await notify(tm.id, { kind: "CHAT_MESSAGE", title: "Elsewhere", body: "x", tenantId: null });

  await page.getByTestId("shell-account").click();
  await page.getByTestId("account-inbox").click();
  await expect(page.getByTestId("inbox")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId(`inbox-item-${hold}`)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("inbox-subtitle")).toHaveText("2 new updates");
  await expect(page.getByTestId(`inbox-unread-${hold}`)).toBeVisible();
  await expect(page.getByTestId(`inbox-expiry-${hold}`)).toContainText("Decide by");
  await expect(page.getByText("Elsewhere")).toHaveCount(0);

  // a new update arrives without a reload, well inside the 60 s fallback poll
  const started = Date.now();
  const late = await notify(tm.id, { kind: "DELIVERY_LOCKED", title: "Delivery code locked", body: "Order TF-B3N8TZ needs a ZSM to resend its delivery code." });
  await expect(page.getByTestId(`inbox-item-${late}`)).toBeVisible({ timeout: 20_000 });
  expect(Date.now() - started).toBeLessThan(20_000);
  await expect(page.getByTestId("inbox-subtitle")).toHaveText("3 new updates");

  // the filter shows one kind
  await page.getByTestId("filter-delivery").click();
  await expect(page.getByTestId(`inbox-item-${late}`)).toBeVisible();
  await expect(page.getByTestId(`inbox-item-${hold}`)).toHaveCount(0);
  await page.getByTestId("filter-all").click();

  // Mark all read: every card turns read at once, one queued call lands, the database agrees
  await page.getByTestId("inbox-mark-all").click();
  for (const id of [hold, ticket, late]) await expect(page.getByTestId(`inbox-unread-${id}`)).toHaveCount(0);
  await expect(page.getByTestId("inbox-subtitle")).toHaveText("All caught up");
  await expect.poll(() => unreadCount(tm.id), { timeout: 30_000 }).toBe(0);
  expect(marks).toHaveLength(1);
  expect(marks[0].p_ids).toBeNull();
  await expect(page.getByTestId("inbox-mark-all")).toBeDisabled();

  // back to Account: the badge is gone
  await page.getByTestId("inbox-back").click();
  await expect(page.getByTestId("account")).toBeVisible();
  await expect(page.getByTestId("account-inbox-count")).toHaveCount(0, { timeout: 20_000 });
});

test("the display name: refused like the database refuses it, then saved", async ({ page }) => {
  const tm = await tmSignedIn(page, "b6-tm-name");
  await page.getByTestId("shell-account").click();
  await page.getByTestId("account-name-edit-open").click();
  const field = page.getByTestId("account-name-field").getByRole("textbox");
  await field.fill("Tunde 0803");
  await page.getByTestId("account-name-save").click();
  await expect(page.getByTestId("account-name-edit")).toContainText("A name has no digits or @.");
  await field.fill("Tunde  Adebayo ");
  await page.getByTestId("account-name-save").click();
  await expect(page.getByTestId("account-name")).toHaveText("Tunde Adebayo", { timeout: 20_000 });
  await expect(page.getByTestId("credential-name")).toHaveText("Tunde Adebayo");
  expect(await profileName(tm.id)).toBe("Tunde Adebayo");
});

test("a DSA keeps the account sheet; only the ZSM, TM and ASA get the screen", async ({ page }) => {
  const zsm = await createPerson("b6-dsa-zsm");
  const reportsTo = await addMembership(zsm.id, "ZSM");
  const dsa = await createPerson("b6-dsa");
  await addMembership(dsa.id, "DSA", { territoryId: await testTerritory(), reportsTo });
  await signIn(page, dsa.email);
  await setPin(page);
  await expect(page.getByTestId("tab-home")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("shell-account").click();
  await expect(page.getByTestId("account-sheet")).toBeVisible();
  await expect(page.getByTestId("account")).toHaveCount(0);
});

test("360 dp: the Account samples for each role and state, with nothing cut", async ({ page }) => {
  await page.setViewportSize(SMALL_PHONE);
  await page.goto("/account-preview");
  for (const st of ["zsm", "tm", "asa", "editing", "offline", "error"]) {
    await page.getByTestId(`state-${st}`).click();
    await expectNothingCut(page.getByTestId("account-preview"));
  }
  // the edit control says what it does (Redmi report 2026-12-06): the pen, "Edit" under it, one 48 dp target
  await page.getByTestId("state-tm").click();
  const edit = page.getByTestId("account-name-edit-open");
  await expect(edit).toHaveText("Edit");
  await expect(edit).toHaveAccessibleName("Edit name");
  const box = (await edit.boundingBox())!;
  expect(box.height).toBeGreaterThanOrEqual(48);
  expect(box.width).toBeGreaterThanOrEqual(48);
  // the identity row stays one row: the edit control sits level with the avatar
  const avatar = (await page.getByTestId("account-avatar").boundingBox())!;
  expect(box.y).toBeLessThan(avatar.y + avatar.height);
  // the role pill and the tenant pill share one line, in one frame (Redmi report 2026-12-06)
  const role = (await page.getByTestId("account-role-pill").boundingBox())!;
  const tenant = (await page.getByTestId("account-switch-pill").boundingBox())!;
  expect(Math.abs(role.y + role.height / 2 - (tenant.y + tenant.height / 2))).toBeLessThan(1);
  expect(Math.round(tenant.height)).toBe(Math.round(role.height));
  expect(tenant.x).toBeGreaterThan(role.x + role.width);
  // the theme pills: the same frame, one row, the theme in use selected (the TM's default here)
  const pills = await Promise.all(["standard", "daylight", "dark"].map(async (t) => (await page.getByTestId(`theme-${t}-pill`).boundingBox())!));
  for (const b of pills) {
    expect(Math.abs(b.y - pills[0].y)).toBeLessThan(1);
    expect(Math.round(b.height)).toBe(Math.round(role.height));
  }
  for (const t of ["standard", "daylight", "dark"]) expect((await page.getByTestId(`theme-${t}`).boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await expect(page.getByTestId("theme-daylight")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("theme-default-note")).toHaveText("Your role's default (Daylight)");
  await page.getByTestId("theme-dark").click();
  await expect(page.getByTestId("theme-dark")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByTestId("theme-daylight")).toHaveAttribute("aria-checked", "false");
  await page.getByTestId("theme-default").click();
  await expect(page.getByTestId("theme-daylight")).toHaveAttribute("aria-checked", "true");
  expect(await cutElements(page.getByTestId("account-theme"))).toEqual([]);
  // the web has no top inset: the status bar band renders nothing there
  await expect(page.getByTestId("status-bar-band")).toHaveCount(0);
  await page.getByTestId("state-zsm").click();
  await expect(page.getByTestId("account-role-pill")).toHaveText("ZSM");
  await expect(page.getByTestId("account-scope")).toContainText("Lagos and Ogun zones");
  await expect(page.getByTestId("stat-decisions")).toContainText("2 more you oversee");
  await page.getByTestId("state-asa").click();
  await expect(page.getByTestId("account-role-pill")).toHaveText("ASA");
  await expect(page.getByTestId("stat-team")).toContainText("Your reps");
  await expect(page.getByTestId("account-queue-badge")).toHaveText(/needs attention/);
  // the three footprint cells share one row, each at least 96 dp tall
  const cells = await Promise.all(["stat-shops", "stat-decisions", "stat-team"].map(async (id) => (await page.getByTestId(id).boundingBox())!));
  expect(Math.max(...cells.map((c) => c.y)) - Math.min(...cells.map((c) => c.y))).toBeLessThan(1);
  for (const c of cells) expect(c.height).toBeGreaterThanOrEqual(96);
  // every action row is a 56 dp target or taller
  for (const id of ["account-portfolio", "account-inbox", "account-queue", "account-change-pin", "sign-out"]) {
    expect((await page.getByTestId(id).boundingBox())!.height).toBeGreaterThanOrEqual(56);
  }
  await page.getByTestId("state-offline").click();
  await expect(page.getByTestId("account-offline")).toBeVisible();
  await expect(page.getByTestId("account-credential")).toHaveCount(0);
});

test("360 dp: the Inbox samples, unread against read, with nothing cut", async ({ page }) => {
  await page.setViewportSize(SMALL_PHONE);
  await page.goto("/inbox-preview");
  for (const st of ["live", "read", "offline", "error", "empty"]) {
    await page.getByTestId(`state-${st}`).click();
    await expectNothingCut(page.getByTestId("inbox-preview"));
  }
  await page.getByTestId("state-live").click();
  const unread = "b6f00000-0000-4000-8000-000000000001";
  const read = "b6f00000-0000-4000-8000-000000000004";
  await expect(page.getByTestId(`inbox-unread-${unread}`)).toBeVisible();
  await expect(page.getByTestId(`inbox-unread-${read}`)).toHaveCount(0);
  // unread and read look different: the ground and the border
  const style = (id: string) =>
    page.getByTestId(`inbox-item-${id}`).evaluate((el) => {
      const s = getComputedStyle(el);
      return { bg: s.backgroundColor, border: s.borderTopWidth };
    });
  const u = await style(unread);
  const r = await style(read);
  expect(u.bg).not.toBe(r.bg);
  expect(u.border).toBe("2px");
  expect(r.border).toBe("1px");
  await expect(page.getByTestId("inbox-subtitle")).toHaveText("3 new updates");
  // opening one marks it read; Mark all read clears the rest
  await page.getByTestId(`inbox-item-${unread}`).click();
  await expect(page.getByTestId(`inbox-unread-${unread}`)).toHaveCount(0);
  await expect(page.getByTestId("inbox-subtitle")).toHaveText("2 new updates");
  await page.getByTestId("inbox-mark-all").click();
  await expect(page.getByTestId("inbox-subtitle")).toHaveText("All caught up");
  await expect(page.getByTestId("inbox-mark-all")).toBeDisabled();
  expect((await page.getByTestId("inbox-mark-all").boundingBox())!.height).toBeGreaterThanOrEqual(48);
});

for (const route of ["account", "inbox"]) {
  test(`360 dp: the ${route} preview's state pills never wrap`, async ({ page }) => {
    await page.setViewportSize(SMALL_PHONE);
    await page.goto(`/${route}-preview`);
    const strip = page.getByTestId("state-strip");
    await expect(strip).toBeVisible();
    const radios = await strip.getByRole("radio").all();
    expect(radios.length).toBeGreaterThanOrEqual(5);
    for (const r of radios) {
      expect((await r.boundingBox())!.height).toBeGreaterThanOrEqual(48);
      expect(Math.round((await r.locator(":scope > div").first().boundingBox())!.height)).toBe(36);
    }
    expect(await cutElements(page.getByTestId(`${route}-preview`))).toEqual([]);
  });
}

test("the gallery opens both samples", async ({ page }) => {
  await page.goto("/gallery");
  await page.getByTestId("open-account-preview").click();
  await expect(page.getByTestId("account-preview")).toBeVisible();
  await page.goto("/gallery");
  await page.getByTestId("open-inbox-preview").click();
  await expect(page.getByTestId("inbox-preview")).toBeVisible();
});
