// The live Payout & Verification (B8b Addition 2), at /payout and as the
// STOCKIST's Account tab. The masked summary is read live; a save is online
// only, a fresh key each time, and the typed numbers are dropped from memory
// once it lands (or the screen closes): they are never stored on the phone.
import { useCallback, useState } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useClaims, useSignOut } from "@/features/auth";
import { useLiveRead } from "@/shared/network/live-read";
import { EMPTY_DRAFT, checkDraft, payoutRefusal, type DraftErrors, type PayoutDraft } from "../services/payout-reply";
import { readPayout, savePayout } from "../services/payout-service";
import { PayoutView } from "./PayoutView";

export type PayoutScreenProps = {
  /** A pushed screen: a Back button and the safe area. Absent on a tab. */
  onBack?: () => void;
  onChangePin?: () => void;
  /** The tab adds sign-out under the form. */
  withSignOut?: boolean;
  testID?: string;
};

export function PayoutScreen({ onBack, onChangePin, withSignOut, testID }: PayoutScreenProps) {
  const { activeTenantId } = useClaims();
  const insets = useSafeAreaInsets();
  const out = useSignOut();
  const live = useLiveRead(activeTenantId ? `payout:${activeTenantId}` : null, readPayout, 0);
  const [draft, setDraft] = useState<PayoutDraft>(EMPTY_DRAFT);
  const [errors, setErrors] = useState<DraftErrors>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const onSave = useCallback(async () => {
    const c = checkDraft(draft, live.view?.on_file ?? false);
    if (!c.ok) return setErrors(c.errors);
    setErrors({});
    setSaving(true);
    const r = await savePayout(c.args);
    setSaving(false);
    if (r.ok) {
      setDraft(EMPTY_DRAFT);
      setSaved(true);
      live.refresh();
    } else {
      setSaved(false);
      setErrors({ form: payoutRefusal(r.error) });
    }
  }, [draft, live]);

  return (
    <PayoutView
      view={live.view}
      error={live.error}
      loading={live.loading}
      offline={live.offline}
      draft={draft}
      errors={errors}
      saving={saving}
      saved={saved}
      onDraft={(d) => {
        setSaved(false);
        setDraft((s) => ({ ...s, ...d }));
      }}
      onSave={() => void onSave()}
      onRefresh={live.refresh}
      onBack={onBack}
      onChangePin={onChangePin}
      onSignOut={withSignOut ? () => void out.signOut() : undefined}
      signingOut={out.busy}
      safeTop={onBack ? insets.top : 0}
      safeBottom={onBack ? insets.bottom : 0}
      testID={testID}
    />
  );
}
