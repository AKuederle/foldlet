import { createAtom } from "@tanstack/react-store";
import { blankFace, sampleFace } from "./triangles.js";

const projectKey = "fotoflex.workspace";
export const THUMB_MAX_SIDE = 320;
export const storageBlocked = createAtom(false);
let db;
const pendingPhotos = new Map();
const pendingThumbnails = new Map();
const discardListeners = new Set();

export function onDiscard(listener) {
  discardListeners.add(listener);
  return () => discardListeners.delete(listener);
}

export function drawThumbnailBlob(source, mimeType) {
  const width = source.naturalWidth ?? source.width;
  const height = source.naturalHeight ?? source.height;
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

export async function discardImports(images) {
  const ids = images.map((image) => image?.id).filter(Boolean);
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
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
}

async function readBlob(storeName, id) {
  const store = (await database()).transaction(storeName).objectStore(storeName);
  return new Promise((resolve, reject) => {
    const req = store.get(id);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function photo(id) {
  return pendingPhotos.get(id) ?? readBlob("photos", id);
}

export async function thumbnail(id) {
  return pendingThumbnails.get(id) ?? readBlob("thumbnails", id);
}

export const reset = { zoom: 100, x: 0, y: 0, r: 0, flip: 1 };
export const samples = ["Dolomites", "Desert", "Coast", "Alpine", "Forest", "Peak"].map((n) => ({
  name: n + ".jpg",
}));
export function create(name, n) {
  return {
    name,
    id: crypto.randomUUID(),
    n,
    index: 0,
    format: 2,
    diameter: null,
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
      sampleFace(...photos.map((photo) => [photo, 1])),
      sampleFace([photos[2], 3], [photos[1], 2], [photos[4], 1]),
      sampleFace([photos[3], 2], [photos[5], 2], [photos[0], 2]),
    ],
  };
}
export async function decode(data, file) {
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
    pendingPhotos.set(data.id, file);
    const thumb = (await drawThumbnailBlob(img, file.type).catch(() => null)) ?? file;
    pendingThumbnails.set(data.id, thumb);
  }
  return { ...data, img };
}
// A hash link may open a second tab. Never write an older snapshot over
// edits another tab has saved since this one read the workspace.
export class WorkspaceConflict extends Error {}
let snapshot;
export function initial() {
  snapshot = localStorage.getItem(projectKey);
  return JSON.parse(snapshot ?? "[]");
}
export function save(projects, signal) {
  const next = JSON.stringify(projects, (k, v) =>
    k === "img" ? undefined : (v?.unavailable ?? v),
  );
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
        await new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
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
    for (const [id] of imports) {
      pendingPhotos.delete(id);
      pendingThumbnails.delete(id);
    }
  });
}

async function photosBatch(ids) {
  const result = new Map();
  const missing = [];
  for (const id of ids) {
    if (pendingPhotos.has(id)) result.set(id, pendingPhotos.get(id));
    else missing.push(id);
  }
  if (!missing.length) return result;
  const store = (await database()).transaction("photos", "readonly").objectStore("photos");
  return new Promise((resolve, reject) => {
    for (const id of missing) {
      const req = store.get(id);
      // One unreadable photo should not abort the other reads in this batch.
      req.onerror = (event) => event.preventDefault();
      req.onsuccess = () => result.set(id, req.result);
    }
    store.transaction.oncomplete = () => resolve(result);
    store.transaction.onabort = () => reject(store.transaction.error);
  });
}

// A single project can use the same photo across many groups.
export async function restoreFaces(faces, onError) {
  const images = new Map();
  const local = [];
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
    let blobs = new Map();
    try {
      blobs = await photosBatch(local.map(([id]) => id));
    } catch {
      for (const [, tile] of local) onError(tile);
      local.length = 0;
    }
    async function restorePhoto([key, tile]) {
      const blob = blobs.get(key);
      if (!blob) {
        onError(tile);
        return;
      }
      const img = new Image();
      const url = URL.createObjectURL(blob);
      try {
        // Wait for the original to load without pinning every decoded bitmap.
        await new Promise((resolve, reject) => {
          img.onload = resolve;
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
    tiles: face.tiles.map((tile) => {
      if (tile.empty) return tile;
      const img = images.get(tile.id ?? tile.name);
      // A transient read failure must not overwrite the saved crop on autosave.
      return img ? { ...tile, img } : { empty: true, unavailable: tile };
    }),
  }));
}

export const imageFiles = (files) =>
  Array.from(files).filter((file) => file.type.startsWith("image/"));
export const photoKey = (item) => item.id ?? item.name;
export const usesPhoto = (tile, item) => photoKey(tile.unavailable ?? tile) === photoKey(item);
export function projectPhotos(project) {
  const placed = project.faces.flatMap((f) => f.tiles).filter((t) => !t.empty);
  return [...new Map([...project.library, ...placed].map((t) => [photoKey(t), t])).values()];
}
export function clearPhoto(faces, item) {
  return faces.map((face) => ({
    ...face,
    tiles: face.tiles.map((t) => (usesPhoto(t, item) ? { empty: true } : t)),
  }));
}
