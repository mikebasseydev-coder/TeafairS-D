// The premise shelf for Book Order (B9, Redmi 1.7): read live while online,
// each good read saved in the tenant's shelf store, so in Airplane Mode the
// last copy is shown with its time and the order still queues. The store is
// bound to the active tenant's MMKV instance while the screen is open.
import { useEffect } from "react";
import { useClaims, useUserId } from "@/features/auth";
import type { AppError } from "@/shared/network/errors";
import { useLiveRead } from "@/shared/network/live-read";
import { log } from "@/shared/observability/log";
import { namespaceId, openTenantStore } from "@/shared/storage/mmkv";
import { readPremiseCatalogue } from "../services/reseller-service";
import { pickShelf, type Shelf } from "../services/shelf";
import { shelfStorage, useShelfStore } from "../store/shelf-store";

function useShelfBinding(): boolean {
  const userId = useUserId();
  const { activeTenantId } = useClaims();
  const boundTo = useShelfStore((s) => s.boundTo);
  const ns = userId && activeTenantId ? namespaceId(userId, activeTenantId) : null;

  useEffect(() => {
    if (!userId || !activeTenantId || !ns || boundTo === ns) return;
    let live = true;
    (async () => {
      const store = await openTenantStore(userId, activeTenantId);
      if (!live) return;
      shelfStorage.bind(store, ns);
      await useShelfStore.persist.rehydrate();
      useShelfStore.getState().markBound(ns);
    })().catch(() => log.warn("reseller.shelf_binding_failed"));
    return () => {
      live = false;
    };
  }, [userId, activeTenantId, ns, boundTo]);

  return ns !== null && boundTo === ns;
}

export type PremiseShelf = Shelf & { loading: boolean; offline: boolean; error: AppError | null; refresh: () => void };

export function usePremiseShelf(): PremiseShelf {
  const bound = useShelfBinding();
  const { activeTenantId } = useClaims();
  const key = activeTenantId ? `premise-catalogue:${activeTenantId}` : null;
  const live = useLiveRead(key, readPremiseCatalogue);
  const saved = useShelfStore((s) => s.shelf);
  const save = useShelfStore((s) => s.save);

  useEffect(() => {
    if (bound && key && live.view && live.receivedAt) save(key, live.view, live.receivedAt);
  }, [bound, key, live.view, live.receivedAt, save]);

  return { ...pickShelf(live.view, bound ? saved : null, key), loading: live.loading, offline: live.offline, error: live.error, refresh: live.refresh };
}
