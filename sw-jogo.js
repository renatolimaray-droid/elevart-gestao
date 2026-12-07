// Service worker da Aventura do Explorador — funciona sem internet depois da primeira visita.
const CACHE = "aventura-explorador-v1";
const FILES = ["jogo-explorador.html", "manifest-jogo.json", "images/icon-elevart-192.png", "images/icon-elevart-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    )
  );
});

self.addEventListener("fetch", (e) => {
  e.respondWith(
    caches.match(e.request).then((cached) => cached || fetch(e.request))
  );
});
