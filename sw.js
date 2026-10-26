/* App-shell cache for /app. Bump CACHE when static assets change materially. */
var CACHE = 'recipes-app-2';
var SHELL = [
  '/app/index.html',
  '/app/app.js',
  '/app/app.css',
  '/app/manifest.webmanifest',
  '/app/icon-192.png',
  '/app/icon-512.png',
  '/app/sw.js'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.indexOf('/app/') !== 0) return;

  if (req.mode === 'navigate' || url.pathname === '/app' || url.pathname === '/app/') {
    event.respondWith(networkFirst('/app/index.html'));
    return;
  }
  if (url.pathname === '/app/sw.js') {
    event.respondWith(fetch(req));
    return;
  }
  event.respondWith(cacheFirst(req));
});

function cacheFirst(req) {
  return caches.match(req).then(function (hit) {
    if (hit) return hit;
    return fetch(req).then(function (res) {
      if (res && res.ok) {
        var copy = res.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return res;
    });
  });
}

function networkFirst(fallbackUrl) {
  return fetch(fallbackUrl, { cache: 'no-store' }).then(function (res) {
    if (res && res.ok) {
      var copy = res.clone();
      caches.open(CACHE).then(function (c) { c.put(fallbackUrl, copy); });
    }
    return res;
  }).catch(function () {
    return caches.match(fallbackUrl);
  });
}
