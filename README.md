# fotoflex

[fotoflex](https://app.flexagons.de/) is a client-side React app for designing, simulating, and printing 3-, 4-, and 6-face photo hexaflexagons.

## Development

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

- `npm test` runs strict TypeScript checks, then the model, layout and storage tests. Use `npm run typecheck` to check the application, service worker, tests, benchmark and Vite+ config separately from the runtime tests.
- `npm run build` builds the static site in `dist/` with Vite+. TanStack Router generates its route tree from `src/routes`. The [GitHub Pages fallback](https://tanstack.com/router/latest/docs/how-to/deploy-to-production#github-pages) copies `index.html` to `404.html` so the router handles deep links directly.
- [GitHub Actions](.github/workflows/pages.yml) tests and deploys `main` to GitHub Pages.

For browser tests, run `npx playwright install chromium`, then `npm run build && npm run preview`. In another terminal, run `node picker.test.ts`, `node editor.test.ts`, `node faces.test.ts`, `node preview.test.ts`, `node setup.test.ts`, `node startup.test.ts`, `node routing.test.ts`, `node print.test.ts`, `node thumbnails.test.ts`, and `node heic.test.ts`. Each accepts a preview URL as its first argument (default `http://localhost:4173/`).

Run `node perf.bench.ts` against the same preview to measure desktop and CPU-throttled mobile interactions with twelve generated 12 MP photos. It accepts the same URL argument.

## Code map

[domain.ts](src/domain.ts) defines the Zod schemas for stored projects, photo references and crops. [placements.ts](src/placements.ts) stores one face-centred transform per photo placement and projects it onto the six editor wedges. Rotation is in degrees. Project schema 2 is independent of the ZIP container version. The project list flags older data and opening a project upgrades it. Unopened projects retain their original format. Run `node migration.test.ts` against a production preview to test the v1 fixtures.

Original file bytes are matched by SHA-256 within each project. HEIC/HEIF photos are converted on import and backup to JPEG (opaque) or PNG (transparent) so saved projects and `.fotoflex` copies remain portable across browsers; this discards the original HEIC container and metadata, so keep source HEIC files separately if needed. Reusing an image preserves independent placements, including those on inactive faces. UUIDs keep IndexedDB ownership separate across projects. Linked cloud files without a provider hash are compared when imported.

[sources.ts](src/sources.ts) separates folder navigation, photo downloads and project transfers. Provider credentials stay in the session. [backup.ts](src/backup.ts) validates the versioned JSON manifest and ZIP entries before opening a local copy.

- [model.ts](src/model.ts) defines the flexagon variants and fold operations. [render.ts](src/render.ts) draws the faces and 3D preview.
- [print.ts](src/print.ts) handles print sizes, folding layouts and assembly maps. [taping.ts](src/taping.ts) packs loose triangles and calculates ruler marks. [assembly.ts](src/assembly.ts) generates the separate A4 guide with pdf-lib.
- [projects.ts](src/projects.ts) stores project state in localStorage (`fotoflex.workspace`) and photos in IndexedDB (database `fotoflex`, stores `photos` and `thumbnails`).

## References

- Construction guides from [Think Maths](https://think-maths.co.uk/wp-content/uploads/2023/03/hexaflexagons.pdf) and [Robin Moseley](https://flexagon.net/flexagons/trihexaflexagon.pdf).
- Pat notation and pinch transformations from Scott Sherman’s [Flexagonator](https://github.com/loki3/flexagonator) ([MIT license](public/flexagonator-license.txt)).
- dm Germany print presets from [instant prints](https://foto.dm.de/im-dm-markt/sofortfotos.html) and [lab prints](https://foto.dm.de/fotos/fotoabzuege.html).
- [DM Sans license](public/font-license.txt) and [Lucide icon license](public/icons-license.txt).
- Sample photos from Unsplash ([license](https://unsplash.com/license)) — [lake](https://images.unsplash.com/photo-1501785888041-af3ef285b470), [desert](https://images.unsplash.com/photo-1509316785289-025f5b846b35), [coast](https://images.unsplash.com/photo-1473116763249-2faaef81ccda), [alpine](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [forest](https://images.unsplash.com/photo-1441974231531-c6227db76b6e), [peak](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b).

## Connect folder

Choose a source in setup, the desktop library or **Project photos**. Each connection scans accessible subfolders and preloads thumbnails for up to 100 images. Larger folders are rejected. [PhotoPicker.tsx](src/PhotoPicker.tsx) shares the project and tile grids and remembers the source tab in `fotoflex.photoTab`. Placing a linked photo or explicitly adding it imports a local copy for the project and backups. Folder connections and their import mappings last until unlink, project switch or reload. No provider tokens or share links are saved by fotoflex. Requests go directly to the chosen provider. If previews fail, use filenames. Browsing never substitutes full cloud originals for thumbnails.

### Google Drive deployment

1. In one Google Cloud project enable Drive API and Google Picker API. Configure Google Auth Platform branding, audience and test users. Create a Web application OAuth client with JavaScript origin `https://app.flexagons.de` and your exact local testing origin (including port). No client secret belongs in this site.
2. Create a browser API key restricted to Picker API and website referrers `https://app.flexagons.de/*`, `https://docs.google.com/*` and any development origins. Follow the [Picker setup guide](https://developers.google.com/workspace/drive/picker/guides/sample).
3. Set Vite build variables `VITE_GOOGLE_CLIENT_ID`, `VITE_GOOGLE_API_KEY` and `VITE_GOOGLE_PROJECT_NUMBER` (numeric project number). Commit these public values in a root `.env.production` for the Pages build. Use `.env.local` for local development. Without them the chooser explains that Drive is unavailable.
4. Before public launch verify domain ownership, configure a public homepage, support contact and privacy policy, publish the consent screen and complete Google's applicable branding/basic verification. The [drive.file scope](https://developers.google.com/workspace/drive/api/guides/api-specific-auth) is non-sensitive and per-file. It avoids restricted Drive scope review. [Browser tokens](https://developers.google.com/identity/oauth2/web/guides/use-token-model) expire. Reconnect for a new one. Disconnect drops local access. Revoke the grant separately in Google Account settings.

A folder selection may expose only previously authorized children. **Choose files in Drive** explicitly grants selected photos via Picker, including multi-selection. [Drive thumbnail links](https://developers.google.com/workspace/drive/api/reference/rest/v3/files) may be cross-origin blocked. Test real consent, folder visibility, Picker popups and previews with a test user before release.

### Nextcloud

Paste an HTTPS public folder share without a password, e.g. `https://cloud.example/s/TOKEN`. Use a server supporting [public DAV](https://docs.nextcloud.com/server/latest/developer_manual/client_apis/WebDAV/basic.html). The administrator must allow the exact app origin on DAV and public preview responses, including errors, and handle OPTIONS preflight for GET and PROPFIND with Depth, Content-Type and X-Requested-With. Allow only intended public routes. GitHub Pages cannot change the remote server's CORS policy. If blocked, download locally and use Device folder. Test with your installation, including subdirectory hosting and preview settings.

Authenticated accounts are a separate integration. [Login Flow v2](https://docs.nextcloud.com/server/latest/developer_manual/client_apis/LoginFlow/index.html) issues an app password and requires polling. It would need explicit server trust, CORS on login and authenticated DAV endpoints, credential revocation and a consent UI for broader account access. Do not paste account credentials into share links.

Run `node cloud.test.ts` against the preview for mocked Nextcloud. To include mocked Picker and Drive, build with all three Google variables set to dummy values and run with `REQUIRE_DRIVE=1`.

## Portable projects

In **Projects**, choose **Save a copy** to download a new `.fotoflex` file, create one in My Drive or upload one to the root of a Nextcloud public folder. Check that the download or upload finished. **Open project** is available here and on first launch. Opening a copy adds an independent local project with fresh IDs, even if its name matches existing work. Changes autosave only in this browser. Save another copy to capture later edits.

A copy is an **unencrypted ZIP**. It contains project and print settings, active and inactive faces, assignments, groups, crops, a small PNG preview and all project photos, including unplaced photos and embedded sample images (original bytes and metadata for standard formats; HEIC/HEIF photos are stored as converted JPEG for opaque images or PNG when transparent, without original HEIC container metadata). Anyone with access can read them. Folder connections, credentials and photos only browsed are excluded. Missing originals prevent export. The reader accepts fotoflex's stored ZIP entries only, checks hashes for corruption, validates the manifest and decodes each photo before publishing the project. Checksums do not authenticate the sender. Only open trusted projects. Limits are 256 MiB per archive, 1,000 photos, 1,000 faces and 2 MiB of manifest data. Large projects need additional working memory and free browser storage.

Load the production site online once to install its offline app shell. Restored photos live in IndexedDB and need no provider connection. Clearing site data removes local projects and cached app assets. Keep separate backups. Google sign-in, cloud transfers and fetching any missing built-in samples need a connection.

- Drive uses the same Google configuration as photo browsing. Pick a file to open it. Saving creates a new file via [resumable upload](https://developers.google.com/workspace/drive/api/guides/manage-uploads) and can recover an interrupted chunk during the current transfer. The browser must be able to read Location and Range response headers. If a transfer fails, check Drive before retrying.
- For Nextcloud, additionally allow PUT and the If-None-Match header on public DAV routes for uploads. A read-only folder can open copies. An upload-only file drop can receive copies without listing them if the server allows conditional PUT. The client generates a unique filename and sends `If-None-Match: *` to prevent replacement. If the deployment blocks direct access, transfer the file through Device and the provider's own UI.
- Run `node backup.test.ts` and `node transfers.test.ts` against the production preview. The latter uses the same mock setup as `cloud.test.ts`. Before rollout test consent, Picker, actual resumable response headers, share permissions and CORS on live providers. Test downloads and reopening on target mobile browsers.
