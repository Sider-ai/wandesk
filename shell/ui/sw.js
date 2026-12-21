const cacheName = "wandesk-shell-BUILD_ID";
const shellFiles = BUILD_FILES;
self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(cacheName).then((cache) => cache.addAll(shellFiles)));
});
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("wandesk-shell-") && key !== cacheName)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  if (event.request.mode === "navigate" && (["/", "/index.html"].includes(url.pathname) || url.pathname.startsWith("/app/"))) {
    event.respondWith(
      fetch(event.request).catch(async () => await (await caches.open(cacheName)).match("/index.html")),
    );
  } else if (shellFiles.includes(url.pathname)) {
    event.respondWith(
      caches.open(cacheName).then(async (cache) => (await cache.match(url.pathname)) || fetch(event.request)),
    );
  }
});
