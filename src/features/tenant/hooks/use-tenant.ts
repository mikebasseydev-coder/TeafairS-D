import { useClaims } from "@/features/auth";
import { selectUnlockedFor, usePinStatusStore } from "../store/pin-status-store";
import { selectMembership, useTenantStore } from "../store/tenant-store";

/** Unlocked for the active tenant only: never another tenant's unlock mid-switch. */
export function usePinUnlocked(): boolean {
  const { activeTenantId } = useClaims();
  return usePinStatusStore(selectUnlockedFor(activeTenantId));
}
export const useMemberships = () => useTenantStore((s) => s.memberships);

export function useActiveMembership() {
  const { activeTenantId } = useClaims();
  return useTenantStore(selectMembership(activeTenantId));
}
