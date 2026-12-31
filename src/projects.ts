import {
  six,
  workspaceSchema,
  storedProject,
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
import { defaultDiameter, defaultFormat, formats } from "./print.ts";
import { createAtom } from "@tanstack/react-store";
import { serializeFace } from "./placements.ts";
import { blankFace, sampleFace } from "./triangles.ts";
import { convertIfHeic, isHeicBytes, isSupportedImage } from "./heic.ts";

const projectKey = "fotoflex.workspace";
export const THUMB_MAX_SIDE = 320;
export const blockedMessage =
  "Close other fotoflex tabs on this device to finish opening your photos. This tab will continue automatically.";
export const storageBlocked = createAtom(false);
let db: Promise<IDBDatabase> | undefined;
const pendingPhotos = new Map<string, Blob>();
const pendingThumbnails = new Map<string, Blob>();
const discardListeners = new Set<(id: string) => void>();

export function onDiscard(listener: (id: string) => void) {
  discardListeners.add(listener);
  return () => discardListeners.delete(listener);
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

async function database() {
  db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("fotoflex", 2);
    req.onblocked = () => storageBlocked.set(true);
    req.onupgradeneeded = () => {
      const result = req.result;
      if (!result.objectStoreNames.contains("photos")) result.createObjectStore("photos");
      if (!result.objectStoreNames.contains("thumbnails")) result.createObjectStore("thumbnails");
    };
    req.onsuccess = () => {
      storageBlocked.set(false);
      const connection = req.result;
      connection.onversionchange = () => {
        connection.close();
        db = undefined;
      };
      resolve(connection);
    };
    req.onerror = () => {
      storageBlocked.set(false);
      reject(req.error);
    };
  });
  return db;
}

export async function discardImports(images: PhotoRef[]) {
  const ids = images.map((image) => image?.id).filter((id) => id !== undefined);
  for (const id of ids) {
    pendingPhotos.delete(id);
    pendingThumbnails.delete(id);
    for (const listener of discardListeners) listener(id);
  }
  if (!ids.length) return;
  const transaction = (await database()).transaction(["photos", "thumbnails"], "readwrite");
  const photos = transaction.objectStore("photos");
  const thumbnails = transaction.objectStore("thumbnails");
  for (const id of ids) {
    photos.delete(id);
    thumbnails.delete(id);
  }
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

async function readBlob(storeName: "photos" | "thumbnails", id: string): Promise<Blob | undefined> {
  const store = (await database()).transaction(storeName).objectStore(storeName);
  return new Promise((resolve, reject) => {
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : undefined);
    req.onerror = () => reject(req.error);
  });
}

export async function photo(id: string) {
  return pendingPhotos.get(id) ?? readBlob("photos", id);
}

export async function thumbnail(id: string) {
  return pendingThumbnails.get(id) ?? readBlob("thumbnails", id);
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
  const local = file || (data.id && (await photo(data.id)));
  if (data.id && !local) throw new Error("Missing photo: " + data.name);
  const img = new Image();
  img.src = local ? URL.createObjectURL(local) : import.meta.env.BASE_URL + data.name;
  try {
    await img.decode();
  } finally {
    if (local) URL.revokeObjectURL(img.src);
  }
  if (file) {
    if (!data.id) throw Error("Imported photos need an ID");
    pendingPhotos.set(data.id, file);
    const thumb = (await drawThumbnailBlob(img, file.type).catch(() => null)) ?? file;
    pendingThumbnails.set(data.id, thumb);
  }
  return { ...data, img };
}
// Never write an older snapshot over
// edits another tab has saved since this one read the workspace.
export class WorkspaceConflict extends Error {}
let snapshot: string | null;
// Delete redundant blobs only after the remapped document is durable.
const redundant = new Map<string, PhotoRef>();
export function initial() {
  snapshot = localStorage.getItem(projectKey);
  const raw = JSON.parse(snapshot ?? "[]");
  if (Array.isArray(raw) && raw.some((p) => p?.schemaVersion > schemaVersion))
    throw Error(
      "This workspace needs a newer version of fotoflex. Your projects have not been changed.",
    );
  const projects = workspaceSchema.parse(raw);
  if (projects.some((p) => p.format >= formats.length)) throw Error("Invalid print format");
  return projects.map(({ id, name, n, library }, i) => ({
    id,
    name,
    n,
    library,
    stored: raw[i] as StoredProject,
  }));
}
// A second tab compares snapshots byte-for-byte. Emit fields in the same order
// whether a project came from storage, an archive or an in-memory edit.

export { referenceOf };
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
export async function save(projects: WorkspaceProject[], signal?: AbortSignal) {
  const snapshots = projects.map(snapshotOf);
  // A conversion must be readable before it replaces any existing data.
  if (snapshots[0]) storedProject.parse(snapshots[0]);
  const next = JSON.stringify(snapshots);
  return navigator.locks.request(projectKey, async () => {
    signal?.throwIfAborted();
    const current = localStorage.getItem(projectKey);
    if (current !== snapshot && current !== next) throw new WorkspaceConflict();
    // Only persist files referenced by a save that owns the workspace lock.
    // Failed or conflicting imports stay in this tab until retry or reload.
    const imports = [...pendingPhotos].filter(([id]) => next.includes(id));
    try {
      if (imports.length) {
        const tx = (await database()).transaction(["photos", "thumbnails"], "readwrite");
        const photoStore = tx.objectStore("photos");
        const thumbStore = tx.objectStore("thumbnails");
        for (const [id, file] of imports) {
          photoStore.put(file, id);
          const thumb = pendingThumbnails.get(id);
          if (thumb) thumbStore.put(thumb, id);
        }
        await new Promise<void>((resolve, reject) => {
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
        });
      }
      signal?.throwIfAborted();
      if (current !== next) localStorage.setItem(projectKey, next);
    } catch (error) {
      if (imports.length) {
        const tx = (await database()).transaction(["photos", "thumbnails"], "readwrite");
        for (const [id] of imports) {
          tx.objectStore("photos").delete(id);
          tx.objectStore("thumbnails").delete(id);
        }
      }
      throw error;
    }
    snapshot = next;
    const unused = [...redundant.values()].filter((item) => !next.includes(item.id!));
    if (unused.length) {
      await discardImports(unused).then(
        () => {
          for (const item of unused) redundant.delete(item.id!);
        },
        () => {},
      );
    }
    for (const [id] of imports) {
      pendingPhotos.delete(id);
      pendingThumbnails.delete(id);
    }
  });
}

async function photosBatch(ids: string[]): Promise<Map<string, Blob>> {
  const result = new Map<string, Blob>();
  const missing: string[] = [];
  for (const id of ids) {
    const blob = pendingPhotos.get(id);
    if (blob) result.set(id, blob);
    else missing.push(id);
  }
  if (!missing.length) return result;
  const store = (await database()).transaction("photos", "readonly").objectStore("photos");
  return new Promise((resolve, reject) => {
    for (const id of missing) {
      const req = store.get(id);
      // One unreadable photo should not abort the other reads in this batch.
      req.onerror = (event) => event.preventDefault();
      req.onsuccess = () => {
        if (req.result instanceof Blob) result.set(id, req.result);
      };
    }
    store.transaction.oncomplete = () => resolve(result);
    store.transaction.onabort = () => reject(store.transaction.error);
  });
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
      blobs = await photosBatch(local.map(([id]) => id));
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
    for (let i = 0; i < local.length; i += 3) {
      await Promise.all(local.slice(i, i + 3).map(restorePhoto));
    }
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

export async function checksum(bytes: Uint8Array<ArrayBuffer>) {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function imageHash(blob: Blob) {
  return checksum(new Uint8Array(await blob.arrayBuffer()));
}

export function matchesHash(item: PhotoRef, hash: string | undefined) {
  return !!hash && (item.hash === hash || (item.id !== undefined && item.sourceHash === hash));
}

// The hash identifies stored file content; sourceHash preserves the original
// digest when HEIC/HEIF photos are converted to portable JPEG/PNG on import.
export async function importPhoto(library: PhotoRef[], name: string, file: Blob) {
  const rawBytes = new Uint8Array(await file.arrayBuffer());
  const rawHash = await checksum(rawBytes);
  const existingMatch = library.find((item) => matchesHash(item, rawHash));
  if (existingMatch) {
    const existing = await decode({ ...reset, ...existingMatch }).catch(() => null);
    if (existing) return { photo: existing, created: false, repaired: false };
    if (!existingMatch.id) throw Error("Sample unavailable");
  }
  const heic = isHeicBytes(rawBytes);
  const normalized = heic ? await convertIfHeic(new Blob([rawBytes], { type: file.type })) : null;
  const bytes = normalized ? new Uint8Array(await normalized.arrayBuffer()) : rawBytes;
  const hash = normalized ? await checksum(bytes) : rawHash;
  const sourceHash = normalized ? rawHash : undefined;
  const type = normalized ? normalized.type : file.type;
  const match =
    existingMatch ??
    library.find((item) => matchesHash(item, hash) || matchesHash(item, rawHash));
  if (match && match !== existingMatch) {
    const existing = await decode({ ...reset, ...match }).catch(() => null);
    if (existing) return { photo: existing, created: false, repaired: false };
    if (!match.id) throw Error("Sample unavailable");
  }
  // Persist the exact bytes hashed above. A device File can change on disk.
  const item: PhotoRef = match
    ? {
        name: match.name,
        id: match.id!,
        hash,
        ...(sourceHash ? { sourceHash } : match.id !== undefined && match.sourceHash ? { sourceHash: match.sourceHash } : {}),
      }
    : { id: crypto.randomUUID(), name, hash, ...(sourceHash ? { sourceHash } : {}) };
  const image = await decode({ ...reset, ...item }, new Blob([bytes], { type }));
  return { photo: image, created: !match, repaired: !!match };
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
      t.empty ? !!(t.unavailable && repairs.has(photoKey(t.unavailable))) : repairs.has(photoKey(t)),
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
    else {
      refs.set(key, canonical);
      if (ref.id) redundant.set(ref.id, ref);
    }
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
