import type { AppError } from "../errors";
import {
  BACKOFF_MAX_MS,
  NETWORK_BACKOFF_MAX_MS,
  DONE_KEEP_MS,
  MAX_IN_FLIGHT,
  WAITING_ON_EARLIER,
  applyOutcome,
  backoffMs,
  countsFor,
  discardEntry,
  lastOpenInGroup,
  readyToSend,
  recoverEntries,
  retryEntry,
  type QueuedMutation,
} from "./queue-model";

const ME = { userId: "u1", tenantId: "t1" };
let n = 0;
function entry(over: Partial<QueuedMutation> = {}): QueuedMutation {
  n++;
  return {
    id: `e${n}`,
    kind: "rpc",
    operation: "post_chat_message",
    payload: { p_channel_id: "c1", p_body: `m${n}` },
    userId: "u1",
    tenantId: "t1",
    label: "Message",
    attempts: 0,
    nextAttemptAt: 0,
    enqueuedAt: n,
    status: "PENDING",
    ...over,
  };
}
const err = (code: string, cls: AppError["class"], terminal: boolean): AppError => ({ code, http: 0, message: `${code} words`, details: null, class: cls, terminal });

describe("readyToSend (Spec B §8)", () => {
  it("sends only the live session's own entries: another tenant's waits in its own queue", () => {
    const a = entry();
    const b = entry({ tenantId: "t2" });
    const c = entry({ userId: "u2" });
    expect(readyToSend([a, b, c], ME, 10).map((e) => e.id)).toEqual([a.id]);
  });
  it("holds a child until its parent has landed", () => {
    const p = entry();
    const c = entry({ dependsOn: p.id });
    expect(readyToSend([p, c], ME, 10).map((e) => e.id)).toEqual([p.id]);
    expect(readyToSend([{ ...p, status: "DONE" }, c], ME, 10).map((e) => e.id)).toEqual([c.id]);
    // the parent gone from the queue (discarded or pruned) no longer holds it
    expect(readyToSend([c], ME, 10).map((e) => e.id)).toEqual([c.id]);
  });
  it("waits out a backoff", () => {
    const a = entry({ nextAttemptAt: 50 });
    expect(readyToSend([a], ME, 49)).toEqual([]);
    expect(readyToSend([a], ME, 50)).toHaveLength(1);
  });
  it(`never has more than ${MAX_IN_FLIGHT} in flight`, () => {
    const all = Array.from({ length: 7 }, () => entry());
    expect(readyToSend(all, ME, 10)).toHaveLength(MAX_IN_FLIGHT);
    const busy = all.map((e, i) => (i < 3 ? { ...e, status: "IN_FLIGHT" as const } : e));
    expect(readyToSend(busy, ME, 10)).toHaveLength(1);
  });
  it("oldest first", () => {
    const late = entry({ enqueuedAt: 100 });
    const early = entry({ enqueuedAt: 1 });
    expect(readyToSend([late, early], ME, 1000).map((e) => e.id)).toEqual([early.id, late.id]);
  });
});

describe("applyOutcome", () => {
  it("success: DONE with the reply; the key never changes", () => {
    const a = entry();
    const [out] = applyOutcome([a], a.id, { ok: true, data: { message_id: "m" } }, 7, 0.5);
    expect(out).toMatchObject({ id: a.id, status: "DONE", doneAt: 7, reply: { message_id: "m" } });
  });
  it("a transient failure is retried with the same key after the backoff", () => {
    const a = entry();
    const [out] = applyOutcome([a], a.id, { ok: false, error: err("NETWORK", "transient", false) }, 1000, 0.5);
    expect(out).toMatchObject({ id: a.id, status: "PENDING", attempts: 1, nextAttemptAt: 1000 + backoffMs(1, 0.5) });
  });
  it("a session failure is not an attempt", () => {
    const a = entry();
    const [out] = applyOutcome([a], a.id, { ok: false, error: err("PGRST301", "session", false) }, 5, 0.5);
    expect(out).toMatchObject({ status: "PENDING", attempts: 0, nextAttemptAt: 5 });
  });
  it("a P0001 needs attention with the database's words, and so does everything after it", () => {
    const p = entry();
    const c = entry({ dependsOn: p.id });
    const g = entry({ dependsOn: c.id });
    const other = entry();
    const out = applyOutcome([p, c, g, other], p.id, { ok: false, error: err("P0001", "business", true) }, 5, 0.5);
    expect(out[0]).toMatchObject({ status: "TERMINAL", lastError: { code: "P0001", message: "P0001 words", terminal: true } });
    expect(out[1]).toMatchObject({ status: "TERMINAL", lastError: { code: WAITING_ON_EARLIER } });
    expect(out[2]).toMatchObject({ status: "TERMINAL", lastError: { code: WAITING_ON_EARLIER } });
    expect(out[3].status).toBe("PENDING");
  });
});

describe("backoff", () => {
  it("doubles from 2 s and stops at 5 min, with jitter", () => {
    expect(backoffMs(1, 0.5)).toBe(2000);
    expect(backoffMs(2, 0.5)).toBe(4000);
    expect(backoffMs(30, 0.5)).toBe(BACKOFF_MAX_MS);
    expect(backoffMs(1, 0)).toBe(1600);
    expect(backoffMs(1, 1)).toBe(2400);
  });
  it("a request that never reached the server waits at most 30 s; a 503 still backs off to 5 min", () => {
    const a = entry({ attempts: 20 });
    const [net] = applyOutcome([a], a.id, { ok: false, error: err("NETWORK", "transient", false) }, 0, 0.5);
    expect(net.nextAttemptAt).toBe(NETWORK_BACKOFF_MAX_MS);
    const [busy] = applyOutcome([a], a.id, { ok: false, error: err("40001", "transient", false) }, 0, 0.5);
    expect(busy.nextAttemptAt).toBe(BACKOFF_MAX_MS);
  });
});

describe("retry and discard", () => {
  it("retry keeps the key and frees what waited on it", () => {
    const p = entry();
    const c = entry({ dependsOn: p.id });
    const failed = applyOutcome([p, c], p.id, { ok: false, error: err("P0001", "business", true) }, 5, 0.5);
    const again = retryEntry(failed, p.id, 9);
    expect(again[0]).toMatchObject({ id: p.id, status: "PENDING", attempts: 0, nextAttemptAt: 9 });
    expect(again[1]).toMatchObject({ status: "PENDING", dependsOn: p.id });
    expect(again[1].lastError).toBeUndefined();
  });
  it("discard drops it; a child held back by it is queued again behind the grandparent", () => {
    const g = entry();
    const p = entry({ dependsOn: g.id });
    const c = entry({ dependsOn: p.id });
    const failed = applyOutcome([g, p, c], p.id, { ok: false, error: err("P0001", "business", true) }, 5, 0.5);
    const out = discardEntry(failed, p.id, 9);
    expect(out.map((e) => e.id)).toEqual([g.id, c.id]);
    expect(out[1]).toMatchObject({ status: "PENDING", dependsOn: g.id });
  });
  it("a child of a discarded root has no parent left", () => {
    const p = entry();
    const c = entry({ dependsOn: p.id });
    const out = discardEntry([p, c], p.id, 9);
    expect(out[0].dependsOn).toBeUndefined();
    expect("dependsOn" in out[0]).toBe(false);
  });
});

describe("restart and counts", () => {
  it("an entry caught mid-send is sent again with its own key; old DONE entries go", () => {
    const a = entry({ status: "IN_FLIGHT" });
    const d = entry({ status: "DONE", doneAt: 0 });
    const out = recoverEntries([a, d], DONE_KEEP_MS + 1);
    expect(out).toEqual([{ ...a, status: "PENDING", nextAttemptAt: DONE_KEEP_MS + 1 }]);
  });
  it("counts the live session's waiting and attention entries only", () => {
    const list = [entry(), entry({ status: "IN_FLIGHT" }), entry({ status: "TERMINAL" }), entry({ status: "DONE" }), entry({ tenantId: "t2" })];
    expect(countsFor(list, ME)).toEqual({ pending: 2, attention: 1 });
    expect(countsFor(list, null)).toEqual({ pending: 0, attention: 0 });
  });
  it("a group's newest open entry is the one to follow", () => {
    const a = entry({ group: "chat:c1" });
    const b = entry({ group: "chat:c1" });
    const done = entry({ group: "chat:c1", status: "DONE" });
    expect(lastOpenInGroup([a, b, done], "chat:c1")?.id).toBe(b.id);
    expect(lastOpenInGroup([a, b], "chat:c2")).toBeUndefined();
  });
});
