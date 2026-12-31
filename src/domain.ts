import { z } from "zod";
export const variant = z.literal([3, 4, 6]);
export type Variant = z.infer<typeof variant>;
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

const bounded = z.number().min(-1e7).max(1e7);
export const cropSchema = z.object({
  zoom: bounded.positive(),
  x: bounded,
  y: bounded,
  r: bounded,
  flip: z.literal([-1, 1]),
});
export type Crop = z.infer<typeof cropSchema>;
const id = z.string().min(1);
const hash = z
  .string()
  .regex(/^[a-f0-9]{64}$/)
  .optional();
const reference = z.union([
  z.object({ name: z.string(), id, hash, sourceHash: hash }),
  z.object({ name: z.enum(sampleNames), hash, id: z.undefined().optional() }),
]);
export type PhotoRef = z.infer<typeof reference>;
export const groupId = z.string().min(1).max(64).optional();
export const wedge = z.int().min(0).max(5);
const placement = reference.and(cropSchema.extend({ group: groupId }));
export type TileCrop = z.infer<typeof placement> & { empty?: false; unavailable?: never };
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
export const printStyle = z.enum(["taping", "folding"]).default("taping");
export type PrintStyle = z.infer<typeof printStyle>;
export const printDiameter = z.number().min(0).max(1e7).nullable();
const savedTile = z.union([z.object({ empty: z.literal(true) }), placement]);
const legacy = z.object({
  id,
  name: z.string(),
  n: variant,
  index: z.int().nonnegative(),
  format: z.int().nonnegative(),
  diameter: z.number().nullable(),
  printStyle: printStyle.optional(),
  library: z.array(reference),
  faces: z.array(
    z.object({
      selected: wedge,
      tiles: z
        .array(savedTile)
        .length(6)
        .transform((items) => six(items)),
    }),
  ),
});
export const schemaVersion = 2;
export const placementSchema = z.object({
  photo: reference,
  triangles: z.array(wedge).min(1).max(6),
  transform: z
    .object({
      x: z.number(),
      y: z.number(),
      scale: bounded.positive(),
      rotation: bounded,
      mirrored: z.boolean(),
    })
    .refine((t) => Math.hypot(t.x, t.y) < 2e7),
});
export type Placement = z.infer<typeof placementSchema>;
export function distinctTriangles(items: { triangles: number[] }[]) {
  const ids = items.flatMap((item) => item.triangles);
  return ids.length === new Set(ids).size;
}
const current = legacy.extend({
  schemaVersion: z.literal(schemaVersion),
  printStyle,
  faces: z.array(
    z.object({
      selected: wedge,
      placements: z.array(placementSchema).max(6).refine(distinctTriangles),
    }),
  ),
});
export const storedProject = z
  .discriminatedUnion("schemaVersion", [
    legacy.extend({ schemaVersion: z.literal(1).optional() }),
    current,
  ])
  .refine((p) => p.faces.length >= p.n && p.index < p.faces.length);
export const workspaceSchema = z.array(storedProject);
export type StoredProject = z.infer<typeof storedProject>;
export type Project<T = Tile> = Omit<z.infer<typeof current>, "faces" | "schemaVersion"> & {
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
