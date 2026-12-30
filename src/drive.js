import { request, source } from "./sources.js";

const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
const apiKey = import.meta.env.VITE_GOOGLE_API_KEY;
const appId = import.meta.env.VITE_GOOGLE_PROJECT_NUMBER;
export const configured = !!(clientId && apiKey && appId);
const folderType = "application/vnd.google-apps.folder";
const api = "https://www.googleapis.com/drive/v3/files";
let loading;

function script(src) {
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
      () => new Promise((callback, onerror) => window.gapi.load("picker", { callback, onerror })),
    ),
  ]).catch(() => {
    loading = null;
    throw Error("Could not load Google Picker. Check your connection and browser settings.");
  }));
}

export async function connectDrive(signal) {
  const token = await new Promise((resolve, reject) => {
    const fail = () =>
      reject(Error("Google sign-in failed or was cancelled. Allow pop-ups and try again."));
    window.google.accounts.oauth2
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
  const picker = window.google.picker;
  function pick(signal, parent) {
    return new Promise((resolve, reject) => {
      const photos = new picker.DocsView(picker.ViewId.DOCS_IMAGES).setIncludeFolders(true);
      if (parent) photos.setParent(parent);
      const builder = new picker.PickerBuilder()
        .setAppId(appId)
        .setDeveloperKey(apiKey)
        .setOAuthToken(token)
        .enableFeature(picker.Feature.MULTISELECT_ENABLED);
      if (!parent)
        builder.addView(
          new picker.DocsView(picker.ViewId.FOLDERS)
            .setIncludeFolders(true)
            .setSelectFolderEnabled(true)
            .setMimeTypes(folderType),
        );
      // Picker appends its iframe to body, outside any native modal's active subtree.
      const modal = document.querySelector("dialog[open]");
      const instance = builder
        .addView(photos)
        .setCallback((result) => {
          if (result.action === picker.Action.PICKED) finish(result.docs);
          else if (result.action === picker.Action.CANCEL) finish();
        })
        .build();
      function cancel() {
        finish();
      }
      function finish(docs) {
        signal.removeEventListener("abort", cancel);
        instance.dispose();
        if (modal?.isConnected && !modal.open) modal.showModal();
        if (docs?.length) resolve(docs);
        else reject(Error("Selection cancelled."));
      }
      signal.addEventListener("abort", cancel);
      modal?.close();
      instance.setVisible(true);
    });
  }
  function entry({ id, name, mimeType, thumbnailLink }) {
    return {
      key: id,
      name,
      type: mimeType,
      folder: mimeType === folderType,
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
          (
            await (
              await request(
                api + "/" + encodeURIComponent(id) + "?fields=thumbnailLink&supportsAllDrives=true",
                signal,
                { headers },
              )
            ).json()
          ).thumbnailLink;
        if (!link) throw Error("No preview");
        const url = new URL(link);
        if (url.protocol !== "https:" || !url.hostname.endsWith(".googleusercontent.com"))
          throw Error();
        return (await request(url, signal, { headers })).blob();
      },
    };
  }
  function selection(docs) {
    const items = docs.filter((doc) => doc.mimeType.startsWith("image/")).map(entry);
    if (!items.length) throw Error("Select photos or one folder.");
    return source("Google Drive", { key: "", name: "Selected photos" }, () => items);
  }
  const docs = await pick(signal);
  if (docs.length !== 1 || docs[0].mimeType !== folderType) return selection(docs);
  return source(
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
        fields: "nextPageToken,files(id,name,mimeType,thumbnailLink,capabilities(canDownload))",
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
        pageSize: 1000,
      });
      const entries = [];
      do {
        const page = await (await request(api + "?" + params, signal, { headers })).json();
        for (const file of page.files)
          if (file.mimeType === folderType || file.capabilities?.canDownload !== false)
            entries.push(entry(file));
        if (!page.nextPageToken) break;
        params.set("pageToken", page.nextPageToken);
      } while (true);
      return entries;
    },
    { choose: async (signal, key) => selection(await pick(signal, key)) },
  );
}
