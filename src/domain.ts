import { z } from "zod";
export const variant = z.literal([3, 4, 6]);
export type Variant = z.infer<typeof variant>;
export type Point = [number, number];
export type Position = { x: number; y: number };
export type Region = number | number[];
export type Address = { index: number; tile: number };
const sampleNames = [
  "Dolomites.jpg",
  "Desert.jpg",
  "Coast.jpg",
  "Alpine.jpg",
  "Forest.jpg",
  "Peak.jpg",
] as const;
export const samples = sampleNames.map((name) => ({ name }));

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
const reference = z.union([
  z.object({ name: z.string(), id }),
  z.object({ name: z.enum(sampleNames), id: z.undefined().optional() }),
]);
export type PhotoRef = z.infer<typeof reference>;
export const groupId = z.string().min(1).max(64).optional();
export const wedge = z.int().min(0).max(5);
const placement = reference.and(cropSchema.extend({ group: groupId }));
export type Placement = z.infer<typeof placement> & { empty?: false; unavailable?: never };
export type Photo = Placement & { img: HTMLImageElement };
export type Empty = { empty: true; group?: never; img?: never; unavailable?: Placement };
export type Tile = Empty | Photo;
export type SavedTile = { empty: true; name?: never; id?: never; group?: never } | Placement;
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
const storedProject = z
  .object({
    id,
    name: z.string(),
    n: variant,
    index: z.int().nonnegative(),
    format: z.int().nonnegative(),
    diameter: z.number().nullable(),
    printStyle,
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
  })
  .refine((p) => p.faces.length >= p.n && p.index < p.faces.length);
export const workspaceSchema = z.array(storedProject);
export type Project<T = Tile> = Omit<z.infer<typeof storedProject>, "faces"> & { faces: Face<T>[] };
export type SavedProject = Project<SavedTile>;
export type WorkspaceProject = Project | SavedProject;
export type Store = {
  (projects: WorkspaceProject[]): void;
  (update: (all: WorkspaceProject[]) => WorkspaceProject[]): void;
};
export type Restore = (project: Project, signal: AbortSignal) => Promise<void>;
