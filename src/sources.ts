export type Directory = { key: string; name: string; handle?: FileSystemDirectoryHandle };
type PhotoEntry = {
  key: string;
  name: string;
  file: File;
  hash?: string;
  folder?: false;
  unreadable?: false;
};
type Entry =
  | (Directory & { folder: true; unreadable?: false })
  | { key: string; name: string; unreadable: true; folder?: false }
  | PhotoEntry;
export type Source = {
  id: string;
  label: string;
  root: Directory;
  refresh: "rescan" | "directory" | "files";
  signal: AbortSignal;
  disconnect: () => void;
  list: (directory: Directory, signal: AbortSignal) => Entry[] | Promise<Entry[]>;
};
// This association lives only as long as the folder connection. The project keeps
// just the local photo, never a file path.
export type Listed = PhotoEntry & { source: Source; label: string; savedId?: string };
export type PhotoFolder = Source & { photos: Listed[]; unreadable: boolean };
export type Connect = (source: PhotoFolder | null, previous?: PhotoFolder) => void;
import { imageHash, imageFiles } from "./projects.ts";
import * as Effect from "effect/Effect";
import { runtime } from "./runtime.ts";
import { isSupportedImage } from "./heic.ts";
import { photoQueries, folderPreviewOptions } from "./thumbnails.ts";

// Only opaque session IDs and relative entry keys belong in the query cache.
// Consumers pass just the resulting File to the project's local import path.
export function source(
  label: string,
  root: Directory,
  list: Source["list"],
  refresh: Source["refresh"] = "rescan",
): Source {
  const id = crypto.randomUUID();
  const controller = new AbortController();
  return {
    id,
    label,
    refresh,
    root,
    list,
    signal: controller.signal,
    disconnect() {
      controller.abort();
      photoQueries.removeQueries({ queryKey: ["folder", id] });
    },
  };
}

const limitError =
  "This folder contains more than 100 images, including subfolders. Move up to 100 images into a dedicated folder and connect that folder instead.";

export async function scanFolder(folder: Source, signal: AbortSignal): Promise<PhotoFolder> {
  const photos: Listed[] = [];
  const directories = new Map([[folder.root.key, { directory: folder.root, path: "" }]]);
  let unreadable = false;
  try {
    for (const { directory, path } of directories.values()) {
      signal.throwIfAborted();
      let entries;
      try {
        entries = await folder.list(directory, signal);
      } catch (error) {
        if (signal.aborted) throw error;
        if (directory === folder.root) {
          if (error instanceof DOMException && error.name === "NotAllowedError")
            throw Error("Folder access was denied. Reconnect the folder to grant access.", {
              cause: error,
            });
          throw error;
        }
        unreadable = true;
        continue;
      }
      signal.throwIfAborted();
      for (const item of entries) {
        if (item.folder)
          directories.set(item.key, { directory: item, path: path + item.name + "/" });
        else if (item.unreadable) unreadable = true;
        else {
          if (photos.length === 100) throw Error(limitError);
          photos.push({
            ...item,
            source: folder,
            label:
              folder.refresh !== "files" && item.file.webkitRelativePath
                ? item.file.webkitRelativePath.slice(folder.root.name.length + 1)
                : path + item.name,
          });
        }
      }
    }
    // Validate the whole tree first. The connection owns preview jobs, while
    // hashing is part of this scan and must finish before publishing the list.
    const counts = new Map<string, number>();
    for (const item of photos) counts.set(item.name, (counts.get(item.name) ?? 0) + 1);
    await runtime.runPromise(
      Effect.forEach(
        photos,
        (item) =>
          Effect.gen(function* () {
            if (counts.get(item.name) === 1) item.label = item.name;
            item.hash = yield* Effect.tryPromise(() => imageHash(item.file)).pipe(
              Effect.orElseSucceed(() => undefined),
            );
            if (!item.hash) unreadable = true;
            else void photoQueries.prefetchQuery(folderPreviewOptions(item));
          }),
        { concurrency: 2, discard: true },
      ),
      { signal },
    );
    signal.throwIfAborted();
    return { ...folder, photos: photos.filter((item) => item.hash), unreadable };
  } catch (error) {
    folder.disconnect();
    signal.throwIfAborted();
    throw error;
  }
}

export async function refreshFolder(
  folder: PhotoFolder,
  replacement?: Source,
  owner?: AbortSignal,
) {
  const { label, root, list, signal } = folder;
  const refreshed = await scanFolder(
    replacement ?? source(label, root, list),
    owner ? AbortSignal.any([signal, owner]) : signal,
  );
  if (refreshed.unreadable) {
    refreshed.disconnect();
    throw Error("Some files could not be read. The previous listing is still available.");
  }
  const old = new Map(folder.photos.map((item) => [item.key, item]));
  for (const item of refreshed.photos) {
    const previous = old.get(item.key);
    if (!previous || !sameEntry(previous, item)) continue;
    item.savedId = previous.savedId;
  }
  return refreshed;
}

export function nativeFolder(handle: FileSystemDirectoryHandle) {
  return source(
    "Device folder",
    { key: "", name: handle.name, handle },
    async ({ key, handle }, signal) => {
      if (!handle) throw Error("Missing directory handle");
      let count = 0;
      const children: Entry[] = [];
      for await (const entry of handle.values()) {
        signal.throwIfAborted();
        const { name } = entry;
        if (entry.kind === "directory")
          children.push({ key: key + name + "/", name, folder: true, handle: entry });
        else {
          const file = await entry.getFile().catch(() => null);
          signal.throwIfAborted();
          if (!file) {
            children.push({ key: key + name, name, unreadable: true });
            continue;
          }
          if (!isSupportedImage(file)) continue;
          children.push({ key: key + name, name, file });
          if (++count > 100) break;
        }
      }
      return children;
    },
  );
}

export function deviceFolder(selection: ArrayLike<File> | null, kind: "directory" | "files") {
  const files = imageFiles(selection);
  if (files.length > 100) throw Error(limitError);
  if (!files.length) throw Error("No supported images found. Try another selection.");
  if (kind === "files") {
    return source(
      "Device photos",
      { key: "", name: "Selected photos" },
      () => files.map((file, index) => ({ key: index + "/" + file.name, name: file.name, file })),
      "files",
    );
  }
  const root = { key: "", name: files[0].webkitRelativePath.split("/")[0] };
  return source(
    "Device folder",
    root,
    () => files.map((file) => ({ key: file.webkitRelativePath, name: file.name, file })),
    "directory",
  );
}

export function sameEntry(a: Listed, b: Listed) {
  return a.key === b.key && !!a.hash && a.hash === b.hash;
}
