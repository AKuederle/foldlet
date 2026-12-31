import { z } from "zod";
import type { Directory, RemotePhoto, PhotoEntry } from "./sources";
const thumbnail = z.object({ thumbnailLink: z.string().optional() });
const driveFile = thumbnail.extend({
  sha256Checksum: z.string().optional(),
  version: z.string().optional(),
  id: z.string().min(1),
  name: z.string(),
  mimeType: z.string().default(""),
  capabilities: z.object({ canDownload: z.boolean().optional() }).optional(),
});
type DriveFile = z.infer<typeof driveFile>;
const selectionSchema = z.array(driveFile).nonempty();
// Restricted entries can omit metadata needed for download.
const restricted = z.object({ capabilities: z.object({ canDownload: z.literal(false) }) });
const drivePage = z.object({
  files: z.array(z.union([driveFile, restricted])),
  nextPageToken: z.string().optional(),
});
import { request, source } from "./sources.ts";

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const apiKey = import.meta.env.VITE_GOOGLE_API_KEY;
const appId = import.meta.env.VITE_GOOGLE_PROJECT_NUMBER;
export const configured = !!(clientId && apiKey && appId);
const folderType = "application/vnd.google-apps.folder";
const api = "https://www.googleapis.com/drive/v3/files";
let loading: Promise<unknown> | null;

function script(src: string) {
  return new Promise((resolve, reject) => {
    const tag = document.createElement("script");
    tag.src = src;
    tag.onload = resolve;
    tag.onerror = reject;
    document.head.append(tag);
  });
}

export function loadGoogle() {
  return (loading ??= Promise.all([
    script("https://accounts.google.com/gsi/client"),
    script("https://apis.google.com/js/api.js").then(
      () => new Promise<void>((callback, onerror) => gapi.load("picker", { callback, onerror })),
    ),
  ]).catch(() => {
    loading = null;
    throw Error("Could not load Google Picker. Check your connection and browser settings.");
  }));
}

async function authorize(signal: AbortSignal) {
  const token = await new Promise<string>((resolve, reject) => {
    const fail = () =>
      reject(Error("Google sign-in failed or was cancelled. Allow pop-ups and try again."));
    google.accounts.oauth2
      .initTokenClient({
        client_id: clientId,
        scope: "https://www.googleapis.com/auth/drive.file",
        include_granted_scopes: false,
        callback: (result) => (result.access_token ? resolve(result.access_token) : fail()),
        error_callback: fail,
      })
      .requestAccessToken();
  });
  signal.throwIfAborted();
  const headers = { Authorization: "Bearer " + token };
  const picker = google.picker;
  const builder = () =>
    new picker.PickerBuilder().setAppId(appId).setDeveloperKey(apiKey).setOAuthToken(token);
  return { headers, picker, builder };
}

function select(builder: google.picker.PickerBuilder, signal: AbortSignal): Promise<DriveFile[]> {
  const picker = google.picker;
  return new Promise((resolve, reject) => {
    // Picker appends its iframe to body, outside any native modal's active subtree.
    const modal = document.querySelector<HTMLDialogElement>("dialog[open]");
    const instance = builder
      .setCallback((result) => {
        if (result.action === picker.Action.PICKED) finish(result.docs);
        else if (result.action === picker.Action.CANCEL) finish();
      })
      .build();
    function cancel() {
      finish();
    }
    function finish(docs?: unknown) {
      signal.removeEventListener("abort", cancel);
      instance.dispose();
      if (modal?.isConnected && !modal.open) modal.showModal();
      const files = selectionSchema.safeParse(docs);
      if (files.success) resolve(files.data);
      else reject(Error("Selection cancelled."));
    }
    signal.addEventListener("abort", cancel);
    modal?.close();
    instance.setVisible(true);
  });
}

export async function connectDrive(signal: AbortSignal) {
  const { headers, picker, builder: build } = await authorize(signal);
  function pick(signal: AbortSignal, parent?: string) {
    const photos = new picker.DocsView(picker.ViewId.DOCS_IMAGES).setIncludeFolders(true);
    if (parent) photos.setParent(parent);
    const builder = build().enableFeature(picker.Feature.MULTISELECT_ENABLED);
    if (!parent)
      builder.addView(
        new picker.DocsView(picker.ViewId.FOLDERS)
          .setIncludeFolders(true)
          .setSelectFolderEnabled(true)
          .setMimeTypes(folderType),
      );
    return select(builder.addView(photos), signal);
  }
  function entry({
    id,
    name,
    mimeType,
    thumbnailLink,
    sha256Checksum,
    version,
  }: DriveFile): RemotePhoto | (Directory & { folder: true }) {
    if (mimeType === folderType) return { key: id, name, folder: true };
    return {
      key: id,
      hash: sha256Checksum,
      revision: version,
      name,
      type: mimeType,

      download: async (signal) =>
        (
          await request(
            api + "/" + encodeURIComponent(id) + "?alt=media&supportsAllDrives=true",
            signal,
            { headers },
          )
        ).blob(),
      thumbnail: async (signal) => {
        const link =
          thumbnailLink ??
          thumbnail.parse(
            await (
              await request(
                api + "/" + encodeURIComponent(id) + "?fields=thumbnailLink&supportsAllDrives=true",
                signal,
                { headers },
              )
            ).json(),
          ).thumbnailLink;
        if (!link) throw Error("No preview");
        const url = new URL(link);
        if (url.protocol !== "https:" || !url.hostname.endsWith(".googleusercontent.com"))
          throw Error();
        return (await request(url, signal, { headers })).blob();
      },
    };
  }
  function selection(docs: DriveFile[]) {
    const items = docs
      .filter((doc) => doc.mimeType.startsWith("image/"))
      .map(entry)
      .filter((file) => !file.folder);
    if (!items.length) throw Error("Select photos or one folder.");
    return source<PhotoEntry>("Google Drive", { key: "", name: "Selected photos" }, () => items);
  }
  const docs = await pick(signal);
  if (docs.length !== 1 || docs[0].mimeType !== folderType) return selection(docs);
  return source<PhotoEntry>(
    "Google Drive",
    entry(docs[0]),
    async ({ key }, signal) => {
      if (!/^[\w-]+$/.test(key)) throw Error("Invalid Drive folder.");
      const params = new URLSearchParams({
        q:
          "'" +
          key +
          "' in parents and trashed = false and (mimeType contains 'image/' or mimeType = '" +
          folderType +
          "')",
        fields:
          "nextPageToken,files(id,name,mimeType,thumbnailLink,sha256Checksum,version,capabilities(canDownload))",
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
        pageSize: "1000",
      });
      const entries = [];
      do {
        const page = drivePage.parse(
          await (await request(api + "?" + params, signal, { headers })).json(),
        );
        for (const file of page.files)
          if (
            "id" in file &&
            (file.mimeType === folderType || file.capabilities?.canDownload !== false)
          )
            entries.push(entry(file));
        if (!page.nextPageToken) break;
        params.set("pageToken", page.nextPageToken);
      } while (true);
      return entries;
    },
    { choose: async (signal, key) => selection(await pick(signal, key)) },
  );
}

export async function openDriveProject(signal: AbortSignal) {
  const { headers, picker, builder } = await authorize(signal);
  const view = new picker.DocsView(picker.ViewId.DOCS).setIncludeFolders(true);
  const [file] = await select(builder().addView(view), signal);
  if (!file.name.toLowerCase().endsWith(".fotoflex")) throw Error("Choose a .fotoflex project.");
  return request(
    api + "/" + encodeURIComponent(file.id) + "?alt=media&supportsAllDrives=true",
    signal,
    { headers },
  );
}

export async function saveDriveProject(signal: AbortSignal, makeFile: () => Promise<File>) {
  const { headers } = await authorize(signal);
  const file = await makeFile();
  const response = await request(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable",
    signal,
    {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "X-Upload-Content-Type": file.type,
        "X-Upload-Content-Length": String(file.size),
      },
      body: JSON.stringify({ name: file.name, mimeType: file.type }),
    },
  );
  const session = new URL(response.headers.get("Location") ?? "");
  if (session.origin !== "https://www.googleapis.com")
    throw Error("Unexpected Drive upload location.");
  let offset = 0;
  let retries = 0;
  let probe = false;
  while (offset < file.size) {
    const end = Math.min(file.size, offset + 8 * 1024 * 1024);
    let result;
    try {
      result = await fetch(session, {
        method: "PUT",
        signal,
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        headers: {
          ...headers,
          "Content-Range": probe
            ? "bytes */" + file.size
            : "bytes " + offset + "-" + (end - 1) + "/" + file.size,
        },
        body: probe ? null : file.slice(offset, end, file.type),
      });
      if (result.ok) return file;
      if (result.status === 308) {
        const range = result.headers.get("Range")?.match(/^bytes=0-(\d+)$/);
        const next = range ? Number(range[1]) + 1 : 0;
        if (next > file.size || (next <= offset && ++retries > 3)) break;
        offset = next;
        probe = false;
        continue;
      }
      if (result.status < 500) break;
    } catch {
      signal.throwIfAborted();
    }
    if (++retries > 3) break;
    probe = true;
  }
  throw Error("Drive upload incomplete. Check your connection, storage and permissions.");
}
