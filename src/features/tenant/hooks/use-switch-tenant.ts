// Tenant switch (Spec B §5, §9.4): refused while writes wait in the queue;
// otherwise set_active_tenant → refresh (new claims) → reset every tenant
// store. Each tenant store rebinds to the new tenant's namespace itself.
import { useCallback, useState } from "react";
import { refreshSession } from "@/features/auth";
import { useQueueStatusStore } from "@/shared/network/queue/queue-status-store";
import { runResets } from "@/shared/storage/reset-registry";
import { setActiveTenant } from "../services/tenant-service";
import { sentence } from "../services/pin-policy";
import { switchRefusal } from "../services/switch-policy";

export function useSwitchTenant() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const switchTo = useCallback(async (tenantId: string) => {
    const refusal = switchRefusal(useQueueStatusStore.getState().pending);
    if (refusal) {
      setFailure(refusal);
      return false;
    }
    setBusy(true);
    setFailure(null);
    const res = await setActiveTenant(tenantId);
    if (res.ok) {
      await refreshSession();
      await runResets("tenant");
    } else setFailure(sentence(res.error.message));
    setBusy(false);
    return res.ok;
  }, []);
  return { switchTo, busy, failure };
}
