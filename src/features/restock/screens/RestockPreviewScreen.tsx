// The restock samples (teafair://gallery -> Dashboard previews -> Shop owner
// restock): the restock home on made-up figures, in each state a phone meets
// (live, offline, one tile failing, nothing yet). Separate buttons choose the
// sample; nothing is read from the network. The route hands in Monvelo's
// sample delivery-code tile (the restock feature imports no other domain).
import { useMemo, useState, type ReactElement } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { networkError } from "@/shared/network/errors";
import { ChoiceButtons, Badge, Text } from "@/shared/ui";
import { ACTIVE_FIXTURE, EMPTY_RESTOCK_FIXTURE, NOTHING_ACTIVE_FIXTURE, RESTOCK_FIXTURE } from "../fixtures";
import { parseActive, parseRestock } from "../services/restock-reply";
import { RestockHomeView, type ActiveRead, type RestockRead } from "./RestockHomeView";

const STATES = [
  { key: "live", label: "Live", dot: "success" },
  { key: "offline", label: "Offline", dot: "neutral" },
  { key: "slice", label: "Tile error", dot: "danger" },
  { key: "empty", label: "Empty", dot: "neutral" },
] as const;
type StateKey = (typeof STATES)[number]["key"];

export type CodesSampleState = "live" | "offline" | "none";
export type CodesSample = (state: CodesSampleState) => ReactElement;

export function RestockPreviewScreen({ codesSample }: { codesSample: CodesSample }) {
  const [state, setState] = useState<StateKey>("live");
  const insets = useSafeAreaInsets();
  // a fixed clock: "Read 4 s ago" and "Updated 40 s ago" on every sample
  const [now] = useState(() => Date.now());
  const f = useMemo(
    () => ({
      active: parseActive(ACTIVE_FIXTURE),
      nothing: parseActive(NOTHING_ACTIVE_FIXTURE),
      restock: { ...parseRestock(RESTOCK_FIXTURE), generated_at: new Date(now - 40_000).toISOString() },
      empty: { ...parseRestock(EMPTY_RESTOCK_FIXTURE), generated_at: new Date(now - 40_000).toISOString() },
      // one slice missing: buy again fails alone
      broken: { ...parseRestock(RESTOCK_FIXTURE), buy_again: null, generated_at: new Date(now - 40_000).toISOString() },
    }),
    [now],
  );
  const base = { error: null, loading: false, offline: false, receivedAt: now - 4_000, refresh: () => {} };
  const off = { ...base, view: null, error: networkError("The device is offline"), offline: true, receivedAt: null };
  const active: ActiveRead = state === "offline" ? off : { ...base, view: state === "empty" ? f.nothing : f.active };
  const restock: RestockRead =
    state === "offline" ? off : { ...base, view: state === "slice" ? f.broken : state === "empty" ? f.empty : f.restock };
  const codes = codesSample(state === "offline" ? "offline" : state === "empty" ? "none" : "live");

  return (
    <View className="flex-1 bg-canvas" testID="restock-preview">
      <View className="border-b border-hairline bg-surface" style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
        {/* the sample's own screen carries the one title; this bar only names the sample */}
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="caption" color="muted">
            Sample: Shop owner restock
          </Text>
          <Badge tone="neutral" label="Preview data" testID="preview-badge" />
        </View>
        <ChoiceButtons options={STATES} value={state} onChange={setState} label="State" testIDPrefix="state" direction="strip" bleed={12} />
      </View>
      <RestockHomeView active={active} restock={restock} now={now} codes={codes} />
    </View>
  );
}
