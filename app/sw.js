// Service worker: keeps the app shell offline.
// Pages: network first, cached index.html when offline. Other same-origin files: cached copy first,
// refreshed in the background (stale-while-revalidate). Bump CACHE_NAME when SHELL changes.
'use strict';

var CACHE_NAME = 'iber-shell-v1';
var SHELL = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/data.js',
  'js/store.js',
  'js/frames.js',
  'js/app.js',
  'img/iber-logo.svg',
  'img/iber-logo-white.svg',
  'img/iber-wordmark.svg',
  'img/icons/icon-192.png',
  'img/icons/icon-512.png',
  'img/icons/icon-maskable-512.png',
  'img/icons/apple-touch-icon.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) { return cache.addAll(SHELL); })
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

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then(function (res) {
          var copy = res.clone();
          if (res.ok) caches.open(CACHE_NAME).then(function (c) { c.put('index.html', copy); });
          return res;
        })
        .catch(function () { return caches.match('index.html'); })
    );
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then(function (cache) {
      return cache.match(req).then(function (cached) {
        var update = fetch(req)
          .then(function (res) {
            if (res.ok) cache.put(req, res.clone());
            return res;
          })
          .catch(function () { return cached || Response.error(); });
        if (cached) {
          event.waitUntil(update);
          return cached;
        }
        return update;
      });
    })
  );
});
