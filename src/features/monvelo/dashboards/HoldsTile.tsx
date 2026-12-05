// "Holds to decide" for the field agent's Today home (B4c, 2026-12-04). The
// field feature places this tile in its Bento grid through Monvelo's public
// barrel, so no Monvelo service, store or reply leaves this feature (A6 §15;
// Spec B §3). It reads get_monvelo_field_dashboard live, the same read as
// the Monvelo tab, and shows one count: no shop, partner or lender.
import { useMemo } from "react";
import { useClaims } from "@/features/auth";
import { fromPostgrest, networkError } from "@/shared/network/errors";
import { Badge, BentoTile, Text, type BentoSpan } from "@/shared/ui";
import { isMonveloOff, tileState, useLiveRead, type LiveRead } from "../common/live-read";
import { parseField, type FieldView } from "../common/replies";
import { readFieldDashboard } from "../common/services";
import { FIELD_FIXTURE } from "./fixtures";

type HoldsRead = Pick<LiveRead<FieldView>, "view" | "error" | "loading" | "offline" | "refresh">;
type TileProps = { span?: BentoSpan; testID?: string };

const TITLE = "Holds to decide";

export function HoldsTileView({ read, span = "1x1", testID = "tile-holds-today" }: TileProps & { read: HoldsRead }) {
  if (isMonveloOff(read.error)) {
    return <BentoTile title={TITLE} span={span} state={{ status: "empty", message: "Monvelo is not switched on for this brand." }} testID={testID} />;
  }
  const holds = read.view?.holds_awaiting_you;
  return (
    <BentoTile title={TITLE} span={span} state={tileState(read, holds)} onRetry={read.refresh} accent={holds ? "warning" : undefined} testID={testID}>
      {holds != null ? (
        <>
          <Text variant="display" tabular>
            {holds}
          </Text>
          {holds > 0 ? (
            <Badge tone="warning" label="15 min to decide" />
          ) : (
            <Text variant="caption" color="muted">
              nothing held
            </Text>
          )}
          <Text variant="caption" color="muted">
            Decide them in the Monvelo tab.
          </Text>
        </>
      ) : null}
    </BentoTile>
  );
}

/** The live tile: the active tenant's field read, never cached. */
export function MonveloHoldsTile(props: TileProps) {
  const { activeTenantId } = useClaims();
  const read = useLiveRead(activeTenantId ? `field:${activeTenantId}` : null, readFieldDashboard);
  return <HoldsTileView read={read} {...props} />;
}

export type HoldsSampleState = "live" | "offline" | "error" | "off";

/** The gallery's version: made-up figures, nothing read from the network. */
export function MonveloHoldsTileSample({ state, ...props }: TileProps & { state: HoldsSampleState }) {
  const view = useMemo(() => parseField(FIELD_FIXTURE), []);
  const base = { view: null, error: null, loading: false, offline: false, refresh: () => {} };
  const read: HoldsRead =
    state === "offline"
      ? { ...base, error: networkError("The device is offline"), offline: true }
      : state === "off"
        ? { ...base, error: fromPostgrest({ code: "42501", message: "Monvelo is not enabled for this tenant" }, 403) }
        : state === "error"
          ? { ...base, error: fromPostgrest({ code: "P0001", message: "Holds could not be read. Try again." }, 422) }
          : { ...base, view };
  return <HoldsTileView read={read} {...props} />;
}
