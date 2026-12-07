// Monvelo at checkout (B7): the catalogue's cart places this panel under
// "How the shop pays" through Monvelo's public barrel (composed in src/app, so
// no Monvelo service leaves this feature, A6 §15). Read live for the chosen
// shop, never cached. It tells the route whether Monvelo can be chosen (the
// shop's gates and every brand of the cart), and, once chosen, shows each
// brand's room: the limit less what is open, against this order's share.
import { useCallback, useEffect, useMemo } from "react";
import { View } from "react-native";
import { useClaims } from "@/features/auth";
import { networkError, type AppError } from "@/shared/network/errors";
import { day, lagosTime, naira } from "@/shared/format";
import { Badge, Banner, Text } from "@/shared/ui";
import { useLiveRead } from "../common/live-read";
import { verdict, type CheckoutVerdict, type MonveloCheckout } from "./checkout-reply";
import { readMonveloCheckout } from "./checkout-service";

export type MonveloCheckoutState = { state: "unknown" | "checking" | "available" | "unavailable"; reason?: string | null };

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
  testID?: string;
};

export function MonveloCheckoutView({ read, amounts, chosen, onState, testID = "monvelo-checkout" }: MonveloCheckoutViewProps) {
  const { s, v } = useMemo(() => checkoutState(read, amounts), [read, amounts]);
  const sig = `${s.state}|${s.reason ?? ""}`;
  useEffect(() => {
    onState(s);
    // the signature is the state; onState is the route's setter
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig, onState]);
  if (!chosen || !v || v.state !== "available" || !read.view) return null;
  const c = read.view;
  return (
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
  );
}

/** The live panel for the chosen shop. */
export function MonveloCheckoutPanel({ shopId, amounts, chosen, onState }: { shopId: string | null; amounts: Readonly<Record<string, number>>; chosen: boolean; onState: (s: MonveloCheckoutState) => void }) {
  const { activeTenantId } = useClaims();
  // a stable loader: a new function each render would restart the read every render
  const load = useCallback(() => readMonveloCheckout(shopId ?? ""), [shopId]);
  const read = useLiveRead(activeTenantId && shopId ? `monvelo-checkout:${activeTenantId}:${shopId}` : null, load);
  const view: Read = shopId ? read : { view: null, error: null, loading: false, offline: false };
  return <MonveloCheckoutView read={view} amounts={amounts} chosen={chosen} onState={onState} />;
}

export type MonveloCheckoutSample = "available" | "approval" | "not-enrolled" | "no-terms" | "offline";

const SAMPLE: MonveloCheckout = {
  available: true,
  reason: null,
  supply_date: "2026-12-08",
  cutoff_at: "2026-12-07T14:00:00Z",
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
        ? { ...base, view: { ...SAMPLE, available: false, reason: "the shop is not enrolled in Monvelo", brands: [] } }
        : state === "approval"
          ? { ...base, view: { ...SAMPLE, brands: [{ ...SAMPLE.brands[0], exposure: 150000, remaining: 50000 }] } }
          : state === "no-terms"
            ? { ...base, view: { ...SAMPLE, brands: [SAMPLE.brands[1]] } }
            : { ...base, view: SAMPLE };
  return <MonveloCheckoutView read={read} amounts={amounts} chosen={chosen} onState={onState} />;
}
