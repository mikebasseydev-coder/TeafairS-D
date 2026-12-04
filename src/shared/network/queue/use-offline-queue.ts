// The queue's runtime, mounted once in the root layout: binds the queue to
// the signed-in user's active tenant (its own encrypted MMKV namespace),
// rebinds on a tenant switch or after a tenant reset, and tells the engine
// whether the device is online (expo-network; Airplane Mode is read here,
// because over `adb reverse` a fetch to the local stack still succeeds).
// It takes the user and tenant as arguments: shared code never imports a
// feature, so the route passes them in from auth.
import { useEffect } from "react";
import { log } from "../../observability/log";
import { namespaceId, openTenantStore } from "../../storage/mmkv";
import { useDeviceOffline } from "../connectivity";
import { kick, setQueueOnline } from "./engine";
import { queueStorage, useQueueStore } from "./queue-store";

export function useOfflineQueue(userId: string | null, tenantId: string | null): void {
  const offline = useDeviceOffline();
  const boundTo = useQueueStore((s) => s.boundTo);

  useEffect(() => {
    setQueueOnline(!offline);
  }, [offline]);

  useEffect(() => {
    if (!userId || !tenantId) return;
    const ns = namespaceId(userId, tenantId);
    if (boundTo === ns) return;
    let live = true;
    (async () => {
      const store = await openTenantStore(userId, tenantId);
      if (!live) return;
      queueStorage.bind(store, ns);
      await useQueueStore.persist.rehydrate();
      useQueueStore.getState().markBound(ns, { userId, tenantId }, Date.now());
      kick();
    })().catch(() => log.warn("network.queue_binding_failed"));
    return () => {
      live = false;
    };
  }, [userId, tenantId, boundTo]);
}
