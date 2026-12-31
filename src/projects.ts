import {
  six,
  samples,
  type PhotoRef,
  type TileCrop,
  type Project,
  type Photo,
  type Tile,
  type StoredProject,
  schemaVersion,
  type SavedProject,
  referenceOf,
  type SavedTile,
  type WorkspaceProject,
  type Face,
  type Crop,
  type Variant,
} from "./domain.ts";
import { defaultDiameter, defaultFormat } from "./print.ts";
import { serializeFace } from "./placements.ts";
import { blankFace, sampleFace } from "./triangles.ts";
import { isSupportedImage } from "./heic.ts";
import { ImageImporter, imageHash, MediaService, THUMB_MAX_SIDE } from "./media.ts";
import { runtime } from "./runtime.ts";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import {
  blockedMessage,
  discardBlobs,
  flushPendingSave,
  isStaged,
  loadWorkspace,
  onCommit,
  onDiscard,
  readPhoto,
  readPhotosBatch,
  readThumbnail,
  retrySave,
  saveNow,
  saveState,
  scheduleSave,
  stagePhoto,
  storageBlocked,
  StorageError,
  WorkspaceConflict,
} from "./storage.ts";

export {
  blockedMessage,
  flushPendingSave,
  onDiscard,
  referenceOf,
  retrySave,
  saveState,
  storageBlocked,
  StorageError,
  WorkspaceConflict,
};

export function convertIfHeic(
  blob: Blob,
  options?: { maxSide?: number; signal?: AbortSignal },
): Promise<Blob> {
  return runtime.runPromise(
    Effect.flatMap(ImageImporter, (importer) => importer.normalize(blob, options?.maxSide)),
    { signal: options?.signal },
  );
}

// Coordinate overlapping imports of identical bytes within one project so
// concurrent folder/desktop actions consolidate onto a single staged ID.
const stagedByProjectHash = new Map<
  string,
  { ref: PhotoRef; claims: number; repaired: boolean; libraryOwned: boolean }
>();
const stagedKeyById = new Map<string, string>();
const inFlightImports = new Map<
  string,
  Promise<{ photo: Photo; created: boolean; repaired: boolean; claimed: boolean }>
>();

onCommit((ids) => {
  for (const id of ids) {
    const projectHashKey = stagedKeyById.get(id);
    if (projectHashKey) {
      stagedByProjectHash.delete(projectHashKey);
      stagedKeyById.delete(id);
    }
  }
});

function pruneStagedIndex(projectHashKey: string) {
  const entry = stagedByProjectHash.get(projectHashKey);
  if (entry && entry.ref.id && !isStaged(entry.ref.id)) {
    stagedByProjectHash.delete(projectHashKey);
    stagedKeyById.delete(entry.ref.id);
    return undefined;
  }
  return entry;
}

export function drawThumbnailBlob(
  source: HTMLImageElement | ImageBitmap,
  mimeType: string,
): Promise<Blob | null> {
  const width = "naturalWidth" in source ? source.naturalWidth : source.width;
  const height = "naturalHeight" in source ? source.naturalHeight : source.height;
  if (!(width > 0 && height > 0)) return Promise.resolve(null);
  if (width <= THUMB_MAX_SIDE && height <= THUMB_MAX_SIDE) return Promise.resolve(null);
  if (typeof document === "undefined") return Promise.resolve(null);
  const scale = THUMB_MAX_SIDE / Math.max(width, height);
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "medium";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  const type = mimeType === "image/jpeg" ? "image/jpeg" : "image/webp";
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        canvas.width = 0;
        canvas.height = 0;
        resolve(blob);
      },
      type,
      0.82,
    );
  });
}

// Every importer acquires a claim. Only one survives publication, even when
// the same file was dropped twice or was also imported by a folder action.
export function adoptImports(images: PhotoRef[]) {
  for (const image of images) {
    const key = image.id && stagedKeyById.get(image.id);
    const entry = key && stagedByProjectHash.get(key);
    if (!entry) continue;
    if (entry.libraryOwned) entry.claims--;
    else entry.libraryOwned = true;
  }
}

// Cancel unpublished temporary imports without disturbing blobs adopted or
// already committed by another concurrent placement.
export async function discardImports(images: PhotoRef[]) {
  const idsToDrop: string[] = [];
  for (const image of images) {
    const id = image?.id;
    if (!id || !isStaged(id)) continue;
    const projectHashKey = stagedKeyById.get(id);
    if (projectHashKey) {
      const entry = stagedByProjectHash.get(projectHashKey);
      if (entry && entry.claims > 1) {
        entry.claims--;
        continue;
      }
      stagedByProjectHash.delete(projectHashKey);
      stagedKeyById.delete(id);
    }
    idsToDrop.push(id);
  }
  if (!idsToDrop.length) return;
  await discardBlobs(idsToDrop);
}

export async function photo(id: string) {
  return readPhoto(id);
}

export async function thumbnail(id: string) {
  return readThumbnail(id);
}

export const reset: Crop = { zoom: 100, x: 0, y: 0, r: 0, flip: 1 };
export { samples };
export function create(name: string, n: Variant): Project {
  return {
    name,
    id: crypto.randomUUID(),
    n,
    index: 0,
    format: defaultFormat,
    diameter: defaultDiameter,
    printStyle: "taping",
    library: [],
    faces: Array.from({ length: n }, blankFace),
  };
}
export function example() {
  const photos = samples.map((item) => ({ ...reset, ...item }));
  return {
    ...create("Mountain escape", 3),
    library: samples,
    faces: [
      sampleFace([photos[0], 6]),
      sampleFace(...photos.map((photo): [TileCrop, number] => [photo, 1])),
      sampleFace([photos[2], 3], [photos[1], 2], [photos[4], 1]),
      sampleFace([photos[3], 2], [photos[5], 2], [photos[0], 2]),
    ],
  };
}
export async function decode<T extends PhotoRef>(data: T, file?: Blob) {
  // Materialize device File handles into owned in-memory Blob bytes immediately
  // so Android content:// permissions cannot expire before the IDB commit.
  const owned =
    file && typeof File !== "undefined" && file instanceof File
      ? new Blob([await file.arrayBuffer()], { type: file.type })
      : file;
  const local = owned || (data.id && (await photo(data.id)));
  if (data.id && !local) throw new Error("Missing photo: " + data.name);
  const img = new Image();
  img.src = local ? URL.createObjectURL(local) : import.meta.env.BASE_URL + data.name;
  try {
    await img.decode();
  } finally {
    if (local) URL.revokeObjectURL(img.src);
  }
  if (owned) {
    if (!data.id) throw Error("Imported photos need an ID");
    const thumb =
      (await runtime.runPromise(Effect.flatMap(MediaService, (media) => media.resize(owned)))) ??
      (await drawThumbnailBlob(img, owned.type).catch(() => null)) ??
      owned;
    stagePhoto(data.id, owned, thumb);
  }
  return { ...data, img };
}

export async function initial() {
  stagedByProjectHash.clear();
  stagedKeyById.clear();
  const raw = await loadWorkspace();
  return raw.map((stored) => ({
    id: stored.id,
    name: stored.name,
    n: stored.n,
    library: stored.library,
    stored,
  }));
}

export function snapshotOf(project: WorkspaceProject): StoredProject {
  if ("stored" in project) return project.stored;
  const { id, name, n, index, format, diameter, printStyle, library, faces } = project;
  return {
    schemaVersion,
    id,
    name,
    n,
    index,
    format,
    diameter,
    printStyle,
    library: library.map(referenceOf),
    faces: faces.map(serializeFace),
  };
}

export function save(project: WorkspaceProject, signal?: AbortSignal) {
  return saveNow(snapshotOf(project), signal);
}

export function autosave(project: WorkspaceProject) {
  scheduleSave(snapshotOf(project));
}

// A single project can use the same photo across many groups.
export async function restoreFaces(
  faces: Face<SavedTile>[],
  onError: (tile: TileCrop) => void,
): Promise<Face[]> {
  const images = new Map<string, HTMLImageElement | null>();
  const local: [string, TileCrop][] = [];
  const staticTasks = [];
  for (const face of faces) {
    for (const tile of face.tiles) {
      if (tile.empty) continue;
      const key = tile.id ?? tile.name;
      if (images.has(key)) continue;
      images.set(key, null);
      if (tile.id) {
        local.push([key, tile]);
      } else {
        staticTasks.push(
          decode(tile)
            .then(({ img }) => images.set(key, img))
            .catch(() => onError(tile)),
        );
      }
    }
  }
  // Batch IDB reads into one transaction and bound concurrent full-res decodes
  // so multi-photo projects do not exceed Chromium's image decode cache budget.
  if (local.length) {
    let blobs = new Map<string, Blob>();
    try {
      blobs = await readPhotosBatch(local.map(([id]) => id));
    } catch {
      for (const [, tile] of local) onError(tile);
      local.length = 0;
    }
    async function restorePhoto([key, tile]: [string, TileCrop]) {
      const blob = blobs.get(key);
      if (!blob) {
        onError(tile);
        return;
      }
      const img = new Image();
      const url = URL.createObjectURL(blob);
      try {
        // Wait for the original to load without pinning every decoded bitmap.
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = reject;
          img.src = url;
        });
        images.set(key, img);
      } catch {
        onError(tile);
      } finally {
        img.onload = img.onerror = null;
        URL.revokeObjectURL(url);
      }
    }
    await runtime.runPromise(
      Effect.flatMap(MediaService, (media) =>
        Effect.forEach(
          local,
          (entry) => media.foreground(Effect.promise(() => restorePhoto(entry))),
          { concurrency: 3, discard: true },
        ),
      ),
    );
  }
  await Promise.all(staticTasks);
  return faces.map((face) => ({
    ...face,
    tiles: six(
      face.tiles.map((tile): Tile => {
        if (tile.empty) return tile;
        const img = images.get(tile.id ?? tile.name);
        // A transient read failure must not overwrite the saved crop on autosave.
        return img ? { ...tile, img } : { empty: true, unavailable: tile };
      }),
    ),
  }));
}

export const imageFiles = (files: ArrayLike<File> | null) =>
  Array.from(files ?? []).filter(isSupportedImage);
export const photoKey = (item: PhotoRef) => item.id ?? item.name;
export function projectPhotos(project: Project): (PhotoRef | Photo)[] {
  const placed = project.faces.flatMap((f) => f.tiles).filter((t) => !t.empty);
  return [...new Map([...project.library, ...placed].map((t) => [photoKey(t), t])).values()];
}
export function clearPhotos(faces: Face[], keys: ReadonlySet<string>): Face[] {
  return faces.map((face) => ({
    ...face,
    tiles: six(
      face.tiles.map((t): Tile => {
        const ref = t.empty ? t.unavailable : t;
        return ref && keys.has(photoKey(ref)) ? { empty: true } : t;
      }),
    ),
  }));
}

export { checksum, imageHash } from "./media.ts";

export function matchesHash(item: PhotoRef, hash: string | undefined) {
  return !!hash && (item.hash === hash || (item.id !== undefined && item.sourceHash === hash));
}

// The hash identifies stored file content; sourceHash preserves the original
// digest when HEIC/HEIF photos are converted to portable JPEG/PNG on import.
// IDs are private storage keys owned by
// one project, so deleting a duplicate cannot remove another project's file.
export function importPhoto(
  library: PhotoRef[] | (() => PhotoRef[]),
  name: string,
  file: Blob,
  projectId: string,
  signal?: AbortSignal,
) {
  // Another drop can commit while this one is reading or converting its file.
  const currentLibrary = () => (typeof library === "function" ? library() : library);
  const acquire = Effect.gen(function* () {
    const importer = yield* ImageImporter;
    const { sourceHash, prepare } = yield* importer.capture(file);
    const existingMatch = sourceHash
      ? currentLibrary().find(
          (item) => matchesHash(item, sourceHash) && !(item.id && isStaged(item.id)),
        )
      : undefined;
    if (existingMatch) {
      const existing = yield* Effect.tryPromise(() => decode({ ...reset, ...existingMatch })).pipe(
        Effect.orElseSucceed(() => null),
      );
      if (existing) return { photo: existing, created: false, repaired: false, claimed: false };
      if (!existingMatch.id) return yield* Effect.fail(new Error("Sample unavailable"));
    }
    const { blob, hash } = yield* prepare;
    // Once staging starts the producer must finish even if this caller leaves.
    // The scope owns one lease until the caller accepts the prepared photo.
    return yield* Effect.acquireUseRelease(
      Effect.tryPromise(() =>
        stageImport(currentLibrary(), name, projectId, blob, hash, sourceHash, existingMatch),
      ),
      (result) => {
        if (signal?.aborted) return Effect.interrupt;
        if (!result.repaired) return Effect.succeed(result);
        // Only the first accepted repair transfers its lease to the library.
        // Concurrent importers still own their leases until they settle.
        if (result.claimed) adoptImports([result.photo]);
        return Effect.succeed({ ...result, claimed: false });
      },
      (result, exit) =>
        Exit.isFailure(exit) && result.claimed
          ? Effect.promise(() => discardImports([result.photo]))
          : Effect.void,
    );
  });
  return runtime.runPromise(
    Effect.flatMap(MediaService, (media) => media.foreground(acquire)),
    { signal },
  );
}

async function stageImport(
  library: PhotoRef[],
  name: string,
  projectId: string,
  blob: Blob,
  hash: string,
  sourceHash?: string,
  existingMatch?: PhotoRef,
) {
  const projectHashKey = `${projectId}:${hash}`;
  const running = inFlightImports.get(projectHashKey);
  if (running) {
    const first = await running;
    const entry = pruneStagedIndex(projectHashKey);
    if (entry) entry.claims++;
    return {
      photo: { ...reset, ...referenceOf(first.photo), img: first.photo.img },
      created: false,
      repaired: first.repaired,
      claimed: !!entry,
    };
  }
  const existing = pruneStagedIndex(projectHashKey);
  if (existing) {
    existing.claims++;
    try {
      const decoded = await decode({ ...reset, ...existing.ref });
      return {
        photo: decoded,
        created: false,
        repaired: existing.repaired,
        claimed: true,
      };
    } catch (error) {
      await discardImports([existing.ref]).catch(() => {});
      throw error;
    }
  }

  const run = async () => {
    const match = existingMatch ?? library.find((item) => matchesHash(item, hash));
    if (match && match !== existingMatch) {
      const existing = await decode({ ...reset, ...match }).catch(() => null);
      if (existing) return { photo: existing, created: false, repaired: false, claimed: false };
      if (!match.id) throw Error("Sample unavailable");
    }
    // Persist the exact bytes hashed above. A device File can change on disk.
    const item: PhotoRef = match
      ? {
          name: match.name,
          id: match.id!,
          hash,
          ...(sourceHash
            ? { sourceHash }
            : match.id !== undefined && match.sourceHash
              ? { sourceHash: match.sourceHash }
              : {}),
        }
      : { id: crypto.randomUUID(), name, hash, ...(sourceHash ? { sourceHash } : {}) };
    const image = await decode({ ...reset, ...item }, blob);
    const claimed = !!item.id;
    if (claimed && item.id) {
      stagedByProjectHash.set(projectHashKey, {
        ref: referenceOf(item),
        claims: 1,
        repaired: !!match,
        libraryOwned: false,
      });
      stagedKeyById.set(item.id, projectHashKey);
    }
    return { photo: image, created: !match, repaired: !!match, claimed };
  };

  const promise = run();
  inFlightImports.set(projectHashKey, promise);
  try {
    return await promise;
  } finally {
    if (inFlightImports.get(projectHashKey) === promise) inFlightImports.delete(projectHashKey);
  }
}

async function storedHash(id: string) {
  try {
    const blob = await photo(id);
    return blob && (await imageHash(blob));
  } catch {
    return undefined;
  }
}

export function missingKeys(project: Project) {
  return new Set(
    project.faces.flatMap((f) =>
      f.tiles.flatMap((t) => (t.unavailable ? [photoKey(t.unavailable)] : [])),
    ),
  );
}
export type RepairedPhoto = { img: HTMLImageElement; hash?: string; sourceHash?: string };
export function recoverLibrary(library: PhotoRef[], repairs: Map<string, RepairedPhoto>) {
  if (!library.some((item) => repairs.has(photoKey(item)))) return library;
  return library.map((item) => {
    const repair = repairs.get(photoKey(item));
    if (!repair || item.id === undefined) return item;
    return {
      ...item,
      ...(repair.hash ? { hash: repair.hash } : {}),
      ...(repair.sourceHash ? { sourceHash: repair.sourceHash } : {}),
    };
  });
}
export function recoverFaces(faces: Face[], repairs: Map<string, RepairedPhoto>) {
  return faces.map((face) => {
    const touches = face.tiles.some((t) =>
      t.empty
        ? !!(t.unavailable && repairs.has(photoKey(t.unavailable)))
        : repairs.has(photoKey(t)),
    );
    if (!touches) return face;
    return {
      ...face,
      tiles: six(
        face.tiles.map((t): Tile => {
          if (t.empty) {
            if (!t.unavailable) return t;
            const repair = repairs.get(photoKey(t.unavailable));
            if (!repair) return t;
            return {
              ...t.unavailable,
              ...(repair.hash ? { hash: repair.hash } : {}),
              ...(t.unavailable.id !== undefined && repair.sourceHash
                ? { sourceHash: repair.sourceHash }
                : {}),
              img: repair.img,
            };
          }
          const repair = repairs.get(photoKey(t));
          if (!repair) return t;
          return {
            ...t,
            ...(repair.hash ? { hash: repair.hash } : {}),
            ...(t.id !== undefined && repair.sourceHash ? { sourceHash: repair.sourceHash } : {}),
            img: repair.img,
          };
        }),
      ),
    };
  });
}

export async function restoreProject(
  project: SavedProject,
  onError: (tile: TileCrop) => void,
): Promise<Project> {
  const library: PhotoRef[] = [];
  const unique = new Map<string, PhotoRef>();
  const refs = new Map<string, PhotoRef>();
  for (const entry of [
    ...project.library,
    ...project.faces.flatMap((f) => f.tiles).filter((t) => !t.empty),
  ]) {
    if (refs.has(photoKey(entry))) continue;
    const ref = referenceOf(entry);
    if (ref.id && !ref.hash) {
      ref.hash = await storedHash(ref.id);
    }
    if (ref.hash) {
      const match = unique.get(ref.hash);
      // A cached digest can outlive the IndexedDB original. Never retire
      // another copy in favour of a missing or unreadable file.
      if (!match) unique.set(ref.hash, ref);
      else if (match.id) {
        const digest = await storedHash(match.id);
        if (digest !== ref.hash) {
          if (!ref.id || (await storedHash(ref.id)) === ref.hash) unique.set(ref.hash, ref);
          else unique.delete(ref.hash);
        }
      }
    }
    refs.set(photoKey(entry), ref);
  }
  for (const [key, ref] of refs) {
    const canonical = ref.hash && unique.get(ref.hash);
    if (!canonical || canonical === ref) library.push(ref);
    else refs.set(key, canonical);
  }
  const normalized = project.faces.map((face) => ({
    ...face,
    tiles: six(
      face.tiles.map((t): SavedTile => {
        if (t.empty) return t;
        const { name, id, hash, ...crop } = t;
        return { ...crop, ...refs.get(photoKey(t))! };
      }),
    ),
  }));
  const { loading, ...fields } = project;
  return { ...fields, library, faces: await restoreFaces(normalized, onError) };
}
