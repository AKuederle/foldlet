import { centerOf, crop } from "./render.js";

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
  const result = faces.slice();
  for (const [from, to] of [
    [a, b],
    [b, a],
  ]) {
    const target = result[to.index];
    result[to.index] = {
      ...target,
      selected: to.tile,
      tiles: target.tiles.with(
        to.tile,
        transfer(faces[from.index].tiles[from.tile], from.tile, to.tile),
      ),
    };
  }
  return result;
}

// A group shares one framing. Store each wedge's local crop so splitting,
// moving, printing and reopening it require no extra image copies.
export function members(face, i) {
  const group = face.tiles[i].group;
  return group ? face.tiles.flatMap((t, j) => (t.group === group ? [j] : [])) : [i];
}
export function reframe(photo, from, to) {
  const a = centerOf(from),
    b = centerOf(to);
  const { w, x, y } = crop(photo, from);
  const zoom = (100 * w) / crop({ ...photo, zoom: 100 }, to).w;
  return { ...photo, zoom: Math.max(100, zoom), x: x + a.x - b.x, y: y + a.y - b.y };
}
export function assign(face, indices, photo) {
  const group = indices.length > 1 ? crypto.randomUUID() : undefined;
  const tiles = face.tiles.slice();
  for (const i of indices) {
    const t = group ? reframe(photo, indices, i) : photo;
    tiles[i] = { ...t, group };
  }
  return { ...face, tiles, selected: indices[0] };
}
export function transfer(t, from, to) {
  const { group, ...photo } = t;
  return from % 2 === to % 2 ? photo : { ...photo, r: (photo.r + 2) % 4, x: -photo.x, y: -photo.y };
}
