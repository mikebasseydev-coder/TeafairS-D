// A scroll view that keeps the focused field above the soft keyboard (B7
// cart, Redmi 14C, 2026-12-08). Edge-to-edge Android does not resize the
// window for the keyboard (see use-keyboard-overlap.ts), so the content is
// padded by the keyboard's overlap, and when the keyboard opens the focused
// field is scrolled up to sit clear of it. Taps on buttons below a field
// still land while the keyboard is open (keyboardShouldPersistTaps).
import { useCallback, useEffect, useRef, type ComponentRef, type ReactNode } from "react";
import { Dimensions, Keyboard, Platform, ScrollView, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type ViewStyle } from "react-native";
import { keyboardTopOf, revealDelta } from "./native-frame";
import { useKeyboardOverlap, type MeasurableView } from "./use-keyboard-overlap";

type Focused = { measureInWindow?: (cb: (x: number, y: number, w: number, h: number) => void) => void } | null;

export type KeyboardAwareScrollProps = {
  children: ReactNode;
  /** The content's padding; the keyboard's overlap is added to its bottom. */
  contentContainerStyle?: StyleProp<ViewStyle>;
  /** The bottom padding without a keyboard. */
  paddingBottom?: number;
  /**
   * How much below the focused field also stays above the keyboard, in dp:
   * its hint and the button that acts on it (B8b delivery code, Redmi 14C).
   */
  revealBelow?: number;
  testID?: string;
};

export function KeyboardAwareScroll({ children, contentContainerStyle, paddingBottom = 0, revealBelow = 0, testID }: KeyboardAwareScrollProps) {
  const frame = useRef<MeasurableView | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const offset = useRef(0);
  const { onLayout, overlap } = useKeyboardOverlap(frame);

  const reveal = useCallback((keyboardTop: number) => {
    if (Platform.OS === "web") return;
    const input = (TextInput.State?.currentlyFocusedInput?.() ?? null) as Focused;
    input?.measureInWindow?.((_x, y, _w, h) => {
      const d = revealDelta(y + h, keyboardTop, 24 + revealBelow);
      if (d > 0) scroll.current?.scrollTo({ y: offset.current + d, animated: true });
    });
  }, [revealBelow]);

  useEffect(() => {
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", (e) => {
      const top = keyboardTopOf(e, Dimensions.get("screen").height);
      // after the padding lands, so there is room to scroll into
      setTimeout(() => reveal(top), 60);
    });
    return () => show.remove();
  }, [reveal]);

  const onScroll = useCallback((e: NativeSyntheticEvent<NativeScrollEvent>) => {
    offset.current = e.nativeEvent.contentOffset.y;
  }, []);

  return (
    <View ref={frame} onLayout={onLayout} className="flex-1">
      <ScrollView
        ref={scroll}
        onScroll={onScroll}
        scrollEventThrottle={32}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="none"
        contentContainerStyle={[contentContainerStyle, { paddingBottom: paddingBottom + overlap }]}
        testID={testID}
      >
        {children}
      </ScrollView>
    </View>
  );
}
