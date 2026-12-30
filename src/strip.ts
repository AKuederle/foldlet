import type { Point, Variant } from "./domain.ts";
import { type State, unfold, section } from "./model.ts";

// Hinge numbers count from the start of each section. Negative means under.
const foldsByVariant = { 3: [1], 4: [1, 3], 6: [-1, 3, 2, 5] } as const;

export function flatStrip(n: Variant, initial: State) {
  const front = section(initial, 0);
  return unfold(initial).map((leaf, i) => ({
    ...leaf,
    layer: i,
    back: leaf.sign !== front[i % n].sign,
  }));
}

export function stripStages(n: Variant, initial: State) {
  const stages = [flatStrip(n, initial)];
  for (let j = 0; j < 3; j++) {
    let chain = stages[j];
    for (const fold of foldsByVariant[n]) {
      const hinge = j * n + Math.abs(fold);
      const { pts, order } = chain[hinge];
      const [x, y] = pts[order[0]],
        [u, v] = pts[order[1]];
      const dx = u - x,
        dy = v - y;
      // Reflect the entire free tail across the unit hinge, including any pairs.
      const reflect = ([a, b]: Point): Point => {
        const twice = (2 * ((a - x) * dx + (b - y) * dy)) / (dx * dx + dy * dy);
        return [2 * x + twice * dx - a, 2 * y + twice * dy - b];
      };
      const layers = chain.map((t) => t.layer);
      const outside = fold > 0 ? Math.max(...layers) + 1 : Math.min(...layers) - 1;
      chain = chain.map((t, i) =>
        i < hinge
          ? t
          : {
              ...t,
              layer: 2 * outside - t.layer,
              pts: t.pts.map(reflect),
              sign: -t.sign,
              back: !t.back,
            },
      );
    }
    stages.push(chain);
  }
  return stages;
}

// Orient a run of hinges along the long side of the paper. Keep every corner
// in physical order so the photo crop follows the rotation.
export function horizontal(chain: ReturnType<typeof flatStrip>) {
  return Array.from({ length: 12 }, (_, k) => {
    const a = (k * Math.PI) / 6,
      c = Math.cos(a),
      s = Math.sin(a);
    const items = chain.map((t) => ({
      ...t,
      pts: t.pts.map(([x, y]): Point => [x * c - y * s, x * s + y * c]),
    }));
    const points = items.flatMap((t) => t.pts);
    const xs = points.map((p) => p[0]),
      ys = points.map((p) => p[1]);
    const left = Math.min(...xs),
      top = Math.min(...ys);
    return {
      width: Math.max(...xs) - left,
      height: Math.max(...ys) - top,
      items: items.map((t) => ({ ...t, pts: t.pts.map(([x, y]): Point => [x - left, y - top]) })),
    };
  })
    .filter(
      ({ items }) =>
        items[0].pts.reduce((x, p) => x + p[0], 0) <
        items.at(-1)!.pts.reduce((x, p) => x + p[0], 0),
    )
    .sort((a, b) => a.height - b.height)[0];
}

// Continue the final hinge with the single-sided end piece. Its center
// and first rim corner coincide with the last triangle's center and end.
export function openChain(stage: ReturnType<typeof flatStrip>) {
  const end = stage.at(-1)!;
  const [a, b, c] = end.pts;
  const pts: Point[] = [a, c, [a[0] + c[0] - b[0], a[1] + c[1] - b[1]]];
  return [...stage, { ...stage[0], pts, sign: end.sign, layer: end.layer }];
}
