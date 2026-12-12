// Service worker da Aventura do Explorador — funciona sem internet depois da primeira visita.
const CACHE = "aventura-explorador-v18";
const FILES = ["jogo-explorador.html", "manifest-jogo.json", "%C3%8Dcone%20do%20jogo%20192.png", "%C3%8Dcone%20do%20jogo%20512.png", "musica-renato.mp3"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      // FASE 9: só apaga caches "aventura-explorador-*" — nunca os caches dos
      // outros apps (App Elevart, Afinador...), mesma regra de ouro do sw.js.
      Promise.all(keys.filter((k) => k !== CACHE && k.startsWith("aventura-explorador-")).map((k) => caches.delete(k)))
    )
  );
});

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;
  // HTML: rede primeiro (atualizacao chega na hora), cache so offline.
  // Cache-first aqui prendia o jogo numa versao velha (2026-12-12).
  if (url.pathname.endsWith(".html") || url.pathname.endsWith("/")) {
    e.respondWith(
      fetch(e.request).then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      }).catch(() => caches.match(e.request))
    );
  } else {
    e.respondWith(
      caches.match(e.request).then((cached) => cached || fetch(e.request))
    );
  }
});
