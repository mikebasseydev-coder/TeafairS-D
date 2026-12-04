// The Fundings samples (teafair://gallery -> Delivery and funding previews
// -> Agent fundings): made-up claims in each state an agent meets. Live, a
// payment page already started, offline, a lost checkout with its words, and
// none. Nothing is read, nothing is paid, no page is opened.
import { useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { networkError } from "@/shared/network/errors";
import { Badge, ChoiceButtons, Text } from "@/shared/ui";
import type { AgentClaims } from "./funding-reply";
import { FundingsView } from "./FundingsView";

const STATES = [
  { key: "live", label: "Live" },
  { key: "started", label: "Page open" },
  { key: "offline", label: "Offline" },
  { key: "lost", label: "Checkout lost" },
  { key: "empty", label: "Empty" },
] as const;
type StateKey = (typeof STATES)[number]["key"];

const noop = () => {};
const A = "0a6e0000-0000-4000-8000-000000000001";
const F1 = "0f1a0000-0000-4000-8000-000000000001";
const F2 = "0f1a0000-0000-4000-8000-000000000002";

function claims(now: number): AgentClaims {
  const at = (min: number) => new Date(now + min * 60_000).toISOString();
  const tomorrow = new Date(now + 86_400_000).toISOString().slice(0, 10);
  return {
    claims: [
      { financing_id: F1, agent_id: A, agent_name: "Ade Cash Point", reference: "MV-K7M2QXBA", brand: "Teafair", principal: "48000.00", supply_date: tomorrow, claim_expires_at: at(12), fundable: true },
      { financing_id: F2, agent_id: A, agent_name: "Ade Cash Point", reference: "MV-P4D9RWZC", brand: "Sureach Nigeria Limited", principal: "15000.00", supply_date: tomorrow, claim_expires_at: at(0.5), fundable: false },
    ],
  };
}

export function FundingsPreviewScreen() {
  const [state, setState] = useState<StateKey>("live");
  const insets = useSafeAreaInsets();
  const [now] = useState(() => Date.now());
  return (
    <View className="flex-1 bg-canvas" style={{ paddingBottom: insets.bottom }} testID="fundings-preview">
      <View className="border-b border-hairline bg-surface" style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="label">Agent fundings</Text>
          <Badge tone="neutral" label="Preview data" testID="preview-badge" />
        </View>
        <ChoiceButtons options={STATES} value={state} onChange={setState} label="State" testIDPrefix="state" direction="strip" bleed={12} />
      </View>
      <FundingsView
        view={state === "offline" ? null : state === "empty" ? { claims: [] } : claims(now)}
        error={state === "offline" ? networkError("The device is offline") : null}
        loading={false}
        offline={state === "offline"}
        now={now}
        busy={null}
        checkouts={state === "started" ? { [F1]: { reference: "MV-K7M2QXBA-1", authorization_url: "https://checkout.paystack.com/sample" } } : {}}
        refusals={state === "lost" ? { [F1]: "That payment page was lost. Tap Fund again to start a new one." } : {}}
        onFund={noop}
        onOpen={noop}
        onRefresh={noop}
        testID="fundings-sample"
      />
    </View>
  );
}
