import type { Point } from "./domain.ts";
import { H } from "./render.ts";

export type Cut = [Point, Point];
export type TapePage = {
  width: number;
  height: number;
  triangles: Point[][];
  cuts: Cut[];
  offset: number;
};
type Cell = { x: number; base: number; apex: number; left: number; right: number };
type Pattern = { cells: Cell[]; rotate: boolean; lines: number; area: number };

// A cell uses one horizontal cut and one cut of each slope. x is measured
// in half-edges. The two diagonal line numbers are constant along x ± y.
function grid(rows: number, cols: number, phase: number) {
  const cells: Cell[] = [];
  for (let y = 0; y < rows; y++)
    for (let x = 1; x <= cols; x++) {
      const down = (x + y + phase) % 2;
      const apex = y + down;
      cells.push({ x, base: y + 1 - down, apex, left: x + apex, right: x - apex });
    }
  return cells.sort((a, b) => a.right - b.right);
}

// Search contiguous bands of ruler lines. Both lattice phases and both
// paper orientations matter, particularly when only a single row fits.
function patterns(
  rows: number,
  cols: number,
  rotate: boolean,
  min: number,
  max: number,
  best: Pattern[],
) {
  if (rows < 1 || cols < 1 || rows * cols < min) return;
  // A rectangular block gives an upper bound on the number of cuts.
  // A wider or taller connected pattern would exceed that budget.
  let budget = Infinity;
  for (let r = 1; r <= Math.min(rows, max); r++) {
    const c = Math.ceil(max / r);
    if (c <= cols) budget = Math.min(budget, r + 1 + 2 * Math.ceil((c + r) / 2));
  }
  rows = Math.min(rows, budget, max);
  cols = Math.min(cols, budget, max);
  // Count only occupied lines, including when two tips meet across
  // an unused horizontal level. Reuse stamps across candidate windows.
  const bases = new Int32Array(rows + 1),
    slopes = new Int32Array(rows + cols + 1);
  let stamp = 0;
  for (const phase of [0, 1]) {
    const cells = grid(rows, cols, phase);
    // Shift the first occupied row to the top. Its base is at level 0 or 1.
    for (const top of [0, 1])
      for (let bottom = top; bottom <= rows; bottom++) {
        const band = cells.filter((t) => t.base >= top && t.base <= bottom);
        if (band.length < min) continue;
        const lefts = [...new Set(band.map((t) => t.left))].sort((a, b) => a - b);
        for (const [i, lo] of lefts.entries())
          for (let j = i; j < lefts.length; j++) {
            const slice = band.filter((t) => t.left >= lo && t.left <= lefts[j]);
            // Enumerate the third direction with a window in diagonal order.
            for (let start = 0; start + min <= slice.length; start++) {
              if (start && slice[start - 1].right === slice[start].right) continue;
              stamp++;
              let lines = 0;
              let x0 = Infinity,
                x1 = -Infinity,
                y0 = Infinity,
                y1 = -Infinity;
              for (let end = start; end < Math.min(slice.length, start + max); end++) {
                const t = slice[end],
                  count = end - start + 1;
                if (bases[t.base] !== stamp) {
                  bases[t.base] = stamp;
                  lines++;
                }
                if (slopes[t.left] !== stamp) {
                  slopes[t.left] = stamp;
                  lines++;
                }
                if (end === start || t.right !== slice[end - 1].right) lines++;
                if (lines > budget) break;
                x0 = Math.min(x0, t.x);
                x1 = Math.max(x1, t.x);
                y0 = Math.min(y0, t.base, t.apex);
                y1 = Math.max(y1, t.base, t.apex);
                if (count < min) continue;
                const area = (x1 - x0 + 2) * (y1 - y0);
                const prev = best[count];
                if (!prev || lines < prev.lines || (lines === prev.lines && area < prev.area)) {
                  best[count] = { cells: slice.slice(start, end + 1), rotate, lines, area };
                  if (min === max) budget = lines;
                }
              }
            }
          }
      }
  }
}

function page({ cells, rotate }: Pattern, offset: number): TapePage {
  const x0 = Math.min(...cells.map((t) => t.x)) - 1,
    y0 = Math.min(...cells.map((t) => Math.min(t.apex, t.base)));
  const w = (Math.max(...cells.map((t) => t.x)) + 1 - x0) / 2,
    h = (Math.max(...cells.map((t) => Math.max(t.apex, t.base))) - y0) * H;
  function point(x: number, y: number): Point {
    const a = (x - x0) / 2,
      b = (y - y0) * H;
    return rotate ? [h - b, a] : [a, b];
  }
  const lines = new Map<string, Point[]>();
  function edge(key: string, a: Point, b: Point) {
    const pts = lines.get(key);
    if (pts) pts.push(a, b);
    else lines.set(key, [a, b]);
  }
  const triangles = cells
    .slice()
    .sort((a, b) => a.base + a.apex - b.base - b.apex || a.x - b.x)
    .map(({ x, base, apex, left, right }) => {
      const a = point(x, apex),
        b = point(x - 1, base),
        c = point(x + 1, base);
      edge("h" + base, b, c);
      edge("l" + left, a, apex > base ? c : b);
      edge("r" + right, a, apex > base ? b : c);
      return [a, b, c];
    });
  const cuts = Array.from(lines.values(), (pts): Cut => {
    pts.sort(([x, y], [a, b]) => x - a || y - b);
    return [pts[0], pts.at(-1)!];
  });
  return { width: rotate ? h : w, height: rotate ? w : h, triangles, cuts, offset };
}

// Reserve 5 mm on each edge for paired ruler marks.
const margin = 5;
export function tapeLimit(w: number, h: number) {
  return Math.floor(20 * Math.min(w - 2 * margin, (h - 2 * margin) / H) + 1e-9) / 10;
}
const cache = new Map<string, TapePage[]>();
export function tapePages(total: number, w: number, h: number, side: number) {
  if (side < 0.05) return [];
  const grids = [false, true].map((rotate) => ({
    rotate,
    cols: Math.min(total, Math.floor((2 * ((rotate ? h : w) - 2 * margin)) / side + 1e-9) - 1),
    rows: Math.min(total, Math.floor(((rotate ? w : h) - 2 * margin) / (side * H) + 1e-9)),
  }));
  const capacity = Math.min(total, Math.max(...grids.map((g) => g.rows * g.cols)));
  if (capacity < 1) return [];
  const key = [total, ...grids.flatMap((g) => [g.rows, g.cols])].join("/");
  const hit = cache.get(key);
  if (hit) return hit;
  const sheets = Math.ceil(total / capacity),
    min = total - (sheets - 1) * capacity;
  const best: Pattern[] = [];
  for (const { rows, cols, rotate } of grids) patterns(rows, cols, rotate, min, capacity, best);
  // Fixed paper and diameter make waste per sheet constant. Prefer smaller
  // occupied rectangles as a tiebreaker to leave larger reusable offcuts.
  type Plan = { parts: Pattern[]; lines: number; area: number };
  let plans: Plan[] = [{ parts: [], lines: 0, area: 0 }];
  for (let i = 0; i < sheets; i++) {
    const next: Plan[] = [];
    plans.forEach((prev, k) =>
      best.forEach((pattern, count) => {
        const n = k + count;
        if (n > total || n + (sheets - i - 1) * capacity < total) return;
        const lines = prev.lines + pattern.lines,
          area = prev.area + pattern.area;
        if (!next[n] || lines < next[n].lines || (lines === next[n].lines && area < next[n].area))
          next[n] = { parts: [...prev.parts, pattern], lines, area };
      }),
    );
    plans = next;
  }
  let offset = 0;
  const pages = plans[total].parts
    .sort((a, b) => b.cells.length - a.cells.length)
    .map((pattern) => {
      const board = page(pattern, offset);
      offset += pattern.cells.length;
      return board;
    });
  cache.set(key, pages);
  return pages;
}
