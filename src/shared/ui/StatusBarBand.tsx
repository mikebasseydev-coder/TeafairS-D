// A solid band behind the status bar (Redmi report 2026-12-06). With Android
// edge-to-edge (app.json edgeToEdgeEnabled) the system bar is transparent and
// expo-status-bar's backgroundColor is ignored, so scrolled content passed
// under the clock and battery. Rendered once in the root layout above every
// screen: the theme's surface (the shell header's own colour, so the two read
// as one bar), exactly the top inset tall, never taking a touch. The root
// layout's StatusBar sets the icons: dark on Standard and Daylight, light on
// Dark. No inset (web, a screen without a notch area) renders nothing.
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

export function StatusBarBand() {
  const { top } = useSafeAreaInsets();
  if (top <= 0) return null;
  return (
    <View
      pointerEvents="none"
      className="absolute left-0 right-0 top-0 bg-surface"
      style={{ height: top, zIndex: 1000, elevation: 1000 }}
      testID="status-bar-band"
    />
  );
}
