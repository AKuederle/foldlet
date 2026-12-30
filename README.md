# fotoflex

[fotoflex](https://app.flexagons.de/) is a client-side React app for designing, simulating, and printing 3-, 4-, and 6-face photo hexaflexagons.

## Development

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

- `npm test` runs the model and layout checks.
- `npm run build` builds the static site in `dist/` with Vite+. TanStack Router uses hash history for static hosting.
- [GitHub Actions](.github/workflows/pages.yml) tests and deploys `main` to GitHub Pages.

For browser tests, run `npx playwright install chromium`, then `npm run build && npm run preview`. In another terminal, run `node editor.test.mjs`, `node faces.test.mjs`, `node preview.test.mjs`, `node setup.test.mjs`, `node startup.test.mjs`, `node routing.test.mjs`, and `node thumbnails.test.mjs`. Each accepts a preview URL as its first argument (default `http://localhost:4173/`).

Run `node perf.bench.mjs` against the same preview to measure desktop and CPU-throttled mobile interactions with twelve generated 12 MP photos. It accepts the same URL argument.

## Code map

- [model.js](src/model.js) defines the flexagon variants and fold operations. [render.js](src/render.js) draws the faces and 3D preview.
- [print.js](src/print.js) handles print sizes, sheet layouts, and assembly maps.
- [projects.js](src/projects.js) stores project state in localStorage (`fotoflex.workspace`) and photos in IndexedDB (database `fotoflex`, stores `photos` and `thumbnails`).

## References

- Construction guides from [Think Maths](https://think-maths.co.uk/wp-content/uploads/2023/03/hexaflexagons.pdf) and [Robin Moseley](https://flexagon.net/flexagons/trihexaflexagon.pdf).
- Pat notation and pinch transformations from Scott Sherman’s [Flexagonator](https://github.com/loki3/flexagonator) ([MIT license](public/flexagonator-license.txt)).
- dm Germany print presets from [instant prints](https://foto.dm.de/im-dm-markt/sofortfotos.html) and [lab prints](https://foto.dm.de/fotos/fotoabzuege.html).
- [DM Sans license](public/font-license.txt) and [Lucide icon license](public/icons-license.txt).
- Sample photos from Unsplash ([license](https://unsplash.com/license)) — [lake](https://images.unsplash.com/photo-1501785888041-af3ef285b470), [desert](https://images.unsplash.com/photo-1509316785289-025f5b846b35), [coast](https://images.unsplash.com/photo-1473116763249-2faaef81ccda), [alpine](https://images.unsplash.com/photo-1470770841072-f978cf4d019e), [forest](https://images.unsplash.com/photo-1441974231531-c6227db76b6e), [peak](https://images.unsplash.com/photo-1464822759023-fed622ff2c3b).
