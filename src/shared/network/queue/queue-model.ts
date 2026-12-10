// The offline queue's decisions (Spec B §8), as pure functions over the
// entries so they are tested without a device, a network or a clock:
// which entries may be sent now, what a reply does to an entry and to what
// waits on it, the backoff, the counts the header shows, and the repair
// after the app was killed mid-send.
//
// The key: an entry's `id` IS its idempotency key. It is made once, at
// enqueue, kept in the phone's encrypted storage, and sent unchanged on
// every attempt, so the server's idempotency_begin lock turns a resend into
// the first answer and never a second write. A fresh key exists only where
// the user edits and resends (a new entry), never on a retry.
import type { AppError } from "../errors";
import type { QueueStatus } from "./queue-tone";

export type QueueKind = "rpc" | "gateway";

export type QueuedMutation = {
  /** UUID v4, made at enqueue: IS the idempotency key. */
  id: string;
  kind: QueueKind;
  /** An RPC or gateway name from Spec B §6. */
  operation: string;
  /** The arguments without the key; validated at enqueue. */
  payload: Record<string, unknown>;
  userId: string;
  tenantId: string | null;
  /** The entry this one must follow (FIFO within a chain). */
  dependsOn?: string;
  /** Entries of one group form one chain, e.g. "chat:<channel id>". */
  group?: string;
  /** Plain words for the Needs attention list, e.g. "Message to Ikeja territory". */
  label: string;
  /** A short preview of what it carries, shown beside the label. */
  preview?: string;
  attempts: number;
  nextAttemptAt: number;
  /** Device time; display only. */
  enqueuedAt: number;
  lastError?: { code: string; message: string; terminal: boolean };
  status: QueueStatus;
  /** When it landed (DONE): kept a short while so a screen can swap its echo for the server's copy. */
  doneAt?: number;
  /** The server's reply once DONE (e.g. { message_id }). */
  reply?: unknown;
};

export type QueueSession = { userId: string; tenantId: string | null };

/** At most this many writes in flight at once, across chains (Spec B §8). */
export const MAX_IN_FLIGHT = 4;
export const BACKOFF_MIN_MS = 2_000;
export const BACKOFF_MAX_MS = 5 * 60_000;
/**
 * A request that never reached the server (code NETWORK) waits at most this
 * long: it costs the server nothing, and a dropped link (the Redmi's adb
 * tunnels, 2026-12-10; a flaky network) must not hold an order for minutes.
 */
export const NETWORK_BACKOFF_MAX_MS = 30_000;
/** A DONE entry is forgotten after this long. */
export const DONE_KEEP_MS = 2 * 60_000;
/** The code a dependent carries while its parent needs attention. */
export const WAITING_ON_EARLIER = "WAITING_ON_EARLIER";
const WAITING_WORDS = "Waits on an earlier change that needs attention.";

/** The status a new entry starts in: behind a parent that already needs attention, it needs attention too. */
export function startState(parent: QueuedMutation | undefined): Pick<QueuedMutation, "status" | "lastError"> {
  if (parent?.status === "TERMINAL") return { status: "TERMINAL", lastError: { code: WAITING_ON_EARLIER, message: WAITING_WORDS, terminal: true } };
  return { status: "PENDING" };
}

/** The delay before attempt n+1, doubling from 2 s to 5 min (30 s for a network failure), with ±20% jitter. */
export function backoffMs(attempts: number, rand: number, max = BACKOFF_MAX_MS): number {
  const base = Math.min(max, BACKOFF_MIN_MS * 2 ** Math.max(0, attempts - 1));
  return Math.round(base * (0.8 + 0.4 * Math.min(1, Math.max(0, rand))));
}

const mine = (e: QueuedMutation, s: QueueSession) => e.userId === s.userId && e.tenantId === s.tenantId;

/**
 * The entries to send now, oldest first: PENDING, due, the live session's
 * own (the server takes the tenant from the JWT, so another tenant's entry
 * would land in the wrong place), and not waiting on a parent still in the
 * queue. At most MAX_IN_FLIGHT in flight counting those already sending.
 */
export function readyToSend(entries: QueuedMutation[], session: QueueSession, now: number): QueuedMutation[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const inFlight = entries.filter((e) => e.status === "IN_FLIGHT").length;
  const room = Math.max(0, MAX_IN_FLIGHT - inFlight);
  return entries
    .filter((e) => e.status === "PENDING" && e.nextAttemptAt <= now && mine(e, session))
    .filter((e) => {
      const parent = e.dependsOn ? byId.get(e.dependsOn) : undefined;
      return !parent || parent.status === "DONE";
    })
    .sort((a, b) => a.enqueuedAt - b.enqueuedAt)
    .slice(0, room);
}

/** Every entry that follows `id`, directly or through others. */
export function dependentsOf(entries: QueuedMutation[], id: string): Set<string> {
  const out = new Set<string>();
  let frontier = [id];
  while (frontier.length) {
    const next: string[] = [];
    for (const e of entries) {
      if (!e.dependsOn || !frontier.includes(e.dependsOn) || out.has(e.id)) continue;
      out.add(e.id);
      next.push(e.id);
    }
    frontier = next;
  }
  return out;
}

export type SendOutcome = { ok: true; data: unknown } | { ok: false; error: AppError };

/**
 * Back online, or back in the foreground (Redmi, 2026-12-10): every queued
 * entry still waiting out a backoff is due now. The backoff spaces out tries
 * against a server that keeps failing; it must not hold an order for minutes
 * after the phone reconnects. Attempts are kept; only the wait is waived.
 */
export function dueNow(entries: QueuedMutation[], now: number): QueuedMutation[] {
  if (!entries.some((e) => e.status === "PENDING" && e.nextAttemptAt > now)) return entries;
  return entries.map((e) => (e.status === "PENDING" && e.nextAttemptAt > now ? { ...e, nextAttemptAt: now } : e));
}

/**
 * What a reply does. Success: DONE, with the reply. A transient failure
 * (network, 503, timeout): PENDING again, same key, after the backoff. A
 * session failure: PENDING, not counted as an attempt (the runner refreshes
 * the session). A terminal one (P0001, 42501, 409): Needs attention, and so
 * is every entry that follows it.
 */
export function applyOutcome(entries: QueuedMutation[], id: string, outcome: SendOutcome, now: number, rand: number): QueuedMutation[] {
  const target = entries.find((e) => e.id === id);
  if (!target) return entries;
  if (outcome.ok) return entries.map((e) => (e.id === id ? { ...e, status: "DONE", doneAt: now, reply: outcome.data, lastError: undefined } : e));
  const err = outcome.error;
  const lastError = { code: err.code, message: err.message, terminal: err.terminal };
  if (err.class === "session")
    return entries.map((e) => (e.id === id ? { ...e, status: "PENDING", nextAttemptAt: now, lastError } : e));
  if (!err.terminal) {
    const attempts = target.attempts + 1;
    return entries.map((e) => (e.id === id ? { ...e, status: "PENDING", attempts, nextAttemptAt: now + backoffMs(attempts, rand, err.code === "NETWORK" ? NETWORK_BACKOFF_MAX_MS : BACKOFF_MAX_MS), lastError } : e));
  }
  const after = dependentsOf(entries, id);
  return entries.map((e) => {
    if (e.id === id) return { ...e, status: "TERMINAL", attempts: target.attempts + 1, lastError };
    if (after.has(e.id) && e.status !== "DONE")
      return { ...e, status: "TERMINAL", lastError: { code: WAITING_ON_EARLIER, message: WAITING_WORDS, terminal: true } };
    return e;
  });
}

/** Retry from Needs attention: the same key, sent again at once; what waited on it waits again. */
export function retryEntry(entries: QueuedMutation[], id: string, now: number): QueuedMutation[] {
  const after = dependentsOf(entries, id);
  return entries.map((e) => {
    if (e.id === id && e.status === "TERMINAL") return { ...e, status: "PENDING", attempts: 0, nextAttemptAt: now, lastError: undefined };
    if (after.has(e.id) && e.status === "TERMINAL" && e.lastError?.code === WAITING_ON_EARLIER)
      return { ...e, status: "PENDING", nextAttemptAt: now, lastError: undefined };
    return e;
  });
}

/**
 * Discard: the entry goes. What followed it now follows what it followed,
 * and an entry held back only because of it is queued again (it may still
 * fail on its own account).
 */
export function discardEntry(entries: QueuedMutation[], id: string, now: number): QueuedMutation[] {
  const gone = entries.find((e) => e.id === id);
  if (!gone) return entries;
  return entries
    .filter((e) => e.id !== id)
    .map((e) => {
      if (e.dependsOn !== id) return e;
      const relinked = { ...e, dependsOn: gone.dependsOn };
      return e.status === "TERMINAL" && e.lastError?.code === WAITING_ON_EARLIER
        ? { ...relinked, status: "PENDING" as const, nextAttemptAt: now, lastError: undefined }
        : relinked;
    })
    .map((e) => (e.dependsOn === undefined ? (({ dependsOn: _drop, ...rest }) => rest)(e) : e));
}

/** After a restart: anything caught mid-send is sent again with its own key (the server answers a replay); old DONE entries go. */
export function recoverEntries(entries: QueuedMutation[], now: number): QueuedMutation[] {
  return entries
    .filter((e) => !(e.status === "DONE" && (e.doneAt ?? 0) + DONE_KEEP_MS < now))
    .map((e) => (e.status === "IN_FLIGHT" ? { ...e, status: "PENDING", nextAttemptAt: now } : e));
}

/** DONE entries past their keep time go; everything else stays. */
export function pruneDone(entries: QueuedMutation[], now: number): QueuedMutation[] {
  const kept = entries.filter((e) => !(e.status === "DONE" && (e.doneAt ?? 0) + DONE_KEEP_MS < now));
  return kept.length === entries.length ? entries : kept;
}

/** The header's counts for the live session: waiting to send, and needing attention. */
export function countsFor(entries: QueuedMutation[], session: QueueSession | null): { pending: number; attention: number } {
  if (!session) return { pending: 0, attention: 0 };
  let pending = 0;
  let attention = 0;
  for (const e of entries) {
    if (!mine(e, session)) continue;
    if (e.status === "PENDING" || e.status === "IN_FLIGHT") pending++;
    else if (e.status === "TERMINAL") attention++;
  }
  return { pending, attention };
}

/** The last entry of a group still in the queue (not DONE): a new entry of the group follows it. */
export function lastOpenInGroup(entries: QueuedMutation[], group: string): QueuedMutation | undefined {
  let last: QueuedMutation | undefined;
  for (const e of entries) if (e.group === group && e.status !== "DONE" && (!last || e.enqueuedAt >= last.enqueuedAt)) last = e;
  return last;
}
