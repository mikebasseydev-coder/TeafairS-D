// The live Account (B6). The account is read live (get_manager_account),
// again when the screen regains focus, and whenever a notification for this
// person lands (realtime nudge), so the unread count follows the inbox. The
// credential's "verified" time is the last successful read; offline it says
// it cannot verify. Monvelo's count arrives as a slot from src/app.
import { useFocusEffect } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useClaims, useSignOut, useUserId } from "@/features/auth";
import { useThemeChoice } from "@/features/shell";
import { useLiveRead } from "@/shared/network/live-read";
import { selectAttention, selectPending, useQueueStatusStore } from "@/shared/network/queue/queue-status-store";
import { useRealtimeNudge } from "@/shared/network/use-realtime";
import { nameRefusal } from "../services/account-reply";
import { readAccount, saveDisplayName } from "../services/account-service";
import { AccountView, type NameEdit } from "./AccountView";

export type AccountScreenProps = {
  decisions: ReactNode;
  onBack: () => void;
  onOpenInbox: () => void;
  onOpenPortfolio: () => void;
  onOpenQueue: () => void;
  onChangePin: () => void;
  /** Present with a second membership: the route opens the switcher. */
  onSwitch?: () => void;
  onOpenGallery?: () => void;
  /** B8b: Payout & verification. */
  onOpenPayout?: () => void;
  /** 2026-12-15: Training guide & sandbox. */
  onOpenTraining?: () => void;
};

const CLOSED: NameEdit = { editing: false, draft: "", saving: false, note: null };

export function AccountScreen(props: AccountScreenProps) {
  const { activeTenantId } = useClaims();
  const userId = useUserId();
  const insets = useSafeAreaInsets();
  const live = useLiveRead(activeTenantId ? `account:${activeTenantId}` : null, readAccount);
  const theme = useThemeChoice();
  const out = useSignOut();
  const pending = useQueueStatusStore(selectPending);
  const attention = useQueueStatusStore(selectAttention);
  const [name, setName] = useState<NameEdit>(CLOSED);

  const refresh = live.refresh;
  useFocusEffect(
    useCallback(() => {
      refresh();
    }, [refresh]),
  );
  useRealtimeNudge(
    activeTenantId && userId ? { table: "notifications", tenantId: activeTenantId, filter: { column: "user_id", value: userId } } : null,
    refresh,
  );

  const onSaveName = useCallback(async () => {
    const refusal = nameRefusal(name.draft);
    if (refusal) return setName((n) => ({ ...n, note: refusal }));
    setName((n) => ({ ...n, saving: true, note: null }));
    const r = await saveDisplayName(name.draft);
    if (r.ok) {
      setName(CLOSED);
      refresh();
    } else {
      setName((n) => ({ ...n, saving: false, note: r.error.message }));
    }
  }, [name.draft, refresh]);

  return (
    <AccountView
        account={live.view}
        error={live.error}
        loading={live.loading}
        offline={live.offline}
        receivedAt={live.receivedAt}
        decisions={props.decisions}
        queue={{ pending, attention }}
        theme={{ choice: theme.choice, roleDefault: theme.roleDefault, onChoose: (t) => (t ? theme.setTheme(t) : theme.clearTheme()) }}
        name={name}
        onEditName={() => setName({ ...CLOSED, editing: true, draft: live.view?.person.full_name ?? "" })}
        onDraftName={(s) => setName((n) => ({ ...n, draft: s, note: null }))}
        onSaveName={() => void onSaveName()}
        onCancelName={() => setName(CLOSED)}
        onSwitch={props.onSwitch}
        onOpenInbox={props.onOpenInbox}
        onOpenPortfolio={props.onOpenPortfolio}
        onOpenQueue={props.onOpenQueue}
        onChangePin={props.onChangePin}
        onSignOut={() => void out.signOut()}
        signingOut={out.busy}
        onOpenGallery={props.onOpenGallery}
        onOpenPayout={props.onOpenPayout}
        onOpenTraining={props.onOpenTraining}
        onRefresh={refresh}
        onBack={props.onBack}
        safeTop={insets.top}
        safeBottom={insets.bottom}
      />
  );
}
