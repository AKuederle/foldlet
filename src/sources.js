import { imageFiles } from "./projects.js";
import { evictFiles, photoQueries } from "./thumbnails.js";

// Only opaque session IDs and relative entry keys belong in the query cache.
// Consumers pass just the resulting File to the project's local import path.
export function source(label, root, list, extra = {}) {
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
      extra.cleanup?.();
    },
  };
}

export async function pickDirectory() {
  const handle = await window.showDirectoryPicker({ mode: "read" });
  const listings = new Map();
  return source(
    "Device folder",
    { key: "", name: handle.name, handle },
    async ({ key, handle }, signal) => {
      const children = [];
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
          if (!file.type.startsWith("image/")) continue;
          children.push({ key: key + name, name, file });
        }
      }
      evictFiles(listings.get(key) ?? []);
      listings.set(
        key,
        children.filter((item) => item.file).map((item) => item.file),
      );
      return children;
    },
    { cleanup: () => listings.forEach(evictFiles) },
  );
}

export function deviceFolder(selection) {
  const files = imageFiles(selection);
  if (!files.length) throw Error("No images found. Try another folder.");
  const root = { key: "", name: files[0].webkitRelativePath.split("/")[0] };
  return source(
    "Device folder",
    root,
    ({ key }) => {
      const children = new Map();
      for (const file of files) {
        const path = file.webkitRelativePath.slice(root.name.length + 1);
        if (!path.startsWith(key)) continue;
        const [name, child] = path.slice(key.length).split("/");
        const folder = child !== undefined;
        const entry = key + name + (folder ? "/" : "");
        children.set(entry, { key: entry, name, folder, file: folder ? undefined : file });
      }
      return [...children.values()];
    },
    { cleanup: () => evictFiles(files) },
  );
}

export async function request(url, signal, options) {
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

export async function original(item, signal) {
  if (item.file) return item.file;
  const blob = await item.download(signal);
  signal.throwIfAborted();
  return new File([blob], item.name, {
    type: blob.type.startsWith("image/") ? blob.type : item.type,
  });
}

const corsHelp =
  "Cannot reach Nextcloud. Check the link and connection. Ask the administrator to allow CORS for " +
  location.origin +
  " (OPTIONS, PROPFIND, GET, PUT, Depth, Content-Type, If-None-Match and X-Requested-With), or download the folder and use Device folder.";

export function nextcloud(link, projects = false) {
  const invalid = Error("Paste an HTTPS Nextcloud public folder link ending in /s/shareToken.");
  if (!URL.canParse(link)) throw invalid;
  const url = new URL(link);
  const match = url.pathname.match(/^(.*?)(?:\/index\.php)?\/s\/([\w-]+)\/?$/);
  if (url.protocol !== "https:" || url.username || url.password || !match) throw invalid;
  const [, prefix, token] = match;
  const base = url.origin + prefix;
  const dav = base + "/public.php/dav/files/" + token + "/";
  async function access(url, signal, options) {
    try {
      return await request(url, signal, options);
    } catch (error) {
      if (error instanceof TypeError) throw Error(corsHelp);
      throw error;
    }
  }
  return source(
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
        body: '<propfind xmlns="DAV:"><prop><resourcetype/><getcontenttype/></prop></propfind>',
      });
      const xml = new DOMParser().parseFromString(await response.text(), "application/xml");
      const nodes = (el, tag) => [...el.getElementsByTagNameNS("DAV:", tag)];
      if (!nodes(xml, "multistatus").length)
        throw Error("Expected a Nextcloud folder. Check the public link.");
      const entries = [];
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
        if (!folder && (projects ? !/\.fotoflex$/i.test(name) : !type.startsWith("image/")))
          continue;
        const entry = key + encodeURIComponent(name) + (folder ? "/" : "");
        const params = new URLSearchParams({
          file: "/" + decodeURIComponent(entry),
          x: 320,
          y: 320,
          a: 1,
        });
        entries.push({
          key: entry,
          name,
          folder,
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
        });
      }
      return entries;
    },
    {
      async upload(file, signal) {
        await access(dav + encodeURIComponent(file.name), signal, {
          method: "PUT",
          headers: { "If-None-Match": "*", "X-Requested-With": "XMLHttpRequest" },
          body: file,
        });
      },
    },
  );
}
