// The live Action Inbox (B6). Read live (get_my_inbox, the active tenant
// only); a new notification for this person, or a ticket change in this
// tenant, nudges a read at once (B5b realtime), with a slower poll as the
// fallback. Opening an update marks it read and "Mark all read" marks the
// rest: both go through the offline queue, and show read on this phone at
// once. Where an update leads is the route's call (src/app knows the role's
// tabs).
import { useCallback, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useClaims, useUserId } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { REALTIME_FALLBACK_POLL_MS, useRealtimeNudge } from "@/shared/network/use-realtime";
import { useNow } from "@/shared/ui";
import type { InboxFilter, InboxItem } from "../services/account-reply";
import { markRead, readInbox } from "../services/account-service";
import { InboxView } from "./InboxView";

export function InboxScreen({ onBack, onOpenItem }: { onBack: () => void; onOpenItem?: (item: InboxItem) => void }) {
  const { activeTenantId } = useClaims();
  const userId = useUserId();
  const insets = useSafeAreaInsets();
  const now = useNow(30_000);
  const live = useLiveRead(activeTenantId ? `inbox:${activeTenantId}` : null, readInbox, REALTIME_FALLBACK_POLL_MS);
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [readHere, setReadHere] = useState<ReadonlySet<string>>(new Set());
  const [note, setNote] = useState<string | null>(null);
  const refresh = live.refresh;

  useRealtimeNudge(
    activeTenantId && userId ? { table: "notifications", tenantId: activeTenantId, filter: { column: "user_id", value: userId } } : null,
    refresh,
  );
  useRealtimeNudge(activeTenantId ? { table: "support_tickets", tenantId: activeTenantId } : null, refresh);

  const items = live.view?.items;

  const mark = useCallback((ids: string[] | null): boolean => {
    try {
      markRead(ids);
      return true;
    } catch (e) {
      setNote(e instanceof Error ? e.message : "This could not be marked read.");
      return false;
    }
  }, []);

  const onOpen = useCallback(
    (item: InboxItem) => {
      if (!item.read && !readHere.has(item.id) && mark([item.id])) setReadHere((s) => new Set([...s, item.id]));
      onOpenItem?.(item);
    },
    [mark, onOpenItem, readHere],
  );

  const onMarkAll = useCallback(() => {
    const unread = (items ?? []).filter((i) => !i.read).map((i) => i.id);
    if (!unread.length || !mark(null)) return;
    setReadHere((s) => new Set([...s, ...unread]));
    setNote(null);
  }, [items, mark]);

  return (
    <InboxView
      inbox={live.view}
      readHere={readHere}
      error={live.error}
      loading={live.loading}
      offline={live.offline}
      now={now}
      filter={filter}
      onFilter={setFilter}
      onOpen={onOpen}
      onMarkAll={onMarkAll}
      note={note}
      onRefresh={refresh}
      onBack={onBack}
      safeTop={insets.top}
      safeBottom={insets.bottom}
    />
  );
}
