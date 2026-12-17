// Service worker do App Elevart (shell único).
// Cache do shell + das páginas dos módulos. As páginas HTML usam
// network-first (para atualizações chegarem); imagens e demais
// arquivos usam cache-first com volta para a rede.
// Só intercepta GET da mesma origem — nada do Supabase/API é tocado.
var CACHE = 'elevart-app-v18';
var FILES = [
  'app.html',
  'manifest-app.json',
  'logo-elevart.png',
  'images/icon-elevart.svg',
  'images/icon-elevart-192.png',
  'images/icon-elevart-512.png',
  'index.html',
  'afinador.html',
  'jazz-guitar-academy.html',
  'evolucao-norte.html',
  'matematica.html',
  'manifest-matematica-app.json',
  'matematica-brutal.html',
  'escola-matematica.html',
  'editor.html',
  'jogo-explorador.html',
  'miniplayer.js',
  'video-privado.js'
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
        return k !== CACHE && k.indexOf('elevart-app-') === 0;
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
