import type { ReactNode } from "react";
import { View } from "react-native";
import type { SemanticTone } from "@/shared/tokens";

// Each tone's bar class is written out so NativeWind sees it.
const ACCENT: Record<SemanticTone, string> = {
  neutral: "bg-tone-neutral",
  brand: "bg-tone-brand",
  success: "bg-tone-success",
  warning: "bg-tone-warning",
  danger: "bg-tone-danger",
  info: "bg-tone-info",
  pending: "bg-tone-pending",
};
export const CARD_ACCENT_HEIGHT = 4;
export const accentClass = (tone: SemanticTone) => ACCENT[tone];

/**
 * A surface with a hairline border: no shadow, no blur (Spec B §4.1). An
 * accent is a 4 dp tone bar along the top (a delivery's code state), always
 * beside words that say the same thing, never colour alone.
 */
export function Card({ children, testID, accent }: { children: ReactNode; testID?: string; accent?: SemanticTone }) {
  return (
    <View testID={testID} className="overflow-hidden rounded-lg border border-hairline bg-surface p-4" style={{ gap: 8 }}>
      {accent ? (
        <View
          className={ACCENT[accent]}
          style={{ position: "absolute", top: 0, left: 0, right: 0, height: CARD_ACCENT_HEIGHT }}
          testID={testID ? `${testID}-accent` : undefined}
        />
      ) : null}
      {children}
    </View>
  );
}
