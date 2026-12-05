// Service worker: keeps the app shell offline.
// Network first for every same-origin GET (pages and files), so a deployed update is picked up on the
// next start and a new index.html never runs with an old app.js; the cache is only the offline fallback.
// A page navigation is stored as 'index.html' only when it is an HTML document (not e.g. an opened SVG).
// The browser's own memory cache can still hand an old app.js to a reloaded page before the service worker
// sees the request, so index.html loads css/js as file?v=<N>. On EVERY change in app/: bump CACHE_NAME
// (iber-shell-v<N>) and the same <N> in index.html (test/pwa.test.cjs checks both).
// Product photos (img/products/) are NOT in SHELL: a real catalogue has hundreds of them, and install fetches
// SHELL again on every version. They are cached by the fetch handler below when a page shows them.
'use strict';

var CACHE_NAME = 'iber-shell-v63';
var SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/moloka.js',
  'js/success.js',
  'js/bergman.js',
  'js/bergmansun.js',
  'js/data.js',
  'js/store.js',
  'js/frames.js',
  'js/app.js',
  'img/iber-logo.svg',
  'img/iber-logo-white.svg',
  'img/moloka-logo.png',
  'img/bergman-logo.svg',
  'img/success-logo.png',
  'img/trunique-logo.svg',
  'img/nce-logo.svg',
  'img/mood/moloka-noto-5448.jpg',
  'img/mood/moloka-noto-6275.jpg',
  'img/mood/moloka-noto-6922.jpg',
  'img/mood/success-1.jpg',
  'img/mood/success-2.jpg',
  'img/mood/success-3.jpg',
  'img/mood/bergman-1-sun.jpg',
  'img/mood/bergman-2-korrektion.jpg',
  'img/mood/bergman-3-man.jpg',
  'img/mood/trunique-1.jpg',
  'img/mood/trunique-2.jpg',
  'img/mood/trunique-3.jpg',
  'img/mood/nce-unsere-klassiker.jpg',
  'img/icons/icon-192.png',
  'img/icons/icon-512.png',
  'img/icons/icon-maskable-512.png',
  'img/icons/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      // 'reload' = straight from the server: the host sends long max-age (icons ~120 days), so the default
      // mode could store an old copy from the HTTP cache under the new CACHE_NAME (D8)
      .then(function (cache) {
        return cache.addAll(SHELL.map(function (url) { return new Request(url, { cache: 'reload' }); }));
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) {
          return k.indexOf('iber-shell-') === 0 && k !== CACHE_NAME;
        }).map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

// Only a plain 200 answer is worth keeping: no error page, no 401 from the password prompt,
// and no redirect (a cached redirected response cannot be served to a navigation).
function cacheable(res) {
  return res.ok && res.status === 200 && res.type === 'basic' && !res.redirected;
}

function isHtml(res) {
  return /^text\/html\b/i.test(res.headers.get('Content-Type') || '');
}

self.addEventListener('fetch', function (event) {
  var req = event.request;
  var url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  // The API (BACKEND-3aW) is never touched by the service worker: its answers (CSRF token, later prices and personal data)
  // go straight to the browser and are never kept here - Cache-Control: no-store does not stop cache.put below.
  if (url.pathname === '/api' || url.pathname.indexOf('/api/') === 0) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(function (res) {
          if (cacheable(res) && isHtml(res)) {
            var copy = res.clone();
            event.waitUntil(caches.open(CACHE_NAME).then(function (c) { return c.put('index.html', copy); }));
          }
          return res;
        })
        .catch(function () { return caches.match('index.html'); })
    );
    return;
  }

  event.respondWith(
    // 'no-cache' = ask the server every time (a cheap 304 when unchanged), never a stale HTTP-cache copy
    fetch(req, { cache: 'no-cache' })
      .then(function (res) {
        if (cacheable(res)) {
          var copy = res.clone();
          event.waitUntil(caches.open(CACHE_NAME).then(function (c) { return c.put(req, copy); }));
        }
        return res;
      })
      .catch(function () {
        // index.html asks for css/js with ?v=<N>; SHELL holds them without it
        return caches.match(req, { ignoreSearch: true }).then(function (cached) { return cached || Response.error(); });
      })
  );
});
