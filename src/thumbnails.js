import { QueryClient, queryOptions } from "@tanstack/react-query";
import { drawThumbnailBlob, onDiscard, photo, thumbnail } from "./projects.js";

const MAX_DECODE_CONCURRENCY = 4;

let activeDecodes = 0;
const decodeQueue = [];

function withDecodeSlot(task) {
  return new Promise((resolve, reject) => {
    const run = () => {
      activeDecodes++;
      Promise.resolve()
        .then(task)
        .then(resolve, reject)
        .finally(() => {
          activeDecodes--;
          const next = decodeQueue.shift();
          if (next) next();
        });
    };
    if (activeDecodes < MAX_DECODE_CONCURRENCY) run();
    else decodeQueue.push(run);
  });
}

async function createThumbnailFromBlob(blob) {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      try {
        return (await drawThumbnailBlob(bitmap, blob.type)) ?? blob;
      } finally {
        bitmap.close();
      }
    } catch {
      // Fall back to HTMLImageElement for formats unsupported by createImageBitmap.
    }
  }
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
    return (await drawThumbnailBlob(img, blob.type)) ?? blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// File metadata isn't unique. Keep keys serializable without retaining closed folders.
const fileIds = new WeakMap();
export function previewId({ file, id }) {
  if (!file) return id;
  if (!fileIds.has(file)) fileIds.set(file, crypto.randomUUID());
  return fileIds.get(file);
}

export const photoQueries = new QueryClient();
photoQueries.getQueryCache().subscribe(({ type, query }) => {
  if (type === "removed" && query.queryKey[0] === "photo" && query.state.data)
    URL.revokeObjectURL(query.state.data);
});

export function previewOptions({ file, id }, full = false) {
  return queryOptions({
    queryKey: ["photo", previewId({ file, id }), full ? "original" : "thumbnail"],
    networkMode: "always",
    staleTime: "static",
    gcTime: full ? 15_000 : 120_000,
    retry: false,
    async queryFn({ signal }) {
      let blob = !full && !file && (await thumbnail(id));
      if (!blob) {
        const original = file ?? (await photo(id));
        if (!original) throw new Error("Missing photo");
        blob = full
          ? original
          : await withDecodeSlot(() => {
              signal.throwIfAborted();
              return createThumbnailFromBlob(original);
            });
      }
      signal.throwIfAborted();
      const url = URL.createObjectURL(blob);
      if (full) {
        try {
          const image = new Image();
          image.src = url;
          await image.decode();
          signal.throwIfAborted();
        } catch (error) {
          URL.revokeObjectURL(url);
          throw error;
        }
      }
      return url;
    },
  });
}

export function evictFiles(files) {
  const ids = new Set(Array.from(files, (file) => fileIds.get(file)).filter(Boolean));
  if (ids.size)
    photoQueries.removeQueries({
      queryKey: ["photo"],
      predicate: (query) => ids.has(query.queryKey[1]),
    });
}

onDiscard((id) => photoQueries.removeQueries({ queryKey: ["photo", id] }));
