import { centerOf } from "./render.js";

// When a face is first split, the six independent crops exactly reconstruct
// its current framing. A triangle's bounding box is half the face's size.
export function layout(face, split) {
  if (!split || face.tiles) return { ...face, split };
  const { img, id, name, zoom, r, flip } = face;
  const tiles = Array.from({ length: 6 }, (_, i) => {
    const c = centerOf(i);
    return { img, id, name, zoom: zoom * 2, r, flip, x: face.x - c.x, y: face.y - c.y };
  });
  return { ...face, split, selected: 0, tiles };
}

// Opposite orientations need a half turn to preserve the same cutout.
export function exchange(faces, a, b) {
  const transfer = (t) =>
    a.tile % 2 === b.tile % 2 ? t : { ...t, r: (t.r + 2) % 4, x: -t.x, y: -t.y };
  const result = faces.slice();
  for (const [from, to] of [
    [a, b],
    [b, a],
  ]) {
    const target = result[to.index];
    result[to.index] = {
      ...target,
      selected: to.tile,
      tiles: target.tiles.with(to.tile, transfer(faces[from.index].tiles[from.tile])),
    };
  }
  return result;
}
