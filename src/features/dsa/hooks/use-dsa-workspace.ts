// The workspace read the DSA's three tabs share: live, read again on focus.
import { useFocusEffect } from "expo-router";
import { useCallback } from "react";
import { useClaims } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { REALTIME_FALLBACK_POLL_MS } from "@/shared/network/use-realtime";
import { readDsaWorkspace } from "../services/dsa-service";

export function useDsaWorkspace() {
  const { activeTenantId } = useClaims();
  const live = useLiveRead(activeTenantId ? `dsa-workspace:${activeTenantId}` : null, readDsaWorkspace, REALTIME_FALLBACK_POLL_MS);
  const refresh = live.refresh;
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );
  return live;
}
