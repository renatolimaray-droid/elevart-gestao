// Service worker do Afinador Elevart — deixa o afinador funcionando sem internet
// depois da primeira visita (guarda a página e a logo no celular).
//
// REGRA DE OURO (Fase 0, corrige o conflito com o App Elevart): este SW só
// apaga caches com o prefixo "afinador-". Nunca apagar os caches dos outros
// apps (ex.: "elevart-app-v5") — o activate antigo apagava TODOS os caches
// exceto o dele e quebrava o offline do App Elevart.
const CACHE = "afinador-elevart-v18";
const FILES = ["afinador.html", "jazz-guitar-academy.html", "jazz-videos.json", "logo-elevart.png", "manifest-afinador.json", "images/icon-afinador.svg", "images/icon-afinador-192.png", "images/icon-afinador-512.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE && k.startsWith("afinador-")).map((k) => caches.delete(k)))
    )
  );
});

self.addEventListener("fetch", (e) => {
  e.respondWith(
    caches.match(e.request).then((cached) => {
      if (cached) return cached;
      return fetch(e.request).then((resp) => {
        // Bancos de samples Jazz (1,3 MB) e Bateria (167 KB): guarda apos o 1o uso p/ offline,
        // sem pesar a instalacao do afinador.
        if (resp.ok && (e.request.url.includes("jazz-samples.js") || e.request.url.includes("bateria-samples.js"))) {
          const copy = resp.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return resp;
      });
    })
  );
});
