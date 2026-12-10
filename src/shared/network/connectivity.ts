// The device's own connectivity (expo-network): Android's and iOS's network
// state, the browser's online/offline events on web. A fetch alone cannot tell:
// over `adb reverse` the local stack on 127.0.0.1 stays reachable with every
// radio off (Redmi check, 2026-12-03), so Airplane Mode must be read here.
// Unknown counts as online: the request then decides.
//
// Reconnect (Redmi check, 2026-12-10): the native listener alone is not
// trusted to report the way back. An order queued in Airplane Mode stayed
// queued after Airplane Mode went off. So the state is read again whenever the
// app comes to the foreground, and every few seconds while it says offline: a
// missed or stale event can no longer hold the queue for good.
import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { addNetworkStateListener, getNetworkStateAsync, NetworkStateType, type NetworkState } from "expo-network";

export function isOfflineState(s: Partial<NetworkState>): boolean {
  return s.isConnected === false || s.isInternetReachable === false || s.type === NetworkStateType.NONE;
}

/** While the device says offline, how often it is asked again. */
export const OFFLINE_RECHECK_MS = 5_000;

type Unsub = { remove: () => void };
export type ConnectivityIo = {
  read: () => Promise<Partial<NetworkState>>;
  listen: (cb: (s: Partial<NetworkState>) => void) => Unsub;
  onForeground: (cb: () => void) => Unsub;
};

const deviceIo: ConnectivityIo = {
  read: getNetworkStateAsync,
  listen: (cb) => addNetworkStateListener(cb),
  onForeground: (cb) => AppState.addEventListener("change", (s) => s === "active" && cb()),
};

/**
 * Reports the device's state: the native events, a read at start and on every
 * return to the foreground, and while offline a read every few seconds, of
 * which only the way back is taken (going offline is the events' to say). A
 * read started before the latest event never overwrites it. Returns the stop.
 */
export function watchDeviceConnectivity(onState: (s: Partial<NetworkState>) => void, io: ConnectivityIo = deviceIo): () => void {
  let live = true;
  let events = 0;
  let poll: ReturnType<typeof setInterval> | null = null;
  const report = (s: Partial<NetworkState>) => {
    if (!live) return;
    onState(s);
    const offline = isOfflineState(s);
    if (offline && !poll) poll = setInterval(recheck, OFFLINE_RECHECK_MS);
    if (!offline && poll) {
      clearInterval(poll);
      poll = null;
    }
  };
  const read = () => {
    const seen = events;
    io.read()
      .then((s) => {
        if (events === seen) report(s);
      })
      .catch(() => undefined);
  };
  function recheck() {
    io.read()
      .then((s) => {
        if (!isOfflineState(s)) report(s);
      })
      .catch(() => undefined);
  }
  read();
  const net = io.listen((s) => {
    events++;
    report(s);
  });
  const app = io.onForeground(read);
  return () => {
    live = false;
    if (poll) clearInterval(poll);
    net.remove();
    app.remove();
  };
}

/** True while the device reports no network (Airplane Mode, no Wi-Fi and no data). */
export function useDeviceOffline(): boolean {
  const [state, setState] = useState<Partial<NetworkState>>({});
  useEffect(() => watchDeviceConnectivity(setState), []);
  return isOfflineState(state);
}

/** The device's state now, outside React (auth's session restore). Unknown counts as online. */
export async function deviceOfflineNow(): Promise<boolean> {
  try {
    return isOfflineState(await getNetworkStateAsync());
  } catch {
    return false;
  }
}
