# Foldlet

Turn your photos into a **hexaflexagon**, a paper hexagon that folds open to reveal hidden pictures. Design three, four, or six faces in your browser, try the folds in 3D, and print the pieces at home or at a photo lab.

**[Open Foldlet](https://akuederle.github.io/foldlet/)** · No account required. Your photos stay on your device.

![Foldlet showing a mountain lake across six triangles, with the faces on the left and project photos on the right](docs/editor.jpg)

## Try a fold

The sample project is ready to fold. Open **3D preview** and choose **Flip over** to see the back. Flip it back, then choose **Fold forward** to reveal a third picture. Drag the hexagon to see how the triangles meet.

## Make your own

1. **Choose your faces.** In **Design**, open **…** beside **Faces**. Pick a variant and drag the faces into order. The first 3, 4, or 6 appear in the preview and on the printout. You can keep editing the gray faces and move them back into the active set later.
2. **Add your photos.** Choose **Add photos** to build a project library. Select a sample face and choose **Replace** to use your own picture. Choose **Edit** to pan, zoom, and rotate it inside the cutout.
3. **Mix pictures on a face.** Choose **Ungroup** to edit triangles individually. To span several triangles with one picture, long-press or Shift-click a triangle, select the others, then choose **Select photo**. Use **Select all** for a whole face.
4. **Check the folds.** Try different paths in **3D preview**. The same triangles can meet in a different order, so check where important details land before printing.

## Print and assemble

In **Print**, choose a paper or photo size. The finished diameter runs from one corner of the hexagon to the opposite corner. Choose **Fit** for the largest size on one sheet, or enter a diameter in millimeters. For larger designs, Foldlet distributes the strips across multiple sheets.

- **Home printer** — Choose **Print / Save PDF**. Print one-sided at **100%** on thin, flexible paper. Turn off scaling, headers, and footers.
- **Photo lab** — Download the **JPEG** or unzip **JPEGs (ZIP)** for multiple prints. Order the matching size with cropping turned off. The size menu includes presets for [dm instant prints](https://foto.dm.de/im-dm-markt/sofortfotos.html) and [dm lab prints](https://foto.dm.de/fotos/fotoabzuege.html).

**Before cutting**, open the **Assembly guide** in Foldlet. Match the small numbers beside the triangles to the map while the labels are still attached. A prime mark (′) identifies a back. The orange dots on the map show which corners meet at the center. Follow the guide to crease and join the pieces.

## Where projects are saved

Open the project name in the top bar to create, rename, or switch projects. Foldlet saves projects and settings in localStorage and imported photos in IndexedDB. They belong to the browser profile and site address you used. Clearing site data removes them.

Deleting a face keeps its photos in the library. Deleting a photo from the library clears every triangle that uses it, including on inactive faces. Your original file stays on your device.

## Run locally

Foldlet is a client-side React app built with TanStack Router and Vite+. Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Run `npm test` for the model checks. To run the browser tests, start a production preview.

```sh
npx playwright install chromium
npm run build
npm run preview
```

In a second terminal, run the following commands. If the preview uses a port other than 4173, pass its URL as an argument to each script.

```sh
node editor.test.mjs
node faces.test.mjs
node preview.test.mjs
node routing.test.mjs
```

The build produces a static `dist/` directory. Hash routing lets you host it without server-side redirects. The [GitHub Pages workflow](.github/workflows/pages.yml) tests, builds, and publishes pushes to `main`.

## References

- [Think Maths construction guide](https://think-maths.co.uk/wp-content/uploads/2023/03/hexaflexagons.pdf)
- [Robin Moseley’s trihexaflexagon](https://flexagon.net/flexagons/trihexaflexagon.pdf)
- [Scott Sherman’s Flexagonator](https://github.com/loki3/flexagonator) for pat notation and pinch transformations. See the [bundled MIT license](public/flexagonator-license.txt).
- Sample photos from Unsplash — [lake](https://images.unsplash.com/photo-1501785888041-af3ef285b470), [desert](https://images.unsplash.com/photo-1509316785289-025f5b846b35), [coast](https://images.unsplash.com/photo-1473116763249-2faaef81ccda), [alpine](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [forest](https://images.unsplash.com/photo-1441974231531-c6227db76b6e), [peak](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b).
