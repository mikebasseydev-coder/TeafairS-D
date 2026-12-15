// The Sandbox Practice Mode (user, 2026-12-15): the active role's practice
// task, one question at a time, under a banner that never leaves the screen:
// SANDBOX — NO LIVE STOCK OR MONEY MOVED. The run lives in the in-memory
// sandbox store only; nothing here reads or writes the server, the queue or
// the phone's storage.
import { useEffect } from "react";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useActiveRole } from "@/features/auth";
import { Banner, Button, Card, ChoiceButtons, EmptyState, ScreenHeader, Text, TileCaption } from "@/shared/ui";
import { PERSONAS, SANDBOX_BANNER } from "../services/personas";
import { useSandboxStore } from "../store/sandbox-store";

export function SandboxScreen({ onDone, testID }: { onDone: () => void; testID?: string }) {
  const insets = useSafeAreaInsets();
  const role = useActiveRole();
  const run = useSandboxStore((s) => s.run);
  const start = useSandboxStore((s) => s.start);
  const choose = useSandboxStore((s) => s.choose);
  const next = useSandboxStore((s) => s.next);
  const stop = useSandboxStore((s) => s.stop);

  // a run belongs to the role it started under
  useEffect(() => {
    if (role && (!run || run.role !== role)) start(role);
  }, [role, run, start]);

  const leave = () => {
    stop();
    onDone();
  };
  const p = run ? PERSONAS[run.role] : null;
  const step = p && run && !run.done ? p.sandbox.steps[run.step] : null;
  const chosen = step && run?.chosen != null ? step.options[run.chosen] : null;

  return (
    <View className="flex-1 bg-canvas" testID={testID ?? "sandbox"}>
      <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 16 }}>
        <Banner tone="warning" title={SANDBOX_BANNER} message="Practice only: nothing is sent, queued or saved." testID="sandbox-banner" />
      </View>
      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 24, gap: 16 }}>
        <View className="flex-row flex-wrap items-start justify-between" style={{ gap: 8 }}>
          <View style={{ flexShrink: 1 }}>
            <ScreenHeader
              title="Sandbox"
              subtitle={p ? `${p.sandbox.title}${run && !run.done ? ` · ${run.step + 1} of ${p.sandbox.steps.length}` : ""}` : undefined}
              subtitleTestID="sandbox-progress"
            />
          </View>
          <Button label="Leave" variant="secondary" onPress={leave} testID="sandbox-leave" />
        </View>

        {!p ? <EmptyState title="No practice yet" message="Your role's practice appears once your membership is active." /> : null}

        {step && run ? (
          <Card testID="sandbox-step">
            <View style={{ gap: 12 }}>
              <Text variant="heading" testID="sandbox-prompt">
                {step.prompt}
              </Text>
              <ChoiceButtons
                options={step.options.map((o, i) => ({ key: String(i), label: o.label }))}
                value={run.chosen == null ? null : String(run.chosen)}
                onChange={(k) => choose(Number(k))}
                label="Your answer"
                testIDPrefix="sandbox-option"
                direction="column"
              />
              {chosen ? (
                <Banner tone={chosen.correct ? "success" : "danger"} title={chosen.correct ? "Right" : "Not quite"} message={chosen.feedback} testID="sandbox-feedback" />
              ) : null}
              <Button label="Next" onPress={next} disabled={!chosen?.correct} testID="sandbox-next" />
            </View>
          </Card>
        ) : null}

        {run?.done && p ? (
          <Card testID="sandbox-done">
            <View style={{ gap: 12 }}>
              <Text variant="heading">Practice complete</Text>
              <TileCaption>
                {run.mistakes === 0 ? "Every answer right first time." : `${run.mistakes} ${run.mistakes === 1 ? "answer" : "answers"} to revisit; the guide explains each.`} No live stock or money moved.
              </TileCaption>
              <Button label="Practise again" variant="secondary" onPress={() => start(run.role)} testID="sandbox-again" />
              <Button label="Back to the guide" onPress={leave} testID="sandbox-finish" />
            </View>
          </Card>
        ) : null}
      </ScrollView>
    </View>
  );
}
