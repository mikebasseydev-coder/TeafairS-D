// The active membership's shell: its kind, its tabs and where it opens.
import { useCallback } from "react";
import { useActiveRole } from "@/features/auth";
import { landingTab, shellForRole, tabsForRole, type ShellKind, type ShellTab } from "../services/shells";
import { selectLastTab, useNavStore } from "../store/nav-store";

export type ShellInfo = { kind: ShellKind; tabs: ShellTab[]; landing: ShellTab };

export function useShell(): ShellInfo | null {
  const role = useActiveRole();
  const kind = role ? shellForRole(role) : null;
  const last = useNavStore(selectLastTab(kind));
  if (!role || !kind) return null;
  const tabs = tabsForRole(role);
  return { kind, tabs, landing: landingTab(tabs, last) };
}

/** Remembers the tab the person is on, for the next time this tenant's shell opens. */
export function useRememberTab(): (tab: ShellTab) => void {
  const role = useActiveRole();
  return useCallback(
    (tab: ShellTab) => {
      if (role) useNavStore.getState().setLastTab(shellForRole(role), tab);
    },
    [role],
  );
}
