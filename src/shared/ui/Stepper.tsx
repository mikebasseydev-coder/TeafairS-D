// A quantity stepper (B7): a minus, the count, a plus. Each button is a
// 48 dp touch target, and a disabled button says why through its label, not
// colour alone. The count is tabular so the row never shifts as it grows.
// At zero the minus is disabled; the plus is disabled at the caller's limit
// (stock, or the most a line may hold).
import { Pressable, View } from "react-native";
import { Glyph } from "./Glyph";
import { Text } from "./Text";
import { useTheme } from "./theme";

export const STEPPER_BUTTON = 48;

export type StepperProps = {
  value: number;
  onStep: (delta: 1 | -1) => void;
  /** The plus is disabled (no stock left, or the line is full). */
  atMax?: boolean;
  /** What one step adds, for the screen reader: "pack", "carton". */
  unitWord: string;
  /** The thing being counted, for the screen reader: "PureRigin 200ml". */
  itemWord: string;
  testID?: string;
};

export function Stepper({ value, onStep, atMax, unitWord, itemWord, testID }: StepperProps) {
  const { colors, metrics } = useTheme();
  const size = Math.max(STEPPER_BUTTON, metrics.minTouch);
  const canDown = value > 0;
  const canUp = !atMax;
  return (
    <View
      className="flex-row items-center rounded-full border border-control bg-surface"
      style={{ alignSelf: "flex-start", flexShrink: 0 }}
      accessibilityLabel={`${itemWord}: ${value} ${unitWord}${value === 1 ? "" : "s"}`}
      testID={testID}
    >
      <Pressable
        onPress={() => onStep(-1)}
        disabled={!canDown}
        accessibilityRole="button"
        accessibilityLabel={`One ${unitWord} fewer of ${itemWord}`}
        accessibilityState={{ disabled: !canDown }}
        className="items-center justify-center rounded-full"
        style={{ width: size, height: size, opacity: canDown ? 1 : 0.4 }}
        testID={testID ? `${testID}-minus` : undefined}
      >
        <Glyph name="minus" size={20} color={colors.ink} />
      </Pressable>
      <Text variant="heading" tabular style={{ minWidth: 32, textAlign: "center" }} testID={testID ? `${testID}-value` : undefined}>
        {value}
      </Text>
      <Pressable
        onPress={() => onStep(1)}
        disabled={!canUp}
        accessibilityRole="button"
        accessibilityLabel={canUp ? `One ${unitWord} more of ${itemWord}` : `No more ${itemWord} in stock`}
        accessibilityState={{ disabled: !canUp }}
        className={`items-center justify-center rounded-full ${canUp ? "bg-action-strong" : ""}`}
        style={{ width: size, height: size, opacity: canUp ? 1 : 0.4 }}
        testID={testID ? `${testID}-plus` : undefined}
      >
        <Glyph name="plus" size={20} color={canUp ? colors["on-action-strong"] : colors.ink} />
      </Pressable>
    </View>
  );
}
