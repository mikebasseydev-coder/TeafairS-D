// The dashboard preview on fixture data, like /gallery a verification
// surface. It opens in the app's active theme (the saved choice, else the
// role default); ?theme=dark|standard|daylight overrides it.
import { useLocalSearchParams } from "expo-router";
import { DashboardPreviewScreen } from "@/features/dashboard";
import { useThemeChoice } from "@/features/shell";
import { THEMES, type ThemeName } from "@/shared/tokens";

export default function DashboardPreviewRoute() {
  const { theme } = useLocalSearchParams<{ theme?: string }>();
  const { theme: active } = useThemeChoice();
  const initial: ThemeName = (THEMES as readonly string[]).includes(theme ?? "") ? (theme as ThemeName) : active;
  return <DashboardPreviewScreen key={initial} initialTheme={initial} />;
}
