// Slice B5 (user go-ahead and rulings 2026-12-04): the offline queue and
// team chat against the local stack. Spec B §11's B5 checks for this scope:
// offline a chat post queues, then lands once with the same key when back
// online (here also through a transient 503 in between); a P0001 lands in
// Needs attention with the database's words; a dependent entry waits for its
// parent; plus the header's queue button, the gallery samples and 360 dp
// with nothing cut. Tenant isolation and replays on the server are pgTAP
// 091's; the queue's decisions are the unit tests'.
import { expect, test, type Locator, type Page, type Request } from "@playwright/test";
import { setPin, signIn } from "./support/flows";
import { SMALL_PHONE, expectNothingCut } from "./support/layout";
import { addMembership, chatTerritory, createPerson, directRoomWithLeaver, fillRoom, messagesWithBody } from "./support/stack";

test.describe.configure({ mode: "serial" });

/** The keys every post_chat_message request carried, in order. */
function recordPosts(page: Page): { key: string; body: string }[] {
  const seen: { key: string; body: string }[] = [];
  page.on("request", (r: Request) => {
    if (!r.url().endsWith("/rest/v1/rpc/post_chat_message") || r.method() !== "POST") return;
    const b = r.postDataJSON() as { p_idempotency_key: string; p_body: string };
    seen.push({ key: b.p_idempotency_key, body: b.p_body });
  });
  return seen;
}

/** A TM in a territory of their own, signed in past the PIN, on the Chat tab. */
async function tmOnChat<T = undefined>(
  page: Page,
  label: string,
  before?: (s: { personId: string; territoryId: string; tuId: string; roomId: string }) => Promise<T>,
) {
  const person = await createPerson(label);
  const room = await chatTerritory(label);
  const tuId = await addMembership(person.id, "TM", { territoryId: room.territoryId });
  // a web reload drops the session, so every fixture is made before signing in
  const extra = before ? await before({ personId: person.id, territoryId: room.territoryId, tuId, roomId: room.roomId }) : undefined;
  await signIn(page, person.email);
  await setPin(page);
  await page.getByTestId("tabbar-chat").click();
  await expect(page.getByTestId(`room-${room.roomId}`)).toBeVisible({ timeout: 20_000 });
  return { person, room, tuId, extra: extra as T };
}

async function openRoom(page: Page, roomId: string) {
  await page.getByTestId(`room-${roomId}`).click();
  await expect(page.getByTestId("chat-messages")).toBeVisible();
}

/** A phone shows the room on its own screen with Back; a tablet shows it beside the rooms, under the shell header. */
async function backToRooms(page: Page) {
  const back = page.getByTestId("chat-back");
  if (await back.isVisible()) await back.click();
}

const roomView = (page: Page) => page.locator('[data-testid="chat-room"], [data-testid="chat-thread"]');

async function write(page: Page, text: string) {
  await page.getByLabel("Message", { exact: true }).fill(text);
  await page.getByTestId("chat-send").click();
}

test("offline, a chat post waits on the phone; back online it lands once, with the same key through a 503", async ({ page, context }) => {
  const posts = recordPosts(page);
  const { room } = await tmOnChat(page, "b5-offline");
  await openRoom(page, room.roomId);
  await expect(page.getByTestId("chat-empty")).toHaveText("No messages yet.");

  // the first attempt online meets a 503 (40001): transient, same key again
  let failed = false;
  await page.route("**/rest/v1/rpc/post_chat_message", async (route) => {
    if (failed) return route.continue();
    failed = true;
    return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ code: "40001", message: "could not serialize access", details: null, hint: null }) });
  });

  await context.setOffline(true);
  await expect(page.getByTestId("chat-offline")).toBeVisible();
  await expect(page.getByTestId("chat-thread-offline")).toHaveText("Unavailable offline");
  const body = `Offline hello ${Date.now()}`;
  await write(page, body);
  const queued = page.locator('[data-testid^="queued-status-"]');
  await expect(queued).toHaveText("Waiting to send");
  await expect(page.getByLabel("Message", { exact: true })).toHaveValue("");
  expect(posts).toHaveLength(0);

  await context.setOffline(false);
  // the room shows the server's copy once it lands
  await expect(page.getByText(body)).toHaveCount(1, { timeout: 30_000 });
  await expect(queued).toHaveCount(0, { timeout: 30_000 });
  expect(posts.length).toBe(2);
  expect(posts[0].key).toBe(posts[1].key);
  expect(posts[0].body).toBe(body);
  expect(await messagesWithBody(room.roomId, body)).toBe(1);
});

test("a P0001 lands in Needs attention with the database's words; the next message waits; discard lets it go", async ({ page }) => {
  const { extra: leaver } = await tmOnChat(page, "b5-attention", (s) => directRoomWithLeaver(s.personId, s.territoryId, s.tuId));
  await expect(page.getByTestId(`room-${leaver.roomId}`)).toBeVisible({ timeout: 20_000 });
  await openRoom(page, leaver.roomId);

  await write(page, "Can you cover Allen tomorrow?");
  await write(page, "Thanks either way.");
  const errors = page.locator('[data-testid^="queued-error-"]');
  await expect(errors).toHaveCount(2, { timeout: 20_000 });
  await expect(errors.nth(0)).toHaveText("this person is no longer available");
  await expect(errors.nth(1)).toHaveText("Waits on an earlier change that needs attention.");
  // the waiting one offers no Retry of its own: it goes when the first is settled
  await expect(page.locator('[data-testid^="queued-retry-"]')).toHaveCount(1);
  for (const b of await page.locator('[data-testid^="queued-"] [role="button"]').all()) {
    expect((await b.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);
  }

  // the header's queue button opens Needs attention
  await backToRooms(page);
  await expect(page.getByTestId("shell-attention")).toHaveText("2 need attention");
  const button = page.getByTestId("shell-queue");
  expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);
  await button.click();
  const attention = page.getByTestId("queue-attention");
  await expect(attention).toContainText("this person is no longer available");
  await expect(attention).toContainText(`Message to ${leaver.title}`);

  // discard the first, asked twice; the second is sent and refused on its own account
  const first = attention.locator('[data-testid^="queue-discard-"]').first();
  await first.click();
  await expect(page.getByText("Discard for good? It will not be sent.")).toBeVisible();
  await page.locator('[data-testid^="queue-confirm-discard-"]').click();
  await expect(attention.locator('[data-testid^="queue-item-"]')).toHaveCount(1, { timeout: 20_000 });
  await expect(attention.locator('[data-testid^="queue-error-"]')).toHaveText("this person is no longer available", { timeout: 20_000 });
  expect(await messagesWithBody(leaver.roomId, "Can you cover Allen tomorrow?")).toBe(0);
});

test("the header counts a write waiting on the phone, and clears when it lands", async ({ page, context }) => {
  const posts = recordPosts(page);
  const { room } = await tmOnChat(page, "b5-reload");
  await openRoom(page, room.roomId);
  await context.setOffline(true);
  const body = `Kept ${Date.now()}`;
  await write(page, body);
  await expect(page.locator('[data-testid^="queued-status-"]')).toHaveText("Waiting to send");
  await backToRooms(page);
  await expect(page.getByTestId("shell-pending")).toHaveText("1 waiting to send");
  await context.setOffline(false);
  await expect(page.getByTestId("shell-pending")).toHaveCount(0, { timeout: 30_000 });
  expect(new Set(posts.map((p) => p.key)).size).toBe(1);
  expect(await messagesWithBody(room.roomId, body)).toBe(1);
});

test("the gallery's queue and chat samples, nothing cut at 360 dp", async ({ page }) => {
  await page.setViewportSize(SMALL_PHONE);
  await page.goto("/gallery");
  await expect(page.getByTestId("queue-previews")).toContainText("Queue and chat previews");
  await page.getByTestId("open-queue-preview").click();
  const queue = page.getByTestId("queue-preview");
  for (const s of ["both", "waiting", "offline", "empty"]) {
    await page.getByTestId(`state-${s}`).click();
    await expectNothingCut(queue);
  }
  await page.getByTestId("state-both").click();
  await expect(queue.getByTestId("queue-attention")).toContainText("this person is no longer available");
  for (const b of await queue.getByRole("button").all()) expect((await b.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);

  await page.goto("/gallery");
  await page.getByTestId("open-chat-preview").click();
  const chat = page.getByTestId("chat-preview");
  for (const s of ["rooms", "live", "offline", "attention", "readonly"]) {
    await page.getByTestId(`state-${s}`).click();
    await expectNothingCut(chat);
  }
  await page.getByTestId("state-readonly").click();
  await expect(chat.getByTestId("chat-read-only")).toHaveText("Only zone managers post announcements.");
  await page.getByTestId("state-rooms").click();
  await expect(chat).not.toContainText("@");
  await expect(chat).not.toContainText("+234");
});

test("360 dp live: the rooms, a room and Needs attention, nothing cut", async ({ page, context }) => {
  await page.setViewportSize(SMALL_PHONE);
  const { room } = await tmOnChat(page, "b5-narrow");
  await expectNothingCut(page.getByTestId("tab-chat"));
  await openRoom(page, room.roomId);
  await context.setOffline(true);
  await write(page, "A long message that has to wrap on a narrow phone without being cut, because nothing on this screen may end in an ellipsis.");
  await expectNothingCut(roomView(page));
  await backToRooms(page);
  await page.getByTestId("shell-queue").click();
  await expectNothingCut(page.getByTestId("queue"));
  await context.setOffline(false);
  await expect(page.getByTestId("queue-empty")).toBeVisible({ timeout: 30_000 });
});

/** Every badge in `region`: at least 26 dp tall, and its words inside its rounded border. */
async function expectBadgesWhole(region: Locator) {
  const bad = await region.evaluate((root) => {
    const out: string[] = [];
    for (const b of Array.from(root.querySelectorAll('[role="text"][aria-label]')) as HTMLElement[]) {
      const box = b.getBoundingClientRect();
      if (box.height < 25.5) out.push(`${b.getAttribute("aria-label")}: ${box.height} dp tall`);
      for (const child of Array.from(b.querySelectorAll("*")) as HTMLElement[]) {
        const r = child.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        if (r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5 || r.left < box.left - 0.5 || r.right > box.right + 0.5)
          out.push(`${b.getAttribute("aria-label")}: "${(child.textContent ?? "").trim()}" spills out of its pill`);
      }
    }
    return out;
  });
  expect(bad).toEqual([]);
}

test("B5a, 360 dp: the room's own queue button, the queued message in view, the composer on screen, badges whole", async ({ page, context }) => {
  await page.setViewportSize(SMALL_PHONE);
  // a long room: before the fix, a new message landed below the fold, under the composer
  const { room } = await tmOnChat(page, "b5a-redmi", (s) => fillRoom(s.roomId, s.personId, 30));
  await openRoom(page, room.roomId);
  await expect(page.getByTestId("chat-messages")).toContainText("Earlier message 30", { timeout: 20_000 });
  const roomView = page.getByTestId("chat-room");
  await expect(roomView).toBeVisible();
  // the room has its own header (a pushed route has no shell header)
  await expect(page.getByTestId("room-queue")).toHaveCount(0);

  await context.setOffline(true);
  await write(page, "Queued below thirty others");
  const status = page.locator('[data-testid^="queued-status-"]');
  await expect(status).toHaveText("Waiting to send");
  await expect(status).toBeInViewport();
  await expect(page.getByTestId("room-pending")).toHaveText("1 waiting to send");
  const button = page.getByTestId("room-queue");
  expect((await button.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(48);
  // the composer and Send stay on screen, below the messages
  await expect(page.getByTestId("chat-send")).toBeInViewport();
  const composer = (await page.getByLabel("Message", { exact: true }).boundingBox())!;
  expect(composer.y + composer.height).toBeLessThanOrEqual(SMALL_PHONE.height);
  await expectBadgesWhole(roomView);
  await expectNothingCut(roomView);

  // the room's queue button opens Needs attention
  await button.click();
  await expect(page.getByTestId("queue-waiting")).toContainText("Queued below thirty others");
  await expectBadgesWhole(page.getByTestId("queue"));
  await context.setOffline(false);
  await expect(page.getByTestId("queue-empty")).toBeVisible({ timeout: 30_000 });
});

test("B5a, 360 dp: the Needs attention samples' badges stay inside their pills", async ({ page }) => {
  await page.setViewportSize(SMALL_PHONE);
  await page.goto("/queue-preview");
  for (const st of ["both", "waiting", "offline"]) {
    await page.getByTestId(`state-${st}`).click();
    await expectBadgesWhole(page.getByTestId("queue-preview"));
  }
  await page.goto("/chat-preview");
  for (const st of ["rooms", "offline", "attention"]) {
    await page.getByTestId(`state-${st}`).click();
    await expectBadgesWhole(page.getByTestId("chat-preview"));
  }
  await page.getByTestId("state-offline").click();
  await expect(page.getByTestId("room-pending")).toHaveText("1 waiting to send");
});
