import type { Mutable } from "effect/Types";
import * as S from "effect/Schema";
export const variant = S.Literal(3, 4, 6);
export type Variant = typeof variant.Type;
export type Point = [number, number];
export type Position = { x: number; y: number };
export type Region = number | number[];

const sampleNames = [
  "Dolomites.jpg",
  "Desert.jpg",
  "Coast.jpg",
  "Alpine.jpg",
  "Forest.jpg",
  "Peak.jpg",
] as const;
const sampleHashes = {
  "Alpine.jpg": "99e05079b3531c064ae5458322091f2035f1256f57aed1e69fb0819e8e03acbb",
  "Coast.jpg": "f3e8b072a134127eb50b73ed21c771f73ad91e5c4710dc5c8663be0a2f612873",
  "Desert.jpg": "220c6eebc32b8f864d654efecb73312b23bb1010d601b8de7413fa6297cffbbd",
  "Dolomites.jpg": "b66042a263f6a750c448a0e3068c8c1c28f7056632b634850c75bfe1eff92753",
  "Forest.jpg": "8cf037765d29ab5beb87d7c22e15435b4d692853c37603a1f51ec5ecf61b979a",
  "Peak.jpg": "63182c40429394bbf88d98a4552a12a2cf9c3dd57d3366a6351e79a38a3e479c",
};
export const samples = sampleNames.map((name) => ({ name, hash: sampleHashes[name] }));

const bounded = S.Number.pipe(S.between(-1e7, 1e7));
export const cropSchema = S.Struct({
  zoom: bounded.pipe(S.positive()),
  x: bounded,
  y: bounded,
  r: bounded,
  flip: S.Literal(-1, 1),
});
export type Crop = typeof cropSchema.Type;
export const hash = S.optional(S.String.pipe(S.pattern(/^[a-f0-9]{64}$/)));
const reference = S.Union(
  S.Struct({ name: S.String, id: S.NonEmptyString, hash, sourceHash: hash }),
  S.Struct({ name: S.Literal(...sampleNames), hash, id: S.optional(S.Undefined) }),
);
export type PhotoRef = Mutable<typeof reference.Type>;
export const groupId = S.optional(S.NonEmptyString.pipe(S.maxLength(64)));
export const wedge = S.NonNegativeInt.pipe(S.lessThan(6));
const placement = S.extend(reference, S.Struct({ ...cropSchema.fields, group: groupId }));
export type TileCrop = Mutable<typeof placement.Type> & { empty?: false; unavailable?: never };
export type Photo = TileCrop & { img: HTMLImageElement };
export type Empty = { empty: true; group?: never; img?: never; unavailable?: TileCrop };
export type Tile = Empty | Photo;
export type SavedTile = { empty: true; name?: never; id?: never; group?: never } | TileCrop;
export type Six<T> = [T, T, T, T, T, T];
function isSix<T>(items: T[]): items is Six<T> {
  return items.length === 6;
}
export function six<T>(items: T[]): Six<T> {
  if (!isSix(items)) throw Error("Expected six wedges");
  return items;
}
export function faceLetter(index: number) {
  let label = "";
  do {
    label = String.fromCharCode(65 + (index % 26)) + label;
    index = Math.floor(index / 26) - 1;
  } while (index >= 0);
  return label;
}
export function faceName(index: number) {
  return "Face " + faceLetter(index);
}
export type Face<T = Tile> = { selected: number; tiles: Six<T> };
export const printStyle = S.Literal("taping", "folding");
export type PrintStyle = typeof printStyle.Type;
export const printDiameter = S.NullOr(S.Number.pipe(S.between(0, 1e7)));
const savedTile = S.Union(S.Struct({ empty: S.Literal(true) }), placement);
const projectFields = {
  id: S.NonEmptyString,
  name: S.String,
  n: variant,
  index: S.NonNegativeInt,
  format: S.NonNegativeInt,
  diameter: S.NullOr(S.Finite),
  library: S.mutable(S.Array(reference)),
};
const legacy = S.Struct({
  ...projectFields,
  schemaVersion: S.optional(S.Literal(1)),
  printStyle: S.optional(printStyle),
  faces: S.mutable(
    S.Array(
      S.Struct({
        selected: wedge,
        tiles: S.mutable(S.Tuple(savedTile, savedTile, savedTile, savedTile, savedTile, savedTile)),
      }),
    ),
  ),
});
export const schemaVersion = 2;
export const placementSchema = S.Struct({
  photo: reference,
  triangles: S.mutable(S.Array(wedge).pipe(S.minItems(1), S.maxItems(6))),
  transform: S.Struct({
    x: S.Finite,
    y: S.Finite,
    scale: bounded.pipe(S.positive()),
    rotation: bounded,
    mirrored: S.Boolean,
  }).pipe(S.filter((t) => Math.hypot(t.x, t.y) < 2e7)),
});
export type Placement = Mutable<typeof placementSchema.Type>;
export function distinctTriangles(items: readonly { triangles: readonly number[] }[]) {
  const ids = items.flatMap((item) => item.triangles);
  return ids.length === new Set(ids).size;
}
const current = S.Struct({
  ...projectFields,
  schemaVersion: S.Literal(schemaVersion),
  printStyle: S.optionalWith(printStyle, { default: () => "taping" as const }),
  faces: S.mutable(
    S.Array(
      S.Struct({
        selected: wedge,
        placements: S.mutable(S.Array(placementSchema)).pipe(
          S.maxItems(6),
          S.filter(distinctTriangles),
        ),
      }),
    ),
  ),
});
export const storedProject = S.Union(legacy, current).pipe(
  S.filter((p) => p.faces.length >= p.n && p.index < p.faces.length),
);
export const workspaceSchema = S.mutable(S.Array(storedProject));
export type StoredProject = typeof storedProject.Type;
export type Project<T = Tile> = Mutable<Omit<typeof current.Type, "faces" | "schemaVersion">> & {
  faces: Face<T>[];
};
export type SavedProject = Project<SavedTile> & { loading?: true };
export type Unopened = Pick<Project, "id" | "name" | "n" | "library"> & { stored: StoredProject };
export type WorkspaceProject = Project | SavedProject | Unopened;
export type Store = {
  (projects: WorkspaceProject[]): void;
  (update: (all: WorkspaceProject[]) => WorkspaceProject[]): void;
};
export type Restore = (project: Project, signal: AbortSignal) => Promise<void>;
export function referenceOf(item: PhotoRef): PhotoRef {
  return item.id !== undefined
    ? {
        name: item.name,
        id: item.id,
        ...(item.hash ? { hash: item.hash } : {}),
        ...(item.sourceHash ? { sourceHash: item.sourceHash } : {}),
      }
    : { name: item.name, hash: sampleHashes[item.name] };
}
