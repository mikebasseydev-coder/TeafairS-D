// The Deliveries samples (teafair://gallery -> Delivery and funding previews
// -> Deliveries): made-up orders in each state a phone meets. Live, a
// dispatch waiting in the queue, offline, a wrong code with the gateway's
// words, a lock, and nothing to do. Nothing is read or sent.
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { networkError } from "@/shared/network/errors";
import { Badge, ChoiceButtons, Text } from "@/shared/ui";
import { lockedFixture, queueFixture } from "../fixtures";
import type { OrderNote } from "./DeliveriesView";
import { DeliveriesView } from "./DeliveriesView";

const STATES = [
  { key: "live", label: "Live" },
  { key: "queued", label: "Queued" },
  { key: "offline", label: "Offline" },
  { key: "wrong", label: "Wrong code" },
  { key: "locked", label: "Locked" },
  { key: "empty", label: "Empty" },
] as const;
type StateKey = (typeof STATES)[number]["key"];

const noop = () => {};

export function DeliveriesPreviewScreen() {
  const [state, setState] = useState<StateKey>("live");
  const [codes, setCodes] = useState<Record<string, string>>({});
  const insets = useSafeAreaInsets();
  const [now] = useState(() => Date.now());
  const f = useMemo(() => ({ live: queueFixture(now), locked: lockedFixture(now) }), [now]);
  const first = f.live.to_dispatch[0].order_id;
  const delivering = f.live.out_for_delivery[0].order_id;
  const view =
    state === "offline" ? null : state === "empty" ? { can_dispatch: true, to_dispatch: [], out_for_delivery: [] } : state === "locked" ? f.locked : f.live;
  const notes: Record<string, OrderNote | undefined> =
    state === "wrong" ? { [delivering]: { tone: "danger", words: "That delivery code is not right." } } : {};

  return (
    <View className="flex-1 bg-canvas" testID="deliveries-preview">
      <View className="border-b border-hairline bg-surface" style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="label">Deliveries</Text>
          <Badge tone="neutral" label="Preview data" testID="preview-badge" />
        </View>
        <ChoiceButtons options={STATES} value={state} onChange={setState} label="State" testIDPrefix="state" direction="strip" bleed={12} />
      </View>
      <DeliveriesView
        view={view}
        error={state === "offline" ? networkError("The device is offline") : null}
        loading={false}
        offline={state === "offline"}
        now={now}
        section="all"
        queued={state === "queued" ? { [first]: "PENDING" } : {}}
        codes={codes}
        busy={{}}
        notes={notes}
        onCode={(id, c) => setCodes((s) => ({ ...s, [id]: c }))}
        onDispatch={noop}
        onConfirm={noop}
        onResend={noop}
        onRefresh={noop}
        showTitle={false}
        safeBottom={insets.bottom}
      />
    </View>
  );
}
