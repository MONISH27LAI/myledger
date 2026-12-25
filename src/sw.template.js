// Built by vite.config.ts, which fills in the version and the file list.
const CACHE = "myledger-__VERSION__";
const FILES = __FILES__;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "activate") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => /^(myledger|daybook)-/.test(k) && k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET" || new URL(request.url).origin !== self.location.origin) return;
  const page = new URL(request.url).pathname.endsWith("/privacy/") ? "./privacy/" : "./";
  event.respondWith(
    caches
      .open(CACHE)
      // Hosts that send "Vary: Origin" would otherwise make scripts miss the saved
      // copy, leaving a blank page offline.
      .then((cache) => cache.match(request.mode === "navigate" ? page : request, { ignoreVary: true }))
      .then((cached) => cached ?? fetch(request)),
  );
});
