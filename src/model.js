// A pat is a stack, ordered from the visible surface to the underside.
// Each leaf carries physical corner IDs in center, clockwise-start, end order.
const leaf = (id) => ({ id, v: [0, 1, 2], sign: 1 });
const pair = Array.isArray;
export function start(n) {
  let i = 0;
  const unit = () => leaf(++i),
    double = () => [unit(), unit()];
  return Array.from({ length: 3 }, () =>
    n === 3
      ? [double(), unit()]
      : n === 4
        ? [double(), double()]
        : [[double(), double()], double()],
  ).flat();
}
function move(t, order, reverse = true) {
  if (pair(t)) {
    const children = t.map((x) => move(x, order, reverse));
    return reverse ? children.reverse() : children;
  }
  return { ...t, v: order.map((i) => t.v[i]), sign: reverse ? -t.sign : t.sign };
}
export const flip = (s) => s.map((t) => move(t, [0, 2, 1])).reverse();
export const choices = (s) => [0, 1].filter((k) => [k, k + 2, k + 4].every((i) => pair(s[i])));
export function pinch(s, k, back = false) {
  if (!choices(s).includes(k)) throw Error("Closed hinge");
  if (back) return flip(pinch(flip(s), 1 - k));
  return s.map((t, i) =>
    i % 2 === k
      ? move(t[0], [2, 1, 0])
      : [move(s[(i + 1) % 6][1], [2, 0, 1], false), move(t, [1, 0, 2])],
  );
}
export const top = (t) => (pair(t) ? top(t[0]) : t);
export const key = (t) => t.sign * t.id;
export const signature = (s) =>
  s
    .map((t) => key(top(t)))
    .sort((a, b) => a - b)
    .join(",");
export const point = (i) => [Math.cos((i * Math.PI) / 3), Math.sin((i * Math.PI) / 3)];
export function design(n) {
  const pictures = {},
    views = [],
    ids = new Map(),
    initial = start(n),
    queue = [initial];
  while (queue.length && ids.size < n) {
    const state = queue.shift();
    for (const s of [state, flip(state)]) {
      const sig = signature(s);
      if (ids.has(sig)) continue;
      const face = ids.size;
      ids.set(sig, face);
      views.push(s);
      s.forEach((t, i) => {
        const l = top(t),
          uv = [];
        l.v.forEach((v, j) => (uv[v] = [[0, 0], point(i), point(i + 1)][j]));
        pictures[key(l)] = { face, uv, sector: i };
      });
    }
    for (const k of choices(state)) queue.push(pinch(state, k), pinch(state, k, true));
  }
  return { pictures, ids, initial, views };
}
// Unroll a stack along its outer edge. Each leaf lists the common corner
// of its two hinges first, then the entry and exit corners.
export function unroll(t, [o, l, r] = [0, 1, 2], rev = false) {
  if (!pair(t)) return [{ ...t, order: [o, l, r] }];
  const [a, b] = rev ? [t[1], t[0]] : t;
  return [...unroll(b, [l, o, r], !rev), ...unroll(a, [r, l, o], !rev)];
}
const H = Math.sqrt(3) / 2;
export function section(s, j) {
  const items = s
    .slice(j * 2, j * 2 + 2)
    .flatMap((t, i) => unroll(t).map((l) => ({ ...l, refs: [0, i + 1, i + 2] })));
  let prev;
  return items.map(({ id, order, refs }, i) => {
    const pts = [];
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
      pts[exit] = opposite.map((z, k) => pts[center][k] + pts[enter][k] - z);
    }
    const [[x, y], [a, b], [u, v]] = pts;
    prev = {
      id,
      order,
      refs,
      pts,
      sign: Math.sign((a - x) * (v - y) - (b - y) * (u - x)),
    };
    return prev;
  });
}
