// The active membership's shell: its kind, its tabs and where it opens.
// Both wait for the nav store to be bound to the active tenant's namespace:
// mid-switch the store still holds the previous tenant, and reading or
// writing it then put one tenant's place in the other (device checks 2.7 and
// 2.8, 2026-11-30).
import { useCallback } from "react";
import { useActiveRole, useClaims, useUserId } from "@/features/auth";
import { namespaceId } from "@/shared/storage/mmkv";
import { landingTab, shellForRole, tabsForRole, type ShellKind, type ShellTab } from "../services/shells";
import { useOwnsShop } from "./use-owns-shop";
import { selectLastTab, useNavStore } from "../store/nav-store";

export type ShellInfo = { kind: ShellKind; tabs: ShellTab[]; landing: ShellTab };

/** The active tenant's namespace, or null before a person and a tenant are known. */
function useActiveNamespace(): string | null {
  const userId = useUserId();
  const { activeTenantId } = useClaims();
  return userId && activeTenantId ? namespaceId(userId, activeTenantId) : null;
}

/** True once the nav store holds the active tenant's own state. */
export function useNavReady(): boolean {
  const ns = useActiveNamespace();
  const boundTo = useNavStore((s) => s.boundTo);
  return !!ns && boundTo === ns;
}

export function useShell(): ShellInfo | null {
  const role = useActiveRole();
  const ready = useNavReady();
  const kind = role ? shellForRole(role) : null;
  const last = useNavStore(selectLastTab(kind));
  // B4d: only a POS agent's tabs depend on owning a shop; wait for the answer
  // so a remembered Restock tab is not redirected away while it loads
  const owns = useOwnsShop(role === "POS_AGENT");
  if (!role || !kind || !ready) return null;
  if (role === "POS_AGENT" && owns === null) return null;
  const tabs = tabsForRole(role, { ownsShop: owns === true });
  return { kind, tabs, landing: landingTab(tabs, last) };
}

/** Remembers the tab the person is on, for the next time this tenant's shell opens. */
export function useRememberTab(): (tab: ShellTab) => void {
  const role = useActiveRole();
  const ns = useActiveNamespace();
  return useCallback(
    (tab: ShellTab) => {
      // never into another tenant's namespace, nor into an unbound store
      if (role && ns && useNavStore.getState().boundTo === ns) useNavStore.getState().setLastTab(shellForRole(role), tab);
    },
    [role, ns],
  );
}
