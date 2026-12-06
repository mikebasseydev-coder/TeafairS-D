// "Holds to decide" / "Approvals" for the manager's Account strip (B6,
// 2026-12-05). The account feature places this cell through Monvelo's public
// barrel (composed in src/app), so no Monvelo service, store or reply leaves
// this feature (A6 §15; Spec B §3). Read live, never cached: one count, no
// agent, shop or lender.
import { useClaims } from "@/features/auth";
import { fromPostgrest, networkError } from "@/shared/network/errors";
import { StatCell } from "@/shared/ui";
import { isMonveloOff, useLiveRead, type LiveRead } from "../common/live-read";
import { decisionWords, type PendingDecisions } from "../common/replies";
import { readPendingDecisions } from "../common/services";

type Read = Pick<LiveRead<PendingDecisions>, "view" | "error" | "loading" | "offline">;

export function DecisionsStatView({ read, testID = "stat-decisions" }: { read: Read; testID?: string }) {
  if (isMonveloOff(read.error)) return <StatCell label="Holds to decide" value={null} unavailable="Not on" note="Monvelo is off for this brand" testID={testID} />;
  if (read.view) {
    const w = decisionWords(read.view);
    return <StatCell label={w.label} value={String(read.view.to_decide)} note={w.note} testID={testID} />;
  }
  if (read.offline) return <StatCell label="Holds to decide" value={null} unavailable="Offline" testID={testID} />;
  if (read.error) return <StatCell label="Holds to decide" value={null} unavailable="Unavailable" testID={testID} />;
  return <StatCell label="Holds to decide" value={null} loading testID={testID} />;
}

/** The live cell: the active tenant's count, re-read every 30 s while open. */
export function MonveloDecisionsStat({ testID }: { testID?: string }) {
  const { activeTenantId } = useClaims();
  const read = useLiveRead(activeTenantId ? `decisions:${activeTenantId}` : null, readPendingDecisions);
  return <DecisionsStatView read={read} testID={testID} />;
}

export type DecisionsSampleState = "holds" | "watching" | "approvals" | "offline" | "off";

/** The gallery's version: made-up counts, nothing read. */
export function MonveloDecisionsStatSample({ state, testID }: { state: DecisionsSampleState; testID?: string }) {
  const base = { view: null, error: null, loading: false, offline: false };
  const read: Read =
    state === "offline"
      ? { ...base, error: networkError("The device is offline"), offline: true }
      : state === "off"
        ? { ...base, error: fromPostgrest({ code: "42501", message: "Monvelo is not enabled for this tenant" }, 403) }
        : state === "approvals"
          ? { ...base, view: { kind: "approvals", to_decide: 2, watching: 0 } }
          : state === "watching"
            ? { ...base, view: { kind: "holds", to_decide: 1, watching: 2 } }
            : { ...base, view: { kind: "holds", to_decide: 3, watching: 0 } };
  return <DecisionsStatView read={read} testID={testID} />;
}
