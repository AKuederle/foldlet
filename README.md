# Foldlet

[Open Foldlet](https://akuederle.github.io/foldlet/)

Create 3-, 4- and 6-face photo hexaflexagons. Select photos, arrange them by dragging the rows or using Alt + arrow keys, and adjust crops. Select the project name to create or rename a project. Switching to fewer faces preserves inactive slots.

On desktop, add files to the photo library or open a folder, then drag a photo onto the canvas or click to fill the selection. Shift-click triangles to group them and double-click to edit. Imported photos stay in the project. Open folders are temporary until you place an image.

Hold a whole-face photo or select the crop icon to edit. The bright cutout shows the printed area. Drag to pan, pinch to zoom and twist to rotate, or use the sliders. Done saves the edit as one undo step.

Open the … menu for a face to choose Whole face or Triangles. An untouched sample starts with empty triangles. Splitting a custom photo preserves its crop. Tap an empty triangle to select a device photo, reuse a project photo, or copy a triangle from another face. Hold a triangle and tap others on the same face, then choose **Select photo** to crop one image across them. Grouped thumbnails share a border. **Ungroup** preserves each individual crop. Tap any wedge to edit it or load up to six photos clockwise from the top. Drag a thumbnail onto another thumbnail or wedge to swap them. Alternatively, select Swap and choose a destination, including on another triangle face. A half turn keeps the exact cutout when swapping up- and down-pointing wedges. Undo and redo apply to the current editing session.

The preview supports the standard pinch flex and its inverse from either available set of alternating corners. Drag to tilt and flip to inspect the underside. Different paths can reveal the same wedges in a different arrangement. The preview represents ideal paper hinges and does not model thickness or collision.

Foldlet selects the fewest image-only sheets from the available layouts that keep all six strips intact. Browse the corresponding maps in the assembly guide. Multi-sheet exports use a single PDF or a ZIP of numbered JPEGs. The default photo size is 4×6 inches. The size menu groups metric and inch photo prints, DIN and North American paper, and the fixed image sizes listed for [dm Germany instant prints](https://foto.dm.de/im-dm-markt/sofortfotos.html) and [lab prints](https://foto.dm.de/fotos/fotoabzuege.html). The dm presets use nominal image areas. The kiosk adds a white border to 10×10 and 13×18 cm prints. Set the finished diameter in millimeters from corner to opposite corner, or use **Fit** for the largest size that fits the sheet. Each project remembers this choice. Print uncropped at actual size (100%) on thin, flexible paper. Keep the online Assembly guide open to match each front to its back, crease and tape the sections.

Projects and settings use localStorage. Imported images are copied into IndexedDB. No images are uploaded. Projects belong to this browser and origin. Clearing site data removes them.

## Development

Use Node 24, npm ci, npm run dev, npm test and npm run build. Vite+ emits a static dist directory. The Publish Foldlet workflow tests and builds main, then publishes dist using GitHub Pages Actions. Hash routing keeps deep links on static hosting.

## References

- [Think Maths construction guide](https://think-maths.co.uk/wp-content/uploads/2023/03/hexaflexagons.pdf)
- [Robin Moseley’s trihexaflexagon](https://flexagon.net/flexagons/trihexaflexagon.pdf)
- [Scott Sherman’s Flexagonator](https://github.com/loki3/flexagonator) for pat notation and pinch transformations. See the bundled MIT license.
- Sample photos from Unsplash — [lake](https://images.unsplash.com/photo-1501785888041-af3ef285b470), [desert](https://images.unsplash.com/photo-1509316785289-025f5b846b35), [coast](https://images.unsplash.com/photo-1473116763249-2faaef81ccda), [alpine](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [forest](https://images.unsplash.com/photo-1441974231531-c6227db76b6e), [peak](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b).
