declare const self: ServiceWorkerGlobalScope & { assets: string[]; version: string };
// The production build supplies only the static shell. Never intercept provider traffic.
const shell = self.assets.map((path) => new URL(path, self.registration.scope).href);
const cacheName = "fotoflex-shell-" + self.version;
self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shell)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("fotoflex-shell-") && key !== cacheName)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (request.mode === "navigate") {
    if (url.origin !== self.location.origin) return;
    url.pathname = "/index.html";
    url.search = "";
  }
  if (!shell.includes(url.href)) return;
  event.respondWith(
    caches.open(cacheName).then(async (cache) => {
      if (request.mode === "navigate") {
        try {
          return await fetch(request);
        } catch {
          /* use the matching shell offline */
        }
      }
      return (await cache.match(url.href)) ?? fetch(request);
    }),
  );
});
export type {};
