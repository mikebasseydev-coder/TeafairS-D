// Monvelo's live reads use the shared hook (B4c moved it to
// src/shared/network/live-read.ts); what stays here is Monvelo's own.
import type { AppError } from "@/shared/network/errors";

export { LIVE_POLL_MS, OFFLINE, tileState, useLiveRead, type LiveRead } from "@/shared/network/live-read";

/** The database's switch: this tenant has no Monvelo (42501, A6 §16). */
export function isMonveloOff(e: AppError | null): boolean {
  return !!e && e.code === "42501" && /not enabled/i.test(e.message);
}
