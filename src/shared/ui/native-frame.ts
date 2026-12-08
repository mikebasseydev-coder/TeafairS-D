// The pure arithmetic behind three native Android fixes (B5a, Redmi 14C,
// 2026-12-04), kept free of React Native so it is tested on its own.

/**
 * The badge's frame. Its height comes from padding round a fixed 16 dp line,
 * never from Android's font metrics: with 2 dp of padding and the font's own
 * extra padding, the words drew outside the rounded border.
 */
export const BADGE_FRAME = { minHeight: 26, minWidth: 26, paddingHorizontal: 10, paddingVertical: 4, lineHeight: 16 } as const;

/** The queue button's words. */
export function queueWords(pending: number, attention: number): { pending: string | null; attention: string | null } {
  return {
    pending: pending > 0 ? `${pending} waiting to send` : null,
    attention: attention > 0 ? `${attention} need${attention === 1 ? "s" : ""} attention` : null,
  };
}

/** The overlap of a view whose bottom edge is at `viewBottom` by a keyboard whose top is at `keyboardTop` (null: closed). */
export function keyboardOverlap(viewBottom: number, keyboardTop: number | null): number {
  if (keyboardTop === null || viewBottom <= 0) return 0;
  return Math.max(0, Math.round(viewBottom - keyboardTop));
}

/** The keyboard's top edge in window coordinates; derived from its height when a platform reports no screenY. */
export function keyboardTopOf(e: { endCoordinates: { screenY: number; height: number } }, screenHeight: number): number {
  const { screenY, height } = e.endCoordinates;
  return screenY > 0 ? screenY : screenHeight - height;
}

/**
 * How far to scroll so a focused field whose bottom edge is at `inputBottom`
 * (window coordinates) sits `margin` dp above a keyboard whose top is at
 * `keyboardTop`. Zero when it is already clear, or the keyboard is closed
 * (B7 cart, Redmi 14C, 2026-12-08).
 */
export function revealDelta(inputBottom: number, keyboardTop: number | null, margin = 24): number {
  if (keyboardTop === null || inputBottom <= 0) return 0;
  return Math.max(0, Math.round(inputBottom + margin - keyboardTop));
}

/**
 * The tallest a sheet's list may be so the sheet's title and search field stay
 * on screen above the keyboard: the window less the keyboard, the top inset
 * and the sheet's own chrome, never above `max` nor below `min`.
 */
export function sheetListHeight(windowHeight: number, keyboardOverlapDp: number, topInset: number, chrome = 200, max = 360, min = 96): number {
  return Math.max(min, Math.min(max, Math.round(windowHeight - keyboardOverlapDp - topInset - chrome)));
}
