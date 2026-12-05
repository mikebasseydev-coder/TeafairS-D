// The phone's queue at a glance (B5): "N waiting to send" and "N need(s)
// attention" in one bordered button, at least 48 dp tall, that opens Needs
// attention. Shown by the shell header and by a chat room on its own screen
// (a pushed route has no shell header), so a queued write is never invisible.
// Renders nothing when the queue is empty.
import { Pressable } from "react-native";
import { Badge } from "./Badge";
import { queueWords } from "./native-frame";

export type QueueButtonProps = {
  pending: number;
  attention: number;
  onPress?: () => void;
  /** testIDs: `<prefix>-queue`, `<prefix>-pending`, `<prefix>-attention`. */
  prefix?: string;
};

export function QueueButton({ pending, attention, onPress, prefix = "shell" }: QueueButtonProps) {
  if (pending <= 0 && attention <= 0) return null;
  const w = queueWords(pending, attention);
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole="button"
      accessibilityLabel={`Changes on this phone: ${pending} waiting to send, ${attention} needing attention`}
      className="flex-row flex-wrap items-center self-start rounded-lg border border-control bg-surface"
      style={{ gap: 8, minHeight: 48, paddingHorizontal: 8, paddingVertical: 6 }}
      testID={`${prefix}-queue`}
    >
      {w.pending ? <Badge tone="pending" label={w.pending} testID={`${prefix}-pending`} /> : null}
      {w.attention ? <Badge tone="danger" label={w.attention} testID={`${prefix}-attention`} /> : null}
    </Pressable>
  );
}
