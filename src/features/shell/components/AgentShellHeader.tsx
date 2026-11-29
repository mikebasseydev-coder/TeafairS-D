// The Monvelo agent shell's header: an agent member has no tenant, so no
// switcher, no PIN and no tenant queue (Spec B §9.3, §10).
import { useState } from "react";
import { AccountSheet } from "./AccountSheet";
import { ShellHeader } from "./ShellHeader";

export function AgentShellHeader() {
  const [account, setAccount] = useState(false);
  return (
    <>
      <ShellHeader title="Monvelo" subtitle="Agent" onAccount={() => setAccount(true)} pending={0} attention={0} />
      <AccountSheet visible={account} onClose={() => setAccount(false)} />
    </>
  );
}
