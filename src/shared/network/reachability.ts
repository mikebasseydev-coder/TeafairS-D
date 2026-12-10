// Whether the server answered the last request (Redmi check, 2026-12-10).
// The device can say online while the server is out of reach: on the Redmi
// the USB link re-enumerated when Airplane Mode went off, adbd restarted and
// the `adb reverse` tunnels went with it, so every request failed with
// "Network request failed" for as long as they were down. A connection drop
// on a real network looks the same. The device state alone cannot see it,
// so every call through rpc() and gateway() reports here: a network failure
// marks the server unreachable, and the first answer after it (any HTTP
// reply, a refusal included) tells the listeners it is back, so the queue and
// the live reads try again at once instead of waiting out their timers.

/** While the server is out of reach and the device online, how soon a read tries again. */
export const RECONNECT_RETRY_MS = 5_000;

let unreachable = false;
const listeners = new Set<() => void>();

/** Called by rpc() and gateway() after every call: true when the server answered. */
export function reportReach(answered: boolean): void {
  if (!answered) {
    unreachable = true;
    return;
  }
  if (!unreachable) return;
  unreachable = false;
  for (const l of [...listeners]) l();
}

/** Runs `cb` each time the server answers again after a network failure. Returns the unsubscribe. */
export function onServerBack(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Test-only. */
export function __resetReachForTest(): void {
  unreachable = false;
  listeners.clear();
}
