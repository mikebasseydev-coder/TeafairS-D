// One open room, live (B5): the thread read again on every realtime change
// to the room (B5b; a 60 s poll is the fallback), the room's messages still
// in the offline queue,
// the draft, and the composer's actions. A message that lands makes the
// thread read again, so its echo gives way to the server's copy. A read
// receipt is queued once per newest message from someone else.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useClaims } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { REALTIME_FALLBACK_POLL_MS, useRealtimeNudge } from "@/shared/network/use-realtime";
import { discardQueued, retryQueued } from "@/shared/network/queue/engine";
import { WAITING_ON_EARLIER } from "@/shared/network/queue/queue-model";
import { selectEntries, useQueueStore } from "@/shared/network/queue/queue-store";
import { KIND_WORDS } from "../services/chat-reply";
import { markRead, readThread, sendMessage } from "../services/chat-service";
import { selectDraft, useChatStore, type OpenRoom } from "../store/chat-store";
import type { ChatThreadViewProps, QueuedMessage } from "../screens/ChatThreadView";

export const THREAD_POLL_MS = REALTIME_FALLBACK_POLL_MS;

export function useChatRoom(room: OpenRoom | null): Omit<ChatThreadViewProps, "onBack" | "testID"> {
  const { activeTenantId } = useClaims();
  const roomId = room?.id ?? null;
  const load = useCallback(() => readThread(roomId as string), [roomId]);
  const thread = useLiveRead(roomId && activeTenantId ? `chat-thread:${activeTenantId}:${roomId}` : null, load, THREAD_POLL_MS);
  // B5b: a message posted, hidden or edited in this room reads the thread again
  useRealtimeNudge(roomId ? { table: "chat_messages", tenantId: activeTenantId ?? null, filter: { column: "channel_id", value: roomId } } : null, thread.refresh);
  const entries = useQueueStore(selectEntries);
  const draft = useChatStore(selectDraft(roomId));
  const setDraft = useChatStore((s) => s.setDraft);
  const clearDraft = useChatStore((s) => s.clearDraft);
  const [sendError, setSendError] = useState<string | null>(null);

  const mine = useMemo(
    () => entries.filter((e) => e.operation === "post_chat_message" && e.payload.p_channel_id === roomId),
    [entries, roomId],
  );
  const shownIds = useMemo(() => new Set(thread.view?.messages.map((m) => m.id) ?? []), [thread.view]);
  const queued: QueuedMessage[] = useMemo(
    () =>
      mine
        // a landed message stays as "Sent" until the thread shows the server's copy
        .filter((e) => e.status !== "DONE" || !shownIds.has(String((e.reply as { message_id?: unknown } | undefined)?.message_id ?? "")))
        .map((e) => ({
          id: e.id,
          body: String(e.payload.p_body),
          status: e.status,
          ...(e.lastError ? { error: e.lastError.message } : null),
          ...(e.lastError?.code === WAITING_ON_EARLIER ? { waitingOnEarlier: true } : null),
        })),
    [mine, shownIds],
  );

  // a message landed: read the thread again
  const landed = mine.filter((e) => e.status === "DONE").length;
  const refresh = thread.refresh;
  const seenLanded = useRef(landed);
  useEffect(() => {
    if (landed > seenLanded.current) refresh();
    seenLanded.current = landed;
  }, [landed, refresh]);

  // read up to the newest message from someone else, once each
  const marked = useRef<string | null>(null);
  useEffect(() => {
    const v = thread.view;
    if (!room || !v) return;
    const newest = [...v.messages].reverse().find((m) => !m.mine);
    if (!newest || marked.current === newest.id) return;
    if (v.read_up_to && Date.parse(v.read_up_to) >= Date.parse(newest.created_at)) return;
    marked.current = newest.id;
    try {
      markRead(room, newest.created_at);
    } catch {
      marked.current = null; // the queue was not ready; the next read tries again
    }
  }, [room, thread.view]);

  return {
    title: room?.title ?? "",
    kindWords: room ? KIND_WORDS[room.kind] : "",
    thread,
    queued,
    canPost: thread.view?.can_post ?? room?.canPost ?? false,
    draft,
    sendError,
    onDraft: (text) => {
      if (roomId) setDraft(roomId, text);
      if (sendError) setSendError(null);
    },
    onSend: () => {
      if (!room) return;
      try {
        sendMessage(room, draft);
        clearDraft(room.id);
        setSendError(null);
      } catch (e) {
        setSendError(e instanceof Error ? e.message : "This message cannot be sent.");
      }
    },
    onRetry: retryQueued,
    onEdit: (id) => {
      const e = mine.find((x) => x.id === id);
      if (!e || !roomId) return;
      // edit and resend: the text comes back to the composer; sending it again makes a new key (Spec B §8)
      setDraft(roomId, String(e.payload.p_body));
      discardQueued(id);
    },
    onDiscard: discardQueued,
  };
}
