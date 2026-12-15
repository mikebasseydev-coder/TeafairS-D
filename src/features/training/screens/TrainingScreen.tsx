// Account → Training guide & sandbox (user, 2026-12-15): the active role's
// guide, from personas.ts: the chain (upline, you, downline), how they sign
// in, the step-by-step workflow, the guardrails, and the way into the
// sandbox. Read-only words; it works offline. Every role reaches it from
// Account (the full Account screen, or the header's Account sheet).
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useActiveRole } from "@/features/auth";
import { Banner, Button, Card, EmptyState, ScreenHeader, SectionHead, Text, TileCaption } from "@/shared/ui";
import { AUTH_WORDS, COMMON_GUARDRAILS, SANDBOX_BANNER, personaFor } from "../services/personas";
import { scriptFileName, totalSeconds } from "../services/script-doc";

function Numbered({ items, testID }: { items: string[]; testID: string }) {
  return (
    <View style={{ gap: 8 }} testID={testID}>
      {items.map((w, i) => (
        <View key={w} className="flex-row" style={{ gap: 8 }}>
          <Text variant="body" tabular style={{ minWidth: 20 }}>
            {i + 1}.
          </Text>
          <Text variant="body" style={{ flex: 1 }}>
            {w}
          </Text>
        </View>
      ))}
    </View>
  );
}

export function TrainingScreen({ onBack, onStartSandbox, testID }: { onBack: () => void; onStartSandbox: () => void; testID?: string }) {
  const insets = useSafeAreaInsets();
  const p = personaFor(useActiveRole());
  return (
    <ScrollView
      className="flex-1 bg-canvas"
      contentContainerStyle={{ padding: 16, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 24, gap: 16 }}
      testID={testID ?? "training"}
    >
      <View className="flex-row flex-wrap items-start justify-between" style={{ gap: 8 }}>
        <View style={{ flexShrink: 1 }}>
          <ScreenHeader title="Training guide" subtitle={p ? p.title : "Your role"} subtitleTestID="training-role" />
        </View>
        <Button label="Back" variant="secondary" onPress={onBack} testID="training-back" />
      </View>
      {!p ? (
        <EmptyState title="No guide yet" message="Your role's guide appears once your membership is active." testID="training-empty" />
      ) : (
        <>
          <TileCaption>{p.summary}</TileCaption>
          <TileCaption testID="training-video">
            Onboarding video: {totalSeconds(p)} s ({scriptFileName(p.role).replace(/\.md$/, "")})
          </TileCaption>

          <Card testID="training-chain">
            <View style={{ gap: 12 }}>
              <SectionHead title="Your chain" />
              <View style={{ gap: 2 }}>
                <Text variant="caption" color="muted">
                  You report to
                </Text>
                <Text variant="body" testID="training-upline">
                  {p.upline}
                </Text>
              </View>
              <View style={{ gap: 2 }}>
                <Text variant="caption" color="muted">
                  You
                </Text>
                <Text variant="heading">{p.title}</Text>
              </View>
              <View style={{ gap: 2 }}>
                <Text variant="caption" color="muted">
                  You are responsible for
                </Text>
                <Text variant="body" testID="training-downline">
                  {p.downline}
                </Text>
              </View>
            </View>
          </Card>

          <Card testID="training-auth">
            <View style={{ gap: 8 }}>
              <SectionHead title="How you sign in" />
              <Text variant="body">{AUTH_WORDS[p.auth].title}</Text>
              <TileCaption>{AUTH_WORDS[p.auth].detail}</TileCaption>
            </View>
          </Card>

          <Card>
            <View style={{ gap: 12 }}>
              <SectionHead title="Step by step" />
              <Numbered items={p.workflow} testID="training-steps" />
            </View>
          </Card>

          <Card>
            <View style={{ gap: 12 }}>
              <SectionHead title="Guardrails" />
              <Numbered items={[...p.guardrails, ...COMMON_GUARDRAILS]} testID="training-guardrails" />
            </View>
          </Card>

          <Card testID="training-sandbox">
            <View style={{ gap: 12 }}>
              <SectionHead title="Sandbox practice" />
              <Banner tone="warning" title={SANDBOX_BANNER} message="Practice here first: nothing is sent, queued or saved." />
              <Text variant="body">{p.sandbox.title}</Text>
              <Button label="Start practice" icon="check" onPress={onStartSandbox} testID="training-start-sandbox" />
            </View>
          </Card>
        </>
      )}
    </ScrollView>
  );
}
