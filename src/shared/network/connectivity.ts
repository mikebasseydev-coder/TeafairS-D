// The device's own connectivity (expo-network): Android's and iOS's network
// state, the browser's online/offline events on web. A fetch alone cannot tell:
// over `adb reverse` the local stack on 127.0.0.1 stays reachable with every
// radio off (Redmi check, 2026-12-03), so Airplane Mode must be read here.
// Unknown counts as online: the request then decides.
import { getNetworkStateAsync, NetworkStateType, useNetworkState, type NetworkState } from "expo-network";

export function isOfflineState(s: Partial<NetworkState>): boolean {
  return s.isConnected === false || s.isInternetReachable === false || s.type === NetworkStateType.NONE;
}

/** True while the device reports no network (Airplane Mode, no Wi-Fi and no data). */
export function useDeviceOffline(): boolean {
  return isOfflineState(useNetworkState());
}

/** The device's state now, outside React (auth's session restore). Unknown counts as online. */
export async function deviceOfflineNow(): Promise<boolean> {
  try {
    return isOfflineState(await getNetworkStateAsync());
  } catch {
    return false;
  }
}
