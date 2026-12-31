import { serializeFace, projectFace } from "./placements";
import * as S from "effect/Schema";
import {
  six,
  groupId,
  hash,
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
import { strFromU8, strToU8 } from "fflate";
import * as Effect from "effect/Effect";
import { runtime } from "./runtime";
import { ArchiveService } from "./archiveService";
import { check, invalid, maxPhotos, maxManifest } from "./archiveFormat";
import {
  convertIfHeic,
  checksum,
  decode,
  discardImports,
  photo,
  photoKey,
  projectPhotos,
} from "./projects";
import { draw } from "./render";
import { formats } from "./print";

export const maxBytes = 256 * 1024 * 1024;
function sizeCheck(size: number) {
  if (size > maxBytes) throw Error("This project exceeds the 256 MiB backup limit.");
}
const mime = S.String.pipe(S.pattern(/^(?:image\/[a-z0-9.+-]+)?$/i));
const archiveTile = S.Struct({ ...cropSchema.fields, photo: S.NonNegativeInt, group: groupId });
// Reject oversized arrays before decoding their elements.
function limited<T extends S.Schema.AnyNoContext>(item: T, max: number) {
  return S.declare(
    (value): value is readonly unknown[] => Array.isArray(value) && value.length <= max,
  ).pipe(S.compose(S.Array(item), { strict: false }));
}
const archiveFields = {
  version: S.Literal(1),
  name: S.String.pipe(S.maxLength(60)),
  n: variant,
  index: S.NonNegativeInt,
  format: S.NonNegativeInt.pipe(S.lessThan(formats.length)),
  diameter: printDiameter,
  printStyle: S.optionalWith(printStyle, { default: () => "taping" as const }),
  preview: S.String,
  library: limited(
    S.Struct({
      name: S.NonEmptyString.pipe(S.maxLength(1024)),
      type: mime,
      hash: S.String,
      sourceHash: hash,
    }),
    maxPhotos,
  ),
};
const currentArchive = S.Struct({
  ...archiveFields,
  schemaVersion: S.Literal(schemaVersion),
  faces: limited(
    S.Struct({
      selected: wedge,
      placements: limited(S.Struct({ ...placementSchema.fields, photo: S.NonNegativeInt }), 6).pipe(
        S.filter(distinctTriangles),
      ),
    }),
    1000,
  ),
});
const oldArchive = S.Struct({
  ...archiveFields,
  schemaVersion: S.optional(S.Literal(1)),
  faces: limited(
    S.Struct({
      selected: wedge,
      tiles: limited(S.NullOr(archiveTile), 6).pipe(S.itemsCount(6)),
    }),
    1000,
  ),
});
const decodeArchive = S.decodeUnknownSync(S.Union(currentArchive, oldArchive));
async function original(item: PhotoRef, signal: AbortSignal) {
  if (item.id) return photo(item.id);

  const response = await fetch(import.meta.env.BASE_URL + item.name, { signal });
  if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return null;
  return response.blob();
}

export function zipFiles(files: Record<string, Uint8Array>, signal?: AbortSignal): Promise<Blob> {
  return runtime.runPromise(
    Effect.flatMap(ArchiveService, (codec) => codec.pack(files)),
    { signal },
  );
}

export async function makeBackup(project: Project, signal: AbortSignal) {
  const { name, n, index, format, diameter, printStyle, faces } = project;
  if (!S.is(printDiameter)(diameter)) throw Error("Set a valid print diameter before saving.");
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
    const raw = await original(item, signal);
    if (!raw?.size)
      throw Error("Missing original for " + item.name + ". Replace it before saving.");
    const blob = await convertIfHeic(raw, { signal });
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
      type: S.is(mime)(type) ? type : "",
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
  const manifest: typeof currentArchive.Type = {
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
  const archive = await zipFiles(files, signal);
  sizeCheck(archive.size);
  const safe = name.replace(/[^\p{L}\p{N} _-]/gu, "_").slice(0, 40);
  return new File([archive], safe + "-" + crypto.randomUUID().slice(0, 8) + ".fotoflex", {
    type: "application/zip",
  });
}

class NewerProject extends Error {}
async function readArchive(blob: Blob, signal: AbortSignal) {
  const files = await runtime.runPromise(
    Effect.flatMap(ArchiveService, (codec) => codec.unpack(blob)),
    { signal },
  );
  check(files["project.json"] && files["preview.png"] && files["project.sha256"]);
  check((await checksum(files["project.json"])) === strFromU8(files["project.sha256"]));
  const raw = JSON.parse(strFromU8(files["project.json"]));
  if (raw?.schemaVersion > schemaVersion)
    throw new NewerProject("This project needs a newer version of fotoflex.");
  const archive = decodeArchive(raw);
  const { name, n, index, format, diameter, printStyle, library, faces, preview } = archive;
  check(name.trim() && faces.length >= n && index < faces.length);
  check(library.length + 3 === Object.keys(files).length);
  check(preview === (await checksum(files["preview.png"])));
  const originals: File[] = [];
  for (const [i, { name, type, hash }] of library.entries()) {
    signal.throwIfAborted();
    const bytes = files["photos/" + i];
    check(bytes && hash === (await checksum(bytes)));
    originals.push(new File([bytes], name, { type }));
  }
  const unique = new Map<string, { name: string; id: string; hash: string; sourceHash?: string }>();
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
    archive = await readArchive(blob, signal);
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
      const normalized = await convertIfHeic(raw, { signal });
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
            ...(ref
              ? { hash: ref.hash, ...(ref.sourceHash ? { sourceHash: ref.sourceHash } : {}) }
              : {}),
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
