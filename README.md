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
- [GitHub Actions](.github/workflows/pages.yml) tests and deploys the tagged commit to GitHub Pages when a GitHub release is published. Merging to `main` leaves the live site unchanged.

For browser tests, run `npx playwright install chromium`, then `npm run build && npm run preview`. In another terminal, run `node picker.test.ts`, `node editor.test.ts`, `node faces.test.ts`, `node preview.test.ts`, `node setup.test.ts`, `node startup.test.ts`, `node routing.test.ts`, `node print.test.ts`, `node thumbnails.test.ts`, `node storage.test.ts`, and `node heic.test.ts`. Each accepts a preview URL as its first argument (default `http://localhost:4173/`).

Run `node perf.bench.ts` against the same preview to measure desktop and CPU-throttled mobile interactions with twelve generated 12 MP photos. It accepts the same URL argument.

### Model-based browser tests

[Tear](https://github.com/anomalyco/tear) generates sequences of actions against the production app in Chromium. Each trial starts with empty browser storage. Install [Bun](https://bun.sh/) on PATH for Tear’s TypeScript host. After the root `npm ci`, run

```sh
npm ci --prefix tear
npx playwright install chromium
npm run test:tear
```

The [linked-folder model](tear/folders.tear.ts) uses Chromium’s origin-private file system. It substitutes the native chooser and exercises real directory handles, including nested files, replacement at the same path, deletion, refresh, import and relinking. Run it alone with `npm run test:tear -- --test linked-folders --runs 20`. The picker and thumbnail suites also exercise the directory input with real files on disk.

The separate lockfile isolates Tear’s optional Effect 4 peer from the app’s Effect 3 dependency. The command typechecks the models, builds the app, starts a loopback preview on an available port and runs three trials per model. The suite runs separately from `npm test`.

For a longer search, use `npm run test:tear -- --seed 42 --runs 20`. To replay a failure against the same build, copy the test ID and token from Tear’s output into `node tear/run.ts --test ID --replay TOKEN`. Tear controls the action sequence. Chromium still schedules real browser work, so timing failures may vary across replays.

## Application architecture

[entry.tsx](src/entry.tsx) supplies the application to TanStack Router. The root loader shares one catalog initialization across navigations. Opening a committed `/p/$projectId` route activates the editor. Its `preview` and `print` children share the same session, including history and folder connections. The root URL reopens the last project activated on this device when available. A project URL only works in a browser with that local project. Share a project copy to transfer the design.

[session.ts](src/session.ts) accepts edits synchronously and exposes stable snapshots to React. Each project has a serialized writer in [storage.ts](src/storage.ts). It coalesces pending autosaves and waits for explicit saves in order. Switching projects flushes pending edits. [projectStore.ts](src/projectStore.ts) compares the project revision and writes the document, imports and removals in a single IndexedDB transaction. An edit in another tab can conflict only with the same project.

[runtime.ts](src/runtime.ts) builds one managed Effect runtime per tab. [media.ts](src/media.ts) provides the image importer and processing budget, including HEIC conversion and thumbnail workers. TanStack Query caches previews. [archiveService.ts](src/archiveService.ts) owns the ZIP worker for each archive operation. [output.ts](src/output.ts) processes full-resolution print pages sequentially. Native sharing and printing stay in the user interaction handlers.

## Code map

[domain.ts](src/domain.ts) uses Effect Schema to validate stored projects, photo references and crops. [placements.ts](src/placements.ts) stores one face-centred transform per photo placement and projects it onto the six editor wedges. Rotation is in degrees. Project schema 2 is independent of the ZIP container version. The project list flags older data and opening a project upgrades it. Unopened projects retain their original format. Run `node migration.test.ts` against a production preview to test the v1 fixtures.

Original file bytes are matched by SHA-256 within each project. HEIC/HEIF photos are converted on import and backup to JPEG (opaque) or PNG (transparent) so saved projects and `.fotoflex` copies remain portable across browsers. This discards the original HEIC container and metadata, so keep source HEIC files separately if needed. Reusing an image preserves independent placements, including those on inactive faces. UUIDs keep IndexedDB ownership separate across projects.

[sources.ts](src/sources.ts) scans and refreshes device folders and tracks imported photos for the session. [ProjectCopies.tsx](src/ProjectCopies.tsx) handles device transfers and native file sharing. [backup.ts](src/backup.ts) validates the versioned JSON manifest and ZIP entries before opening a local copy.

- [model.ts](src/model.ts) defines the flexagon variants and fold operations. [render.ts](src/render.ts) draws the faces and 3D preview.
- [print.ts](src/print.ts) handles print sizes, folding layouts and assembly maps. [taping.ts](src/taping.ts) packs loose triangles and calculates ruler marks. [assembly.ts](src/assembly.ts) generates the separate A4 guide with pdf-lib.
- IndexedDB version 4 uses one record per project in `workspace`, with original bytes in `photos` and derivatives in `thumbnails`. The catalog splits older workspace records on first load. Project format upgrades happen on open.

## References

- Construction guides from [Think Maths](https://think-maths.co.uk/wp-content/uploads/2023/03/hexaflexagons.pdf) and [Robin Moseley](https://flexagon.net/flexagons/trihexaflexagon.pdf).
- Pat notation and pinch transformations from Scott Sherman’s [Flexagonator](https://github.com/loki3/flexagonator) ([MIT license](public/flexagonator-license.txt)).
- dm Germany print presets from [instant prints](https://foto.dm.de/im-dm-markt/sofortfotos.html) and [lab prints](https://foto.dm.de/fotos/fotoabzuege.html).
- [DM Sans license](public/font-license.txt) and [Lucide icon license](public/icons-license.txt).
- Sample photos from Unsplash ([license](https://unsplash.com/license)) — [lake](https://images.unsplash.com/photo-1501785888041-af3ef285b470), [desert](https://images.unsplash.com/photo-1509316785289-025f5b846b35), [coast](https://images.unsplash.com/photo-1473116763249-2faaef81ccda), [alpine](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [forest](https://images.unsplash.com/photo-1441974231531-c6227db76b6e), [peak](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b).

## Connect folder

Choose a device folder in setup, the desktop library or **Project photos**. Each connection scans accessible subfolders and preloads thumbnails for up to 100 images. Larger folders are rejected. [PhotoPicker.tsx](src/PhotoPicker.tsx) shares the project and tile grids and remembers the source tab in `fotoflex.photoTab`. Placing a linked photo or explicitly adding it imports a local copy for the project and backups. A failed refresh preserves the previous listing. Folder connections and their import mappings last until unlink, project switch or reload.

The [FolderPicker service](src/folderPicker.ts) chooses a method when you tap **Connect folder**. Native directory handles let you refresh in place. Android WebViews and browsers without native handles use a directory input where available. To refresh, select the same folder again. If the browser only supplies individual files, **Reselect photos** replaces that temporary selection.

If the picker closes without a selection, try **Choose folder another way** or **Select individual photos** when offered. Each attempt requires a tap. The tab can remember a fallback method across reloads. The picker preference contains no paths, handles or photos.

## Portable projects

In **Projects**, choose **Save a copy**. Use **Device** to download a new `.fotoflex` file. On browsers with file sharing, tap **Prepare to share**, then **Share file** and choose an installed app such as Nextcloud or Google Drive. Confirm the save in that app. If your browser cannot share the file, download it and share it from your device’s file manager.

To reopen a backup, make it available on your device and choose **Open project → Device**. Opening a copy adds an independent local project with fresh IDs, even if its name matches existing work. Changes autosave only in this browser. Save another copy to capture later edits.

A copy is an **unencrypted ZIP**. It contains project and print settings, active and inactive faces, assignments, groups, crops, a small PNG preview and all project photos, including unplaced photos and embedded sample images (original bytes and metadata for standard formats; HEIC/HEIF photos are stored as converted JPEG for opaque images or PNG when transparent, without original HEIC container metadata). Anyone with access can read them. Folder connections and photos only browsed are excluded. Missing originals prevent export. The reader accepts fotoflex's stored ZIP entries only, checks hashes for corruption, validates the manifest and decodes each photo before publishing the project. Checksums do not authenticate the sender. Only open trusted projects. Limits are 256 MiB per archive, 1,000 photos, 1,000 faces and 2 MiB of manifest data. Large projects need additional working memory and free browser storage.

Load the production site online once to install its offline app shell. Restored photos live in IndexedDB and need no provider connection. Clearing site data removes local projects and cached app assets. Keep separate backups. Fetching missing built-in samples needs a connection.

Run `node backup.test.ts` and `node transfers.test.ts` against the production preview. The transfer test simulates the system share sheet. Check sharing and reopening on target mobile devices before rollout.
