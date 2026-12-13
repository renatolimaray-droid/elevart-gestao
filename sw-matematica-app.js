// Service worker do aplicativo unificado Matemática Brutal (aluno + escola).
// Cache do shell das duas portas + das páginas dos dois sistemas.
// HTML usa network-first (atualizações chegam); demais arquivos, cache-first.
// No activate, apaga SOMENTE caches antigos deste app (prefixo
// "matematica-app-") — nunca os caches dos outros aplicativos.
// Só intercepta GET da mesma origem — nada de API/Supabase é tocado.
var CACHE = 'matematica-app-v7';
var FILES = [
  'matematica.html',
  'manifest-matematica-app.json',
  'matematica-brutal.html',
  'escola-matematica.html',
  'central.html',
  'progresso-nuvem.js',
  'guia-escola.js',
  'images/logo-matematica-v2.svg'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return cache.addAll(FILES);
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) {
        return k !== CACHE && k.indexOf('matematica-app-') === 0;
      }).map(function (k) {
        return caches.delete(k);
      }));
    })
  );
  self.clients.claim();
});

function isHtml(request) {
  var url = new URL(request.url);
  return url.pathname.endsWith('.html') || url.pathname.endsWith('/');
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (isHtml(req)) {
    // HTML: rede primeiro, cache como reserva (offline).
    event.respondWith(
      fetch(req).then(function (res) {
        var copy = res.clone();
        caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
        return res;
      }).catch(function () {
        return caches.match(req);
      })
    );
  } else {
    // Demais arquivos: cache primeiro, rede como reserva.
    event.respondWith(
      caches.match(req).then(function (cached) {
        if (cached) return cached;
        return fetch(req).then(function (res) {
          var copy = res.clone();
          caches.open(CACHE).then(function (cache) { cache.put(req, copy); });
          return res;
        });
      })
    );
  }
});
