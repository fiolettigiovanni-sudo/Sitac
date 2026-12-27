const CACHE_NAME = 'sitac-mappe-operative-V1.36';

const CORE_ASSETS = [
  './',
  './index.html',
  './mappa.html',
  './manifest.json',
  './assets/logo-192.png',
  './css/mappa.css',
  './js/config-simboli.js',
  './js/cloud-eventi.js',
  './js/gps-meteo.js',
  './js/disegno-mappa.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  if (
    url.hostname.includes('tail5dcb8b.ts.net') ||
    url.pathname.startsWith('/eventi/')
  ) {
    return;
  }

  if (
    url.hostname.includes('script.google.com') ||
    url.hostname.includes('open-meteo.com') ||
    url.hostname.includes('open-elevation.com') ||
    url.pathname.includes('/geojson/')
  ) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
          return res;
        })
        .catch(() => caches.match(req))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});