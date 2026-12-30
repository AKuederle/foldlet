import type { Point, Variant } from "./domain.ts";
type Corner = 0 | 1 | 2;
type Order = [Corner, Corner, Corner];
type Leaf = { id: number; v: Order; sign: 1 | -1 };
type Pat = Leaf | [Pat, Pat];
export type State = Pat[];
export type Picture = { face: number; uv: Point[]; sector: number };
export type Model = ReturnType<typeof design>;
// A pat is a stack, ordered from the visible surface to the underside.
// Each leaf carries physical corner IDs in center, clockwise-start, end order.
const leaf = (id: number): Leaf => ({ id, v: [0, 1, 2], sign: 1 });
function halves(t: Pat) {
  if (!Array.isArray(t)) throw Error("Closed hinge");
  return t;
}
export function start(n: Variant): State {
  let i = 0;
  const unit = () => leaf(++i),
    double = (): Pat => [unit(), unit()];
  return Array.from({ length: 3 }, (): State =>
    n === 3
      ? [double(), unit()]
      : n === 4
        ? [double(), double()]
        : [[double(), double()], double()],
  ).flat();
}
function move(t: Pat, order: Order, reverse = true): Pat {
  if (Array.isArray(t)) {
    const a = move(t[0], order, reverse),
      b = move(t[1], order, reverse);
    return reverse ? [b, a] : [a, b];
  }
  return {
    ...t,
    v: [t.v[order[0]], t.v[order[1]], t.v[order[2]]],
    sign: reverse ? (t.sign === 1 ? -1 : 1) : t.sign,
  };
}
export const flip = (s: State) => s.map((t) => move(t, [0, 2, 1])).reverse();
export const choices = (s: State) =>
  [0, 1].filter((k) => [k, k + 2, k + 4].every((i) => Array.isArray(s[i])));
export function pinch(s: State, k: number, back = false): State {
  if (!choices(s).includes(k)) throw Error("Closed hinge");
  if (back) return flip(pinch(flip(s), 1 - k));
  return s.map((t, i) =>
    i % 2 === k
      ? move(halves(t)[0], [2, 1, 0])
      : [move(halves(s[(i + 1) % 6])[1], [2, 0, 1], false), move(t, [1, 0, 2])],
  );
}
export const top = (t: Pat): Leaf => (Array.isArray(t) ? top(t[0]) : t);
export const key = (t: Leaf) => t.sign * t.id;
export const signature = (s: State) =>
  s
    .map((t) => key(top(t)))
    .sort((a, b) => a - b)
    .join(",");
export const point = (i: number): Point => [
  Math.cos((i * Math.PI) / 3),
  Math.sin((i * Math.PI) / 3),
];
export function design(n: Variant) {
  const pictures: Record<number, Picture> = {},
    views = [],
    ids = new Map<string, number>(),
    initial = start(n),
    queue = [initial];
  while (queue.length && ids.size < n) {
    const state = queue.shift()!;
    for (const s of [state, flip(state)]) {
      const sig = signature(s);
      if (ids.has(sig)) continue;
      const face = ids.size;
      ids.set(sig, face);
      views.push(s);
      s.forEach((t, i) => {
        const l = top(t),
          uv: Point[] = [],
          corners: Point[] = [[0, 0], point(i), point(i + 1)];
        l.v.forEach((v, j) => (uv[v] = corners[j]));
        pictures[key(l)] = { face, uv, sector: i };
      });
    }
    for (const k of choices(state)) queue.push(pinch(state, k), pinch(state, k, true));
  }
  return { pictures, ids, initial, views };
}
// Unroll a stack along its outer edge. Each leaf lists the common corner
// of its two hinges first, then the entry and exit corners.
export function unroll(
  t: Pat,
  [o, l, r]: Order = [0, 1, 2],
  rev = false,
): (Leaf & { order: Order })[] {
  if (!Array.isArray(t)) return [{ ...t, order: [o, l, r] }];
  const [a, b] = rev ? [t[1], t[0]] : t;
  return [...unroll(b, [l, o, r], !rev), ...unroll(a, [r, l, o], !rev)];
}
const H = Math.sqrt(3) / 2;
export function section(s: State, j: number) {
  return unfold(s.slice(j * 2, j * 2 + 2));
}
export function unfold(s: State) {
  const items = s.flatMap((t, i) => unroll(t).map((l) => ({ ...l, refs: [0, i + 1, i + 2] })));
  let prev: { id: number; sign: number; pts: Point[]; refs: number[]; order: Order } | undefined;
  return items.map(({ id, order, refs }) => {
    const pts: Point[] = [];
    if (!prev)
      Object.assign(pts, [
        [0.5, H],
        [0, 0],
        [1, 0],
      ]);
    else {
      const [center, enter, exit] = order;
      for (const x of [center, enter]) pts[x] = prev.pts[prev.refs.indexOf(refs[x])];
      const opposite = prev.pts[prev.order[1]];
      pts[exit] = [
        pts[center][0] + pts[enter][0] - opposite[0],
        pts[center][1] + pts[enter][1] - opposite[1],
      ];
    }
    const [[x, y], [a, b], [u, v]] = pts;
    return (prev = {
      id,
      order,
      refs,
      pts,
      sign: Math.sign((a - x) * (v - y) - (b - y) * (u - x)),
    });
  });
}
