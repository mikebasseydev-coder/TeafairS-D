// The live Needs attention screen and its gallery samples (B5).
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useDeviceOffline } from "@/shared/network/connectivity";
import { discardQueued, retryQueued } from "@/shared/network/queue/engine";
import { WAITING_ON_EARLIER, type QueuedMutation } from "@/shared/network/queue/queue-model";
import { selectEntries, useQueueStore } from "@/shared/network/queue/queue-store";
import { Badge, ChoiceButtons, Text, useNow } from "@/shared/ui";
import { useAttentionStore } from "../store/attention-store";
import { QueueView, type QueueItem } from "./QueueView";

const toItem = (e: QueuedMutation): QueueItem => ({
  id: e.id,
  label: e.label,
  ...(e.preview ? { preview: e.preview } : null),
  status: e.status,
  enqueuedAt: e.enqueuedAt,
  attempts: e.attempts,
  nextAttemptAt: e.nextAttemptAt,
  ...(e.lastError ? { error: e.lastError.message } : null),
  ...(e.lastError?.code === WAITING_ON_EARLIER ? { waitingOnEarlier: true } : null),
});

/** The live screen: this user's entries in the active tenant's queue. */
export function QueueScreen({ onBack }: { onBack?: () => void }) {
  const entries = useQueueStore(selectEntries);
  const session = useQueueStore((s) => s.session);
  const offline = useDeviceOffline();
  const now = useNow(1_000);
  const { confirming, askDiscard, cancelDiscard } = useAttentionStore();
  const insets = useSafeAreaInsets();
  const items = useMemo(
    () => entries.filter((e) => session && e.userId === session.userId && e.tenantId === session.tenantId && e.status !== "DONE").map(toItem),
    [entries, session],
  );
  return (
    <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top }}>
      <QueueView
        items={items}
        now={now}
        offline={offline}
        confirming={confirming}
        onRetry={retryQueued}
        onAskDiscard={askDiscard}
        onConfirmDiscard={(id) => {
          discardQueued(id);
          cancelDiscard();
        }}
        onCancelDiscard={cancelDiscard}
        onBack={onBack}
        safeBottom={insets.bottom}
      />
    </View>
  );
}

const STATES = [
  { key: "both", label: "Both" },
  { key: "waiting", label: "Waiting" },
  { key: "offline", label: "Offline" },
  { key: "empty", label: "Empty" },
] as const;
type StateKey = (typeof STATES)[number]["key"];

/** The samples (teafair://gallery -> Queue and chat previews -> Offline queue). Nothing is sent. */
export function QueuePreviewScreen() {
  const [state, setState] = useState<StateKey>("both");
  const [confirming, setConfirming] = useState<string | null>(null);
  const insets = useSafeAreaInsets();
  const [now] = useState(() => Date.now());
  const attention: QueueItem[] = [
    {
      id: "s1",
      label: "Message to Ngozi Adebayo-Okonkwo",
      preview: "Ngozi, can you cover Allen tomorrow?",
      status: "TERMINAL",
      enqueuedAt: now - 9 * 60_000,
      attempts: 1,
      nextAttemptAt: now,
      error: "this person is no longer available",
    },
    {
      id: "s2",
      label: "Message to Ngozi Adebayo-Okonkwo",
      preview: "Thanks either way.",
      status: "TERMINAL",
      enqueuedAt: now - 8 * 60_000,
      attempts: 0,
      nextAttemptAt: now,
      error: "Waits on an earlier change that needs attention.",
      waitingOnEarlier: true,
    },
  ];
  const waiting: QueueItem[] = [
    { id: "s3", label: "Message to Ikeja territory", preview: "On my way to Ogba now; back by four.", status: "PENDING", enqueuedAt: now - 3 * 60_000, attempts: 2, nextAttemptAt: now + 8_000 },
    { id: "s4", label: "Read receipt for Lagos zone", status: "IN_FLIGHT", enqueuedAt: now - 60_000, attempts: 0, nextAttemptAt: now },
  ];
  const items = state === "both" ? [...attention, ...waiting] : state === "empty" ? [] : waiting;
  return (
    <View className="flex-1 bg-canvas" testID="queue-preview">
      <View className="border-b border-hairline bg-surface" style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="label">Offline queue</Text>
          <Badge tone="neutral" label="Preview data" testID="preview-badge" />
        </View>
        <ChoiceButtons options={STATES} value={state} onChange={setState} label="State" testIDPrefix="state" direction="strip" bleed={12} />
      </View>
      <QueueView
        items={items}
        now={now}
        offline={state === "offline"}
        confirming={confirming}
        onRetry={() => {}}
        onAskDiscard={setConfirming}
        onConfirmDiscard={() => setConfirming(null)}
        onCancelDiscard={() => setConfirming(null)}
      />
    </View>
  );
}
