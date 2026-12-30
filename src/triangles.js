import { centerOf, crop } from "./render.js";

export const allTiles = [0, 1, 2, 3, 4, 5];

export function blankFace() {
  return { selected: 0, tiles: allTiles.map(() => ({ empty: true })) };
}
export function fillFaces(faces, n) {
  if (faces.length >= n) return faces;
  return [...faces, ...Array.from({ length: n - faces.length }, blankFace)];
}

// Consecutive runs share a centered crop in face coordinates.
export function sampleFace(...runs) {
  const tiles = [];
  for (const [sample, count] of runs) {
    if (count === 1) {
      tiles.push({ ...sample });
      continue;
    }
    const group = crypto.randomUUID();
    const indices = allTiles.slice(tiles.length, tiles.length + count);
    const mid = centerOf(indices);
    for (const i of indices) {
      const c = centerOf(i);
      tiles.push({ ...sample, group, zoom: 200, x: mid.x - c.x, y: mid.y - c.y });
    }
  }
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
// Compare positions in face coordinates so an ungroup/regroup round trip
// can keep the exact local crop, even for rotated and disconnected wedges.
export function regroup(face, indices) {
  const first = indices[0];
  const source = face.tiles[first];
  const frame = reframe(source, first, indices);
  const aligned = indices.every((i) => {
    const t = face.tiles[i];
    if (
      !t.img ||
      t.id !== source.id ||
      t.name !== source.name ||
      t.flip !== source.flip ||
      Math.abs(Math.sin(((t.r - source.r) * Math.PI) / 4)) > 1e-10
    )
      return false;
    const actual = crop(t, i),
      expected = crop(reframe(frame, indices, i), i);
    return Math.hypot(actual.x - expected.x, actual.y - expected.y, actual.w - expected.w) < 1e-8;
  });
  if (!aligned) {
    const { x, y } = crop(frame, indices);
    return { preview: { ...frame, x, y } };
  }
  const group = crypto.randomUUID();
  const tiles = face.tiles.slice();
  for (const i of indices) tiles[i] = { ...tiles[i], group };
  return { face: { tiles, selected: first } };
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
