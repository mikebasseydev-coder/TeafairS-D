// The rooms (B5): the active tenant's chat rooms, newest first, with what
// is unread. Pure: the live tab and the gallery samples hand it the read.
// Offline it says "Unavailable offline" (room names are not kept on the
// phone); a room already open keeps its composer.
import { ScrollView, View } from "react-native";
import type { LiveRead } from "@/shared/network/live-read";
import { OFFLINE } from "@/shared/network/live-read";
import { count, day, lagosTime } from "@/shared/format";
import { Banner, ListRow, SkeletonList, Text, TileCaption } from "@/shared/ui";
import { KIND_WORDS, type ChatChannel, type ChatInbox } from "../services/chat-reply";

export type InboxRead = Pick<LiveRead<ChatInbox>, "view" | "error" | "loading" | "offline" | "refresh">;

export type ChatInboxViewProps = {
  inbox: InboxRead;
  onOpen: (c: ChatChannel) => void;
  /** The room open beside the list (tablet). */
  selectedId?: string | null;
  /** Today's date in Lagos (yyyy-mm-dd): a message today shows its time, older ones their day. */
  today: string;
  testID?: string;
};

function when(c: ChatChannel, today: string): string {
  if (!c.last_message_at) return "No messages yet";
  const lagos = new Date(Date.parse(c.last_message_at) + 60 * 60 * 1000).toISOString().slice(0, 10);
  return lagos === today ? lagosTime(c.last_message_at) : day(lagos);
}

export function ChatInboxView({ inbox, onOpen, selectedId, today, testID = "chat-inbox" }: ChatInboxViewProps) {
  const v = inbox.view;
  return (
    <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 24 }} testID={testID}>
      <Text variant="title" accessibilityRole="header" className="px-4 pb-2 pt-4">
        Chat
      </Text>
      {inbox.offline ? (
        <View style={{ paddingHorizontal: 16, gap: 8 }}>
          <TileCaption testID="chat-inbox-offline">{OFFLINE}</TileCaption>
        </View>
      ) : inbox.error && !v ? (
        <View style={{ paddingHorizontal: 16 }}>
          <Banner tone="danger" title="Rooms could not be read" message={inbox.error.message} action={{ label: "Try again", onPress: inbox.refresh }} testID="chat-inbox-error" />
        </View>
      ) : !v ? (
        <SkeletonList rows={4} />
      ) : v.channels.length === 0 ? (
        <View style={{ paddingHorizontal: 16 }}>
          <TileCaption testID="chat-inbox-empty">No rooms yet.</TileCaption>
        </View>
      ) : (
        v.channels.map((c) => (
          <ListRow
            key={c.channel_id}
            wrap
            title={c.title}
            subtitle={`${KIND_WORDS[c.kind]} · ${when(c, today)}${selectedId === c.channel_id ? " · open" : ""}`}
            badge={c.unread > 0 ? { tone: "info", label: `${count(c.unread)}${c.unread >= 100 ? "+" : ""} new` } : undefined}
            onPress={() => onOpen(c)}
            testID={`room-${c.channel_id}`}
          />
        ))
      )}
    </ScrollView>
  );
}
