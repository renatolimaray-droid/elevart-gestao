// Service worker da Universidade Digital — Database & AI.
// Cache do shell; a página usa network-first para atualizações
// chegarem; demais arquivos, cache-first.
var CACHE = 'universidade-digital-v23';
var FILES = [
  'universidade-digital.html', 'universidade-futuro.html', 'trajetoria-tecnologica.html',
  'progresso-nuvem.js', 'video-privado.js', 'miniplayer.js',
  'universidade-venda.js'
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
      return Promise.all(keys.map(function (key) {
        if (key.indexOf('universidade-digital-') === 0 && key !== CACHE) {
          return caches.delete(key);
        }
      }));
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var isPage = req.mode === 'navigate' ||
    req.url.indexOf('universidade-digital.html') !== -1;
  if (isPage) {
    // network-first: atualização chega; sem rede, usa o cache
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
    event.respondWith(
      caches.match(req).then(function (cached) {
        return cached || fetch(req);
      })
    );
  }
});
