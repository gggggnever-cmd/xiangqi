/* sw.js - offline play once loaded. GPL-3.0-or-later. Bump VERSION on every release.
   Other games share this site (gggggnever-cmd.github.io), so only delete caches named xiangqi-*. */
const VERSION = "xiangqi-0.2.0";
const FILES = [
  "./", "index.html", "manifest.webmanifest", "src/style.css", "src/app.js", "src/game.js",
  "src/engine-worker.js", "vendor/xqwlight/position.js", "vendor/xqwlight/search.js",
  "vendor/xqwlight/book.js", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png"
];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("xiangqi-") && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, { ignoreSearch: e.request.mode === "navigate" }).then((hit) => hit || fetch(e.request).then((res) => {
    // Keep the piece font for offline play too.
    if (res.ok && /fonts\.(googleapis|gstatic)\.com/.test(e.request.url)) {
      const copy = res.clone();
      caches.open(VERSION).then((c) => c.put(e.request, copy));
    }
    return res;
  })));
});
