// The theme choice (Spec B §4.2): a saved choice wins in every tenant; the
// role default applies when none is saved. In shared/ui since B6 (the
// account sheet and the manager Account screen both show it).
//
// Redmi report 2026-12-06: three pills in the role pill's design (PillButton),
// on one row at 360 dp. The theme in use is the selected pill: the saved
// choice, else the role default. "Use role default" clears a saved choice and
// shows only while one is saved, so the row never needs a fourth, long pill.
import { Pressable, View } from "react-native";
import type { ThemeName } from "@/shared/tokens";
import { PillButton } from "./PillButton";
import { Text } from "./Text";

const OPTIONS: { value: ThemeName; label: string }[] = [
  { value: "standard", label: "Standard" },
  { value: "daylight", label: "Daylight" },
  { value: "dark", label: "Dark" },
];

const NAME: Record<ThemeName, string> = { standard: "Standard", daylight: "Daylight", dark: "Dark" };

export type ThemeChoiceProps = {
  choice: ThemeName | null;
  roleDefault: ThemeName;
  onChoose: (t: ThemeName | null) => void;
  /** Off where the row around it already says "Theme" (the Account screen). */
  showLabel?: boolean;
};

export function ThemeChoice({ choice, roleDefault, onChoose, showLabel = true }: ThemeChoiceProps) {
  const active = choice ?? roleDefault;
  return (
    <View style={{ gap: 4 }} testID="theme-choice">
      {showLabel ? <Text variant="label">Theme</Text> : null}
      <View className="flex-row items-center" style={{ gap: 8, flexWrap: "nowrap" }} accessibilityRole="radiogroup" accessibilityLabel="Theme">
        {OPTIONS.map((o) => (
          <PillButton
            key={o.value}
            label={o.label}
            selected={o.value === active}
            accessibilityLabel={o.value === roleDefault ? `${o.label}, your role's default` : o.label}
            onPress={() => onChoose(o.value)}
            testID={`theme-${o.value}`}
          />
        ))}
      </View>
      {choice === null ? (
        <Text variant="caption" color="muted" testID="theme-default-note">
          {`Your role's default (${NAME[roleDefault]})`}
        </Text>
      ) : (
        <Pressable
          onPress={() => onChoose(null)}
          accessibilityRole="button"
          accessibilityLabel={`Use role default, ${NAME[roleDefault]}`}
          className="justify-center self-start"
          style={{ minHeight: 48 }}
          testID="theme-default"
        >
          <Text variant="caption" className="font-semibold underline">
            {`Use role default (${NAME[roleDefault]})`}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
