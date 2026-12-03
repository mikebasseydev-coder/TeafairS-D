// The tenant switcher (Spec B §9.4): the person's ACTIVE memberships. Each is
// its own button (user ruling 2026-12-03: separate buttons 8 dp apart, the
// current one filled, the others bordered surface; never a joined list or a
// dropdown). Choosing another runs the switch, after which the routes send the
// person through that membership's PIN to its shell.
import { useCallback } from "react";
import { ROLE_LABEL, useActiveMembership, useMemberships, useSwitchTenant } from "@/features/tenant";
import { Banner, ChoiceButtons, Sheet, Text } from "@/shared/ui";

export function TenantSwitcherSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const memberships = useMemberships();
  const active = useActiveMembership();
  const { switchTo, busy, failure } = useSwitchTenant();
  const choose = useCallback(
    async (tenantId: string) => {
      if (tenantId === active?.tenantId || busy) return;
      if (await switchTo(tenantId)) onClose();
    },
    [switchTo, onClose, active?.tenantId, busy],
  );
  // keyed by the tenant code, so the testIDs stay `switch-<CODE>`
  const byCode = new Map(memberships.map((m) => [m.code, m]));
  const options = memberships.map((m) => {
    const current = m.tenantId === active?.tenantId;
    return {
      key: m.code,
      label: m.name,
      sublabel: `${ROLE_LABEL[m.role]}${current ? " · Current" : busy ? " · Switching" : ""}`,
      disabled: !current && busy,
    };
  });
  return (
    <Sheet visible={visible} onClose={onClose} title="Switch tenant" testID="tenant-switcher">
      <Text color="muted">Each tenant keeps its own work and its own PIN.</Text>
      {failure ? <Banner tone="danger" title={failure} testID="switch-failure" /> : null}
      <ChoiceButtons
        direction="column"
        options={options}
        value={active?.code ?? null}
        onChange={(code) => {
          const m = byCode.get(code);
          if (m) void choose(m.tenantId);
        }}
        label="Tenants"
        testIDPrefix="switch"
      />
    </Sheet>
  );
}
