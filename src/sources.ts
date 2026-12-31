export type Directory = { key: string; name: string; handle?: FileSystemDirectoryHandle };
type FileEntry = {
  hash?: string;
  revision?: string;
  key: string;
  name: string;
  folder?: false;
  unreadable?: false;
};
type Entry<T> =
  | (Directory & { folder: true; unreadable?: false })
  | (FileEntryBase & { unreadable: true; folder?: false })
  | T;
type FileEntryBase = Pick<FileEntry, "key" | "name">;
export type ArchiveEntry = FileEntry & { read: (signal: AbortSignal) => Promise<Response> };
export type RemotePhoto = FileEntry & {
  type: string;
  download: (signal: AbortSignal) => Promise<Blob>;
  thumbnail: (signal: AbortSignal) => Promise<Blob>;
};
export type PhotoEntry = RemotePhoto | (FileEntry & { file: File });
type Capabilities<T extends FileEntry> = {
  choose?: (signal: AbortSignal, key: string) => Promise<Source<T>>;
};
export type Source<T extends FileEntry = PhotoEntry> = Capabilities<T> & {
  id: string;
  label: string;
  root: Directory;
  signal: AbortSignal;
  disconnect: () => void;
  list: (directory: Directory, signal: AbortSignal) => Entry<T>[] | Promise<Entry<T>[]>;
};
// This association lives only as long as the folder connection. The project keeps
// just the local photo, never a provider identifier, file path or share URL.
export type Listed = PhotoEntry & { source: Source; label: string; savedId?: string };
export type PhotoFolder = Source & { photos: Listed[]; unreadable: boolean };
export type Connect = (source: PhotoFolder | null, previous?: PhotoFolder) => void;
import { imageHash, imageFiles } from "./projects.ts";
import { isSupportedImage } from "./heic.ts";
import { photoQueries, folderPreviewOptions } from "./thumbnails.ts";

// Only opaque session IDs and relative entry keys belong in the query cache.
// Consumers pass just the resulting File to the project's local import path.
export function source<T extends FileEntry = PhotoEntry>(
  label: string,
  root: Directory,
  list: Source<T>["list"],
  extra: Capabilities<T> = {},
): Source<T> {
  const id = crypto.randomUUID();
  const controller = new AbortController();
  return {
    id,
    label,
    root,
    list,
    ...extra,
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
            label:
              "file" in item && item.file.webkitRelativePath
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
      if ("file" in item) item.hash = await imageHash(item.file).catch(() => undefined);
    }
    return { ...folder, photos, unreadable };
  } catch (error) {
    folder.disconnect();
    throw error;
  }
}

export async function refreshFolder(folder: PhotoFolder, replacement?: Source) {
  const { label, root, list, choose, signal } = folder;
  const refreshed = await scanFolder(replacement ?? source(label, root, list, { choose }), signal);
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
      const children: Entry<PhotoEntry>[] = [];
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

export async function request(url: string | URL, signal: AbortSignal, options?: RequestInit) {
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    cache: "no-store",
    referrerPolicy: "no-referrer",
    redirect: "error",
    ...options,
  });
  if (!response.ok)
    throw Error("Request failed (" + response.status + "). Check access or reconnect.");
  return response;
}

export async function original(item: PhotoEntry, signal: AbortSignal) {
  if ("file" in item) return item.file;
  const blob = await item.download(signal);
  signal.throwIfAborted();
  return new File([blob], item.name, {
    type: blob.type.startsWith("image/") ? blob.type : item.type,
  });
}

const corsHelp = () =>
  "Cannot reach Nextcloud. Check the link and connection. Ask the administrator to allow CORS for " +
  location.origin +
  " (OPTIONS, PROPFIND, GET, PUT, Depth, Content-Type, If-None-Match and X-Requested-With), or download the folder and use Device folder.";

function davSource<T extends FileEntry>(
  link: string,
  projects: boolean,
  makeEntry: (file: RemotePhoto & ArchiveEntry) => T,
) {
  const invalid = Error("Paste an HTTPS Nextcloud public folder link ending in /s/shareToken.");
  if (!URL.canParse(link)) throw invalid;
  const url = new URL(link);
  const match = url.pathname.match(/^(.*?)(?:\/index\.php)?\/s\/([\w-]+)\/?$/);
  if (url.protocol !== "https:" || url.username || url.password || !match) throw invalid;
  const [, prefix, token] = match;
  const base = url.origin + prefix;
  const dav = base + "/public.php/dav/files/" + token + "/";
  async function access(url: string, signal: AbortSignal, options?: RequestInit) {
    try {
      return await request(url, signal, options);
    } catch (error) {
      if (error instanceof TypeError) throw Error(corsHelp());
      throw error;
    }
  }
  const upload = async (file: File, signal: AbortSignal) => {
    await access(dav + encodeURIComponent(file.name), signal, {
      method: "PUT",
      headers: { "If-None-Match": "*", "X-Requested-With": "XMLHttpRequest" },
      body: file,
    });
  };
  const session = source<T>(
    "Nextcloud",
    { key: "", name: "Public folder" },
    async ({ key }, signal) => {
      const response = await access(dav + key, signal, {
        method: "PROPFIND",
        headers: {
          Depth: "1",
          "X-Requested-With": "XMLHttpRequest",
          "Content-Type": "application/xml",
        },
        body: '<propfind xmlns="DAV:"><prop><resourcetype/><getcontenttype/><getetag/></prop></propfind>',
      });
      const xml = new DOMParser().parseFromString(await response.text(), "application/xml");
      const nodes = (el: Document | Element, tag: string) => [
        ...el.getElementsByTagNameNS("DAV:", tag),
      ];
      if (!nodes(xml, "multistatus").length)
        throw Error("Expected a Nextcloud folder. Check the public link.");
      const entries: Entry<T>[] = [];
      const parent = decodeURIComponent(new URL(dav + key).pathname);
      for (const node of nodes(xml, "response")) {
        const href = nodes(node, "href")[0]?.textContent;
        if (!href) continue;
        const path = decodeURIComponent(new URL(href, dav + key).pathname);
        if (!path.startsWith(parent)) continue;
        const name = path.slice(parent.length).replace(/\/$/, "");
        if (!name || name.includes("/") || name.includes("\\") || name === "." || name === "..")
          continue;
        const folder = !!nodes(node, "collection").length;
        const type = nodes(node, "getcontenttype")[0]?.textContent || "";
        if (!folder && (projects ? !/\.fotoflex$/i.test(name) : !isSupportedImage({ name, type })))
          continue;
        const entry = key + encodeURIComponent(name) + (folder ? "/" : "");
        const params = new URLSearchParams({
          file: "/" + decodeURIComponent(entry),
          x: "320",
          y: "320",
          a: "1",
        });
        if (folder) {
          entries.push({ key: entry, name, folder: true });
          continue;
        }
        entries.push(
          makeEntry({
            key: entry,
            revision: nodes(node, "getetag")[0]?.textContent ?? undefined,
            name,

            type,
            thumbnail: async (signal) =>
              (
                await access(
                  base + "/index.php/apps/files_sharing/publicpreview/" + token + "?" + params,
                  signal,
                )
              ).blob(),
            read: (signal) => access(dav + entry, signal),
            download: async (signal) => (await access(dav + entry, signal)).blob(),
          }),
        );
      }
      return entries;
    },
  );
  return { ...session, upload };
}
export function nextcloud(link: string): Source {
  return davSource<PhotoEntry>(
    link,
    false,
    ({ key, name, type, download, thumbnail, revision }) => ({
      revision,
      key,
      name,
      type,
      download,
      thumbnail,
    }),
  );
}
export function projectShare(link: string) {
  return davSource<ArchiveEntry>(link, true, ({ key, name, read }) => ({ key, name, read }));
}

export function sameEntry(a: Listed, b: Listed) {
  return (
    a.key === b.key &&
    (a.hash && b.hash ? a.hash === b.hash : !!a.revision && a.revision === b.revision)
  );
}
