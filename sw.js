// Service worker do Afinador Elevart — deixa o afinador funcionando sem internet
// depois da primeira visita (guarda a página e a logo no celular).
const CACHE = "afinador-elevart-v2";
const FILES = ["afinador.html", "logo-elevart.png", "manifest-afinador.json", "images/icon-afinador.svg"];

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
