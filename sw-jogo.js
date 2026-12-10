// Service worker da Aventura do Explorador — funciona sem internet depois da primeira visita.
const CACHE = "aventura-explorador-v6";
const FILES = ["jogo-explorador.html", "manifest-jogo.json", "%C3%8Dcone%20do%20jogo%20192.png", "%C3%8Dcone%20do%20jogo%20512.png"];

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
