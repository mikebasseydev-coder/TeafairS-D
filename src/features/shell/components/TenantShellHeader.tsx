// The header of a tenant shell, with its two sheets: the switcher (shown only
// with a second membership) and the account sheet.
import { useCallback, useState } from "react";
import { ROLE_LABEL, useActiveMembership, useMemberships } from "@/features/tenant";
import { selectAttention, selectPending, useQueueStatusStore } from "@/shared/network/queue/queue-status-store";
import { AccountSheet } from "./AccountSheet";
import { ShellHeader } from "./ShellHeader";
import { TenantSwitcherSheet } from "./TenantSwitcherSheet";

type Open = "switch" | "account" | null;

export function TenantShellHeader({ onChangePin, onOpenQueue }: { onChangePin: () => void; onOpenQueue?: () => void }) {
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
        onAccount={() => setOpen("account")}
        pending={pending}
        attention={attention}
        onOpenQueue={onOpenQueue}
      />
      <TenantSwitcherSheet visible={open === "switch"} onClose={close} />
      <AccountSheet visible={open === "account"} onClose={close} onChangePin={onChangePin} />
    </>
  );
}
