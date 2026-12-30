import { z } from "zod";
import {
  six,
  groupId,
  cropSchema,
  variant,
  wedge,
  printDiameter,
  printStyle,
  type Project,
  type Placement,
  type Tile,
  type PhotoRef,
  type Restore,
} from "./domain";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { decode, discardImports, photo, photoKey, projectPhotos } from "./projects";
import { draw } from "./render";
import { formats } from "./print";

export const maxBytes = 256 * 1024 * 1024;
const maxPhotos = 1000;
const maxManifest = 2 * 1024 * 1024;
const invalid = "Invalid or incomplete .fotoflex project.";
function check(condition: unknown): asserts condition {
  if (!condition) throw Error(invalid);
}
function sizeCheck(size: number) {
  if (size > maxBytes) throw Error("This project exceeds the 256 MiB backup limit.");
}
async function checksum(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

const mime = z.string().regex(/^(?:image\/[a-z0-9.+-]+)?$/i);
const archiveTile = cropSchema.extend({ photo: z.int().nonnegative(), group: groupId });
// Reject oversized arrays before Zod walks their elements and collects issues.
function limited<T extends z.ZodType>(item: T, max: number) {
  return z.preprocess((value) => {
    check(Array.isArray(value) && value.length <= max);
    return value;
  }, z.array(item));
}
const archiveSchema = z.object({
  version: z.literal(1),
  name: z.string().max(60),
  n: variant,
  index: z.int().nonnegative(),
  format: z.int().nonnegative().lt(formats.length),
  diameter: printDiameter,
  printStyle,
  preview: z.string(),
  library: limited(
    z.object({ name: z.string().min(1).max(1024), type: mime, hash: z.string() }),
    maxPhotos,
  ),
  faces: limited(
    z.object({
      selected: wedge,
      tiles: limited(archiveTile.nullable(), 6).refine((tiles) => tiles.length === 6),
    }),
    1000,
  ),
});
async function original(item: PhotoRef) {
  if (item.id) return photo(item.id);

  const response = await fetch(import.meta.env.BASE_URL + item.name);
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return null;
  return response.blob();
}

export async function makeBackup(project: Project, signal: AbortSignal) {
  const { name, n, index, format, diameter, printStyle, faces } = project;
  if (!printDiameter.safeParse(diameter).success)
    throw Error("Set a valid print diameter before saving.");
  if (faces.some((face) => face.tiles.some((t) => t.unavailable)))
    throw Error(
      "A placed photo is missing or still loading. Reconnect or replace it before saving.",
    );
  if (faces.length > 1000) throw Error("Backups support up to 1,000 faces.");
  const items = projectPhotos(project);
  if (items.length > maxPhotos) throw Error("Backups support up to 1,000 photos.");
  const files: Record<string, Uint8Array<ArrayBuffer>> = {};
  const library = [];
  let size = 0;
  for (const [i, item] of items.entries()) {
    signal.throwIfAborted();
    const blob = await original(item);
    if (!blob?.size)
      throw Error("Missing original for " + item.name + ". Replace it before saving.");
    const type = blob.type.split(";")[0].trim();
    if (!item.name || item.name.length > 1024) throw Error("Invalid original for " + item.name);
    size += blob.size;
    sizeCheck(size);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    files["photos/" + i] = bytes;
    library.push({
      name: item.name,
      type: mime.safeParse(type).success ? type : "",
      hash: await checksum(bytes),
    });
  }
  const canvas = document.createElement("canvas");
  canvas.width = 320;
  canvas.height = 278;
  draw(canvas, faces[index], true);
  const preview = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve));
  check(preview);
  files["preview.png"] = new Uint8Array(await preview.arrayBuffer());
  const ids = new Map(items.map((item, i) => [photoKey(item), i]));
  const manifest: z.infer<typeof archiveSchema> = {
    version: 1,
    name,
    n,
    index,
    format,
    diameter,
    printStyle,
    library,
    preview: await checksum(files["preview.png"]),
    faces: faces.map(({ selected, tiles }) => ({
      selected,
      tiles: tiles.map((t) => {
        if (t.empty) return null;
        const photo = ids.get(photoKey(t));
        check(photo !== undefined);
        return { photo, group: t.group, ...cropSchema.parse(t) };
      }),
    })),
  };
  files["project.json"] = strToU8(JSON.stringify(manifest));
  if (files["project.json"].length > maxManifest) throw Error("Too much project metadata.");
  files["project.sha256"] = strToU8(await checksum(files["project.json"]));
  signal.throwIfAborted();
  const archive = zipSync(files, { level: 0 });
  sizeCheck(archive.length);
  const safe = name.replace(/[^\p{L}\p{N} _-]/gu, "_").slice(0, 40);
  return new File([archive], safe + "-" + crypto.randomUUID().slice(0, 8) + ".fotoflex", {
    type: "application/zip",
  });
}

// Only stored entries generated by this format are accepted. Bound allocation
// before extracting, including entries pointing at overlapping ZIP data.
function unpack(bytes: Uint8Array<ArrayBuffer>) {
  const names = new Set<string>();
  let total = 0;
  return unzipSync(bytes, {
    filter({ name, compression, size, originalSize }) {
      check(/^(project\.json|project\.sha256|preview\.png|photos\/\d{1,4})$/.test(name));
      check(!names.has(name) && names.size < maxPhotos + 3);
      check(compression === 0 && size === originalSize && size > 0);
      check((total += size) <= bytes.length);
      if (name === "project.json") check(size <= maxManifest);
      if (name === "project.sha256") check(size === 64);
      names.add(name);
      return true;
    },
  });
}

async function readArchive(blob: Blob) {
  const files = unpack(new Uint8Array(await blob.arrayBuffer()));
  check(files["project.json"] && files["preview.png"] && files["project.sha256"]);
  check((await checksum(files["project.json"])) === strFromU8(files["project.sha256"]));
  const { name, n, index, format, diameter, printStyle, library, faces, preview } =
    archiveSchema.parse(JSON.parse(strFromU8(files["project.json"])));
  check(name.trim() && faces.length >= n && index < faces.length);
  check(library.length + 3 === Object.keys(files).length);
  check(preview === (await checksum(files["preview.png"])));
  const originals = [];
  for (const [i, { name, type, hash }] of library.entries()) {
    const bytes = files["photos/" + i];
    check(bytes && hash === (await checksum(bytes)));
    originals.push(new File([bytes], name, { type }));
  }
  const photos = library.map(({ name }) => ({ name, id: crypto.randomUUID() }));
  const restored = faces.map(({ selected, tiles }) => {
    const groups = new Map<string, { id: string; photo: number }>();
    return {
      selected,
      tiles: tiles.map((tile): { empty: true } | (Placement & { id: string }) => {
        if (tile === null) return { empty: true };
        check(tile.photo < photos.length);
        const { photo, group: groupKey, ...crop } = tile;
        const result = { ...photos[photo], ...crop };
        if (groupKey !== undefined) {
          if (!groups.has(groupKey))
            groups.set(groupKey, { id: crypto.randomUUID(), photo: tile.photo });
          const group = groups.get(groupKey)!;
          check(group.photo === tile.photo);
          return { ...result, group: group.id };
        }
        return result;
      }),
    };
  });
  return {
    project: {
      id: crypto.randomUUID(),
      name,
      n,
      index,
      format,
      diameter,
      printStyle,
      library: photos,
      faces: restored,
    },
    originals,
  };
}

export async function restoreBackup(blob: Blob, signal: AbortSignal, open: Restore) {
  sizeCheck(blob.size);
  let archive;
  try {
    archive = await readArchive(blob);
  } catch {
    throw Error(invalid);
  }
  const { project, originals } = archive;
  // Decode every original for validation, keeping only the images needed by the editor.
  const placed = new Set(
    project.faces.flatMap(({ tiles }) => tiles.flatMap((t) => (t.empty ? [] : [t.id]))),
  );
  const images = new Map<string, HTMLImageElement>();
  try {
    for (const [i, item] of project.library.entries()) {
      signal.throwIfAborted();
      const { img } = await decode(item, originals[i]);
      if (placed.has(item.id)) images.set(item.id, img);
    }
    const faces = project.faces.map(({ selected, tiles }) => ({
      selected,
      tiles: six(
        tiles.map((tile): Tile => {
          if (tile.empty) return tile;
          const img = images.get(tile.id);
          check(img);
          return { ...tile, img };
        }),
      ),
    }));
    signal.throwIfAborted();
    await open({ ...project, faces }, signal);
  } catch (error) {
    await discardImports(project.library);
    throw error;
  }
}
