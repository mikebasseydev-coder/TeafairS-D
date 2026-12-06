// The Action Inbox (B6), after the user's Notifications Inbox sample: Back
// and "Mark all read" at the top, one display title, a filter strip, then
// one card per update. Unread: the highlight ground with a focus border, a
// filled icon disc, ink body text and a dot (and "Unread" for screen
// readers). Read: the plain surface, a muted disc, muted body. Pure.
import { memo, useCallback } from "react";
import { FlatList, Pressable, View, type ListRenderItem } from "react-native";
import type { AppError } from "@/shared/network/errors";

/** On a tablet one readable column, centred, never stretched to the screen edge. */
const CONTENT_MAX = 720;
import {
  Badge,
  Banner,
  Button,
  ChoiceButtons,
  EmptyState,
  IconDisc,
  ScreenHeader,
  SkeletonList,
  Text,
  type GlyphName,
  type HeaderPill,
} from "@/shared/ui";
import {
  CATEGORY_WORDS,
  FILTERS,
  expiryWords,
  filterItems,
  whenWords,
  type Inbox,
  type InboxCategory,
  type InboxFilter,
  type InboxItem,
} from "../services/account-reply";

const ICON: Record<InboxCategory, GlyphName> = {
  monvelo: "shield",
  delivery: "truck",
  support: "ticket",
  chat: "chat",
  team: "people",
  other: "bell",
};

export type InboxViewProps = {
  inbox: Inbox | null;
  /** Ids marked read on this phone and not yet read back: shown read at once. */
  readHere: ReadonlySet<string>;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  now: number;
  filter: InboxFilter;
  onFilter: (f: InboxFilter) => void;
  onOpen: (item: InboxItem) => void;
  onMarkAll: () => void;
  /** The words after a mark-all ("Marked as read; it sends when back online"). */
  note?: string | null;
  status?: HeaderPill;
  onRefresh: () => void;
  onBack?: () => void;
  safeTop?: number;
  safeBottom?: number;
  testID?: string;
};

const Row = memo(function Row({ item, read, now, onOpen }: { item: InboxItem; read: boolean; now: number; onOpen: (i: InboxItem) => void }) {
  const expiry = read ? null : expiryWords(item.expires_at, now);
  const when = whenWords(item.created_at, now);
  return (
    <Pressable
      onPress={() => onOpen(item)}
      accessibilityRole="button"
      accessibilityLabel={[read ? null : "Unread", CATEGORY_WORDS[item.category], item.title, item.body, item.reference, expiry, when].filter(Boolean).join(". ")}
      className={`rounded-lg ${read ? "border border-hairline bg-surface" : "border-2 border-focus bg-highlight"}`}
      style={({ pressed }) => (pressed ? { opacity: 0.75 } : null)}
      testID={`inbox-item-${item.id}`}
    >
      {/* padding on an inner view: NativeWind's Pressable drops a style function's padding */}
      <View className="flex-row" style={{ gap: 12, padding: 12, minHeight: 72 }}>
        <IconDisc name={ICON[item.category]} tone={read ? "muted" : "strong"} size={40} testID={`inbox-disc-${item.id}`} />
        <View className="flex-1" style={{ gap: 4 }}>
          <View className="flex-row items-start" style={{ gap: 8 }}>
            <Text variant="body" className="flex-1 font-semibold" testID={`inbox-title-${item.id}`}>
              {item.title}
            </Text>
            {read ? null : (
              <View className="rounded-full bg-focus" style={{ width: 10, height: 10, marginTop: 6 }} testID={`inbox-unread-${item.id}`} />
            )}
          </View>
          {item.body ? (
            // an unread card's text is ink: muted grey is below 4.5:1 on the highlight ground
            <Text variant="caption" color={read ? "muted" : "ink"}>
              {item.body}
            </Text>
          ) : null}
          <View className="flex-row flex-wrap items-center" style={{ gap: 8 }}>
            <Text variant="caption" color={read ? "muted" : "ink"} tabular>
              {when}
            </Text>
            {expiry ? <Badge tone="warning" label={expiry} testID={`inbox-expiry-${item.id}`} /> : null}
          </View>
        </View>
      </View>
    </Pressable>
  );
});

export function InboxView(p: InboxViewProps) {
  const items = p.inbox ? filterItems(p.inbox.items, p.filter) : [];
  const unread = p.inbox ? p.inbox.items.filter((i) => !i.read && !p.readHere.has(i.id)).length : 0;
  const { onOpen, readHere, now } = p;
  const render: ListRenderItem<InboxItem> = useCallback(
    ({ item }) => <Row item={item} read={item.read || readHere.has(item.id)} now={now} onOpen={onOpen} />,
    [readHere, now, onOpen],
  );
  const pills: HeaderPill[] = [
    p.status ?? (p.offline ? { tone: "neutral", label: "Offline", testID: "inbox-status" } : { tone: "success", label: "Live", testID: "inbox-status" }),
  ];
  const head = (
    <View style={{ gap: 16, paddingBottom: 8 }}>
      <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
        {p.onBack ? <Button label="Back" icon="back" variant="secondary" onPress={p.onBack} testID="inbox-back" /> : <View />}
        <Button label="Mark all read" variant="secondary" icon="check" onPress={p.onMarkAll} disabled={!unread} testID="inbox-mark-all" />
      </View>
      <ScreenHeader
        title="Inbox"
        pills={pills}
        subtitle={p.inbox ? (unread ? `${unread} new update${unread === 1 ? "" : "s"}` : "All caught up") : "Holds, deliveries and tickets"}
        subtitleTestID="inbox-subtitle"
      >
        <ChoiceButtons options={FILTERS} value={p.filter} onChange={p.onFilter} label="Show" testIDPrefix="filter" direction="strip" bleed={16} />
      </ScreenHeader>
      {p.note ? <Banner tone="info" title={p.note} testID="inbox-note" /> : null}
      {p.offline ? (
        <Banner tone="warning" title="Unavailable offline" message="Updates come back when this phone reconnects. Read marks wait in the queue." testID="inbox-offline" />
      ) : null}
      {p.error && !p.offline ? (
        <Banner tone="danger" title={p.error.message} action={{ label: "Try again", onPress: p.onRefresh }} testID="inbox-error" />
      ) : null}
      {p.loading && !p.inbox ? <SkeletonList rows={4} testID="inbox-loading" /> : null}
    </View>
  );
  return (
    <FlatList
      className="flex-1 bg-canvas"
      data={items}
      keyExtractor={(i) => i.id}
      renderItem={render}
      extraData={readHere}
      ListHeaderComponent={head}
      ListEmptyComponent={
        p.inbox ? (
          <EmptyState
            title={p.filter === "all" ? "Nothing here yet" : `No ${FILTERS.find((f) => f.key === p.filter)!.label.toLowerCase()} updates`}
            message="Holds to decide, delivery problems and ticket replies land here as they happen."
            testID="inbox-empty"
          />
        ) : undefined
      }
      ItemSeparatorComponent={Gap}
      contentContainerStyle={{ padding: 16, paddingTop: (p.safeTop ?? 0) + 16, paddingBottom: (p.safeBottom ?? 0) + 24, width: "100%", maxWidth: CONTENT_MAX, alignSelf: "center" }}
      testID={p.testID ?? "inbox"}
    />
  );
}

function Gap() {
  return <View style={{ height: 8 }} />;
}
