// "Delivery code" for the shop owner's restock home (B4d, 2026-12-04). The
// restock feature places this tile in its Bento grid through Monvelo's public
// barrel, so no Monvelo service or reply leaves this feature (A6 §15; Spec B
// §3). It reads get_monvelo_owner_codes live: how many delivery codes wait in
// the owner's email and when the soonest expires. Never a code: the database
// keeps only its hash, and the code goes to the owner's verified email (A6
// §23.6; ruling 2026-12-04: status only).
import { useEffect, useState } from "react";
import { z } from "zod";
import { useClaims } from "@/features/auth";
import { networkError, type Result } from "@/shared/network/errors";
import { rpc } from "@/shared/network/rpc";
import { Badge, BentoTile, Text, type BentoSpan } from "@/shared/ui";
import { tileState, useLiveRead, type LiveRead } from "../common/live-read";

const reply = z.object({
  enabled: z.boolean(),
  delivery_codes: z.object({ live: z.number().int().nonnegative(), next_expires_at: z.string().nullable() }),
});
export type OwnerCodes = z.infer<typeof reply>;

async function readOwnerCodes(): Promise<Result<OwnerCodes | null>> {
  const r = await rpc("get_monvelo_owner_codes", {});
  if (!r.ok) return r;
  const p = reply.safeParse(r.data);
  return { ok: true, data: p.success ? p.data : null };
}

type CodesRead = Pick<LiveRead<OwnerCodes | null>, "view" | "error" | "loading" | "offline" | "refresh">;
type TileProps = { span?: BentoSpan; testID?: string };

const TITLE = "Delivery code";

function minutesLeft(iso: string | null, now: number): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? Math.max(0, Math.ceil((t - now) / 60_000)) : null;
}

export function OwnerCodesTileView({ read, now, span = "2x1", testID = "tile-delivery-code" }: TileProps & { read: CodesRead; now: number }) {
  const v = read.view;
  if (v && !v.enabled) {
    return <BentoTile title={TITLE} span={span} state={{ status: "empty", message: "Monvelo is not switched on for this brand." }} testID={testID} />;
  }
  const codes = v?.delivery_codes;
  const left = codes ? minutesLeft(codes.next_expires_at, now) : null;
  return (
    <BentoTile title={TITLE} span={span} state={tileState(read, codes)} onRetry={read.refresh} testID={testID}>
      {codes ? (
        codes.live > 0 ? (
          <>
            <Badge tone="warning" label={codes.live === 1 ? "A code is waiting in your email" : `${codes.live} codes are waiting in your email`} testID="code-waiting" />
            {left != null ? (
              <Text variant="caption" color="muted" testID="code-expiry">
                The first expires in {left} min.
              </Text>
            ) : null}
            <Text variant="caption" color="muted">
              Read it out only to the person delivering to your shop, once the goods are in front of you.
            </Text>
          </>
        ) : (
          <>
            <Text variant="label" testID="code-none">
              No code waiting
            </Text>
            <Text variant="caption" color="muted">
              When financed stock arrives, your delivery code goes to your sign-in email.
            </Text>
          </>
        )
      ) : null}
    </BentoTile>
  );
}

/** The clock for "expires in N min", ticking every 30 s. */
function useNow(intervalMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return now;
}

/** The live tile: the active tenant's codes, never cached. */
export function MonveloOwnerCodesTile(props: TileProps) {
  const { activeTenantId } = useClaims();
  const read = useLiveRead(activeTenantId ? `owner-codes:${activeTenantId}` : null, readOwnerCodes);
  return <OwnerCodesTileView read={read} now={useNow()} {...props} />;
}

export type OwnerCodesSampleState = "live" | "offline" | "none";

/** The gallery's version: made-up figures, nothing read from the network. */
export function MonveloOwnerCodesTileSample({ state, ...props }: TileProps & { state: OwnerCodesSampleState }) {
  const [now] = useState(() => Date.now());
  const base = { error: null, loading: false, offline: false, refresh: () => {} };
  const read: CodesRead =
    state === "offline"
      ? { ...base, view: null, error: networkError("The device is offline"), offline: true }
      : {
          ...base,
          view: {
            enabled: true,
            delivery_codes:
              state === "live" ? { live: 1, next_expires_at: new Date(now + 18 * 60_000).toISOString() } : { live: 0, next_expires_at: null },
          },
        };
  return <OwnerCodesTileView read={read} now={now} {...props} />;
}
