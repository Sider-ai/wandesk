// Each installed worker belongs to one hosted application's origin and path.
const scope = new URL(self.registration.scope).pathname;
const cacheName = "wandesk-app-assets";
const pointer = scope + ".offline-release";
const pinned = (path) => path.startsWith(scope) && /^r\/[a-f0-9]{64}\//.test(path.slice(scope.length));
const isRuntime = (path) => /\/runtime\/(?:wandesk-(?:sdk|run)\.js|locales\/[a-zA-Z-]+\.json)$/.test(path);
self.addEventListener("install", (event) => event.waitUntil(self.skipWaiting()));
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

async function pruneOldRuntime(cache, pathname, keepKey) {
  const keys = await cache.keys();
  for (const req of keys) {
    const u = new URL(req.url);
    if (u.pathname === pathname && u.pathname + u.search !== keepKey) {
      await cache.delete(req);
    }
  }
}

async function cacheAsset(cache, key, { networkFirst = false } = {}) {
  const parsed = new URL(key, self.location);
  if (!networkFirst) {
    const saved = await cache.match(key);
    if (saved) return saved;
  }
  try {
    const response = await fetch(key, { credentials: "omit", cache: networkFirst ? "no-cache" : "default" });
    if (response.ok && !response.redirected) {
      await cache.put(key, response.clone());
      if (isRuntime(parsed.pathname)) {
        await pruneOldRuntime(cache, parsed.pathname, key);
      }
    }
    return response;
  } catch (err) {
    const fallback = await cache.match(key);
    if (fallback) return fallback;
    throw err;
  }
}

self.addEventListener("message", (event) => {
  if (event.data?.type !== "visited" || !event.source?.url) return;
  const page = new URL(event.source.url);
  if (page.origin !== self.location.origin || !pinned(page.pathname)) return;
  const release = page.pathname.slice(0, scope.length + 67);
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      const paths = new Set([page.pathname, ...event.data.paths]);
      for (const path of paths) {
        if (typeof path !== "string") continue;
        const resolved = new URL(path, self.location);
        const key = resolved.pathname + resolved.search;
        if (
          resolved.origin === self.location.origin &&
          resolved.pathname.startsWith(release) &&
          key === path
        ) {
          const networkFirst = isRuntime(resolved.pathname) && !resolved.searchParams.has("v");
          if (!(await cacheAsset(cache, key, { networkFirst })).ok) return;
        }
      }
      await cache.put(pointer, new Response(release));
    })(),
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== "GET" ||
    url.origin !== self.location.origin ||
    !url.pathname.startsWith(scope) ||
    request.headers.has("range")
  )
    return;
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request, {cache:"no-store"}).catch(async () => {
        const cache = await caches.open(cacheName);
        if (pinned(url.pathname)) return await cache.match(url.pathname) || Response.error();
        const entry = await cache.match(pointer);
        if (!entry) return Response.error();
        const dest = new URL((await entry.text()) + url.pathname.slice(scope.length), url.origin);
        dest.search = url.search;
        return Response.redirect(dest.href, 302);
      }),
    );
  } else if (pinned(url.pathname)) {
    const key = url.pathname + url.search;
    const networkFirst = isRuntime(url.pathname) && !url.searchParams.has("v");
    event.respondWith(caches.open(cacheName).then((cache) => cacheAsset(cache, key, { networkFirst })));
  }
});
