import { start, unroll, pinch, choices, flip, design, signature } from "./src/model.js";
import assert from "node:assert/strict";
function edges(s) {
  const seq = s.flatMap((x, i) =>
    unroll(x).map(({ id, order, v }) => ({
      id,
      vs: order.map((j) => v[j]),
      pts: order.map((j) => [0, i + 1, ((i + 1) % 6) + 1][j]),
    })),
  );
  return seq
    .flatMap(({ id, vs, pts }, i) => {
      const b = seq[(i + 1) % seq.length];
      return [0, 2].map((j) =>
        [id * 10 + vs[j], b.id * 10 + b.vs[b.pts.indexOf(pts[j])]].sort().join("-"),
      );
    })
    .sort();
}
for (let n of [3, 4, 6]) {
  let { ids, pictures, initial } = design(n);
  assert.equal(Object.keys(pictures).length, 6 * n);
  let q = [initial],
    vis = new Set();
  while (q.length) {
    let s = q.shift(),
      id = JSON.stringify(s);
    if (vis.has(id)) continue;
    vis.add(id);
    assert.deepEqual(edges(s), edges(initial));
    assert(ids.has(signature(s)) && ids.has(signature(flip(s))));
    for (let k of choices(s)) {
      let x = pinch(s, k);
      assert.deepEqual(pinch(x, 1 - k, true), s);
      q.push(x, pinch(s, k, true));
    }
  }
  console.log(n, vis.size);
}
