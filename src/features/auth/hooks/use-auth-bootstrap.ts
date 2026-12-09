// Mirrors the Supabase session into useSessionStore, and claims the device
// for the signed-in user (Spec B §5: another user's namespaces are cleared).
// Offline (2026-12-09): an expired session that cannot be refreshed for want
// of a network is kept from Tier 1 (keptAccessToken), so a cold start in
// Airplane Mode opens the app instead of Sign in; on reconnect it is refreshed.
import { useEffect, useRef } from "react";
import { deviceOfflineNow, useDeviceOffline } from "@/shared/network/connectivity";
import { claimDevice } from "@/shared/storage/device";
import { log } from "@/shared/observability/log";
import { currentSession, keptAccessToken, onSessionChange, storedSession } from "../services/auth-service";
import { useSessionStore } from "../store/session-store";
import type { Session } from "@supabase/supabase-js";

export function useAuthBootstrap(): void {
  const offline = useDeviceOffline();
  const seq = useRef(0);
  const wasOffline = useRef(offline);

  useEffect(() => {
    const apply = (token: string | null) => {
      useSessionStore.getState().setAccessToken(token);
      const userId = useSessionStore.getState().userId;
      if (userId) claimDevice(userId).catch(() => log.warn("auth.claim_device_failed"));
    };
    const resolve = async (s: Session | null) => {
      const mine = ++seq.current;
      let token = s?.access_token ?? null;
      if (!token) token = keptAccessToken(await storedSession().catch(() => null));
      // a later session event wins over this one
      if (mine === seq.current) apply(token);
    };
    let stop = () => {};
    try {
      // offline, supabase-js retries the refresh for up to 30 s before it
      // answers: open on the kept session at once (a later event replaces it)
      void (async () => {
        if (!(await deviceOfflineNow())) return;
        const token = keptAccessToken(await storedSession().catch(() => null));
        if (token && useSessionStore.getState().status === "booting") apply(token);
      })();
      currentSession()
        .then(resolve)
        .catch(() => void resolve(null));
      stop = onSessionChange((s) => void resolve(s));
    } catch {
      // no Supabase configuration (the gallery runs without one)
      apply(null);
    }
    return () => stop();
  }, []);

  // back online: refresh now (supabase-js may not tick on a phone); a refused
  // refresh token clears Tier 1 and the next session event signs out
  useEffect(() => {
    const back = wasOffline.current && !offline;
    wasOffline.current = offline;
    if (!back || useSessionStore.getState().status !== "signedIn") return;
    currentSession().catch(() => log.warn("auth.refresh_on_reconnect_failed"));
  }, [offline]);
}
