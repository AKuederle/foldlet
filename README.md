# Foldlet

[Open Foldlet](https://akuederle.github.io/foldlet/)

Create 3-, 4- and 6-face photo hexaflexagons. Select the project name to create or rename a project. The first 3, 4 or 6 faces are used for printing and 3D preview. All other faces stay editable. On mobile, swipe the face strip to browse and tap **+** to add a blank face just below the active set. Open **…** next to **Faces** to switch variants, drag faces into order or add another face. Swipe left on a row or choose its **…** menu to reveal the trash button. Tap the trash button to delete the face immediately. Its photos stay in the library. Tap **Undo** in the notification to restore it. Remaining faces move up, and blank faces fill any required slots. You can also use Alt + Up or Down on a face.

Each face has six triangles. Hold a triangle or Shift-click it, then choose additional triangles or **Select all**. Choose **Select photo** to crop one image across the selection. Grouped thumbnails share a border. **Ungroup** preserves each crop. Select the triangles again and choose **Group** to restore a shared crop. If the photos or crops differ, preview the first selected photo across the group and confirm or cancel. To exchange individual triangles, choose **Swap** and tap the destination, including on another face.

**Add photos** saves images to the project without placing them. The folder button opens **Project photos**. Tap a thumbnail to view the original and see which faces use it. Deleting a project photo permanently clears its triangles, including those on inactive faces. The original file on your device stays intact. **Open device folder** lets you browse more photos.

On mobile, tap an empty triangle to choose a device photo, reuse a project photo, or copy a triangle from another face. On desktop, add files to the photo library or open a folder, then drag a new photo onto the canvas or click a library photo to fill the selection. Folder photos are temporary until placed.

Choose **Edit** to adjust the photo inside the bright cutout. Drag to pan, pinch to zoom and twist to rotate, or use the sliders. **Done** saves the edit as one undo step. Undo and redo apply to the current session.

The preview supports the standard pinch flex and its inverse from either available set of alternating corners. Drag to tilt and flip to inspect the underside. Different paths can reveal the same wedges in a different arrangement. The preview represents ideal paper hinges and does not model thickness or collision.

Foldlet selects the fewest sheets from the available layouts that keep all six strips intact. Match the small IDs beside the triangles to the assembly map before trimming them off. Primed IDs identify the backs. Multi-sheet exports use a single PDF or a ZIP of numbered JPEGs. The default photo size is 4×6 inches. The size menu groups metric and inch photo prints, DIN and North American paper, and the fixed image sizes listed for [dm Germany instant prints](https://foto.dm.de/im-dm-markt/sofortfotos.html) and [lab prints](https://foto.dm.de/fotos/fotoabzuege.html). The dm presets use nominal image areas. The kiosk adds a white border to 10×10 and 13×18 cm prints. Set the finished diameter in millimeters from corner to opposite corner, or use **Fit** for the largest size that fits the sheet. Each project remembers this choice. Print uncropped at actual size (100%) on thin, flexible paper. Keep the online Assembly guide open to match each front to its back, crease and tape the sections.

Projects and settings use the `foldlet.workspace` key in localStorage. Imported images are copied into the `photos` store of the `foldlet` IndexedDB database. No images are uploaded. Projects belong to this browser and origin. Clearing site data removes them.

## Development

Use Node 24, npm ci, npm run dev, npm test and npm run build. Vite+ emits a static dist directory. The Publish Foldlet workflow tests and builds main, then publishes dist using GitHub Pages Actions. Hash routing keeps deep links on static hosting.

For editor interaction tests, install Chromium with `npx playwright install chromium`, run `npm run build` and `npm run preview`, then run `node editor.test.mjs`, `node faces.test.mjs`, `node preview.test.mjs` and `node routing.test.mjs` in another terminal. Pass the preview URL as an argument if the port differs from 4173.

## References

- [Think Maths construction guide](https://think-maths.co.uk/wp-content/uploads/2023/03/hexaflexagons.pdf)
- [Robin Moseley’s trihexaflexagon](https://flexagon.net/flexagons/trihexaflexagon.pdf)
- [Scott Sherman’s Flexagonator](https://github.com/loki3/flexagonator) for pat notation and pinch transformations. See the bundled MIT license.
- Sample photos from Unsplash — [lake](https://images.unsplash.com/photo-1501785888041-af3ef285b470), [desert](https://images.unsplash.com/photo-1509316785289-025f5b846b35), [coast](https://images.unsplash.com/photo-1473116763249-2faaef81ccda), [alpine](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [forest](https://images.unsplash.com/photo-1441974231531-c6227db76b6e), [peak](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b).
