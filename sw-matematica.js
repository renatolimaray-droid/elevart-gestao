// Service worker do Matemática Brutal — funciona sem internet depois da primeira visita.
const CACHE = "matematica-brutal-v20";
const FILES = ["matematica-brutal.html", "ingles.html", "central.html", "progresso-nuvem.js", "video-privado.js", "miniplayer.js", "guia-escola.js", "manifest-matematica.json", "images/logo-matematica-v2.svg"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});

// Apaga somente caches antigos DESTE app — nunca os dos outros.
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE && k.indexOf("matematica-brutal-") === 0).map((k) => caches.delete(k)))
    )
  );
});

self.addEventListener("fetch", (e) => {
  e.respondWith(
    caches.match(e.request).then((cached) => cached || fetch(e.request))
  );
});
