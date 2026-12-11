// Service worker da Escola Matemática Brutal — funciona sem internet depois da primeira visita.
const CACHE = "escola-matematica-v6";
const FILES = ["escola-matematica.html", "manifest-escola.json", "images/icon-matematica.svg", "images/icon-escola-192.png", "images/icon-escola-512.png", "avaliacoes-1ano.json", "avaliacoes-2ano.json", "avaliacoes-3ano.json", "avaliacoes-4ano.json", "avaliacoes-5ano.json"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});

// Apaga somente caches antigos DESTE app — nunca os dos outros.
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE && k.indexOf("escola-matematica-") === 0).map((k) => caches.delete(k)))
    )
  );
});

self.addEventListener("fetch", (e) => {
  e.respondWith(
    caches.match(e.request).then((cached) => cached || fetch(e.request))
  );
});
