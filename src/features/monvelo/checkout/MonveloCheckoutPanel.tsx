// Monvelo at checkout (B7): the catalogue's cart places this panel under
// "How the shop pays" through Monvelo's public barrel (composed in src/app, so
// no Monvelo service leaves this feature, A6 §15). Read live for the chosen
// shop, never cached. It tells the route whether Monvelo can be chosen (the
// shop's gates and every brand of the cart), and, once chosen, shows each
// brand's room: the limit less what is open, against this order's share.
// A shop that has not consented yet gets the onboarding step here (2026-12-08):
// Monvelo can be chosen, and the order waits for the consent.
import { useCallback, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { useClaims } from "@/features/auth";
import { networkError, type AppError } from "@/shared/network/errors";
import { day, lagosTime, naira } from "@/shared/format";
import { Badge, Banner, Text } from "@/shared/ui";
import { useLiveRead } from "../common/live-read";
import { verdict, type CheckoutVerdict, type MonveloCheckout } from "./checkout-reply";
import { readMonveloCheckout } from "./checkout-service";
import { MonveloOnboarding, type OnboardingActions } from "./MonveloOnboarding";

export type MonveloCheckoutState = { state: "unknown" | "checking" | "available" | "unavailable" | "onboard"; reason?: string | null };

type Read = { view: MonveloCheckout | null; error: AppError | null; loading: boolean; offline: boolean };

export function checkoutState(read: Read, amounts: Readonly<Record<string, number>>): { s: MonveloCheckoutState; v: CheckoutVerdict | null } {
  if (read.view) {
    const v = verdict(read.view, amounts);
    return { s: { state: v.state, reason: v.reason }, v };
  }
  if (read.offline) return { s: { state: "unknown" }, v: null };
  if (read.error?.code === "42501") return { s: { state: "unavailable", reason: "Monvelo is not open to you here" }, v: null };
  if (read.error) return { s: { state: "unknown" }, v: null };
  return { s: { state: read.loading ? "checking" : "unknown" }, v: null };
}

export type MonveloCheckoutViewProps = {
  read: Read;
  /** This cart's amount per brand, at the trade price. */
  amounts: Readonly<Record<string, number>>;
  /** Monvelo is the chosen way to pay: show the detail. */
  chosen: boolean;
  onState: (s: MonveloCheckoutState) => void;
  /** The onboarding step's wiring, while the shop's consent is still to be given. */
  onboard?: { shopId: string; onArea: (areaId: string) => void; onDone: () => void; actions?: OnboardingActions };
  testID?: string;
};

export function MonveloCheckoutView({ read, amounts, chosen, onState, onboard, testID = "monvelo-checkout" }: MonveloCheckoutViewProps) {
  const { s, v } = useMemo(() => checkoutState(read, amounts), [read, amounts]);
  const sig = `${s.state}|${s.reason ?? ""}`;
  useEffect(() => {
    onState(s);
    // the signature is the state; onState is the route's setter
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, onState]);
  if (!chosen || !v || v.state === "unavailable" || !read.view) return null;
  const c = read.view;
  const step =
    v.state === "onboard" && v.onboarding && onboard ? (
      <MonveloOnboarding
        shopId={onboard.shopId}
        onboarding={v.onboarding}
        after={v.reason}
        onArea={onboard.onArea}
        onDone={onboard.onDone}
        actions={onboard.actions}
      />
    ) : null;
  if (!v.rows.length) return step;
  return (
    <View style={{ gap: 12 }}>
      {step}
      <View className="rounded-lg border border-hairline bg-surface" style={{ padding: 12, gap: 8 }} testID={testID}>
      <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
        <Text variant="label">{`Monvelo for supply on ${day(c.supply_date)}`}</Text>
        <Badge tone="info" label={`Closes ${lagosTime(c.cutoff_at)} Lagos`} testID={`${testID}-cutoff`} />
      </View>
      {v.rows.map((r) => (
        <View key={r.brand} className="flex-row items-center justify-between" style={{ gap: 12 }} testID={`${testID}-brand-${r.brand}`}>
          <Text variant="body" className="flex-1">
            {r.brand}
          </Text>
          <Text variant="caption" tabular color={r.overRoom ? "ink" : "muted"}>
            {`${naira(r.amount)} of ${naira(r.remaining)} room`}
          </Text>
        </View>
      ))}
      {v.needsApproval ? (
        <Banner tone="warning" title="Above the shop's room" message="The territory's TM approves it before a POS partner can fund it." testID={`${testID}-approval`} />
      ) : null}
      <Text variant="caption" color="muted">
        The request follows the order in the queue. A POS partner funds it; the shop repays the partner.
      </Text>
      </View>
    </View>
  );
}

/** The live panel for the chosen shop. */
export function MonveloCheckoutPanel({ shopId, amounts, chosen, onState }: { shopId: string | null; amounts: Readonly<Record<string, number>>; chosen: boolean; onState: (s: MonveloCheckoutState) => void }) {
  const { activeTenantId } = useClaims();
  // the area chosen for a shop being onboarded; a new shop starts with none
  const [area, setArea] = useState<{ shop: string | null; id: string | null }>({ shop: shopId, id: null });
  const areaId = area.shop === shopId ? area.id : null;
  // a stable loader: a new function each render would restart the read every render
  const load = useCallback(() => readMonveloCheckout(shopId ?? "", areaId), [shopId, areaId]);
  const read = useLiveRead(activeTenantId && shopId ? `monvelo-checkout:${activeTenantId}:${shopId}:${areaId ?? "-"}` : null, load);
  const view: Read = shopId ? read : { view: null, error: null, loading: false, offline: false };
  const { refresh } = read;
  const onboard = useMemo(
    () => (shopId ? { shopId, onArea: (id: string) => setArea({ shop: shopId, id }), onDone: refresh } : undefined),
    [shopId, refresh],
  );
  return <MonveloCheckoutView read={view} amounts={amounts} chosen={chosen} onState={onState} onboard={onboard} />;
}

export type MonveloCheckoutSample = "available" | "approval" | "not-enrolled" | "no-terms" | "offline" | "onboard-owner" | "onboard-agent";

const SAMPLE: MonveloCheckout = {
  available: true,
  reason: null,
  supply_date: "2026-12-08",
  cutoff_at: "2026-12-07T14:00:00Z",
  onboarding: null,
  enrolled: true,
  brands: [
    { brand: "Purerigin", blocked: null, limit: 200000, exposure: 0, remaining: 200000 },
    { brand: "Sunbloom", blocked: "no approved Monvelo terms", limit: 200000, exposure: 0, remaining: 200000 },
  ],
};

/** The gallery's version: made-up figures, nothing read. */
export function MonveloCheckoutPanelSample({ state, amounts, chosen, onState }: { state: MonveloCheckoutSample; amounts: Readonly<Record<string, number>>; chosen: boolean; onState: (s: MonveloCheckoutState) => void }) {
  const base = { error: null, loading: false, offline: false };
  const read: Read =
    state === "offline"
      ? { ...base, view: null, error: networkError("The device is offline"), offline: true }
      : state === "not-enrolled"
        ? { ...base, view: { ...SAMPLE, available: false, enrolled: false, reason: "the shop has no owner account, so it cannot use Monvelo", brands: [] } }
        : state === "onboard-owner"
          ? { ...base, view: { ...SAMPLE, brands: [SAMPLE.brands[0]], onboarding: { ...SAMPLE_ONBOARDING("OWNER_CONSENT"), area_id: SAMPLE_AREAS[0].id } } }
          : state === "onboard-agent"
            ? { ...base, view: { ...SAMPLE, brands: [SAMPLE.brands[0]], onboarding: { ...SAMPLE_ONBOARDING("OWNER_CODE"), area_id: SAMPLE_AREAS[0].id } } }
        : state === "approval"
          ? { ...base, view: { ...SAMPLE, brands: [{ ...SAMPLE.brands[0], exposure: 150000, remaining: 50000 }] } }
          : state === "no-terms"
            ? { ...base, view: { ...SAMPLE, brands: [SAMPLE.brands[1]] } }
            : { ...base, view: SAMPLE };
  return <MonveloCheckoutView read={read} amounts={amounts} chosen={chosen} onState={onState} onboard={SAMPLE_ONBOARD} />;
}

const SAMPLE_AREAS = [
  { id: "00000000-0000-4000-8000-0000000000a1", name: "Ojodu Central" },
  { id: "00000000-0000-4000-8000-0000000000a2", name: "Berger" },
];
function SAMPLE_ONBOARDING(mode: "OWNER_CONSENT" | "OWNER_CODE") {
  return { mode, consent_version: "MV-SHARE-2026-10", area_id: null, areas: SAMPLE_AREAS };
}
const offlineReply = async () => ({ ok: false as const, error: networkError("This is a sample: nothing is sent") });
/** The gallery's onboarding: made-up areas, and every action answers that nothing is sent. */
const SAMPLE_ONBOARD = { shopId: "sample", onArea: () => {}, onDone: () => {}, actions: { consent: offlineReply, send: offlineReply, enrol: offlineReply } };
