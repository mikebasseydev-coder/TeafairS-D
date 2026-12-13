// Slice B5b (user go-ahead and rulings 2026-12-04) against the local stack.
// Spec B §11's B5b checks for this scope: a dispatch goes through the queue
// and lands once, with one key, through a failed send; a wrong delivery
// code shows the gateway's 422 words and the next try is a new request with
// a new key; offline the code and its resend are off (never queued); the
// field managers open Deliveries from Home; a chat message written elsewhere
// reaches an open room through realtime, not the 60 s poll; the gallery
// samples at 360 dp with nothing cut. Tenant scope and the replies' contents
// are pgTAP 092's; the keys and realtime cleanup are the unit tests'.
import { expect, test, type Page, type Request } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { SMALL_PHONE, cutElements, expectNothingCut } from "./support/layout";
import { addMembership, chatTerritory, createPerson, ensureGatewaySecret, orderStatus, postAs, testTerritory, webOrdersForFulfilment } from "./support/stack";

test.describe.configure({ mode: "serial" });

/** The keys each request to a gateway carried, in order. */
function recordGateway(page: Page, name: string): { key: string; pin?: string }[] {
  const seen: { key: string; pin?: string }[] = [];
  page.on("request", (r: Request) => {
    if (!r.url().endsWith(`/functions/v1/${name}`) || r.method() !== "POST") return;
    const b = r.postDataJSON() as { idempotency_key: string; pin?: string };
    seen.push({ key: b.idempotency_key, pin: b.pin });
  });
  return seen;
}

/** An LM (reporting to a ZSM) with a paid web order and one out for delivery, signed in past the PIN. */
async function lmWithOrders(page: Page, label: string) {
  await ensureGatewaySecret();
  const manager = await createPerson(`${label}-zsm`);
  const reportsTo = await addMembership(manager.id, "ZSM");
  const lm = await createPerson(label);
  await addMembership(lm.id, "LOGISTICS_MANAGER", { reportsTo });
  const orders = await webOrdersForFulfilment(lm.id);
  await signIn(page, lm.email);
  await setPin(page);
  // B8c: the LM opens on the warehouse's Today; web orders are on Deliveries, both sections
  await expect(page.getByTestId("tab-today")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("tabbar-deliveries").click();
  await expect(page.getByTestId("deliveries")).toBeVisible({ timeout: 20_000 });
  return orders;
}

test("a dispatch goes through the queue: a failed send retries with the same key, lands once, and the order moves on", async ({ page }) => {
  const sent = recordGateway(page, "order-dispatch");
  const { paid } = await lmWithOrders(page, "b5b-dispatch");
  await expect(page.getByTestId(`dispatch-button-${paid.ref}`)).toBeVisible({ timeout: 20_000 });
  // the first send fails as if the connection dropped mid-way: the queue keeps the entry and its key
  let failed = false;
  await page.route("**/functions/v1/order-dispatch", async (route) => {
    if (failed) return route.continue();
    failed = true;
    return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: { code: "UNAVAILABLE", message: "try again" } }) });
  });
  await page.getByTestId(`dispatch-button-${paid.ref}`).click();
  await expect(page.getByTestId(`dispatch-queued-${paid.ref}`)).toBeVisible();

  // it lands; the order leaves To dispatch
  await expect(page.getByTestId(`dispatch-${paid.ref}`)).toHaveCount(0, { timeout: 60_000 });
  await expect.poll(() => orderStatus(paid.id), { timeout: 20_000 }).toBe("IN_TRANSIT");
  expect(sent.length).toBeGreaterThanOrEqual(2);
  expect(new Set(sent.map((x) => x.key)).size).toBe(1);
});

test("a wrong code shows the gateway's words, the next try is a new key, and offline the code is off", async ({ page, context }) => {
  const sent = recordGateway(page, "order-delivery-confirm");
  const { transit } = await lmWithOrders(page, "b5b-confirm");
  await expect(page.getByTestId(`deliver-${transit.ref}`)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId(`code-state-${transit.ref}`)).toHaveText("Buyer has the code");

  // offline: nothing to type a code into is sent, and the screen says why
  // (the warehouse's Today tab stays mounted beside it, so look inside Deliveries)
  await context.setOffline(true);
  await expect(page.getByTestId("deliveries").getByTestId("deliveries-offline")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByTestId(`deliver-${transit.ref}`)).toBeVisible({ timeout: 20_000 });

  const code = page.getByTestId(`code-${transit.ref}`).getByRole("textbox");
  await code.fill("1111");
  await page.getByTestId(`confirm-${transit.ref}`).click();
  await expect(page.getByTestId(`deliver-note-${transit.ref}`)).toContainText("That delivery code is not right.", { timeout: 20_000 });
  await expect(code).toHaveValue("");
  expect(await orderStatus(transit.id)).toBe("IN_TRANSIT");

  await code.fill("4821");
  await page.getByTestId(`confirm-${transit.ref}`).click();
  // the delivered order leaves the list; its confirmation stays above it
  await expect(page.getByTestId(`delivered-${transit.ref}`)).toHaveText(`${transit.ref} delivered.`, { timeout: 20_000 });
  await expect(page.getByTestId(`deliver-${transit.ref}`)).toHaveCount(0, { timeout: 20_000 });
  await expect.poll(() => orderStatus(transit.id)).toBe("DELIVERED");
  expect(sent.map((s) => s.pin)).toEqual(["1111", "4821"]);
  expect(sent[0].key).not.toBe(sent[1].key);
});

test("offline, Confirm delivery and Resend code are off and say why", async ({ page }) => {
  await page.setViewportSize(SMALL_PHONE);
  await page.goto("/deliveries-preview");
  await page.getByTestId("state-offline").click();
  await expect(page.getByTestId("deliveries-offline")).toContainText("Delivery codes need a connection");
  await page.getByTestId("state-live").click();
  for (const b of ["confirm-TF-B3N8TZ", "resend-TF-B3N8TZ", "dispatch-button-TF-K7M2QX"]) {
    expect((await page.getByTestId(b).boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);
  }
  await page.getByTestId("state-wrong").click();
  await expect(page.getByTestId("deliver-note-TF-B3N8TZ")).toHaveText("That delivery code is not right.");
  await page.getByTestId("state-locked").click();
  await expect(page.getByTestId("code-state-TF-B3N8TZ")).toContainText("Locked for");
  await expect(page.getByTestId("confirm-TF-B3N8TZ")).toBeDisabled();
});

test("360 dp: the Deliveries and Fundings samples with nothing cut", async ({ page }) => {
  await page.setViewportSize(SMALL_PHONE);
  await page.goto("/deliveries-preview");
  for (const st of ["live", "queued", "offline", "wrong", "locked", "empty"]) {
    await page.getByTestId(`state-${st}`).click();
    await expectNothingCut(page.getByTestId("deliveries-preview"));
  }
  await page.goto("/fundings-preview");
  for (const st of ["live", "started", "offline", "lost", "empty"]) {
    await page.getByTestId(`state-${st}`).click();
    await expectNothingCut(page.getByTestId("fundings-preview"));
  }
  await page.getByTestId("state-started").click();
  await expect(page.getByTestId("fund-MV-K7M2QXBA")).toHaveText("Open payment page");
  await page.getByTestId("state-offline").click();
  await expect(page.getByTestId("fundings-offline")).toContainText("never queued");
});

// Redmi 14C, 360 dp (user, 2026-12-04): every preview's state pills sit on
// one line each, scroll sideways, show 36 dp tall with a 48 dp touch target
// and 8 dp apart; the Deliveries sample has no second title, counts its
// sections, and its last card's buttons clear the bottom edge.
for (const route of ["deliveries", "fundings", "chat", "queue", "restock", "field", "monvelo"]) {
  test(`360 dp: the ${route} preview's state pills never wrap`, async ({ page }) => {
    await page.setViewportSize(SMALL_PHONE);
    await page.goto(`/${route}-preview`);
    const strip = page.getByTestId("state-strip");
    await expect(strip).toBeVisible();
    const radios = await strip.getByRole("radio").all();
    expect(radios.length).toBeGreaterThanOrEqual(4);
    const boxes = [];
    for (const r of radios) {
      const touch = (await r.boundingBox())!;
      const pill = (await r.locator(":scope > div").first().boundingBox())!;
      expect(touch.height).toBeGreaterThanOrEqual(48);
      // one line: a wrapped label would make the pill taller than 36 dp
      expect(Math.round(pill.height)).toBe(36);
      boxes.push(touch);
    }
    for (let i = 1; i < boxes.length; i++) expect(Math.round(boxes[i].x - (boxes[i - 1].x + boxes[i - 1].width))).toBe(8);
    // the first pill starts 16 dp in from the screen edge
    expect(Math.round(boxes[0].x)).toBe(16);
    expect(await cutElements(page.getByTestId(`${route}-preview`))).toEqual([]);
  });
}

test("360 dp: the Deliveries sample has one title, counted sections, and its last buttons clear the bottom", async ({ page }) => {
  await page.setViewportSize(SMALL_PHONE);
  await page.goto("/deliveries-preview");
  const preview = page.getByTestId("deliveries-preview");
  await expect(preview.getByText("Deliveries", { exact: true })).toHaveCount(1);
  // each section head: its title, a count chip, a muted note
  await expect(preview.getByTestId("deliveries-dispatch-head-title")).toHaveText("To dispatch");
  await expect(preview.getByTestId("deliveries-dispatch-head-count")).toHaveText("2");
  await expect(preview.getByTestId("deliveries-deliver-head-title")).toHaveText("Out for delivery");
  await expect(preview.getByTestId("deliveries-deliver-head-count")).toHaveText("2");
  await expect(preview.getByTestId("deliveries-deliver-head")).toContainText("Awaiting handoff");
  // a delivery's card carries its code state's tone bar along the top
  await expect(preview.getByTestId("deliver-TF-B3N8TZ-accent")).toBeVisible();
  await expect(preview.getByTestId("dispatch-button-TF-K7M2QX")).toHaveText(/Dispatch order/);
  // the code state sits on the dispatch time's line
  const time = (await preview.getByText(/^Dispatched \d/).first().boundingBox())!;
  const badge = (await preview.getByTestId("code-state-TF-B3N8TZ").boundingBox())!;
  expect(Math.abs(time.y + time.height / 2 - (badge.y + badge.height / 2))).toBeLessThan(8);
  // Confirm and Resend side by side, each 48 dp or more
  const confirm = (await preview.getByTestId("confirm-TF-B3N8TZ").boundingBox())!;
  const resend = (await preview.getByTestId("resend-TF-B3N8TZ").boundingBox())!;
  expect(Math.abs(confirm.y - resend.y)).toBeLessThan(1);
  expect(Math.min(confirm.height, resend.height)).toBeGreaterThanOrEqual(48);
  // scrolled to the end, the last card's buttons end at least 24 dp above the window's bottom
  await preview.getByTestId("deliveries").evaluate((el) => {
    const s = el.querySelector("div") ?? el;
    el.scrollTop = el.scrollHeight;
    s.scrollTop = s.scrollHeight;
  });
  const after = (await preview.getByTestId("resend-TF-B3N8TZ").boundingBox())!;
  expect(after.y + after.height).toBeLessThanOrEqual(SMALL_PHONE.height - 24 + 1);
});

test("a TM opens Deliveries from Home", async ({ page }) => {
  const tm = await createPerson("b5b-tm-home");
  await addMembership(tm.id, "TM", { territoryId: await testTerritory() });
  await signIn(page, tm.email);
  await setPin(page);
  await page.getByTestId("open-deliveries").click();
  await expect(page.getByTestId("deliveries")).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId("deliveries-deliver")).toBeVisible({ timeout: 20_000 });
  await page.getByTestId("deliveries-back").click();
  await expect(page.getByTestId("tab-home")).toBeVisible();
});

test("realtime: a message written elsewhere reaches an open room without waiting for the poll", async ({ page }) => {
  const tm = await createPerson("b5b-rt");
  const room = await chatTerritory("b5b-rt");
  await addMembership(tm.id, "TM", { territoryId: room.territoryId });
  await signIn(page, tm.email);
  await setPin(page);
  await page.getByTestId("tabbar-chat").click();
  await page.getByTestId(`room-${room.roomId}`).click();
  await expect(page.getByTestId("chat-empty")).toBeVisible({ timeout: 20_000 });
  // let the subscription join before the message is written
  await page.waitForTimeout(3_000);
  const body = `Live from the stack ${Date.now()}`;
  // written straight into the database, as another device's post would be
  await postAs(room.roomId, tm.id, body);
  // the fallback poll is 60 s: seeing it well within that is realtime
  await expect(page.getByTestId("chat-messages")).toContainText(body, { timeout: 15_000 });
});
