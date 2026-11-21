/* App shell + recipe images (scope /). Bump CACHE when static assets change materially. */
var CACHE = 'recipes-app-9';
var IMAGE_CACHE = 'recipes-images-v2';
var SHELL = [
  '/app/index.html',
  '/app/app.js',
  '/app/app.css',
  '/app/manifest.webmanifest',
  '/app/icon-192.png',
  '/app/icon-512.png',
  '/app/wake.mp4',
  '/app/sw.js',
  '/sw.js'
];

var RECIPE_IMAGE_RE =
  /^\/(?:Photos\/[^/]+|\d{4}-\d{2}-\d{2}[^/]*\/[^/]+)\.(png|jpe?g)$/i;

function isRecipeImagePath(pathname) {
  try {
    pathname = decodeURIComponent(pathname);
  } catch (e) { /* keep */ }
  return RECIPE_IMAGE_RE.test(pathname);
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE).then(function (cache) { return cache.addAll(SHELL); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.filter(function (k) { return k !== CACHE && k !== IMAGE_CACHE; }).map(function (k) { return caches.delete(k); })
      );
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (isRecipeImagePath(url.pathname)) {
    event.respondWith(recipeImage(req));
    return;
  }

  if (url.pathname.indexOf('/app/') !== 0 && url.pathname !== '/sw.js') return;

  if (req.mode === 'navigate' || url.pathname === '/app' || url.pathname === '/app/') {
    event.respondWith(networkFirst('/app/index.html'));
    return;
  }
  if (url.pathname === '/app/sw.js' || url.pathname === '/sw.js') {
    event.respondWith(fetch(req));
    return;
  }
  event.respondWith(cacheFirst(req));
});

function recipeImage(req) {
  return caches.open(IMAGE_CACHE).then(function (cache) {
    var url = new URL(req.url);
    var refresh = fetch(req).then(function (res) {
      if (res && res.ok) {
        return evictSiblingImageVersions(cache, url).then(function () {
          return cache.put(req, res.clone());
        }).then(function () { return res; });
      }
      return res;
    });
    return cache.match(req).then(function (hit) {
      if (hit) {
        refresh.catch(function () { /* keep the cached image */ });
        return hit;
      }
      return refresh;
    });
  });
}

/** Drop cached copies of the same path with an older ?v= query (replaced file, same name). */
function evictSiblingImageVersions(cache, url) {
  var pathKey = url.origin + url.pathname;
  return cache.keys().then(function (keys) {
    return Promise.all(
      keys.filter(function (key) {
        if (key.url === url.href) return false;
        var u = new URL(key.url);
        return u.origin + u.pathname === pathKey;
      }).map(function (key) { return cache.delete(key); })
    );
  });
}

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

self.addEventListener('push', function (event) {
  var data = {};
  if (event.data) {
    try {
      data = event.data.json();
    } catch (e) {
      data = { title: 'New menu', body: 'New weekly menu' };
    }
  }
  var title = data.title || 'New menu';
  var path = data.url || '/app/menu';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || 'New weekly menu',
    icon: '/app/icon-192.png',
    badge: '/app/icon-192.png',
    tag: data.tag || 'menu',
    data: { url: path }
  }));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var path = (event.notification.data && event.notification.data.url) || '/app/menu';
  var target = new URL(path, self.location.origin).href;
  event.waitUntil(openMenu(target));
});

function openMenu(target) {
  return self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (windowClients) {
    var existing = null;
    for (var i = 0; i < windowClients.length; i++) {
      if (windowClients[i].url.indexOf(self.location.origin) === 0) {
        existing = windowClients[i];
        break;
      }
    }
    if (existing && typeof existing.navigate === 'function') {
      return existing.navigate(target).then(function (client) {
        return client && client.focus ? client.focus() : existing.focus();
      });
    }
    if (self.clients.openWindow) return self.clients.openWindow(target);
    if (existing && existing.focus) return existing.focus();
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
