import { serializeFace, projectFace } from "./placements";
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
  schemaVersion,
  placementSchema,
  distinctTriangles,
  type Tile,
  type PhotoRef,
  type Restore,
} from "./domain";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { checksum, decode, discardImports, photo, photoKey, projectPhotos } from "./projects";
import { convertIfHeic } from "./heic";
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
    z.object({
      name: z.string().min(1).max(1024),
      type: mime,
      hash: z.string(),
      sourceHash: z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    }),
    maxPhotos,
  ),
});
const currentArchive = archiveSchema.extend({
  schemaVersion: z.literal(schemaVersion),
  faces: limited(
    z.object({
      selected: wedge,
      placements: limited(placementSchema.extend({ photo: z.int().nonnegative() }), 6).refine(
        distinctTriangles,
      ),
    }),
    1000,
  ),
});
const oldArchive = archiveSchema.extend({
  schemaVersion: z.literal(1).optional(),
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
    const raw = await original(item);
    if (!raw?.size)
      throw Error("Missing original for " + item.name + ". Replace it before saving.");
    const blob = await convertIfHeic(raw);
    const type = blob.type.split(";")[0].trim();
    if (!item.name || item.name.length > 1024) throw Error("Invalid original for " + item.name);
    size += blob.size;
    sizeCheck(size);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    files["photos/" + i] = bytes;
    const sourceHash =
      item.id !== undefined && item.sourceHash
        ? item.sourceHash
        : blob !== raw
          ? await checksum(new Uint8Array(await raw.arrayBuffer()))
          : undefined;
    library.push({
      name: item.name,
      type: mime.safeParse(type).success ? type : "",
      hash: await checksum(bytes),
      ...(sourceHash ? { sourceHash } : {}),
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
  const manifest: z.infer<typeof currentArchive> = {
    schemaVersion,
    version: 1,
    name,
    n,
    index,
    format,
    diameter,
    printStyle,
    library,
    preview: await checksum(files["preview.png"]),
    faces: faces.map((face) => ({
      selected: face.selected,
      placements: serializeFace(face).placements.map((p) => {
        const photo = ids.get(photoKey(p.photo));
        check(photo !== undefined);
        return { ...p, photo };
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

class NewerProject extends Error {}
async function readArchive(blob: Blob) {
  const files = unpack(new Uint8Array(await blob.arrayBuffer()));
  check(files["project.json"] && files["preview.png"] && files["project.sha256"]);
  check((await checksum(files["project.json"])) === strFromU8(files["project.sha256"]));
  const raw = JSON.parse(strFromU8(files["project.json"]));
  if (raw?.schemaVersion > schemaVersion)
    throw new NewerProject("This project needs a newer version of fotoflex.");
  const archive =
    raw?.schemaVersion === schemaVersion ? currentArchive.parse(raw) : oldArchive.parse(raw);
  const { name, n, index, format, diameter, printStyle, library, faces, preview } = archive;
  check(name.trim() && faces.length >= n && index < faces.length);
  check(library.length + 3 === Object.keys(files).length);
  check(preview === (await checksum(files["preview.png"])));
  const originals: File[] = [];
  for (const [i, { name, type, hash }] of library.entries()) {
    const bytes = files["photos/" + i];
    check(bytes && hash === (await checksum(bytes)));
    originals.push(new File([bytes], name, { type }));
  }
  const unique = new Map<
    string,
    { name: string; id: string; hash: string; sourceHash?: string }
  >();
  const filesToImport: File[] = [];
  const photos = library.map(({ name, hash, sourceHash }, i) => {
    const existing = unique.get(hash);
    if (existing) {
      if (sourceHash && !existing.sourceHash) existing.sourceHash = sourceHash;
      return existing;
    }
    const item = { name, hash, id: crypto.randomUUID(), ...(sourceHash ? { sourceHash } : {}) };
    unique.set(hash, item);
    filesToImport.push(originals[i]);
    return item;
  });
  function lookup(photo: number) {
    check(photo < photos.length);
    return photos[photo];
  }
  const restored = faces.map((face) => {
    if ("placements" in face)
      return projectFace({
        selected: face.selected,
        placements: face.placements.map((p) => ({ ...p, photo: lookup(p.photo) })),
      });
    const groups = new Map<string, number>();
    const tiles = six(
      face.tiles.map((tile) => {
        if (!tile) return { empty: true as const };
        const { photo, ...crop } = tile;
        if (crop.group) {
          if (groups.has(crop.group)) check(groups.get(crop.group) === photo);
          groups.set(crop.group, photo);
        }
        return { ...lookup(photo), ...crop };
      }),
    );
    return projectFace(serializeFace({ selected: face.selected, tiles }));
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
      library: [...unique.values()],
      faces: restored,
    },
    originals: filesToImport,
  };
}

export async function restoreBackup(blob: Blob, signal: AbortSignal, open: Restore) {
  sizeCheck(blob.size);
  let archive;
  try {
    archive = await readArchive(blob);
  } catch (error) {
    if (error instanceof NewerProject) throw error;
    throw Error(invalid);
  }
  const { project, originals } = archive;
  // Decode every original for validation, keeping only the images needed by the editor.
  const placed = new Set(
    project.faces.flatMap(({ tiles }) => tiles.flatMap((t) => (t.empty ? [] : [t.id]))),
  );
  const images = new Map<string, HTMLImageElement>();
  const byId = new Map(project.library.map((item) => [item.id, item]));
  try {
    for (const [i, item] of project.library.entries()) {
      signal.throwIfAborted();
      const raw = originals[i];
      const normalized = await convertIfHeic(raw);
      if (normalized !== raw) {
        if (!item.sourceHash) item.sourceHash = item.hash;
        item.hash = await checksum(new Uint8Array(await normalized.arrayBuffer()));
      }
      const { img } = await decode(item, normalized);
      if (placed.has(item.id)) images.set(item.id, img);
    }
    const faces = project.faces.map(({ selected, tiles }) => ({
      selected,
      tiles: six(
        tiles.map((tile): Tile => {
          if (tile.empty) return tile;
          const img = images.get(tile.id!);
          check(img);
          const ref = byId.get(tile.id!);
          return {
            ...tile,
            ...(ref ? { hash: ref.hash, ...(ref.sourceHash ? { sourceHash: ref.sourceHash } : {}) } : {}),
            img,
          };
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
