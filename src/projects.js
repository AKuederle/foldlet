const db = new Promise((resolve, reject) => {
  const req = indexedDB.open("foldlet", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("photos");
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
export async function photo(id, file) {
  const store = (await db)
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
export function create(name) {
  return {
    name,
    id: crypto.randomUUID(),
    n: 3,
    index: 0,
    format: 2,
    faces: samples.map((t) => ({ ...reset, ...t })),
  };
}
export async function decode(data, file) {
  const local = file || (data.id && (await photo(data.id)));
  const img = new Image();
  img.src = local ? URL.createObjectURL(local) : import.meta.env.BASE_URL + data.name;
  try {
    await img.decode();
  } finally {
    if (local) URL.revokeObjectURL(img.src);
  }
  if (file) await photo(data.id, file);
  return { ...data, img };
}
export const initial = () =>
  JSON.parse(localStorage.getItem("foldlet.projects") || "null") || [create("My flexagon")];
export const save = (projects) =>
  localStorage.setItem(
    "foldlet.projects",
    JSON.stringify(projects, (k, v) => (k === "img" ? undefined : v)),
  );

// A photo can appear in both layouts and multiple triangles. Decode it once.
export async function restoreFaces(faces, onError) {
  const images = new Map();
  async function restore(data) {
    const key = data.id || data.name;
    if (!images.has(key))
      images.set(
        key,
        decode(data)
          .then((r) => r.img)
          .catch(async () => {
            onError(data.name);
            return (await decode(create("").faces[0])).img;
          }),
      );
    return { ...data, img: await images.get(key) };
  }
  return Promise.all(
    faces.map(async (face) => ({
      ...(await restore(face)),
      tiles: face.tiles && (await Promise.all(face.tiles.map(restore))),
    })),
  );
}
