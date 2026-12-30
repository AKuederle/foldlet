# Foldlet

[Open Foldlet](https://akuederle.github.io/foldlet/)

Create 3-, 4- and 6-face photo hexaflexagons. Select photos, arrange them by dragging the rows or using Alt + arrow keys, and adjust crops. Select the project name to create or rename a project. Switching to fewer faces preserves inactive slots.

The preview supports the standard pinch flex and its inverse from either available set of alternating corners. Drag to tilt and flip to inspect the underside. Different paths can reveal the same wedges in a different arrangement. The preview represents ideal paper hinges and does not model thickness or collision.

For A4 or Letter, print the template and guide single-sided at 100%. For 4×6 or 5×7, export A, B and C as three uncropped JPEG prints. Use thin paper. Glue each front to the matching back and follow the numbered diagram. Print a paper proof before ordering expensive prints.

Projects and settings use localStorage. Imported images are copied into IndexedDB. No images are uploaded. Projects belong to this browser and origin. Clearing site data removes them.

## Development

Use Node 24, npm ci, npm run dev, npm test and npm run build. Vite+ emits a static dist directory. The Publish Foldlet workflow tests and builds main, then publishes dist using GitHub Pages Actions. Hash routing keeps deep links on static hosting.

## References

- [Think Maths construction guide](https://think-maths.co.uk/wp-content/uploads/2023/03/hexaflexagons.pdf)
- [Robin Moseley’s trihexaflexagon](https://flexagon.net/flexagons/trihexaflexagon.pdf)
- [Scott Sherman’s Flexagonator](https://github.com/loki3/flexagonator) for pat notation and pinch transformations. See the bundled MIT license.
- Sample photos from Unsplash — [lake](https://images.unsplash.com/photo-1501785888041-af3ef285b470), [desert](https://images.unsplash.com/photo-1509316785289-025f5b846b35), [coast](https://images.unsplash.com/photo-1473116763249-2faaef81ccda), [alpine](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [forest](https://images.unsplash.com/photo-1441974231531-c6227db76b6e), [peak](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b).
