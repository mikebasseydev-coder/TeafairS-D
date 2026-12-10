import { z } from "zod";
import type { AppError } from "../errors";
import { __resetEngineForTest, discardQueued, drainOnce, enqueue, resumeQueue, retryQueued, SEND_TIMEOUT_MS, setQueueOnline, setSender, type Sender } from "./engine";
import type { QueuedMutation } from "./queue-model";
import { reportReach } from "../reachability";
import { useQueueStatusStore } from "./queue-status-store";
import { useQueueStore } from "./queue-store";
import { __clearQueueablesForTest, registerQueueable } from "./registry";

jest.mock("expo-crypto", () => {
  let i = 0;
  return { randomUUID: () => `00000000-0000-4000-8000-${String(++i).padStart(12, "0")}` };
});

const CH = "11111111-1111-4111-8111-111111111111";
const err = (code: string, cls: AppError["class"], terminal: boolean): AppError => ({ code, http: 0, message: `${code}: the database's words`, details: null, class: cls, terminal });

/** A fake server: records each attempt's operation, key and payload, and answers from a script. */
function server(script: (e: QueuedMutation, attempt: number) => Awaited<ReturnType<Sender>> | ReturnType<Sender>) {
  const sent: { op: string; key: string; body: unknown }[] = [];
  const tries = new Map<string, number>();
  setSender(async (e) => {
    const k = (tries.get(e.id) ?? 0) + 1;
    tries.set(e.id, k);
    sent.push({ op: e.operation, key: e.id, body: e.payload.p_body });
    return await script(e, k);
  });
  return sent;
}

beforeEach(() => {
  __resetEngineForTest();
  __clearQueueablesForTest();
  registerQueueable({
    kind: "rpc",
    operation: "post_chat_message",
    schema: z.object({ p_channel_id: z.string().uuid(), p_body: z.string().trim().min(1).max(2000) }),
  });
  useQueueStore.setState({ entries: [], session: { userId: "u1", tenantId: "t1" }, boundTo: "u-u1.t-t1" });
});

const post = (body: string) => enqueue("post_chat_message", { p_channel_id: CH, p_body: body }, { label: "Message", group: `chat:${CH}` }, 0);

describe("the offline queue engine (Spec B §8)", () => {
  it("refuses an invalid payload in the user's hands: nothing is queued", () => {
    expect(() => post("   ")).toThrow();
    expect(() => enqueue("set_tenant_pin", {}, { label: "x" })).toThrow(/not queueable/);
    expect(useQueueStore.getState().entries).toEqual([]);
  });

  it("refuses to register an online-only operation", () => {
    expect(() => registerQueueable({ kind: "rpc", operation: "change_tenant_pin", schema: z.object({}) })).toThrow(/online only/);
    expect(() => registerQueueable({ kind: "rpc", operation: "approve_monvelo_financing", schema: z.object({}) })).toThrow(/online only/);
  });

  it("offline: the write waits, counted in the header; online: it lands once", async () => {
    const sent = server(() => ({ ok: true, data: { message_id: "m1" } }));
    setQueueOnline(false);
    post("hello");
    expect(await drainOnce()).toBe(0);
    expect(sent).toEqual([]);
    expect(useQueueStatusStore.getState()).toMatchObject({ pending: 1, attention: 0 });

    setQueueOnline(true);
    expect(await drainOnce()).toBe(1);
    expect(sent).toHaveLength(1);
    expect(useQueueStore.getState().entries[0]).toMatchObject({ status: "DONE", reply: { message_id: "m1" } });
    expect(useQueueStatusStore.getState()).toMatchObject({ pending: 0, attention: 0 });
  });

  it("a transient failure is resent with the same key", async () => {
    const sent = server((_e, attempt) => (attempt === 1 ? { ok: false, error: err("NETWORK", "transient", false) } : { ok: true, data: {} }));
    const id = post("again");
    let t = 0;
    await drainOnce(() => t);
    t = 60_000;
    await drainOnce(() => t, () => 0.5);
    expect(sent.map((s) => s.key)).toEqual([id, id]);
    expect(useQueueStore.getState().entries[0].status).toBe("DONE");
  });

  it("a P0001 lands in Needs attention with the database's words; the next message waits behind it", async () => {
    const sent = server((e) => (e.payload.p_body === "first" ? { ok: false, error: err("P0001", "business", true) } : { ok: true, data: {} }));
    post("first");
    post("second");
    await drainOnce();
    const [a, b] = useQueueStore.getState().entries;
    expect(sent.map((s) => s.body)).toEqual(["first"]);
    expect(a).toMatchObject({ status: "TERMINAL", lastError: { code: "P0001", message: "P0001: the database's words" } });
    expect(b).toMatchObject({ status: "TERMINAL", lastError: { code: "WAITING_ON_EARLIER" } });
    expect(useQueueStatusStore.getState()).toMatchObject({ pending: 0, attention: 2 });

    // discarding the first lets the second go
    discardQueued(a.id);
    await drainOnce();
    expect(sent.map((s) => s.body)).toEqual(["first", "second"]);
    expect(useQueueStore.getState().entries.map((e) => e.status)).toEqual(["DONE"]);
  });

  it("a message written after an earlier one was refused needs attention at once, never waits forever", async () => {
    const sent = server(() => ({ ok: false, error: err("P0001", "business", true) }));
    post("first");
    await drainOnce();
    post("second");
    const [, b] = useQueueStore.getState().entries;
    expect(b).toMatchObject({ status: "TERMINAL", lastError: { code: "WAITING_ON_EARLIER" } });
    expect(useQueueStatusStore.getState()).toMatchObject({ pending: 0, attention: 2 });
    await drainOnce();
    expect(sent.map((s) => s.body)).toEqual(["first"]);
  });

  it("messages in one room go in order: the second is not sent before the first lands", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const sent = server(async (e) => {
      if (e.payload.p_body === "one") await gate;
      return { ok: true, data: {} };
    });
    post("one");
    post("two");
    const pass = drainOnce();
    await Promise.resolve();
    expect(sent.map((s) => s.body)).toEqual(["one"]);
    release();
    await pass;
    expect(sent.map((s) => s.body)).toEqual(["one", "two"]);
  });

  it("retry sends the same key again", async () => {
    let fail = true;
    const sent = server(() => (fail ? { ok: false, error: err("42501", "forbidden", true) } : { ok: true, data: {} }));
    const id = post("retry me");
    await drainOnce();
    fail = false;
    retryQueued(id);
    await drainOnce();
    expect(sent.map((s) => s.key)).toEqual([id, id]);
    expect(useQueueStore.getState().entries[0].status).toBe("DONE");
  });

  it("never sends an entry of another tenant, and refuses to enqueue with no bound queue", async () => {
    const sent = server(() => ({ ok: true, data: {} }));
    post("teafair");
    useQueueStore.setState({ session: { userId: "u1", tenantId: "t2" } });
    await drainOnce();
    expect(sent).toEqual([]);
    useQueueStore.setState({ session: null, boundTo: null });
    expect(() => post("nowhere")).toThrow(/not ready/);
  });
});

describe("the way back online (Redmi, 2026-12-10: a queued order stayed queued after Airplane Mode went off)", () => {
  const transient = err("NETWORK", "transient", false);

  it("a reconnect waives the backoff: what failed while the signal dropped is sent at once", async () => {
    const sent = server((_e, attempt) => (attempt === 1 ? { ok: false, error: transient } : { ok: true, data: {} }));
    const id = post("order");
    await drainOnce(() => 0, () => 0.5);
    const waiting = useQueueStore.getState().entries[0];
    expect(waiting).toMatchObject({ status: "PENDING", attempts: 1 });
    expect(waiting.nextAttemptAt).toBeGreaterThan(1_000);

    setQueueOnline(false);
    setQueueOnline(true, 1_000);
    expect(useQueueStore.getState().entries[0]).toMatchObject({ nextAttemptAt: 1_000, attempts: 1 });
    expect(await drainOnce(() => 1_000)).toBe(1);
    expect(sent.map((s) => s.key)).toEqual([id, id]);
  });

  it("staying online does not waive anything: only the way back does", async () => {
    server(() => ({ ok: false, error: transient }));
    post("order");
    await drainOnce(() => 0, () => 0.5);
    const before = useQueueStore.getState().entries[0].nextAttemptAt;
    setQueueOnline(true, 10);
    expect(useQueueStore.getState().entries[0].nextAttemptAt).toBe(before);
  });

  it("back in the foreground, online: due at once; offline: left alone", async () => {
    server(() => ({ ok: false, error: transient }));
    post("order");
    await drainOnce(() => 0, () => 0.5);
    const before = useQueueStore.getState().entries[0].nextAttemptAt;
    setQueueOnline(false);
    resumeQueue(5);
    expect(useQueueStore.getState().entries[0].nextAttemptAt).toBe(before);
    // online all along (a missed network event): the foreground alone wakes it
    __resetEngineForTest();
    server(() => ({ ok: false, error: transient }));
    resumeQueue(7);
    expect(useQueueStore.getState().entries[0].nextAttemptAt).toBe(7);
  });

  it("a send that never answers times out as a network failure, so the drain is never held", async () => {
    jest.useFakeTimers();
    try {
      setSender(() => new Promise(() => undefined));
      post("order");
      const run = drainOnce(() => 0, () => 0.5);
      await jest.advanceTimersByTimeAsync(SEND_TIMEOUT_MS);
      expect(await run).toBe(0);
      expect(useQueueStore.getState().entries[0]).toMatchObject({ status: "PENDING", attempts: 1, lastError: { code: "NETWORK" } });
      // the drain is free again
      setSender(async () => ({ ok: true, data: {} }));
      expect(await drainOnce(() => 10 * 60_000)).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });
  it("the server answering again after a network failure sends what waits at once (Redmi, 2026-12-10: the adb tunnels dropped)", async () => {
    const sent = server((_e, attempt) => (attempt === 1 ? { ok: false, error: transient } : { ok: true, data: {} }));
    const id = post("order");
    await drainOnce(() => 0, () => 0.5);
    expect(useQueueStore.getState().entries[0].nextAttemptAt).toBeGreaterThan(0);
    // the device said online throughout; a read fails, then one reaches the server
    reportReach(false);
    jest.spyOn(Date, "now").mockReturnValue(3);
    try {
      reportReach(true);
      expect(useQueueStore.getState().entries[0]).toMatchObject({ status: "PENDING", nextAttemptAt: 3, attempts: 1 });
      expect(await drainOnce(() => 3)).toBe(1);
      expect(sent.map((s) => s.key)).toEqual([id, id]);
    } finally {
      jest.restoreAllMocks();
    }
  });

  it("a network failure waits at most 30 s, however many tries it took", async () => {
    server(() => ({ ok: false, error: transient }));
    post("order");
    for (let t = 0; t < 12; t++) await drainOnce(() => t * 10 * 60_000, () => 0.5);
    const e = useQueueStore.getState().entries[0];
    expect(e.attempts).toBe(12);
    expect(e.nextAttemptAt - 11 * 10 * 60_000).toBe(30_000);
  });
});
