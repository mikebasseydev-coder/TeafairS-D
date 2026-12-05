// The B4b gallery samples (teafair://gallery -> Monvelo dashboards): the three
// views on made-up figures, in each state a device meets (live, offline,
// Monvelo off, one slice failing). Separate buttons choose the sample; nothing
// is read from the network.
import { useMemo, useState } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { networkError, fromPostgrest } from "@/shared/network/errors";
import { ChoiceButtons, Badge, Text } from "@/shared/ui";
import { parseField, parseOversight, parsePortfolio } from "../common/replies";
import { FIELD_FIXTURE, OVERSIGHT_FIXTURE, PORTFOLIO_TENANT_FIXTURE, PORTFOLIO_TM_FIXTURE } from "./fixtures";
import { FieldScreenView, PortfolioScreenView, TmScreenView, type MonveloPeriod } from "./MonveloViews";

const VIEWS = [
  { key: "field", label: "ZSA / ASA" },
  { key: "tm", label: "TM" },
  { key: "portfolio", label: "CSM / Admin" },
] as const;
const STATES = [
  { key: "live", label: "Live", dot: "success" },
  { key: "offline", label: "Offline", dot: "neutral" },
  { key: "slice", label: "Tile error", dot: "danger" },
  { key: "off", label: "Not enabled", dot: "neutral" },
] as const;
type ViewKey = (typeof VIEWS)[number]["key"];
type StateKey = (typeof STATES)[number]["key"];

function sample<T>(state: StateKey, view: T, broken: T, now: number) {
  const base = { error: null, loading: false, offline: false, receivedAt: now - 4_000, refresh: () => {} };
  if (state === "offline") return { ...base, view: null, error: networkError("The device is offline"), offline: true, receivedAt: null };
  if (state === "off") return { ...base, view: null, error: fromPostgrest({ code: "42501", message: "Monvelo is not enabled for this tenant" }, 403), receivedAt: null };
  return { ...base, view: state === "slice" ? broken : view };
}

export function MonveloPreviewScreen() {
  const [which, setWhich] = useState<ViewKey>("portfolio");
  const [state, setState] = useState<StateKey>("live");
  const [period, setPeriod] = useState<MonveloPeriod>("30");
  const insets = useSafeAreaInsets();
  // a fixed clock: "Read 4 s ago" on every sample
  const [now] = useState(() => Date.now());
  const f = useMemo(() => ({
    field: parseField(FIELD_FIXTURE),
    fieldBroken: parseField({ ...FIELD_FIXTURE, pledged: "broken" }),
    tm: parsePortfolio(PORTFOLIO_TM_FIXTURE),
    tmBroken: parsePortfolio({ ...PORTFOLIO_TM_FIXTURE, overdue: null }),
    tenant: parsePortfolio(PORTFOLIO_TENANT_FIXTURE),
    tenantBroken: parsePortfolio({ ...PORTFOLIO_TENANT_FIXTURE, lenders: null }),
    oversight: parseOversight(OVERSIGHT_FIXTURE),
  }), []);

  return (
    <View className="flex-1 bg-canvas" testID="monvelo-preview">
      <View className="border-b border-hairline bg-surface" style={{ padding: 12, paddingTop: insets.top + 12, gap: 8 }}>
        {/* the sample's own screen carries the one title; this bar only names the sample */}
        <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
          <Text variant="caption" color="muted">
            Sample: Monvelo dashboards
          </Text>
          <Badge tone="neutral" label="Preview data" testID="preview-badge" />
        </View>
        <ChoiceButtons options={VIEWS} value={which} onChange={setWhich} label="Dashboard" testIDPrefix="sample" direction="strip" bleed={12} />
        <ChoiceButtons options={STATES} value={state} onChange={setState} label="State" testIDPrefix="state" direction="strip" bleed={12} />
      </View>
      {which === "field" ? (
        <FieldScreenView read={sample(state, f.field, f.fieldBroken, now)} now={now} />
      ) : which === "tm" ? (
        <TmScreenView read={sample(state, f.tm, f.tmBroken, now)} oversight={sample(state === "slice" ? "live" : state, f.oversight, f.oversight, now)} now={now} period={period} onPeriod={setPeriod} />
      ) : (
        <PortfolioScreenView read={sample(state, f.tenant, f.tenantBroken, now)} now={now} period={period} onPeriod={setPeriod} />
      )}
    </View>
  );
}
