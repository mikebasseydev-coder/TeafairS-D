// The PIN gate (Spec B §9.5). With no PIN, the person enters four digits twice
// and the client refuses a weak PIN before sending. With a PIN, verify_pin
// unlocks the session. Every submit wipes the Tier 3 buffers. A successful
// unlock is remembered for 12 hours (pin-unlock-memory, user ruling
// 2026-12-09), so a cold start inside that window, even offline, opens
// without the server.
import { useCallback, useEffect, useState } from "react";
import { useClaims, useUserId } from "@/features/auth";
import { log } from "@/shared/observability/log";
import { getPinStatus, setPin, verifyPin } from "../services/pin-service";
import { pinPolicyRefusal, sentence } from "../services/pin-policy";
import { isColdStartGate, markGatePassed, rememberedUnlock, rememberUnlock } from "../services/pin-unlock-memory";
import { usePinEntryStore } from "../store/pin-entry-store";
import { selectLoadedFor, selectUnlockedFor, usePinStatusStore } from "../store/pin-status-store";

export type PinGateMode = "loading" | "error" | "set" | "confirm" | "unlock";

export function usePinGate(onUnlocked: () => void) {
  const { activeTenantId } = useClaims();
  const userId = useUserId();
  const status = usePinStatusStore();
  // a status read for another tenant (a switch in progress) counts as not loaded
  const loaded = usePinStatusStore(selectLoadedFor(activeTenantId));
  const unlocked = usePinStatusStore(selectUnlockedFor(activeTenantId));
  const entry = usePinEntryStore();
  const [step, setStep] = useState<"next" | "confirm">("next");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (unlocked) {
      markGatePassed();
      return onUnlocked();
    }
    if (loaded || !activeTenantId || !userId) return;
    const tenantId = activeTenantId;
    let live = true;
    (async () => {
      // on a cold start, an unlock from the last 12 hours opens without the server
      if (isColdStartGate() && (await rememberedUnlock(userId, tenantId).catch(() => false))) {
        if (live) usePinStatusStore.getState().restoreUnlock(tenantId);
        return;
      }
      const res = await getPinStatus();
      if (!live) return;
      if (!res.ok) return setLoadError(sentence(res.error.message));
      setLoadError(null);
      usePinStatusStore.getState().setStatus({ tenantId, tenantUserId: res.data.tenant_user_id, pinSet: res.data.pin_set, lockedUntil: res.data.locked_until });
    })();
    return () => {
      live = false;
    };
  }, [unlocked, loaded, activeTenantId, userId, onUnlocked, attempt]);

  const remember = useCallback(() => {
    usePinStatusStore.getState().unlock();
    if (userId && activeTenantId) rememberUnlock(userId, activeTenantId).catch(() => log.warn("tenant.pin_unlock_not_remembered"));
  }, [userId, activeTenantId]);

  const submitNew = useCallback(async () => {
    const { next, confirm, wipe, clear } = usePinEntryStore.getState();
    if (step === "next") {
      const refusal = pinPolicyRefusal(next);
      if (refusal) {
        clear("next");
        return setMessage(sentence(refusal));
      }
      setMessage(null);
      return setStep("confirm");
    }
    if (confirm !== next) {
      wipe();
      setStep("next");
      return setMessage("The two PINs did not match. Choose your PIN again.");
    }
    setBusy(true);
    const res = await setPin(next);
    wipe();
    setBusy(false);
    setStep("next");
    if (res.ok) remember();
    else setMessage(sentence(res.error.message));
  }, [step, remember]);

  const submitUnlock = useCallback(async () => {
    const { current, wipe } = usePinEntryStore.getState();
    setBusy(true);
    const res = await verifyPin(current);
    wipe();
    setBusy(false);
    if (!res.ok) return setMessage(sentence(res.error.message));
    if (res.data.ok) return remember();
    usePinStatusStore.getState().setAttempts(res.data.attempts_left, res.data.locked_until);
    setMessage(res.data.locked_until ? "Too many wrong PINs. Try again after 15 minutes." : `Wrong PIN. ${res.data.attempts_left ?? 0} attempts left.`);
  }, [remember]);

  const mode: PinGateMode = loadError ? "error" : !loaded ? "loading" : status.pinSet ? "unlock" : step === "next" ? "set" : "confirm";
  const value = mode === "unlock" ? entry.current : mode === "confirm" ? entry.confirm : entry.next;
  const field = mode === "unlock" ? "current" : mode === "confirm" ? "confirm" : "next";

  return {
    mode,
    value,
    onChange: (v: string) => entry.set(field, v),
    submit: mode === "unlock" ? submitUnlock : submitNew,
    message,
    busy,
    loadError,
    retry: () => {
      setLoadError(null);
      setAttempt((n) => n + 1);
    },
    lockedUntil: status.lockedUntil,
  };
}
