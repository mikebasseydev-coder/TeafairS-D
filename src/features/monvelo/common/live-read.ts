// A live Monvelo read (B4b): never cached, on the device or in Redis (plan
// §4.4: the figures feed claims and 15-minute holds). Held in component memory
// only. It reads on show, when its key changes (tenant, period), on Retry,
// every 30 s while open and online, and again when the device reconnects.
// Offline (the device's own state, as B4a) it drops every figure and sends
// nothing; a reply that lands after going offline, or after the key moved
// on, is discarded.
import { useCallback, useEffect, useRef, useState } from "react";
import { useDeviceOffline } from "@/shared/network/connectivity";
import { networkError, type AppError, type Result } from "@/shared/network/errors";
import type { TileState } from "@/shared/ui";

export const LIVE_POLL_MS = 30_000;
export const OFFLINE = "Unavailable offline";
const MISSING = "This figure is missing from the reply.";

export type LiveRead<T> = {
  view: T | null;
  error: AppError | null;
  loading: boolean;
  receivedAt: number | null;
  offline: boolean;
  refresh: () => void;
};

type Inner<T> = { key: string | null; view: T | null; error: AppError | null; loading: boolean; receivedAt: number | null };

export function useLiveRead<T>(key: string | null, load: () => Promise<Result<T>>, pollMs = LIVE_POLL_MS): LiveRead<T> {
  const deviceOffline = useDeviceOffline();
  const [s, setS] = useState<Inner<T>>({ key, view: null, error: null, loading: key !== null, receivedAt: null });
  const live = useRef({ key, offline: deviceOffline, seq: 0, dropped: false });
  useEffect(() => {
    live.current.key = key;
    live.current.offline = deviceOffline;
  }, [key, deviceOffline]);

  const read = useCallback(async () => {
    if (key === null) return;
    const seq = ++live.current.seq;
    if (live.current.offline) {
      setS({ key, view: null, error: networkError("The device is offline"), loading: false, receivedAt: null });
      return;
    }
    // after an offline spell nothing from before it is shown again
    const fresh = live.current.dropped;
    live.current.dropped = false;
    setS((p) => ({ ...(p.key === key && !fresh ? p : { view: null, error: null, receivedAt: null }), key, loading: true }));
    const r = await load();
    // a later read, a new key or going offline wins over this reply
    if (seq !== live.current.seq || live.current.key !== key) return;
    if (live.current.offline) {
      setS({ key, view: null, error: networkError("The device went offline"), loading: false, receivedAt: null });
    } else if (r.ok) {
      setS({ key, view: r.data, error: null, loading: false, receivedAt: Date.now() });
    } else {
      // a network failure drops the figures; any other refusal keeps the last ones beside its error
      setS((p) => ({ key, view: r.error.code === "NETWORK" || p.key !== key ? null : p.view, error: r.error, loading: false, receivedAt: p.receivedAt }));
    }
  }, [key, load]);

  // offline: drop everything now; online (again) or a new key: read
  useEffect(() => {
    if (deviceOffline) {
      // the render below hides every figure at once; the next read starts blank
      live.current.seq++;
      live.current.dropped = true;
      return;
    }
    void read();
  }, [deviceOffline, read, key]);

  useEffect(() => {
    if (deviceOffline || key === null || pollMs <= 0) return;
    const id = setInterval(() => void read(), pollMs);
    return () => clearInterval(id);
  }, [deviceOffline, key, pollMs, read]);

  const sameKey = s.key === key;
  return {
    view: sameKey && !deviceOffline ? s.view : null,
    error: sameKey ? s.error : null,
    loading: !deviceOffline && (!sameKey || s.loading),
    receivedAt: sameKey && !deviceOffline ? s.receivedAt : null,
    offline: deviceOffline || (sameKey && s.error?.code === "NETWORK"),
    refresh: () => void read(),
  };
}

/** One tile's state from the whole read and its own slice. Offline wins: no figure shows. */
export function tileState<V>(read: Pick<LiveRead<unknown>, "view" | "error" | "loading" | "offline">, value: V | null | undefined): TileState {
  if (read.offline) return { status: "error", message: OFFLINE };
  if (value != null) return read.loading ? { status: "loading", hasData: true } : { status: "ready" };
  if (read.loading) return { status: "loading", hasData: false };
  if (read.error) return { status: "error", message: read.error.message };
  return read.view ? { status: "error", message: MISSING } : { status: "loading", hasData: false };
}

/** The database's switch: this tenant has no Monvelo (42501, A6 §16). */
export function isMonveloOff(e: AppError | null): boolean {
  return !!e && e.code === "42501" && /not enabled/i.test(e.message);
}
