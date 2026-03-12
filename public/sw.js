// public/sw.js
const CACHE_VERSION = "v5"; // bump this anytime you ship changes
const STATIC_CACHE = `static-${CACHE_VERSION}`;

const STATIC_ASSETS = [
  "/",                 // index.html (will still be updated via network-first below)
  "/icons/icon-192.svg",
  "/icons/icon-512.svg",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(STATIC_CACHE).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter(k => k !== STATIC_CACHE).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

function isAPI(req) {
  return new URL(req.url).pathname.startsWith("/api/");
}
function isAppCode(req) {
  const p = new URL(req.url).pathname;
  return p === "/app.js" || p === "/style.css" || p === "/index.html";
}

self.addEventListener("fetch", (event) => {
  const { request } = event;

  // Never cache API calls
  if (isAPI(request)) {
    event.respondWith(fetch(request, { cache: "no-store" }).catch(() => new Response("{}", { status: 503 })));
    return;
  }

  // Network-first for app code to avoid stale desktop JS/CSS
  if (isAppCode(request)) {
    event.respondWith(
      fetch(request, { cache: "no-store" })
        .then((res) => {
          const copy = res.clone();
          caches.open(STATIC_CACHE).then((c) => c.put(request, copy));
          return res;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Stale-while-revalidate for other static assets (icons, etc.)
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request).then((res) => {
        const copy = res.clone();
        caches.open(STATIC_CACHE).then((c) => c.put(request, copy));
        return res;
      }).catch(() => cached || Response.error());
      return cached || fetchPromise;
    })
  );
});
