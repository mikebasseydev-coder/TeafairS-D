// The tenant switcher (Spec B §9.4): the person's ACTIVE memberships. The
// current one is marked; choosing another runs the switch, after which the
// routes send the person through that membership's PIN to its shell.
import { useCallback } from "react";
import { View } from "react-native";
import { ROLE_LABEL, useActiveMembership, useMemberships, useSwitchTenant } from "@/features/tenant";
import { Banner, ListRow, Sheet, Text } from "@/shared/ui";

export function TenantSwitcherSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const memberships = useMemberships();
  const active = useActiveMembership();
  const { switchTo, busy, failure } = useSwitchTenant();
  const choose = useCallback(
    async (tenantId: string) => {
      if (await switchTo(tenantId)) onClose();
    },
    [switchTo, onClose],
  );
  return (
    <Sheet visible={visible} onClose={onClose} title="Switch tenant" testID="tenant-switcher">
      <Text color="muted">Each tenant keeps its own work and its own PIN.</Text>
      {failure ? <Banner tone="danger" title={failure} testID="switch-failure" /> : null}
      <View className="overflow-hidden rounded-lg border border-hairline">
        {memberships.map((m) => {
          const current = m.tenantId === active?.tenantId;
          return (
            <ListRow
              key={m.tenantUserId}
              testID={`switch-${m.code}`}
              title={m.name}
              subtitle={ROLE_LABEL[m.role]}
              badge={current ? { tone: "brand", label: "Current" } : busy ? { tone: "pending", label: "Switching" } : undefined}
              onPress={current || busy ? undefined : () => void choose(m.tenantId)}
            />
          );
        })}
      </View>
    </Sheet>
  );
}
