// The header of a tenant shell, with its two sheets: the switcher (shown only
// with a second membership) and the account sheet. B6: when the route hands
// it `onOpenAccount` (the ZSM, TM and ASA), Account opens the full Account
// screen instead of the sheet.
import { useCallback, useState } from "react";
import { ROLE_LABEL, useActiveMembership, useMemberships } from "@/features/tenant";
import { selectAttention, selectPending, useQueueStatusStore } from "@/shared/network/queue/queue-status-store";
import { AccountSheet } from "./AccountSheet";
import { ShellHeader } from "./ShellHeader";
import { TenantSwitcherSheet } from "./TenantSwitcherSheet";

type Open = "switch" | "account" | null;

export function TenantShellHeader({
  onChangePin,
  onOpenQueue,
  onOpenAccount,
  onOpenPayout,
  onOpenTraining,
}: {
  onChangePin: () => void;
  onOpenQueue?: () => void;
  onOpenAccount?: () => void;
  /** B8b: the sheet's Payout & verification (ZSA, DSA, DSM). */
  onOpenPayout?: () => void;
  /** 2026-12-15: Account → Training guide & sandbox, every role. */
  onOpenTraining?: () => void;
}) {
  const membership = useActiveMembership();
  const canSwitch = useMemberships().length > 1;
  const pending = useQueueStatusStore(selectPending);
  const attention = useQueueStatusStore(selectAttention);
  const [open, setOpen] = useState<Open>(null);
  const close = useCallback(() => setOpen(null), []);
  return (
    <>
      <ShellHeader
        title={membership?.name ?? "Your team"}
        subtitle={membership ? ROLE_LABEL[membership.role] : "Team member"}
        onSwitch={canSwitch ? () => setOpen("switch") : undefined}
        onAccount={onOpenAccount ?? (() => setOpen("account"))}
        pending={pending}
        attention={attention}
        onOpenQueue={onOpenQueue}
      />
      <TenantSwitcherSheet visible={open === "switch"} onClose={close} />
      <AccountSheet visible={open === "account"} onClose={close} onChangePin={onChangePin} onOpenPayout={onOpenPayout} onOpenTraining={onOpenTraining} />
    </>
  );
}
