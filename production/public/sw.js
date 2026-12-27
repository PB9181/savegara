/* SaveGara service worker — offline shell + installable PWA.
 * Strategy: navigations network-first with cached shell fallback (offline
 * browsing of the app shell); hashed static assets stale-while-revalidate;
 * public deal/category GETs network-first with cache fallback so last-seen
 * deals show offline (labelled by the app's offline banner). Auth, claims,
 * vendor/Nexus and every non-GET request always go to the network — money
 * and account actions are never served from cache. */
const VERSION = "savegara-v20261227-silent-update";
const SHELL = `${VERSION}-shell`;
const RUNTIME = `${VERSION}-runtime`;
const SHELL_URLS = ["/", "/index.html", "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png", "/offline.html"];

self.addEventListener("install", (event) => {
  // Silent auto-update: a new worker activates immediately instead of
  // waiting for every tab to close or for a banner tap. The page reloads
  // once on controllerchange (see PwaTools), so users just see the new
  // version. The SKIP_WAITING message below stays as a fallback for pages
  // still running older code.
  event.waitUntil(
    caches.open(SHELL).then((cache) => cache.addAll(SHELL_URLS)).catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Public catalogue reads: fresh when online, last-seen when offline.
  if (url.pathname === "/api/v1/deals" || url.pathname === "/api/v1/categories" ||
      /^\/api\/v1\/deals\/[^/]+$/.test(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(RUNTIME).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => caches.match(request).then((hit) => hit ??
          new Response(JSON.stringify({ deals: [], offline: true }),
            { headers: { "content-type": "application/json" } }))),
    );
    return;
  }
  // Everything else API/media/documents: network only.
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/media/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone();
          caches.open(SHELL).then((cache) => cache.put("/index.html", copy));
          return res;
        })
        .catch(() => caches.match("/index.html").then((hit) => hit ?? caches.match("/offline.html"))),
    );
    return;
  }

  // Static assets (hashed JS/CSS, icons, contract PDFs): SWR.
  event.respondWith(
    caches.match(request).then((hit) => {
      const network = fetch(request)
        .then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(RUNTIME).then((cache) => cache.put(request, copy));
          }
          return res;
        })
        .catch(() => hit);
      return hit ?? network;
    }),
  );
});
