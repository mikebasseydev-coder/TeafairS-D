// The shell feature's public surface (Spec B §3, §5.2.3, §10).
export { usePrefsStore } from "./store/prefs-store";
export { usePrefsBinding } from "./hooks/use-prefs-binding";
export { useThemeChoice } from "./hooks/use-theme-choice";
export { useNavBinding } from "./hooks/use-nav-binding";
export { useShell, useRememberTab, type ShellInfo } from "./hooks/use-shell";
export {
  SHELL_TABS,
  AGENT_TABS,
  MAX_TABS,
  shellForRole,
  tabsForRole,
  landingTab,
  type ShellKind,
  type ShellTab,
  type AgentTab,
} from "./services/shells";
export { TAB_COPY } from "./services/tab-copy";
export { TabButton } from "./components/TabButton";
export { TenantShellHeader } from "./components/TenantShellHeader";
// B6: the Account route (src/app) composes the switcher beside the Account screen
export { TenantSwitcherSheet } from "./components/TenantSwitcherSheet";
export { AgentShellHeader } from "./components/AgentShellHeader";
export { ShellTabScreen } from "./screens/ShellTabScreen";
// B8c: the Account tab of the logistics manager and the finance officer
export { StaffAccountScreen } from "./screens/StaffAccountScreen";
