// The Today tab for ZSA and ASA (B4c): the live, uncached day read, the
// device's queue counts, and Monvelo's holds tile. The field feature imports
// no other domain feature (Spec B §3, A6 §15), so the route composes the
// holds tile and hands it in. The read key carries the
// tenant, so a tenant switch starts afresh and never shows the previous
// tenant's figures.
import type { ReactElement } from "react";
import { useClaims } from "@/features/auth";
import { selectAttention, selectPending, useQueueStatusStore } from "@/shared/network/queue/queue-status-store";
import { useNow } from "@/shared/ui";
import { useLiveRead } from "@/shared/network/live-read";
import { readFieldToday } from "../services/today-service";
import { FieldTodayView } from "./FieldTodayView";

export function FieldTodayScreen({ holds, onOpenQueue, testID = "tab-today" }: { holds: ReactElement; onOpenQueue?: () => void; testID?: string }) {
  const { activeTenantId } = useClaims();
  const read = useLiveRead(activeTenantId ? `field-today:${activeTenantId}` : null, readFieldToday);
  const pending = useQueueStatusStore(selectPending);
  const attention = useQueueStatusStore(selectAttention);
  return <FieldTodayView read={read} now={useNow()} holds={holds} queue={{ pending, attention }} onOpenQueue={onOpenQueue} testID={testID} />;
}
