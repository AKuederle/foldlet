import { centerOf, crop } from "./render.js";

export const allTiles = [0, 1, 2, 3, 4, 5];

// Each sample starts as a single six-triangle group, centered at 100%.
// The local tile frame is half the width of the full group.
export function sampleFace(sample) {
  const group = crypto.randomUUID();
  const tiles = allTiles.map((i) => {
    const center = centerOf(i);
    return { ...sample, group, zoom: 200, x: -center.x, y: -center.y };
  });
  return { selected: 0, tiles };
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

// Each wedge stores its local crop so ungrouping preserves the framing.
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
  const group = !photo.empty && indices.length > 1 ? crypto.randomUUID() : undefined;
  const tiles = face.tiles.slice();
  for (const i of indices) {
    if (group) tiles[i] = { ...reframe(photo, indices, i), group };
    else {
      const { group: previousGroup, ...single } = photo;
      tiles[i] = single;
    }
  }
  return { ...face, tiles, selected: indices[0] };
}
export function transfer(t, from, to) {
  const { group, ...photo } = t;
  if (photo.empty) return photo;
  return from % 2 === to % 2 ? photo : { ...photo, r: (photo.r + 2) % 4, x: -photo.x, y: -photo.y };
}
