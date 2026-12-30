import { blankFace, sampleFace } from "./triangles.js";

const projectKey = "fotoflex.workspace";
let db;
const pendingPhotos = new Map();
async function database() {
  db ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("fotoflex", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("photos");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return db;
}
export async function discardImports(images) {
  const transaction = (await database()).transaction("photos", "readwrite");
  const store = transaction.objectStore("photos");
  for (const image of images) {
    store.delete(image.id);
    pendingPhotos.delete(image.id);
  }
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error);
  });
}
export async function photo(id, file) {
  if (!file && pendingPhotos.has(id)) return pendingPhotos.get(id);
  const store = (await database())
    .transaction("photos", file ? "readwrite" : "readonly")
    .objectStore("photos");
  return new Promise((resolve, reject) => {
    const req = file ? store.put(file, id) : store.get(id);
    store.transaction.oncomplete = () => resolve(req.result);
    store.transaction.onabort = () => reject(store.transaction.error);
  });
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
export function save(projects) {
  const next = JSON.stringify(projects, (k, v) =>
    k === "img" ? undefined : (v?.unavailable ?? v),
  );
  return navigator.locks.request(projectKey, async () => {
    const current = localStorage.getItem(projectKey);
    if (current !== snapshot && current !== next) throw new WorkspaceConflict();
    // Only persist files referenced by a save that owns the workspace lock.
    // Failed or conflicting imports stay in this tab until retry or reload.
    const imports = [...pendingPhotos].filter(([id]) => next.includes(id));
    try {
      for (const [id, file] of imports) await photo(id, file);
      if (current !== next) localStorage.setItem(projectKey, next);
    } catch (error) {
      if (imports.length) {
        const tx = (await database()).transaction("photos", "readwrite");
        for (const [id] of imports) tx.objectStore("photos").delete(id);
      }
      throw error;
    }
    snapshot = next;
    for (const [id] of imports) pendingPhotos.delete(id);
  });
}

// A single project can use the same photo across many groups.
export async function restoreFaces(faces, onError) {
  const images = new Map();
  async function restore(tile) {
    if (tile.empty) return tile;
    const key = tile.id ?? tile.name;
    if (!images.has(key))
      images.set(
        key,
        decode(tile)
          .then(({ img }) => img)
          .catch(() => {
            onError(tile.name);
            return null;
          }),
      );
    const img = await images.get(key);
    // A transient read failure must not overwrite the saved crop on autosave.
    return img ? { ...tile, img } : { empty: true, unavailable: tile };
  }
  return Promise.all(
    faces.map(async (face) => ({
      ...face,
      tiles: await Promise.all(face.tiles.map(restore)),
    })),
  );
}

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
