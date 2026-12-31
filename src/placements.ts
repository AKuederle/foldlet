import {
  six,
  schemaVersion,
  type Face,
  type SavedTile,
  type SavedProject,
  type StoredProject,
  type Placement,
  type Tile,
  referenceOf,
} from "./domain.ts";
import { centerOf } from "./render.ts";

// The transform is relative to the face centre. Scale 1 covers one wedge
// at this angle, so conversion also works when the original is offline.
export function placementsOf(face: Face<Tile | SavedTile>): Placement[] {
  const result: Placement[] = [];
  const groups = new Map<string, Placement>();
  face.tiles.forEach((tile, i) => {
    const t = tile.empty ? ("unavailable" in tile ? tile.unavailable : undefined) : tile;
    if (!t) return;
    const c = centerOf(i);
    const transform = {
      x: t.x + c.x,
      y: t.y + c.y,
      scale: t.zoom / 100,
      rotation: (t.r % 4) * 90 * t.flip,
      mirrored: t.flip === -1,
    };
    const existing = t.group && groups.get(t.group);
    if (existing && existing.photo.id === t.id && existing.photo.name === t.name) {
      const a = existing.transform;
      if (
        a.mirrored === transform.mirrored &&
        Math.hypot(
          a.x - transform.x,
          a.y - transform.y,
          a.scale - transform.scale,
          Math.sin(((a.rotation - transform.rotation) * Math.PI) / 360),
        ) < 1e-8
      ) {
        existing.triangles.push(i);
        return;
      }
    }
    const placement = { photo: referenceOf(t), triangles: [i], transform };
    result.push(placement);
    if (t.group) groups.set(t.group, placement);
  });
  return result;
}
export function localCrop({ transform: t }: Placement, i: number) {
  const c = centerOf(i),
    flip = t.mirrored ? (-1 as const) : (1 as const);
  return { x: t.x - c.x, y: t.y - c.y, zoom: t.scale * 100, r: (t.rotation * flip) / 90, flip };
}
export function projectFace(face: { selected: number; placements: Placement[] }): Face<SavedTile> {
  const tiles = six(Array.from({ length: 6 }, (): SavedTile => ({ empty: true })));
  for (const p of face.placements) {
    const group = p.triangles.length > 1 ? "g" + Math.min(...p.triangles) : undefined;
    for (const i of p.triangles)
      tiles[i] = { ...p.photo, ...localCrop(p, i), ...(group ? { group } : {}) };
  }
  return { selected: face.selected, tiles };
}
export function serializeFace(face: Face<Tile | SavedTile>) {
  return { selected: face.selected, placements: placementsOf(face) };
}

export function migrateProject(project: StoredProject) {
  if (project.schemaVersion === schemaVersion) return project;
  return {
    ...project,
    schemaVersion,
    printStyle: project.printStyle ?? "taping",
    faces: project.faces.map(serializeFace),
  } as const;
}
export function openStored(project: StoredProject): SavedProject {
  const { schemaVersion: version, faces, ...fields } = migrateProject(project);
  return { ...fields, faces: faces.map(projectFace) };
}

const wrap = (i: number) => (i + 6) % 6;
function boundary(ids: number[], direction: number) {
  return ids.filter((i) => !ids.includes(wrap(i + direction)));
}

// A contiguous block trades places with its neighbour. For disconnected
// shapes, try each rotation until complete displaced pieces fit the holes.
function shifts(items: Placement[], active: Placement, dir: 1 | -1) {
  const ids = active.triangles;
  if (ids.length === 6) return new Map([[active, dir]]);
  const edge = boundary(ids, dir);
  if (edge.length === 1) {
    const next = items.find((p) => p.triangles.includes(wrap(edge[0] + dir)));
    if (!next) return new Map([[active, dir]]);
    if (boundary(next.triangles, dir).length === 1)
      return new Map([
        [active, dir * next.triangles.length],
        [next, -dir * ids.length],
      ]);
  }
  for (let distance = 1; distance < 6; distance++) {
    const step = dir * distance;
    const dest = ids.map((i) => wrap(i + step));
    const holes = ids.filter((i) => !dest.includes(i));
    if (!holes.length) continue;
    const displaced = items.filter(
      (p) => p !== active && p.triangles.some((i) => dest.includes(i)),
    );
    if (displaced.some((p) => !p.triangles.every((i) => dest.includes(i)))) continue;
    const result = new Map([[active, step]]);
    function fit(index: number, free: number[]): boolean {
      if (index === displaced.length) return true;
      const p = displaced[index];
      for (let d = 1; d < 6; d++) {
        const to = p.triangles.map((i) => wrap(i - dir * d));
        if (
          to.every((i) => free.includes(i)) &&
          fit(
            index + 1,
            free.filter((i) => !to.includes(i)),
          )
        ) {
          result.set(p, -dir * d);
          return true;
        }
      }
      return false;
    }
    if (fit(0, holes)) return result;
  }
  return null;
}
export function moveFace(face: Face, dir: 1 | -1): Face | null {
  const items = placementsOf(face);
  const active = items.find((p) => p.triangles.includes(face.selected));
  if (!active) return null;
  const steps = shifts(items, active, dir);
  if (!steps) return null;
  const tiles = six(face.tiles.slice());
  for (const p of steps.keys()) for (const i of p.triangles) tiles[i] = { empty: true };
  for (const [p, step] of steps) {
    const c = Math.cos((step * Math.PI) / 3),
      s = Math.sin((step * Math.PI) / 3);
    const { x, y } = p.transform;
    p.transform = {
      ...p.transform,
      x: x * c - y * s,
      y: x * s + y * c,
      rotation: p.transform.rotation + 60 * step,
    };
    for (const i of p.triangles) {
      const t = face.tiles[i],
        j = wrap(i + step);
      if (t.empty) return null;
      tiles[j] = { ...t, ...localCrop(p, j) };
    }
  }
  return { selected: wrap(face.selected + steps.get(active)!), tiles };
}
