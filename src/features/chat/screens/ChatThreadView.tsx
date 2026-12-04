// One room (B5): the server's messages, the phone's own messages still in
// the offline queue beneath them, and the composer. Pure: the live screen
// and the gallery samples hand it the read, the queued messages and the
// draft. Offline, the server's messages are "Unavailable offline" (nothing
// is cached on the phone), while the composer keeps working: a message
// waits on the phone and sends itself when the device is back online.
import { useRef, type ComponentRef } from "react";
import { ScrollView, View } from "react-native";
import type { LiveRead } from "@/shared/network/live-read";
import { OFFLINE } from "@/shared/network/live-read";
import { queueTone, type QueueStatus } from "@/shared/network/queue/queue-tone";
import { lagosTime } from "@/shared/format";
import { Badge, Banner, Button, Field, QueueButton, SkeletonList, Text, TileCaption, useKeyboardOverlap, type MeasurableView } from "@/shared/ui";
import { MAX_BODY, type ChatMessage, type ChatThread } from "../services/chat-reply";

export type ThreadRead = Pick<LiveRead<ChatThread>, "view" | "error" | "loading" | "offline" | "refresh">;

/** A message of mine still in the queue. */
export type QueuedMessage = { id: string; body: string; status: QueueStatus; error?: string; waitingOnEarlier?: boolean };

const QUEUED_WORDS: Record<QueueStatus, string> = {
  PENDING: "Waiting to send",
  IN_FLIGHT: "Sending",
  TERMINAL: "Needs attention",
  DONE: "Sent",
};

export type ChatThreadViewProps = {
  title: string;
  kindWords: string;
  thread: ThreadRead;
  queued: QueuedMessage[];
  /** False for an announcement room unless the reader is a ZSM. */
  canPost: boolean;
  draft: string;
  onDraft: (text: string) => void;
  onSend: () => void;
  sendError: string | null;
  onRetry: (id: string) => void;
  onEdit: (id: string) => void;
  onDiscard: (id: string) => void;
  /** A phone shows the room as its own screen, with a way back. */
  onBack?: () => void;
  /**
   * On its own screen the room sits under the status bar and above the
   * gesture or navigation bar (edge-to-edge): the route's safe-area insets.
   * Inside the shell (a tablet pane) the shell already keeps clear of them.
   */
  safeTop?: number;
  safeBottom?: number;
  /** The phone's queue, shown in the room's header: a pushed route has no shell header. */
  queue?: { pending: number; attention: number; onOpen?: () => void };
  testID?: string;
};

function Bubble({ m }: { m: ChatMessage }) {
  return (
    <View
      className={`rounded-xl border bg-surface ${m.mine ? "self-end border-control" : "self-start border-hairline"}`}
      style={{ maxWidth: "88%", paddingHorizontal: 12, paddingVertical: 8, gap: 2 }}
      testID={`msg-${m.id}`}
    >
      {m.mine ? null : (
        <Text variant="caption" className="font-semibold">
          {m.sender}
        </Text>
      )}
      {m.hidden ? (
        <TileCaption>A moderator removed this message.</TileCaption>
      ) : (
        <Text variant="body" testID={`msg-body-${m.id}`}>
          {m.body}
        </Text>
      )}
      <Text variant="caption" color="muted" tabular>
        {m.mine ? "You" : ""}
        {m.mine ? " · " : ""}
        {lagosTime(m.created_at)}
      </Text>
    </View>
  );
}

function Queued({ q, onRetry, onEdit, onDiscard }: { q: QueuedMessage } & Pick<ChatThreadViewProps, "onRetry" | "onEdit" | "onDiscard">) {
  const attention = q.status === "TERMINAL";
  return (
    <View
      className={`self-end rounded-xl border bg-surface ${attention ? "border-tone-danger" : "border-control"}`}
      style={{ maxWidth: "88%", paddingHorizontal: 12, paddingVertical: 8, gap: 6 }}
      testID={`queued-${q.id}`}
    >
      <Text variant="body">{q.body}</Text>
      <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
        <Badge tone={queueTone[q.status]} label={QUEUED_WORDS[q.status]} testID={`queued-status-${q.id}`} />
      </View>
      {attention && q.error ? (
        <Text variant="caption" testID={`queued-error-${q.id}`}>
          {q.error}
        </Text>
      ) : null}
      {attention ? (
        <View className="flex-row flex-wrap" style={{ gap: 8 }}>
          {q.waitingOnEarlier ? null : <Button variant="secondary" label="Retry" onPress={() => onRetry(q.id)} testID={`queued-retry-${q.id}`} />}
          <Button variant="secondary" label="Edit" onPress={() => onEdit(q.id)} testID={`queued-edit-${q.id}`} />
          <Button variant="secondary" label="Discard" onPress={() => onDiscard(q.id)} testID={`queued-discard-${q.id}`} />
        </View>
      ) : null}
    </View>
  );
}

export function ChatThreadView(p: ChatThreadViewProps) {
  const { thread } = p;
  const v = thread.view;
  const tooLong = p.draft.length > MAX_BODY;
  const canSend = p.canPost && p.draft.trim().length > 0 && !tooLong;
  const box = useRef<MeasurableView>(null);
  const keyboard = useKeyboardOverlap(box);
  const list = useRef<ComponentRef<typeof ScrollView>>(null);
  // the composer sits above the keyboard when it is open, else above the system bar
  const bottom = Math.max(p.safeBottom ?? 0, keyboard.overlap);
  return (
    <View ref={box} onLayout={keyboard.onLayout} className="flex-1 bg-canvas" style={{ paddingBottom: bottom }} testID={p.testID ?? "chat-thread"}>
      <View
        className="border-b border-hairline bg-surface"
        style={{ paddingHorizontal: 12, paddingTop: (p.safeTop ?? 0) + 8, paddingBottom: 8, gap: 8 }}
        testID="chat-header"
      >
        <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
          {p.onBack ? <Button variant="secondary" label="Back" onPress={p.onBack} testID="chat-back" /> : null}
          <View className="flex-1" style={{ minWidth: 160, gap: 2 }}>
            <Text variant="label" accessibilityRole="header" testID="chat-title">
              {p.title}
            </Text>
            <TileCaption>{p.kindWords}</TileCaption>
          </View>
        </View>
        {p.queue ? <QueueButton pending={p.queue.pending} attention={p.queue.attention} onPress={p.queue.onOpen} prefix="room" /> : null}
        {thread.offline ? (
          <Banner tone="warning" title="You're offline" message="New messages wait on this phone and send when you're back online." testID="chat-offline" />
        ) : null}
      </View>

      <ScrollView
        ref={list}
        className="flex-1"
        contentContainerStyle={{ padding: 12, gap: 8 }}
        // the newest message, and one just queued, stay in view, also when the keyboard opens
        onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}
        onLayout={() => list.current?.scrollToEnd({ animated: false })}
        keyboardShouldPersistTaps="handled"
        testID="chat-messages"
      >
        {thread.offline ? (
          <TileCaption testID="chat-thread-offline">{OFFLINE}</TileCaption>
        ) : thread.error && !v ? (
          <Banner tone="danger" title="Messages could not be read" message={thread.error.message} action={{ label: "Try again", onPress: thread.refresh }} testID="chat-thread-error" />
        ) : !v ? (
          <SkeletonList rows={4} />
        ) : v.messages.length === 0 && p.queued.length === 0 ? (
          <TileCaption testID="chat-empty">No messages yet.</TileCaption>
        ) : (
          v.messages.map((m) => <Bubble key={m.id} m={m} />)
        )}
        {p.queued.map((q) => (
          <Queued key={q.id} q={q} onRetry={p.onRetry} onEdit={p.onEdit} onDiscard={p.onDiscard} />
        ))}
      </ScrollView>

      <View className="border-t border-hairline bg-surface" style={{ padding: 12, gap: 8 }}>
        {p.canPost ? (
          <>
            <Field
              label="Message"
              value={p.draft}
              onChangeText={p.onDraft}
              multiline
              placeholder="Write to the room"
              error={tooLong ? `A message is at most ${MAX_BODY} characters (${p.draft.length} now).` : (p.sendError ?? undefined)}
              testID="chat-composer"
            />
            <View className="flex-row justify-end" style={{ gap: 8 }}>
              <Button label="Send" onPress={p.onSend} disabled={!canSend} testID="chat-send" />
            </View>
          </>
        ) : (
          <TileCaption testID="chat-read-only">Only zone managers post announcements.</TileCaption>
        )}
      </View>
    </View>
  );
}
