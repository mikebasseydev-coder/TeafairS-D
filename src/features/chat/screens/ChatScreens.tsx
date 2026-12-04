// The live chat screens (B5). The tab: the rooms, and on a tablet the open
// room beside them. A phone opens a room as its own screen (the route
// /chat-room), so Back and the system back gesture return to the list.
import { useCallback, useEffect } from "react";
import { View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { selectAttention, selectPending, useQueueStatusStore } from "@/shared/network/queue/queue-status-store";
import { useClaims } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { REALTIME_FALLBACK_POLL_MS, useRealtimeNudge } from "@/shared/network/use-realtime";
import { EmptyState, ListDetail, SkeletonList, isTwoPane, useNow } from "@/shared/ui";
import { useChatBinding } from "../hooks/use-chat-binding";
import { useChatRoom } from "../hooks/use-chat-room";
import { readInbox } from "../services/chat-service";
import { useChatStore, type OpenRoom } from "../store/chat-store";
import { ChatInboxView } from "./ChatInboxView";
import { ChatThreadView, type ChatThreadViewProps } from "./ChatThreadView";

// B5b: realtime changes to the tenant's rooms read the list again; the poll is the fallback
export const INBOX_POLL_MS = REALTIME_FALLBACK_POLL_MS;

/** Today in Lagos (UTC+1, no daylight saving). */
const lagosDay = (now: number) => new Date(now + 60 * 60 * 1000).toISOString().slice(0, 10);

type Frame = Pick<ChatThreadViewProps, "safeTop" | "safeBottom" | "queue">;

function RoomPane({ room, onBack, testID, frame }: { room: OpenRoom; onBack?: () => void; testID?: string; frame?: Frame }) {
  const props = useChatRoom(room);
  return <ChatThreadView {...props} {...frame} onBack={onBack} testID={testID} />;
}

/** The Chat tab. `onOpenRoom` is the route's: on a phone it pushes /chat-room. */
export function ChatTabScreen({ onOpenRoom, testID = "tab-chat" }: { onOpenRoom: () => void; testID?: string }) {
  useChatBinding();
  const { activeTenantId } = useClaims();
  const inbox = useLiveRead(activeTenantId ? `chat-inbox:${activeTenantId}` : null, readInbox, INBOX_POLL_MS);
  // every post updates its room's chat_channels row (A4), so one tenant-wide subscription keeps unread counts live
  useRealtimeNudge({ table: "chat_channels", tenantId: activeTenantId ?? null }, inbox.refresh);
  const open = useChatStore((s) => s.open);
  const setOpen = useChatStore((s) => s.setOpen);
  const { width } = useWindowDimensions();
  const twoPane = isTwoPane(width);
  const today = lagosDay(useNow(60_000));
  const onOpen = useCallback(
    (c: { channel_id: string; title: string; kind: OpenRoom["kind"]; can_post: boolean }) => {
      setOpen({ id: c.channel_id, title: c.title, kind: c.kind, canPost: c.can_post });
      if (!twoPane) onOpenRoom();
    },
    [setOpen, twoPane, onOpenRoom],
  );
  return (
    <View className="flex-1" testID={testID}>
      <ListDetail
        list={<ChatInboxView inbox={inbox} onOpen={onOpen} selectedId={twoPane ? open?.id : null} today={today} />}
        detail={open ? <RoomPane key={open.id} room={open} /> : <EmptyState title="Chat" message="Select a conversation." testID="chat-detail-empty" />}
      />
    </View>
  );
}

/**
 * A room on its own screen (phone). With no room open it goes back to the
 * list. A pushed route has no shell header, so the room keeps clear of the
 * system bars itself and shows the phone's queue in its own header.
 */
export function ChatRoomScreen({ onBack, onOpenQueue }: { onBack: () => void; onOpenQueue?: () => void }) {
  const bound = useChatBinding();
  const open = useChatStore((s) => s.open);
  const insets = useSafeAreaInsets();
  const pending = useQueueStatusStore(selectPending);
  const attention = useQueueStatusStore(selectAttention);
  useEffect(() => {
    if (bound && !open) onBack();
  }, [bound, open, onBack]);
  if (!bound)
    return (
      <View style={{ paddingTop: insets.top }}>
        <SkeletonList rows={4} testID="chat-room-loading" />
      </View>
    );
  if (!open) return null;
  return (
    <RoomPane
      key={open.id}
      room={open}
      onBack={onBack}
      testID="chat-room"
      frame={{ safeTop: insets.top, safeBottom: insets.bottom, queue: { pending, attention, onOpen: onOpenQueue } }}
    />
  );
}
