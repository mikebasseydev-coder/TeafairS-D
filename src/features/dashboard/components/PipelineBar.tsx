// The order pipeline as one segmented bar plus a labelled count per stage:
// the words and numbers carry the meaning, the bar the proportion.
import { View } from "react-native";
import { Text, ToneIcon, useTheme } from "@/shared/ui";
import type { Stage as PipelineStage } from "../services/dashboard-view";
import { count } from "@/shared/format";

export function PipelineBar({ stages }: { stages: PipelineStage[] }) {
  const { tones, colors } = useTheme();
  const total = stages.reduce((s, x) => s + x.count, 0);
  return (
    <View style={{ gap: 10 }}>
      <View
        className="flex-row overflow-hidden rounded-full"
        style={{ height: 8, gap: 2, backgroundColor: colors.skeleton }}
        accessibilityRole="image"
        accessibilityLabel={stages.map((s) => `${s.label} ${s.count}`).join(", ")}
      >
        {stages
          .filter((s) => s.count > 0)
          .map((s) => (
            <View key={s.key} style={{ flex: s.count / Math.max(1, total), backgroundColor: tones[s.tone].mark, minWidth: 4 }} />
          ))}
      </View>
      <View className="flex-row flex-wrap" style={{ columnGap: 14, rowGap: 4 }}>
        {stages.map((s) => (
          <View key={s.key} className="flex-row items-center" style={{ gap: 4 }}>
            <ToneIcon tone={s.tone} size={12} />
            <Text variant="caption" color="muted">
              {s.label}
            </Text>
            <Text variant="caption" className="font-semibold" tabular>
              {count(s.count)}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
