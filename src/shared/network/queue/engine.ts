// The queue's sender (Spec B §8): enqueue, and the drain that sends what
// is ready through the same two write paths as everything else (rpc for an
// RPC, gateway for an Edge Function), under the user's JWT, with the entry's
// own id as the idempotency key on every attempt. It never sends while the
// device is offline, never more than four at once, and never an entry of
// another user or tenant. The database stays the judge: assert_tenant_role
// re-checks the live membership and the role on every write, and
// idempotency_begin turns a resend into the first answer.
import { networkError } from "../errors";
import { gateway } from "../gateway";
import { gatewaySchemas, type GatewayName } from "../gateways";
import { newIdempotencyKey } from "../idempotency";
import { log } from "../../observability/log";
import { onServerBack } from "../reachability";
import { rpc } from "../rpc";
import type { AppRpcName } from "../rpc-map";
import { supabase } from "../supabase";
import { lastOpenInGroup, readyToSend, startState, type QueuedMutation, type SendOutcome } from "./queue-model";
import { useQueueStore } from "./queue-store";
import { queueableFor } from "./registry";

export type EnqueueOptions = {
  /** Plain words for the Needs attention list. */
  label: string;
  preview?: string;
  /** Entries of one group are sent in order: each follows the last one still queued. */
  group?: string;
  /** Or name the entry to follow outright. */
  dependsOn?: string;
};

export type Sender = (e: QueuedMutation) => Promise<SendOutcome>;

/** The live sender: an RPC through PostgREST, or a gateway; the key goes first. */
export const liveSender: Sender = async (e) => {
  if (e.kind === "rpc") return rpc(e.operation as AppRpcName, { p_idempotency_key: e.id, ...e.payload } as never);
  return gateway(e.operation as GatewayName, { idempotency_key: e.id, ...e.payload } as never);
};

/**
 * A send that has not answered by then counts as a network failure, so one
 * hung request (React Native's fetch has no timeout of its own) can never
 * hold the drain: the entry is retried with the same key, and the server's
 * idempotency turns a late duplicate into the first answer.
 */
export const SEND_TIMEOUT_MS = 30_000;

function withTimeout(p: Promise<SendOutcome>, ms: number): Promise<SendOutcome> {
  let t: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<SendOutcome>((resolve) => {
    t = setTimeout(() => resolve({ ok: false, error: networkError("No answer in time") }), ms);
  });
  return Promise.race([p.catch((e: unknown) => ({ ok: false as const, error: networkError(e instanceof Error ? e.message : undefined) })), late]).finally(() =>
    clearTimeout(t),
  );
}

let sender: Sender = liveSender;
let online = true;
let draining = false;
let timer: ReturnType<typeof setTimeout> | null = null;

/** Tests swap the sender. */
export function setSender(s: Sender): void {
  sender = s;
}

/**
 * The runtime reports the device's connectivity (expo-network). Coming back
 * online waives every pending backoff and sends at once (Redmi, 2026-12-10).
 */
export function setQueueOnline(value: boolean, now = Date.now()): void {
  const back = value && !online;
  online = value;
  if (back) useQueueStore.getState().wake(now);
  if (value) kick();
}

/** Back in the foreground: what waits is due now, if the device is online. */
export function resumeQueue(now = Date.now()): void {
  if (!online) return;
  useQueueStore.getState().wake(now);
  kick();
}

// The server answers again after a network failure (any read or write, the
// queue's own included): what waits is due now (Redmi, 2026-12-10).
onServerBack(() => resumeQueue());

/**
 * Validates and queues a write; returns its id, which is its idempotency
 * key. Throws on an operation nobody registered, an invalid payload, or no
 * bound queue (signed out, no tenant): nothing invalid is ever stored.
 */
export function enqueue(operation: string, payload: Record<string, unknown>, opts: EnqueueOptions, now = Date.now()): string {
  const q = queueableFor(operation);
  if (!q) throw new Error(`${operation} is not queueable (Spec B §8)`);
  const parsed = q.schema.parse(payload);
  if ("p_tenant_id" in parsed || "tenant_id" in parsed) throw new Error("the client never sends a tenant id (Spec A §9)");
  if (q.kind === "gateway") gatewaySchemas[q.operation as GatewayName].parse({ idempotency_key: "00000000-0000-4000-8000-000000000000", ...parsed });
  const state = useQueueStore.getState();
  if (!state.session || !state.boundTo) throw new Error("the queue is not ready: no signed-in tenant");
  const parentId = opts.dependsOn ?? (opts.group ? lastOpenInGroup(state.entries, opts.group)?.id : undefined);
  const parent = parentId ? state.entries.find((e) => e.id === parentId) : undefined;
  const id = newIdempotencyKey();
  state.add({
    id,
    kind: q.kind,
    operation,
    payload: parsed,
    userId: state.session.userId,
    tenantId: state.session.tenantId,
    ...(parentId ? { dependsOn: parentId } : null),
    ...(opts.group ? { group: opts.group } : null),
    label: opts.label,
    ...(opts.preview ? { preview: opts.preview } : null),
    attempts: 0,
    nextAttemptAt: now,
    enqueuedAt: now,
    ...startState(parent),
  });
  kick();
  return id;
}

/** Send what is ready now. Safe to call often: one pass at a time. */
export async function drainOnce(now = () => Date.now(), rand = Math.random): Promise<number> {
  if (draining || !online) return 0;
  const { session, boundTo } = useQueueStore.getState();
  if (!session || !boundTo) return 0;
  draining = true;
  let sent = 0;
  try {
    useQueueStore.getState().prune(now());
    for (;;) {
      const batch = readyToSend(useQueueStore.getState().entries, session, now());
      if (!batch.length || !online) break;
      useQueueStore.getState().markInFlight(batch.map((e) => e.id));
      const outcomes = await Promise.all(batch.map(async (e) => [e, await withTimeout(sender(e), SEND_TIMEOUT_MS)] as const));
      // the queue was rebound (tenant switch, sign-out) mid-send: the replies belong to the old queue
      if (useQueueStore.getState().boundTo !== boundTo) break;
      let refreshFailed = false;
      for (const [e, outcome] of outcomes) {
        if (!outcome.ok && outcome.error.class === "session" && !refreshFailed) {
          const { error } = await supabase().auth.refreshSession();
          if (error) refreshFailed = true;
        }
        useQueueStore.getState().settle(e.id, outcome, now(), rand());
        if (outcome.ok) sent++;
        else log.warn("queue.send_failed", { operation: e.operation, code: outcome.error.code, terminal: outcome.error.terminal });
      }
      // a dead session: stop here; the auth bootstrap signs the user out, and the entries wait
      if (refreshFailed) break;
    }
  } finally {
    draining = false;
  }
  schedule(now());
  return sent;
}

/** Wake the drain at once (an enqueue, a reconnect, a retry). */
export function kick(): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => void drainOnce(), 0);
}

/** Sleep until the next backed-off entry is due. */
function schedule(now: number): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!online) return;
  const due = useQueueStore
    .getState()
    .entries.filter((e) => e.status === "PENDING")
    .map((e) => e.nextAttemptAt);
  if (!due.length) return;
  timer = setTimeout(() => void drainOnce(), Math.max(250, Math.min(...due) - now));
}

/** Needs attention: send it again with the same key. */
export function retryQueued(id: string): void {
  useQueueStore.getState().retry(id, Date.now());
  kick();
}

/** Needs attention: drop it (what waited on it moves up). */
export function discardQueued(id: string): void {
  useQueueStore.getState().discard(id, Date.now());
  kick();
}

/** Test-only: stop the timer and reset the module's flags. */
export function __resetEngineForTest(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  draining = false;
  online = true;
  sender = liveSender;
}
