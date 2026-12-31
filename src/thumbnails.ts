import type { Listed } from "./sources.ts";
export type PreviewRef = { file: File; id?: never } | { id: string; file?: never };
import { QueryClient, queryOptions } from "@tanstack/react-query";
import { drawThumbnailBlob, onDiscard, photo, thumbnail } from "./projects.ts";

const MAX_DECODE_CONCURRENCY = 4;

let activeDecodes = 0;
const decodeQueue: (() => void)[] = [];

function withDecodeSlot<T>(task: () => Promise<T>): Promise<T> {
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

async function createThumbnailFromBlob(blob: Blob) {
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
const fileIds = new WeakMap<File, string>();
export function previewId({ file, id }: PreviewRef) {
  if (!file) return id;
  if (!fileIds.has(file)) fileIds.set(file, crypto.randomUUID());
  return fileIds.get(file)!;
}

export const photoQueries = new QueryClient();
photoQueries.getQueryCache().subscribe(({ type, query }) => {
  if (type === "removed" && query.queryKey[0] === "photo" && typeof query.state.data === "string")
    URL.revokeObjectURL(query.state.data);
});

export function previewOptions(item: PreviewRef, full = false) {
  const { file, id } = item;
  return queryOptions({
    queryKey: ["photo", previewId(item), full ? "original" : "thumbnail"],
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

export function evictFiles(files: Iterable<File>) {
  const ids = new Set(Array.from(files, (file) => fileIds.get(file)).filter(Boolean));
  if (ids.size)
    photoQueries.removeQueries({
      queryKey: ["photo"],
      predicate: (query) => typeof query.queryKey[1] === "string" && ids.has(query.queryKey[1]),
    });
}

onDiscard((id) => photoQueries.removeQueries({ queryKey: ["photo", id] }));

export function cloudPreviewOptions(item: Extract<Listed, { download: unknown }>) {
  return queryOptions({
    queryKey: ["folder", item.source.id, item.key, "thumbnail"],
    retry: false,
    staleTime: Infinity,
    queryFn: ({ signal }) =>
      withDecodeSlot(async () => {
        signal.throwIfAborted();
        const blob = await item.thumbnail(signal);
        if (!blob.type.startsWith("image/")) throw Error("No preview");
        return blob;
      }),
  });
}
