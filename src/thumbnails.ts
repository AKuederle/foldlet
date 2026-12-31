import type { Listed } from "./sources.ts";
export type PreviewRef = { file: File; id?: never } | { id: string; file?: never };
import { QueryClient, queryOptions } from "@tanstack/react-query";
import { drawThumbnailBlob, onDiscard, photo, thumbnail } from "./projects.ts";
import * as Effect from "effect/Effect";
import { MediaService, ImageImporter, THUMB_MAX_SIDE } from "./media.ts";
import { runtime } from "./runtime.ts";

const createThumbnail = (blob: Blob) =>
  Effect.gen(function* () {
    const media = yield* MediaService;
    const importer = yield* ImageImporter;
    const normalized = yield* importer.normalize(blob, THUMB_MAX_SIDE);
    if (normalized !== blob) return normalized;
    return (
      (yield* media.resize(blob)) ??
      (yield* Effect.uninterruptible(Effect.tryPromise(() => fallbackThumbnail(blob))))
    );
  });

async function fallbackThumbnail(blob: Blob) {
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
      const blob = await runtime.runPromise(
        Effect.flatMap(MediaService, (media) =>
          media.foreground(
            Effect.gen(function* () {
              if (!full && !file) {
                const cached = yield* Effect.tryPromise(() => thumbnail(id));
                if (cached) return cached;
              }
              const original = file ?? (yield* Effect.tryPromise(() => photo(id!)));
              if (!original) return yield* Effect.fail(new Error("Missing photo"));
              if (!full) return yield* createThumbnail(original);
              return file ? yield* (yield* ImageImporter).normalize(original) : original;
            }),
          ),
        ),
        { signal },
      );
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
    queryFn: async () => {
      const blob = await runtime.runPromise(
        Effect.flatMap(MediaService, (media) => media.prefetch(createThumbnail(item.file))),
        { signal },
      );
      signal.throwIfAborted();
      if (!blob.type.startsWith("image/")) throw Error("No preview");
      return URL.createObjectURL(blob);
    },
  });
}
