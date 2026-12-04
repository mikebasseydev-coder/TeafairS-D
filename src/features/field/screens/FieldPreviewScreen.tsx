// The B4c gallery samples (teafair://gallery -> Field Today): the ZSA and ASA
// Today home on made-up figures, in each state a device meets (live, offline,
// one tile failing, no route today). Separate buttons choose the sample;
// nothing is read from the network. The route hands in Monvelo's sample
// holds tile (the field feature imports no other domain feature).
import { useMemo, useState, type ReactElement } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { networkError } from "@/shared/network/errors";
import { Badge, ChoiceButtons, Text } from "@/shared/ui";
import { ASA_TODAY_FIXTURE, NO_ROUTE_FIXTURE, ZSA_TODAY_FIXTURE } from "../fixtures";
import { parseToday } from "../services/today-reply";
import { FieldTodayView, type TodayRead } from "./FieldTodayView";

const ROLES = [
  { key: "asa", label: "ASA" },
  { key: "zsa", label: "ZSA" },
] as const;
const STATES = [
  { key: "live", label: "Live" },
  { key: "offline", label: "Offline" },
  { key: "slice", label: "Tile error" },
  { key: "noroute", label: "No route" },
] as const;
type RoleKey = (typeof ROLES)[number]["key"];
type StateKey = (typeof STATES)[number]["key"];

export type HoldsSample = (state: "live" | "offline") => ReactElement;

export function FieldPreviewScreen({ holdsSample }: { holdsSample: HoldsSample }) {
  const [role, setRole] = useState<RoleKey>("asa");
  const [state, setState] = useState<StateKey>("live");
  const insets = useSafeAreaInsets();
  // a fixed clock: "Read 4 s ago" on every sample
  const [now] = useState(() => Date.now());
  const f = useMemo(
    () => ({
      asa: parseToday(ASA_TODAY_FIXTURE),
      zsa: parseToday(ZSA_TODAY_FIXTURE),
      broken: parseToday({ ...ASA_TODAY_FIXTURE, orders_today: "broken" }),
      noRoute: parseToday(NO_ROUTE_FIXTURE),
    }),
    [],
  );
  const base = { error: null, loading: false, offline: false, receivedAt: now - 4_000, refresh: () => {} };
  const read: TodayRead =
    state === "offline"
      ? { ...base, view: null, error: networkError("The device is offline"), offline: true, receivedAt: null }
      : { ...base, view: state === "slice" ? f.broken : state === "noroute" ? f.noRoute : role === "zsa" ? f.zsa : f.asa };
  // the queue is the device's own: it still counts offline
  const queue = state === "live" ? { pending: 2, attention: 1 } : state === "offline" ? { pending: 3, attention: 0 } : { pending: 0, attention: 0 };

  return (
    <View className="flex-1 bg-canvas" testID="field-preview">
      <View className="border-b border-hairline bg-surface" style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
        <View className="flex-row items-center justify-between" style={{ gap: 8 }}>
          <Text variant="label">Field agent Today</Text>
          <Badge tone="neutral" label="Preview data" testID="preview-badge" />
        </View>
        <ChoiceButtons options={ROLES} value={role} onChange={setRole} label="Role" testIDPrefix="sample" />
        <ChoiceButtons options={STATES} value={state} onChange={setState} label="State" testIDPrefix="state" direction="strip" bleed={12} />
      </View>
      <FieldTodayView read={read} now={now} holds={holdsSample(state === "offline" ? "offline" : "live")} queue={queue} />
    </View>
  );
}
