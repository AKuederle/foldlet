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
import { isSupportedImage } from "./heic.ts";
import { photoQueries, folderPreviewOptions } from "./thumbnails.ts";

// Only opaque session IDs and relative entry keys belong in the query cache.
// Consumers pass just the resulting File to the project's local import path.
export function source(label: string, root: Directory, list: Source["list"]): Source {
  const id = crypto.randomUUID();
  const controller = new AbortController();
  return {
    id,
    label,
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
        if (directory === folder.root || signal.aborted) throw error;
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
            label: item.file.webkitRelativePath
              ? item.file.webkitRelativePath.slice(folder.root.name.length + 1)
              : path + item.name,
          });
        }
      }
    }
    // Validate the entire selection before requesting any thumbnails.
    for (const item of photos) {
      if (!photos.some((other) => other !== item && other.name === item.name))
        item.label = item.name;
      void photoQueries.prefetchQuery(folderPreviewOptions(item));
      item.hash = await imageHash(item.file).catch(() => undefined);
      signal.throwIfAborted();
    }
    return { ...folder, photos, unreadable };
  } catch (error) {
    folder.disconnect();
    throw error;
  }
}

export async function refreshFolder(folder: PhotoFolder, replacement?: Source) {
  const { label, root, list, signal } = folder;
  const refreshed = await scanFolder(replacement ?? source(label, root, list), signal);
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

export async function pickDirectory() {
  const handle = await window.showDirectoryPicker({ mode: "read" });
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

export function deviceFolder(selection: FileList | null) {
  const files = imageFiles(selection);
  if (files.length > 100) throw Error(limitError);
  if (!files.length) throw Error("No images found. Try another folder.");
  const root = { key: "", name: files[0].webkitRelativePath.split("/")[0] };
  return source("Device folder", root, () =>
    files.map((file) => ({ key: file.webkitRelativePath, name: file.name, file })),
  );
}

export function sameEntry(a: Listed, b: Listed) {
  return a.key === b.key && !!a.hash && a.hash === b.hash;
}
