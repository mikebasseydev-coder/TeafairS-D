// The Action Inbox samples (teafair://gallery -> Account and inbox previews
// -> Action inbox): unread and read updates of each kind, everything read,
// offline, refused and empty. Mark all read and opening an update work on
// the sample only; nothing is read or sent.
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fromPostgrest, networkError } from "@/shared/network/errors";
import { ChoiceButtons } from "@/shared/ui";
import { inboxFixture } from "../fixtures";
import type { InboxFilter } from "../services/account-reply";
import { InboxView } from "./InboxView";

const STATES = [
  { key: "live", label: "Live", dot: "success" },
  { key: "read", label: "All read", dot: "neutral" },
  { key: "offline", label: "Offline", dot: "neutral" },
  { key: "error", label: "Error", dot: "danger" },
  { key: "empty", label: "Empty", dot: "neutral" },
] as const;
type StateKey = (typeof STATES)[number]["key"];

const noop = () => {};

export function InboxPreviewScreen() {
  const [state, setState] = useState<StateKey>("live");
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [readHere, setReadHere] = useState<ReadonlySet<string>>(new Set());
  const [now] = useState(() => Date.now());
  const insets = useSafeAreaInsets();
  const live = useMemo(() => inboxFixture(now), [now]);
  const inbox =
    state === "offline" || state === "error"
      ? null
      : state === "empty"
        ? { unread: 0, items: [] }
        : state === "read"
          ? { unread: 0, items: live.items.map((i) => ({ ...i, read: true })) }
          : live;
  return (
    <View className="flex-1 bg-canvas" testID="inbox-preview">
      <View className="border-b border-hairline bg-surface" style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
        <ChoiceButtons
          options={STATES}
          value={state}
          onChange={(s) => {
            setState(s);
            setReadHere(new Set());
          }}
          label="State"
          testIDPrefix="state"
          direction="strip"
          bleed={12}
        />
      </View>
      <InboxView
        inbox={inbox}
        readHere={readHere}
        error={state === "offline" ? networkError("The device is offline") : state === "error" ? fromPostgrest({ code: "P0001", message: "Your inbox could not be read. Try again." }, 422) : null}
        loading={false}
        offline={state === "offline"}
        now={now}
        filter={filter}
        onFilter={setFilter}
        onOpen={(i) => setReadHere((s) => new Set([...s, i.id]))}
        onMarkAll={() => setReadHere(new Set(inbox?.items.map((i) => i.id) ?? []))}
        status={{ tone: "neutral", label: "Preview data", testID: "preview-badge" }}
        onRefresh={noop}
        onBack={noop}
        safeBottom={insets.bottom}
        testID="inbox"
      />
    </View>
  );
}
