// How far the soft keyboard covers a view, in dp (B5a, Redmi 14C). With
// edge-to-edge on (app.json), Android no longer shrinks the window for the
// keyboard, so `softwareKeyboardLayoutMode: resize` does nothing and a
// KeyboardAvoidingView without a behavior leaves the composer under the
// keyboard. Instead: measure the view's bottom in the window and the
// keyboard's top from the keyboard event, and pad by the difference. It
// works wherever the view sits (a full screen, or a pane above a tab bar),
// and on the web, where no keyboard event fires, it stays 0.
import { useCallback, useEffect, useState, type ComponentRef, type RefObject } from "react";
import { Dimensions, Keyboard, Platform, View } from "react-native";
import { keyboardOverlap, keyboardTopOf } from "./native-frame";

export type MeasurableView = ComponentRef<typeof View>;

/** Pass the ref the view holds; spread `onLayout` on it and pad by `overlap`. */
export function useKeyboardOverlap(view: RefObject<MeasurableView | null>): { onLayout: () => void; overlap: number } {
  const [bottom, setBottom] = useState(0);
  const [top, setTop] = useState<number | null>(null);
  const measure = useCallback(() => {
    view.current?.measureInWindow((_x: number, y: number, _w: number, h: number) => setBottom(y + h));
  }, [view]);
  useEffect(() => {
    const ios = Platform.OS === "ios";
    const show = Keyboard.addListener(ios ? "keyboardWillShow" : "keyboardDidShow", (e) => {
      measure();
      setTop(keyboardTopOf(e, Dimensions.get("screen").height));
    });
    const hide = Keyboard.addListener(ios ? "keyboardWillHide" : "keyboardDidHide", () => setTop(null));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [measure]);
  return { onLayout: measure, overlap: keyboardOverlap(bottom, top) };
}
