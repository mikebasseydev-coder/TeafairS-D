// The live Fundings tab (B5b). Claims are read live (never cached: a claim
// lasts 15 minutes). Fund calls monvelo-fund with a fresh key, then opens
// the Paystack page; the page stays in this screen's memory, so a second tap
// reopens it instead of starting another funding.
import { useCallback, useState } from "react";
import { Linking } from "react-native";
import { useUserId } from "@/features/auth";
import { useNow } from "@/shared/ui";
import { useLiveRead } from "../common/live-read";
import { fundRefusalWords, type Checkout } from "./funding-reply";
import { readAgentClaims, startFunding } from "./funding-service";
import { FundingsView } from "./FundingsView";

export function FundingsScreen() {
  const userId = useUserId();
  const now = useNow(10_000);
  const live = useLiveRead(userId ? `agent-claims:${userId}` : null, readAgentClaims);
  const [busy, setBusy] = useState<string | null>(null);
  const [checkouts, setCheckouts] = useState<Record<string, Checkout | undefined>>({});
  const [refusals, setRefusals] = useState<Record<string, string | undefined>>({});

  const open = useCallback((c: Checkout | undefined) => {
    if (c) void Linking.openURL(c.authorization_url).catch(() => undefined);
  }, []);

  const onFund = useCallback(
    async (financingId: string) => {
      const claim = live.view?.claims.find((c) => c.financing_id === financingId);
      if (!claim) return;
      setBusy(financingId);
      setRefusals((s) => ({ ...s, [financingId]: undefined }));
      const r = await startFunding(claim);
      setBusy(null);
      if (r.ok) {
        setCheckouts((s) => ({ ...s, [financingId]: r.data }));
        open(r.data);
      } else {
        // a lost checkout starts again on the next tap, with a new key
        setCheckouts((s) => ({ ...s, [financingId]: undefined }));
        setRefusals((s) => ({ ...s, [financingId]: fundRefusalWords(r.error) }));
        live.refresh();
      }
    },
    [live, open],
  );

  return (
    <FundingsView
      view={live.view}
      error={live.error}
      loading={live.loading}
      offline={live.offline}
      now={now}
      busy={busy}
      checkouts={checkouts}
      refusals={refusals}
      onFund={(id) => void onFund(id)}
      onOpen={(id) => open(checkouts[id])}
      onRefresh={live.refresh}
    />
  );
}
