import { useRef, type ReactNode } from "react";
import { Modal, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text } from "./Text";
import { ThemeScope } from "./theme";
import { useKeyboardOverlap, type MeasurableView } from "./use-keyboard-overlap";

export type SheetProps = {
  visible: boolean;
  onClose: () => void;
  title: string;
  /** The body; a function receives the keyboard's overlap, to size a list so the sheet's fields stay in view. */
  children: ReactNode | ((keyboard: number) => ReactNode);
  testID?: string;
};

/**
 * A bottom sheet over the scrim. The scrim is the only translucent layer in the app.
 * The Modal renders outside the root view, so the sheet re-applies the theme (ThemeScope).
 * With the soft keyboard open the sheet rises above it (B7, Redmi 14C, 2026-12-08):
 * edge-to-edge Android does not resize the window, so the sheet pads by the
 * keyboard's overlap of its own bottom edge (0 where the window did resize).
 */
export function Sheet({ visible, onClose, title, children, testID }: SheetProps) {
  const insets = useSafeAreaInsets();
  const frame = useRef<MeasurableView | null>(null);
  const { onLayout, overlap } = useKeyboardOverlap(frame);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <ThemeScope>
        <Pressable accessibilityLabel="Close" onPress={onClose} className="flex-1 bg-scrim" />
        <View
          ref={frame}
          onLayout={onLayout}
          testID={testID}
          className="rounded-t-2xl border-t border-hairline bg-surface px-4 pt-4"
          style={{ paddingBottom: Math.max(16, insets.bottom) + overlap, gap: 12 }}
        >
          <View className="flex-row items-center justify-between">
            <Text variant="heading" accessibilityRole="header">
              {title}
            </Text>
            <Pressable accessibilityRole="button" onPress={onClose} hitSlop={12} className="py-2">
              <Text variant="label">Close</Text>
            </Pressable>
          </View>
          {typeof children === "function" ? children(overlap) : children}
        </View>
      </ThemeScope>
    </Modal>
  );
}
