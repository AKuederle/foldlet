const db = new Promise((resolve, reject) => {
  const req = indexedDB.open("foldlet", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("photos");
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});
async function photo(id, file) {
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
export function create(name) {
  return {
    name,
    id: crypto.randomUUID(),
    n: 3,
    index: 0,
    format: 0,
    faces: ["Dolomites", "Desert", "Coast", "Alpine", "Forest", "Peak"].map((n) => ({
      ...reset,
      name: n + ".jpg",
    })),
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
