// Binds the nav store to the active tenant's MMKV instance. It rebinds when
// the tenant changes and after a tenant reset (which clears `boundTo`).
import { useEffect } from "react";
import { useClaims, useUserId } from "@/features/auth";
import { namespaceId, openTenantStore } from "@/shared/storage/mmkv";
import { log } from "@/shared/observability/log";
import { navStorage, useNavStore } from "../store/nav-store";

export function useNavBinding(): void {
  const userId = useUserId();
  const { activeTenantId } = useClaims();
  const boundTo = useNavStore((s) => s.boundTo);

  useEffect(() => {
    if (!userId || !activeTenantId) return;
    const ns = namespaceId(userId, activeTenantId);
    if (boundTo === ns) return;
    let live = true;
    (async () => {
      const store = await openTenantStore(userId, activeTenantId);
      if (!live) return;
      navStorage.bind(store, ns);
      await useNavStore.persist.rehydrate();
      useNavStore.getState().markBound(ns);
    })().catch(() => log.warn("shell.nav_binding_failed"));
    return () => {
      live = false;
    };
  }, [userId, activeTenantId, boundTo]);
}
