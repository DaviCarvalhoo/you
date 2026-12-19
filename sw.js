/* Service worker simples do controle: network-first com cache de reserva. */
var CACHE = 'telao-v8';
var SHELL = [
  'controle.html',
  'app-controle.js',
  'links.js',
  'manifest.webmanifest',
  'icon.svg',
  'icon-192.png',
  'icon-512.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE)
      .then(function (c) {
        return Promise.all(SHELL.map(function (url) {
          return c.add(url).catch(function () { /* arquivo opcional ausente */ });
        }));
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys()
      .then(function (chaves) {
        return Promise.all(chaves.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
      .then(function (resp) {
        if (resp && resp.ok && SHELL.some(function (p) { return url.pathname.endsWith('/' + p); })) {
          var copia = resp.clone();
          caches.open(CACHE).then(function (c) { c.put(url.pathname, copia); });
        }
        return resp;
      })
      .catch(function () {
        return caches.match(url.pathname).then(function (r) {
          return r || caches.match(req, { ignoreSearch: true });
        });
      })
  );
});
