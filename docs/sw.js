// Praisfuuss als Web-App: immer zuerst das Netz (aktuelle Preise), ohne Netz die gespeicherte Kopie.
const CACHE = "praisfuuss-v1";
const SHELL = ["./", "index.html", "style.css", "app.js", "synonyme.js", "qrcode.js", "icon.svg", "manifest.webmanifest",
  "data/products.json", "data/history.json", "data/meta.json", "data/flyers.json"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // GitHub, Open Food Facts usw. direkt
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html")))
  );
});
