// Network first, so a new deploy shows at once. The cache only covers going offline.
// Songs and API calls are never cached.
const CACHE = "freesong-v33";
const SHELL = ["/", "/download", "/static/style.css", "/static/app.js", "/static/setup.js", "/static/pwa.js", "/static/icon-192.png", "/static/logo.png"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin || !SHELL.includes(url.pathname)) return;
  e.respondWith(fetch(e.request).then((res) => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(url.pathname, copy)));
    }
    return res;
  }).catch(() => caches.match(url.pathname)));
});

self.addEventListener("notificationclick", (e) => {
  if (e.notification.tag !== "eva-like") return;
  const id = e.notification.data?.id;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
    if (e.action === "like") return list.forEach((c) => c.postMessage({ type: "like", id }));
    e.notification.close();
    return list.length ? list[0].focus() : self.clients.openWindow("/");
  }));
});
