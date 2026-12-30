import { unroll, pinch, choices, flip, design, signature } from "./src/model.js";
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

import { geometry, packing, finishedSize, formats, formatGroups } from "./src/print.js";
import { centerOf, wedgeAt, crop, outline } from "./src/render.js";
import { layout, exchange, assign, members, reframe } from "./src/triangles.js";

function separate(a, b) {
  return [a, b].some((points) =>
    points.some(([x, y], i) => {
      const [u, v] = points[(i + 1) % 3];
      const projection = ([px, py]) => (u - x) * py - (v - y) * px;
      const l = a.map(projection),
        r = b.map(projection);
      return Math.max(...l) <= Math.min(...r) + 1e-8 || Math.max(...r) <= Math.min(...l) + 1e-8;
    }),
  );
}
for (const n of [3, 4, 6]) {
  const m = design(n);
  const pieces = geometry(m, n).flat();
  const { width, height } = packing(n);
  for (const format of formats.keys()) {
    const { max, single, value, scale } = finishedSize({ n, format });
    const [, w, h] = formats[format];
    assert.equal(value, single);
    let previous = 0;
    for (let i = 1; i <= Math.round(max * 10); i++) {
      const diameter = i / 10;
      const { pages, scale } = finishedSize({ n, format, diameter });
      assert(pages.length >= previous);
      for (const page of pages)
        assert(page.width * scale <= w * 0.95 + 1e-8 && page.height * scale <= h * 0.95 + 1e-8);
      if (previous === pages.length) continue;
      previous = pages.length;
      const printed = new Set();
      for (const page of pages) {
        const triangles = geometry(m, n, page).flat();
        for (const [index, { pts, pic }] of triangles.entries()) {
          printed.add(pic);
          assert(
            pts.every(
              ([x, y]) =>
                x >= -1e-8 && x <= page.width + 1e-8 && y >= -1e-8 && y <= page.height + 1e-8,
            ),
          );
          for (const other of triangles.slice(0, index))
            assert(separate(pts, other.pts), JSON.stringify({ n, format, diameter, page }));
        }
      }
      assert.equal(printed.size, 6 * n);
    }
    assert([1, 2, 3, 6].includes(previous));
    assert.equal(finishedSize({ n, format }).pages.length, 1);
    assert(!finishedSize({ n, format, diameter: max + 0.1 }).fits);
    assert(!finishedSize({ n, format, diameter: 0 }).fits);
    for (const diameter of [max, 35.5]) {
      const size = finishedSize({ n, format, diameter });
      assert(size.fits);
      for (const {
        pts: [[x, y], [a, b]],
      } of pieces) {
        assert(Math.abs(2 * Math.hypot(x - a, y - b) * size.scale - diameter) < 1e-8);
      }
    }
  }
  assert.equal(new Set(pieces.map((p) => p.pic)).size, n * 6);
  for (let i = 0; i < pieces.length; i++) {
    const { pts, pic } = pieces[i];
    assert(pts.every(([x, y]) => x >= 0 && x <= width && y >= 0 && y <= height));
    for (let j = 0; j < i; j++)
      assert(separate(pts, pieces[j].pts), "overlap " + n + " " + i + " " + j);
    const center = pic.uv.reduce(([x, y], [a, b]) => [x + a / 3, y + b / 3], [0, 0]);
    assert.equal(wedgeAt({ x: center[0], y: center[1] }), (pic.sector + 2) % 6);
  }
}
const original = { x: 0.24, y: -0.39, zoom: 261, r: 1, flip: -1 };
const split = layout(original, true);
split.tiles.forEach((t, i) => {
  const c = centerOf(i);
  assert.equal(wedgeAt(c), i);
  assert(Math.abs(t.x + c.x - original.x) < 1e-8 && Math.abs(t.y + c.y - original.y) < 1e-8);
  assert.equal(t.zoom, 2 * original.zoom);
});
const a = { index: 0, tile: 1 },
  b = { index: 0, tile: 4 };
const moved = exchange([split], a, b);
assert.equal(moved[0].tiles[4].x, -split.tiles[1].x);
assert.deepEqual(exchange(moved, b, a)[0].tiles, split.tiles);

// Free rotation must cover every cutout corner and survive a mode switch.
for (const flip of [-1, 1])
  for (const r of [-2, 0, 0.13, 0.5, 1.75, 3.8]) {
    const photo = { img: { width: 1600, height: 940 }, flip, r, x: 3, y: -2, zoom: 132 };
    const whole = crop(photo, null);
    const tiles = layout({ ...photo, x: whole.x, y: whole.y }, true).tiles;
    for (const tile of [null, 0, 1, 2, 3, 4, 5]) {
      const bounds = crop(photo, tile);
      for (const [x, y] of outline(tile)) {
        const dx = flip * (x - bounds.x),
          dy = y - bounds.y,
          angle = (r * Math.PI) / 2;
        assert(Math.abs(dx * Math.cos(angle) + dy * Math.sin(angle)) <= bounds.w / 2 + 1e-8);
        assert(Math.abs(dy * Math.cos(angle) - dx * Math.sin(angle)) <= bounds.h / 2 + 1e-8);
      }
      if (tile == null) continue;
      const piece = crop(tiles[tile], tile),
        c = centerOf(tile);
      assert(Math.abs(piece.w - whole.w) < 1e-8);
      assert(Math.hypot(piece.x + c.x - whole.x, piece.y + c.y - whole.y) < 1e-8);
    }
  }

// Any subset of wedges can share a crop, including disconnected selections.
for (let mask = 1; mask < 64; mask++) {
  const ids = Array.from({ length: 6 }, (_, i) => i).filter((i) => mask & (1 << i));
  if (ids.length === 1) continue;
  const photo = { ...original, img: { width: 800, height: 1350 }, r: 0.43 };
  const grouped = assign(split, ids, photo);
  const frame = crop(photo, ids);
  for (const i of ids) {
    assert.deepEqual(members(grouped, i), ids);
    const restored = crop(reframe(grouped.tiles[i], i, ids), ids);
    assert(Math.hypot(restored.x - frame.x, restored.y - frame.y, restored.w - frame.w) < 1e-8);
  }
}
const ids = formatGroups.flatMap((g) => g.ids);
assert.deepEqual(
  ids.sort((a, b) => a - b),
  Array.from(formats.keys()),
);
assert.deepEqual(
  formatGroups[0].ids.map((i) => formats[i].slice(1, 3)),
  [
    [150, 50],
    [130, 90],
    [100, 100],
    [150, 100],
    [170, 110],
    [180, 130],
    [150, 150],
    [200, 150],
    [200, 200],
    [300, 200],
  ],
);
