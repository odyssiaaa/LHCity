const CACHE_NAME = 'lhrp-cache-v2026-12-16-full-refactor';
const STATIC_CACHE = `${CACHE_NAME}-static`;
const RUNTIME_CACHE = `${CACHE_NAME}-runtime`;
const CORE_SHELL_ASSETS = [
  '/',
  '/news',
  '/manifest.webmanifest',
  '/css/style.css',
  '/css/motion.css',
  '/js/shared.js',
  '/js/motion.js',
  '/assets/logo.png',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/assets/apple-touch-icon.png',
  '/assets/logo-fallback.svg',
  '/assets/vehicle-placeholder.svg',
  '/data/site-data.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(CORE_SHELL_ASSETS).catch(() => null))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== STATIC_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

function isBypassPath(pathname) {
  return (
    pathname.startsWith('/api/') ||
    pathname.startsWith('/admin') ||
    pathname.startsWith('/staff') ||
    pathname.startsWith('/news-panel') ||
    pathname.startsWith('/helper')
  );
}

function isNetworkFirstCodeAsset(pathname) {
  return (
    pathname.startsWith('/css/') ||
    pathname.startsWith('/js/') ||
    pathname.endsWith('.css') ||
    pathname.endsWith('.js') ||
    pathname.endsWith('.html')
  );
}

function isMediaOrDataAsset(pathname) {
  return (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/data/') ||
    pathname === '/manifest.webmanifest'
  );
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Network-only / strict network-first without SW caching for live API, OAuth, and protected panels
  if (isBypassPath(url.pathname)) {
    event.respondWith(
      fetch(request).catch(() => {
        if (url.pathname.startsWith('/api/')) {
          return new Response(
            JSON.stringify({ success: false, offline: true, message: 'Koneksi offline. Gagal menghubungi server.' }),
            { status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8' } }
          );
        }
        return caches.match('/') || Response.error();
      })
    );
    return;
  }

  // HTML navigations: Network-First so updates and login state reflect immediately
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && (url.pathname === '/' || url.pathname === '/news' || url.pathname === '/news.html')) {
            const copy = response.clone();
            caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy)).catch(() => null);
          }
          return response;
        })
        .catch(() => caches.match(request).then((cached) => cached || caches.match('/')))
    );
    return;
  }

  // HTML, CSS, and JS: Network-First so UI updates appear immediately without uninstalling PWA
  if (isNetworkFirstCodeAsset(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy)).catch(() => null);
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Media & JSON data: Stale-While-Revalidate for fast perceived load
  if (isMediaOrDataAsset(url.pathname)) {
    event.respondWith(
      caches.open(RUNTIME_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const networkPromise = fetch(request)
            .then((response) => {
              if (response && response.ok) {
                cache.put(request, response.clone()).catch(() => null);
              }
              return response;
            })
            .catch(() => cached);
          return cached || networkPromise;
        })
      )
    );
  }
});
