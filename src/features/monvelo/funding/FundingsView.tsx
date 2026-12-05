// The agent's Fundings tab (B5b): each claim the agent holds, with Fund.
// Fund opens Paystack's bank-transfer page; the page is kept, so "Open
// payment page" never starts a second funding. Offline, Fund is off and
// says why: money is never queued. Pure: the live screen and the gallery
// samples hand it everything.
import { ScrollView, View } from "react-native";
import type { AppError } from "@/shared/network/errors";
import { day, naira } from "@/shared/format";
import { Badge, Banner, Button, Card, EmptyState, SkeletonList, Text, TileCaption } from "@/shared/ui";
import { claimLeft, fundRefusalWords, type AgentClaims, type Checkout } from "./funding-reply";

export type FundingsViewProps = {
  view: AgentClaims | null;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  now: number;
  busy: string | null;
  checkouts: Record<string, Checkout | undefined>;
  refusals: Record<string, string | undefined>;
  onFund: (financingId: string) => void;
  onOpen: (financingId: string) => void;
  onRefresh: () => void;
  testID?: string;
};

export function FundingsView(p: FundingsViewProps) {
  const claims = p.view?.claims ?? [];
  return (
    <ScrollView className="flex-1 bg-canvas" contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 16 }} testID={p.testID ?? "tab-fundings"}>
      <Text variant="title">Fundings</Text>
      {p.offline ? (
        <Banner tone="warning" title="Unavailable offline" message="Funding moves money, so it needs a connection and is never queued." testID="fundings-offline" />
      ) : null}
      {p.error && !p.offline ? (
        <Banner tone="danger" title={fundRefusalWords(p.error)} action={{ label: "Try again", onPress: p.onRefresh }} testID="fundings-error" />
      ) : null}
      {p.loading && !p.view ? <SkeletonList rows={2} testID="fundings-loading" /> : null}
      {p.view && claims.length === 0 ? (
        <EmptyState title="No claims to fund" message="A request you claim from Offers appears here while your claim lasts." testID="fundings-empty" />
      ) : null}
      {claims.map((c) => {
        const checkout = p.checkouts[c.financing_id];
        const refusal = p.refusals[c.financing_id];
        const busy = p.busy === c.financing_id;
        return (
          <Card key={c.financing_id} testID={`claim-${c.reference}`}>
            <View style={{ gap: 8 }}>
              <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
                <Text variant="heading">{c.reference}</Text>
                <Text variant="label" tabular>
                  {naira(c.principal)}
                </Text>
              </View>
              <TileCaption>
                {c.brand} · supply {day(c.supply_date)} · {c.agent_name}
              </TileCaption>
              <View className="flex-row">
                <Badge tone={c.fundable ? "pending" : "warning"} label={c.fundable ? claimLeft(c.claim_expires_at, p.now) : "Too late to fund"} testID={`claim-left-${c.reference}`} />
              </View>
              <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                <View style={{ flexGrow: 1, flexBasis: 140 }}>
                  <Button
                    label={checkout ? "Open payment page" : "Fund"}
                    onPress={() => (checkout ? p.onOpen(c.financing_id) : p.onFund(c.financing_id))}
                    busy={busy}
                    disabled={p.offline || !c.fundable || (p.busy !== null && !busy)}
                    testID={`fund-${c.reference}`}
                  />
                </View>
              </View>
              {checkout ? (
                <TileCaption>
                  Pay {naira(c.principal)} by bank transfer from your settlement account. Reference {checkout.reference}.
                </TileCaption>
              ) : null}
              {p.offline ? <TileCaption>Needs a connection: funding is never queued.</TileCaption> : null}
              {refusal ? <Banner tone="danger" title={refusal} testID={`fund-refusal-${c.reference}`} /> : null}
            </View>
          </Card>
        );
      })}
    </ScrollView>
  );
}
