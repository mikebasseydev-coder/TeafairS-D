// Needs attention (Spec B §8; B5): what this phone still has to send, in
// two parts. "Needs attention": a write the database refused, with the
// database's own words, to retry (same key) or discard (asked twice).
// "Waiting to send": writes held while offline or backing off, with when
// they were made and when the next try is. Pure: the live screen and the
// gallery samples hand it the entries.
import { ScrollView, View } from "react-native";
import { queueTone, type QueueStatus } from "@/shared/network/queue/queue-tone";
import { lagosTime } from "@/shared/format";
import { Badge, Banner, Button, Card, EmptyState, Text, TileCaption } from "@/shared/ui";

export type QueueItem = {
  id: string;
  label: string;
  preview?: string;
  status: QueueStatus;
  enqueuedAt: number;
  attempts: number;
  nextAttemptAt: number;
  error?: string;
  /** Held back only because an earlier change needs attention. */
  waitingOnEarlier?: boolean;
};

export type QueueViewProps = {
  items: QueueItem[];
  now: number;
  offline: boolean;
  confirming: string | null;
  onRetry: (id: string) => void;
  onAskDiscard: (id: string) => void;
  onConfirmDiscard: (id: string) => void;
  onCancelDiscard: () => void;
  onBack?: () => void;
  /** The route's bottom safe-area inset (edge-to-edge): the last card stays above the gesture or navigation bar. */
  safeBottom?: number;
  testID?: string;
};

const STATUS_WORDS: Record<QueueStatus, string> = { PENDING: "Waiting to send", IN_FLIGHT: "Sending", TERMINAL: "Needs attention", DONE: "Sent" };

function nextTry(item: QueueItem, now: number, offline: boolean): string {
  if (item.status === "IN_FLIGHT") return "Sending now";
  if (offline) return "Sends when this phone is back online";
  const s = Math.ceil((item.nextAttemptAt - now) / 1000);
  if (s <= 0) return "Sending shortly";
  return s < 60 ? `Next try in ${s} s` : `Next try in ${Math.ceil(s / 60)} min`;
}

function tries(n: number): string {
  return n === 0 ? "Not tried yet" : `Tried ${n} time${n === 1 ? "" : "s"}`;
}

function Item({ item, p }: { item: QueueItem; p: QueueViewProps }) {
  const attention = item.status === "TERMINAL";
  const confirming = p.confirming === item.id;
  return (
    <Card testID={`queue-item-${item.id}`}>
      <View style={{ gap: 8 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="label" className="flex-1" style={{ minWidth: 160 }}>
            {item.label}
          </Text>
          <Badge tone={queueTone[item.status]} label={STATUS_WORDS[item.status]} testID={`queue-status-${item.id}`} />
        </View>
        {item.preview ? <Text variant="body">{item.preview}</Text> : null}
        {attention && item.error ? (
          <Text variant="caption" testID={`queue-error-${item.id}`}>
            {item.error}
          </Text>
        ) : null}
        <TileCaption>
          Made at {lagosTime(new Date(item.enqueuedAt).toISOString())} · {tries(item.attempts)}
          {attention ? "" : ` · ${nextTry(item, p.now, p.offline)}`}
        </TileCaption>
        {attention && !confirming ? (
          <View className="flex-row flex-wrap" style={{ gap: 8 }}>
            {item.waitingOnEarlier ? null : <Button variant="secondary" label="Retry" onPress={() => p.onRetry(item.id)} testID={`queue-retry-${item.id}`} />}
            <Button variant="secondary" label="Discard" onPress={() => p.onAskDiscard(item.id)} testID={`queue-discard-${item.id}`} />
          </View>
        ) : null}
        {confirming ? (
          <View style={{ gap: 8 }} testID={`queue-confirm-${item.id}`}>
            <Text variant="caption">Discard for good? It will not be sent.</Text>
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              <Button variant="secondary" label="Discard" onPress={() => p.onConfirmDiscard(item.id)} testID={`queue-confirm-discard-${item.id}`} />
              <Button variant="secondary" label="Keep" onPress={p.onCancelDiscard} testID={`queue-keep-${item.id}`} />
            </View>
          </View>
        ) : null}
      </View>
    </Card>
  );
}

export function QueueView(p: QueueViewProps) {
  const attention = p.items.filter((i) => i.status === "TERMINAL");
  const waiting = p.items.filter((i) => i.status === "PENDING" || i.status === "IN_FLIGHT");
  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: (p.safeBottom ?? 0) + 48 }} testID={p.testID ?? "queue"}>
      <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
        {p.onBack ? <Button variant="secondary" label="Back" onPress={p.onBack} testID="queue-back" /> : null}
        <Text variant="title" accessibilityRole="header">
          Changes on this phone
        </Text>
      </View>
      {p.offline ? <Banner tone="warning" title="You're offline" message="Waiting changes send themselves when this phone is back online." testID="queue-offline" /> : null}
      {attention.length === 0 && waiting.length === 0 ? (
        <EmptyState title="Nothing waiting" message="Everything you changed has been sent." testID="queue-empty" />
      ) : null}
      {attention.length > 0 ? (
        <View style={{ gap: 8 }} testID="queue-attention">
          <Text variant="heading" accessibilityRole="header">
            Needs attention
          </Text>
          <TileCaption>These were refused. The words under each are the server&apos;s.</TileCaption>
          {attention.map((i) => (
            <Item key={i.id} item={i} p={p} />
          ))}
        </View>
      ) : null}
      {waiting.length > 0 ? (
        <View style={{ gap: 8 }} testID="queue-waiting">
          <Text variant="heading" accessibilityRole="header">
            Waiting to send
          </Text>
          {waiting.map((i) => (
            <Item key={i.id} item={i} p={p} />
          ))}
        </View>
      ) : null}
    </ScrollView>
  );
}
