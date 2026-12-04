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
export { AgentShellHeader } from "./components/AgentShellHeader";
export { ShellTabScreen } from "./screens/ShellTabScreen";
