import type { Listed } from "./sources.ts";
export type PreviewRef = { file: File; id?: never } | { id: string; file?: never };
import { QueryClient, queryOptions } from "@tanstack/react-query";
import { drawThumbnailBlob, onDiscard, photo, THUMB_MAX_SIDE, thumbnail } from "./projects.ts";
import { convertIfHeic, isHeicBlob } from "./heic.ts";

function queue(limit: number) {
  let activeDecodes = 0;
  const decodeQueue: (() => void)[] = [];

  return function runTask<T>(task: () => Promise<T>): Promise<T> {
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
      if (activeDecodes < limit) run();
      else decodeQueue.push(run);
    });
  };
}
const withDecodeSlot = queue(4);
const withCloudSlot = queue(4);

async function createThumbnailFromBlob(blob: Blob) {
  if (await isHeicBlob(blob)) return convertIfHeic(blob, { maxSide: THUMB_MAX_SIDE });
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
  if (type === "removed" && typeof query.state.data === "string")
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
          ? file
            ? await convertIfHeic(original)
            : original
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

// Keep preloads alive across picker unmounts. The folder owns cancellation
// and removes its queries on disconnect.
export function folderPreviewOptions(item: Listed) {
  const { signal } = item.source;
  return queryOptions({
    queryKey: ["folder", item.source.id, item.key, "thumbnail"],
    networkMode: "always",
    retry: false,
    retryOnMount: false,
    staleTime: Infinity,
    gcTime: Infinity,
    queryFn: () =>
      ("file" in item ? withDecodeSlot : withCloudSlot)(async () => {
        signal.throwIfAborted();
        const blob =
          "file" in item ? await createThumbnailFromBlob(item.file) : await item.thumbnail(signal);
        signal.throwIfAborted();
        if (!blob.type.startsWith("image/")) throw Error("No preview");
        return URL.createObjectURL(blob);
      }),
  });
}
