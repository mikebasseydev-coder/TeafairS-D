// A screen body inside the safe area (notch, dynamic island, nav bars).
// The scrolling body keeps the focused field above the soft keyboard (G1
// walkthrough, Redmi 14C at 360 dp, 2026-12-16): edge-to-edge Android does not
// resize the window, so a KeyboardAvoidingView does nothing (see
// use-keyboard-overlap.ts). The body pads by the keyboard's overlap and
// scrolls the field, plus the button under it, into view. This covers
// sign-in (email, password, code, reset) and the PIN gate and PIN change.
import type { ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { KeyboardAwareScroll } from "./KeyboardAwareScroll";

/** Room kept clear below a focused field: its hint and the 48 dp button under it. */
const SCREEN_REVEAL_BELOW = 96;

export function Screen({ children, testID, scroll = true }: { children: ReactNode; testID?: string; scroll?: boolean }) {
  const insets = useSafeAreaInsets();
  const sides = { paddingTop: insets.top + 16, paddingLeft: insets.left + 16, paddingRight: insets.right + 16 };
  const bottom = insets.bottom + 24;
  if (!scroll)
    return (
      <View testID={testID} className="flex-1 bg-canvas" style={[sides, { paddingBottom: bottom }]}>
        {children}
      </View>
    );
  return (
    <View className="flex-1 bg-canvas">
      <KeyboardAwareScroll testID={testID} contentContainerStyle={[sides, { gap: 24 }]} paddingBottom={bottom} revealBelow={SCREEN_REVEAL_BELOW}>
        {children}
      </KeyboardAwareScroll>
    </View>
  );
}
