// Payout & Verification (B8b Addition 2): what Teafair holds to pay the
// person's bonuses and fees, masked (the phone, the BVN's and account's last
// four, the bank code), and a form to submit or update them. Pure. At 360 dp
// one column: the status card, then the four fields, each with its own
// error, then Save; the BVN and account fields are secure entry and are
// emptied once saved. Online only: offline the form is off and says why.
import { View } from "react-native";
import type { AppError } from "@/shared/network/errors";
import { day } from "@/shared/format";
import { ActionGroup, ActionRow, Badge, Banner, Button, Card, Field, KeyboardAwareScroll, ScreenHeader, SkeletonList, Text, TileCaption } from "@/shared/ui";
import { masked, payoutRefusal, type DraftErrors, type PayoutDraft, type PayoutSummary } from "../services/payout-reply";

export type PayoutViewProps = {
  view: PayoutSummary | null;
  error: AppError | null;
  loading: boolean;
  offline: boolean;
  draft: PayoutDraft;
  errors: DraftErrors;
  saving: boolean;
  saved: boolean;
  onDraft: (d: Partial<PayoutDraft>) => void;
  onSave: () => void;
  onRefresh: () => void;
  onBack?: () => void;
  /** The STOCKIST's Account tab: the PIN and sign-out sit under the form. */
  onChangePin?: () => void;
  onSignOut?: () => void;
  signingOut?: boolean;
  safeTop?: number;
  safeBottom?: number;
  testID?: string;
};

function Line({ label, value, testID }: { label: string; value: string; testID: string }) {
  return (
    <View className="flex-row flex-wrap items-center justify-between" style={{ gap: 8 }}>
      <TileCaption>{label}</TileCaption>
      <Text variant="body" tabular testID={testID}>
        {value}
      </Text>
    </View>
  );
}

export function PayoutView(p: PayoutViewProps) {
  const v = p.view;
  const off = p.offline || p.saving;
  return (
    <KeyboardAwareScroll
      contentContainerStyle={{ padding: 16, paddingTop: (p.safeTop ?? 0) + 16, gap: 16 }}
      paddingBottom={(p.safeBottom ?? 0) + 24}
      testID={p.testID ?? "payout"}
    >
      <View className="flex-row flex-wrap items-start justify-between" style={{ gap: 8 }}>
        <View style={{ flexShrink: 1 }}>
          <ScreenHeader title="Payout & verification" subtitle="For your bonus and fee transfers" />
        </View>
        {p.onBack ? <Button label="Back" variant="secondary" onPress={p.onBack} testID="payout-back" /> : null}
      </View>
      {p.offline ? <Banner tone="warning" title="Unavailable offline" message="Your details are never kept in this phone's queue. Save when you are back online." testID="payout-offline" /> : null}
      {p.error && !p.offline ? (
        <Banner tone="danger" title={payoutRefusal(p.error)} action={{ label: "Try again", onPress: p.onRefresh }} testID="payout-error" />
      ) : null}
      {p.loading && !v ? <SkeletonList rows={2} testID="payout-loading" /> : null}

      {v ? (
        <Card testID="payout-status">
          <View style={{ gap: 8 }}>
            <View className="flex-row">
              <Badge tone={v.on_file ? "success" : "warning"} label={v.on_file ? "On file" : "Not submitted"} testID="payout-on-file" />
            </View>
            <Line label="Phone" value={v.phone ?? "Not on file"} testID="payout-phone" />
            <Line label="BVN" value={v.bvn_on_file ? masked(v.bvn_last4) : "Not on file"} testID="payout-bvn" />
            <Line label="Bank code" value={v.bank_code ?? "Not on file"} testID="payout-bank" />
            <Line label="Account" value={masked(v.account_last4)} testID="payout-account" />
            {v.updated_at ? <TileCaption>Updated {day(v.updated_at)}</TileCaption> : null}
          </View>
        </Card>
      ) : null}

      {p.saved ? <Banner tone="success" title="Saved. Only the last four digits are shown back." testID="payout-saved" /> : null}

      {v ? (
        <Card testID="payout-form">
          <View style={{ gap: 12 }}>
            <Text variant="heading">{v.on_file ? "Update your details" : "Submit your details"}</Text>
            <TileCaption>{v.on_file ? "Leave a field empty to keep what is on file." : "All four are needed the first time."}</TileCaption>
            <Field
              label="Phone number"
              hint="A Nigerian mobile, such as 0803 123 4567"
              value={p.draft.phone}
              onChangeText={(s) => p.onDraft({ phone: s })}
              keyboardType="phone-pad"
              autoComplete="tel"
              maxLength={20}
              editable={!off}
              error={p.errors.phone}
              testID="payout-input-phone"
            />
            <Field
              label="BVN"
              hint="11 digits"
              value={p.draft.bvn}
              onChangeText={(s) => p.onDraft({ bvn: s.replace(/\D/g, "").slice(0, 11) })}
              keyboardType="number-pad"
              secureTextEntry
              autoComplete="off"
              maxLength={11}
              editable={!off}
              error={p.errors.bvn}
              testID="payout-input-bvn"
            />
            <Field
              label="Bank code"
              hint="3 to 6 digits, such as 058 for GTBank"
              value={p.draft.bankCode}
              onChangeText={(s) => p.onDraft({ bankCode: s.replace(/\D/g, "").slice(0, 6) })}
              keyboardType="number-pad"
              maxLength={6}
              editable={!off}
              error={p.errors.bankCode}
              testID="payout-input-bank"
            />
            <Field
              label="Account number (NUBAN)"
              hint="10 digits"
              value={p.draft.account}
              onChangeText={(s) => p.onDraft({ account: s.replace(/\D/g, "").slice(0, 10) })}
              keyboardType="number-pad"
              secureTextEntry
              autoComplete="off"
              maxLength={10}
              editable={!off}
              error={p.errors.account}
              testID="payout-input-account"
            />
            {p.errors.form ? <Banner tone="danger" title={p.errors.form} testID="payout-form-error" /> : null}
            <Button label="Save details" icon="shield" onPress={p.onSave} busy={p.saving} disabled={off} testID="payout-save" />
            <TileCaption>Your BVN and full account number are held where no app screen can read them.</TileCaption>
          </View>
        </Card>
      ) : null}

      {p.onChangePin || p.onSignOut ? (
        <ActionGroup>
          {p.onChangePin ? <ActionRow icon="key" title="Change PIN" subtitle="This tenant's PIN" onPress={p.onChangePin} testID="payout-change-pin" /> : null}
          {p.onSignOut ? <ActionRow icon="exit" title="Sign out" subtitle={p.signingOut ? "Signing out" : "Leave this phone"} onPress={p.onSignOut} testID="sign-out" /> : null}
        </ActionGroup>
      ) : null}
    </KeyboardAwareScroll>
  );
}
