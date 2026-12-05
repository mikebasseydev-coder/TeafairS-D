// The theme root: sets the semantic CSS variables for one theme (NativeWind
// `vars`), and gives components that cannot take a class (SVG strokes, the
// shimmer, ActivityIndicator) the same resolved colours.
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { View, type ViewProps } from "react-native";
import { vars } from "nativewind";
import { webData } from "./web-data";
import { resolveTheme, themeMetrics, themeVariables, type ResolvedTheme, type ThemeName } from "@/shared/tokens";

type ThemeValue = ResolvedTheme & { metrics: (typeof themeMetrics)[ThemeName] };

const ThemeContext = createContext<ThemeValue | null>(null);

export function useTheme(): ThemeValue {
  const t = useContext(ThemeContext);
  if (!t) throw new Error("useTheme outside <ThemeProvider>");
  return t;
}

export function ThemeProvider({ theme, children, ...rest }: { theme: ThemeName; children: ReactNode } & ViewProps) {
  const value = useMemo<ThemeValue>(() => ({ ...resolveTheme(theme), metrics: themeMetrics[theme] }), [theme]);
  const style = useMemo(() => vars(themeVariables(theme)), [theme]);
  return (
    <ThemeContext.Provider value={value}>
      <View {...rest} style={[style, { flex: 1 }, rest.style]} className="bg-canvas" testID={rest.testID ?? "theme-root"} {...webData({ theme })}>
        {children}
      </View>
    </ThemeContext.Provider>
  );
}

/**
 * Re-applies the current theme's variables. Needed wherever React Native
 * renders outside the root view: on web a Modal is a portal to <body>, where
 * the root's CSS variables do not reach, so a Sheet's classes resolved to
 * nothing (transparent sheet, no scrim; found in B3).
 */
export function ThemeScope({ children, ...rest }: { children: ReactNode } & ViewProps) {
  const { name } = useTheme();
  const style = useMemo(() => vars(themeVariables(name)), [name]);
  return (
    <View {...rest} style={[style, { flex: 1 }, rest.style]}>
      {children}
    </View>
  );
}
