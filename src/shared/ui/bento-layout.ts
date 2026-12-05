// Packs Bento tiles into a column grid, first fit, top-left first. Pure, so it
// is unit-tested; BentoGrid positions tiles from its result.

export type BentoSpan = "1x1" | "2x1" | "2x2";

export type Placed = { x: number; y: number; width: number; height: number; col: number; row: number; cols: number; rows: number };

const SIZE: Record<BentoSpan, [number, number]> = { "1x1": [1, 1], "2x1": [2, 1], "2x2": [2, 2] };

export function layoutBento(
  spans: BentoSpan[],
  opts: { columns: number; width: number; gap: number; rowHeight: number },
): { placed: Placed[]; height: number } {
  const { columns, width, gap, rowHeight } = opts;
  const cellW = (width - gap * (columns - 1)) / columns;
  const grid: boolean[][] = [];
  const free = (r: number, c: number) => !(grid[r]?.[c] ?? false);
  const placed: Placed[] = [];
  let maxRow = 0;
  for (const span of spans) {
    const [w0, h] = SIZE[span];
    const w = Math.min(w0, columns);
    let done = false;
    for (let r = 0; !done; r++) {
      for (let c = 0; c + w <= columns && !done; c++) {
        let fits = true;
        for (let dr = 0; dr < h && fits; dr++) for (let dc = 0; dc < w && fits; dc++) fits = free(r + dr, c + dc);
        if (!fits) continue;
        for (let dr = 0; dr < h; dr++) {
          grid[r + dr] ??= [];
          for (let dc = 0; dc < w; dc++) grid[r + dr][c + dc] = true;
        }
        placed.push({
          col: c,
          row: r,
          cols: w,
          rows: h,
          x: c * (cellW + gap),
          y: r * (rowHeight + gap),
          width: w * cellW + (w - 1) * gap,
          height: h * rowHeight + (h - 1) * gap,
        });
        maxRow = Math.max(maxRow, r + h);
        done = true;
      }
    }
  }
  return { placed, height: maxRow === 0 ? 0 : maxRow * rowHeight + (maxRow - 1) * gap };
}

/**
 * Grows rows so every tile's content fits (Redmi 14C at 360 dp, 2026-12-03):
 * `rowHeight` stays the minimum, so a tile never shrinks below its skeleton,
 * but a tile whose content needs more (a long list, a title on two lines)
 * stretches its row instead of clipping. `needs[i]` is tile i's natural
 * height, or 0 when not yet measured. A tile spanning two rows grows its last
 * row. Pure, so it is unit-tested.
 */
export function fitRows(
  placed: Placed[],
  needs: number[],
  opts: { rowHeight: number; gap: number },
): { placed: Placed[]; height: number } {
  const { rowHeight, gap } = opts;
  const rows = placed.reduce((m, p) => Math.max(m, p.row + p.rows), 0);
  const heights: number[] = Array.from({ length: rows }, () => rowHeight);
  // single-row tiles first, then the taller ones over the rows they span
  const order = placed.map((p, i) => i).sort((a, b) => placed[a].rows - placed[b].rows);
  for (const i of order) {
    const p = placed[i];
    const need = Math.ceil(needs[i] ?? 0);
    let have = (p.rows - 1) * gap;
    for (let r = p.row; r < p.row + p.rows; r++) have += heights[r];
    if (need > have) heights[p.row + p.rows - 1] += need - have;
  }
  const top: number[] = [];
  let y = 0;
  for (let r = 0; r < rows; r++) {
    top.push(y);
    y += heights[r] + gap;
  }
  const out = placed.map((p) => {
    let h = (p.rows - 1) * gap;
    for (let r = p.row; r < p.row + p.rows; r++) h += heights[r];
    return { ...p, y: top[p.row], height: h };
  });
  return { placed: out, height: rows === 0 ? 0 : y - gap };
}

/**
 * The tone bar along a tile's top (2026-12-04 design): amber when the device
 * is offline, red when the tile could not load, otherwise the screen's own
 * tone for its figure, shown only while figures show. Never colour alone:
 * each comes with words (the badge, "Could not load", or the figure's badge).
 */
export function tileAccent<T extends string>(status: "loading" | "ready" | "empty" | "error" | "offline", hasData: boolean, accent: T | undefined): T | "warning" | "danger" | undefined {
  if (status === "offline") return "warning";
  if (status === "error") return "danger";
  return status === "ready" || (status === "loading" && hasData) ? accent : undefined;
}
