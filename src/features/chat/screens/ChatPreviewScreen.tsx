// The chat samples (teafair://gallery -> Queue and chat previews -> Team
// chat): the rooms and one room on made-up messages, in each state a phone
// meets: live, offline with a message waiting, a message that needs
// attention with the database's words, and an announcement room the reader
// may not post in. Bordered buttons choose the sample; nothing is read from
// the network and nothing is queued.
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { networkError } from "@/shared/network/errors";
import { Badge, ChoiceButtons, Text } from "@/shared/ui";
import { inboxFixture, threadFixture } from "../fixtures";
import { ChatInboxView } from "./ChatInboxView";
import { ChatThreadView, type QueuedMessage } from "./ChatThreadView";

const STATES = [
  { key: "rooms", label: "Rooms" },
  { key: "live", label: "Room" },
  { key: "offline", label: "Offline" },
  { key: "attention", label: "Needs attention" },
  { key: "readonly", label: "Read only" },
] as const;
type StateKey = (typeof STATES)[number]["key"];

const noop = () => {};

export function ChatPreviewScreen() {
  const [state, setState] = useState<StateKey>("rooms");
  const [draft, setDraft] = useState("");
  const insets = useSafeAreaInsets();
  const [now] = useState(() => Date.now());
  const f = useMemo(() => ({ inbox: inboxFixture(now), thread: threadFixture(now), readonly: threadFixture(now, false) }), [now]);
  const base = { error: null, loading: false, offline: false, refresh: noop };
  const off = { ...base, view: null, error: networkError("The device is offline"), offline: true };

  const queued: QueuedMessage[] =
    state === "offline"
      ? [{ id: "q1", body: "On my way to Ogba now; back by four.", status: "PENDING" }]
      : state === "attention"
        ? [
            { id: "q2", body: "Ngozi, can you cover Allen tomorrow?", status: "TERMINAL", error: "this person is no longer available" },
            { id: "q3", body: "Thanks either way.", status: "TERMINAL", error: "Waits on an earlier change that needs attention.", waitingOnEarlier: true },
          ]
        : [];

  return (
    <View className="flex-1 bg-canvas" testID="chat-preview">
      <View className="border-b border-hairline bg-surface" style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="label">Team chat</Text>
          <Badge tone="neutral" label="Preview data" testID="preview-badge" />
        </View>
        <ChoiceButtons options={STATES} value={state} onChange={setState} label="State" testIDPrefix="state" direction="strip" bleed={12} />
      </View>
      {state === "rooms" ? (
        <ChatInboxView inbox={{ ...base, view: f.inbox }} onOpen={() => setState("live")} today={new Date(now + 3_600_000).toISOString().slice(0, 10)} />
      ) : (
        <ChatThreadView
          title={state === "readonly" ? "Announcements" : "Ikeja territory"}
          kindWords={state === "readonly" ? "Announcements" : "Territory room"}
          thread={state === "offline" ? off : { ...base, view: state === "readonly" ? f.readonly : f.thread }}
          queued={queued}
          canPost={state !== "readonly"}
          draft={draft}
          onDraft={setDraft}
          onSend={() => setDraft("")}
          sendError={null}
          onRetry={noop}
          onEdit={noop}
          onDiscard={noop}
          safeBottom={insets.bottom}
          queue={state === "offline" ? { pending: 1, attention: 0, onOpen: noop } : state === "attention" ? { pending: 0, attention: 2, onOpen: noop } : undefined}
        />
      )}
    </View>
  );
}
