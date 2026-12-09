// Service worker do Editor Elevart.
// Cache do shell do editor; a página usa network-first para
// atualizações chegarem; imagens e demais arquivos, cache-first.
var CACHE = 'editor-elevart-v1';
var FILES = [
  'editor.html',
  'manifest-editor.json',
  'logo-elevart.png',
  'images/icon-elevart.svg',
  'images/icon-elevart-192.png',
  'images/icon-elevart-512.png'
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
        return k !== CACHE && k.indexOf('editor-elevart-') === 0;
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
