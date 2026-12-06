// The Account samples (teafair://gallery -> Account and inbox previews ->
// Manager account): the ZSM, TM and ASA on made-up figures, the name being
// edited, offline and refused. Nothing is read or sent; the theme choice
// here is the sample's own and is not saved. Monvelo's count is composed by
// the route (features never import each other's domain).
import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fromPostgrest, networkError } from "@/shared/network/errors";
import type { ThemeName } from "@/shared/tokens";
import { ChoiceButtons } from "@/shared/ui";
import { accountFixture } from "../fixtures";
import type { ManagerAccount } from "../services/account-reply";
import { AccountView, type NameEdit } from "./AccountView";

const STATES = [
  { key: "zsm", label: "ZSM", dot: "success" },
  { key: "tm", label: "TM", dot: "success" },
  { key: "asa", label: "ASA", dot: "success" },
  { key: "editing", label: "Editing name", dot: "warning" },
  { key: "offline", label: "Offline", dot: "neutral" },
  { key: "error", label: "Error", dot: "danger" },
] as const;
export type AccountSampleState = (typeof STATES)[number]["key"];

const noop = () => {};

export function AccountPreviewScreen({ decisions }: { decisions: (role: ManagerAccount["role"], offline: boolean) => ReactNode }) {
  const [state, setState] = useState<AccountSampleState>("tm");
  const [theme, setTheme] = useState<ThemeName | null>(null);
  const [now] = useState(() => Date.now());
  const insets = useSafeAreaInsets();
  const role: ManagerAccount["role"] = state === "zsm" ? "ZSM" : state === "asa" ? "ASA" : "TM";
  const offline = state === "offline";
  const account = offline || state === "error" ? null : accountFixture(role);
  const name: NameEdit =
    state === "editing" ? { editing: true, draft: "Tunde Bakare 2", saving: false, note: "A name has no digits or @." } : { editing: false, draft: "", saving: false, note: null };
  return (
    <View className="flex-1 bg-canvas" testID="account-preview">
      <View className="border-b border-hairline bg-surface" style={{ paddingTop: insets.top + 8, paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
        <ChoiceButtons options={STATES} value={state} onChange={setState} label="State" testIDPrefix="state" direction="strip" bleed={12} />
      </View>
      <AccountView
        account={account}
        error={offline ? networkError("The device is offline") : state === "error" ? fromPostgrest({ code: "42501", message: "This account is not active in this tenant." }, 403) : null}
        loading={false}
        offline={offline}
        receivedAt={account ? now : null}
        status={{ tone: "neutral", label: "Preview data", testID: "preview-badge" }}
        decisions={decisions(role, offline)}
        queue={state === "asa" ? { pending: 2, attention: 1 } : { pending: 0, attention: 0 }}
        theme={{ choice: theme, roleDefault: role === "ZSM" ? "standard" : "daylight", onChoose: setTheme }}
        name={name}
        onEditName={noop}
        onDraftName={noop}
        onSaveName={noop}
        onCancelName={noop}
        onSwitch={noop}
        onOpenInbox={noop}
        onOpenPortfolio={noop}
        onOpenQueue={noop}
        onChangePin={noop}
        onSignOut={noop}
        onRefresh={noop}
        safeBottom={insets.bottom}
        testID="account"
      />
    </View>
  );
}
