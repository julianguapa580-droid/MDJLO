/* AsisteMuni · service worker
   Estrategia: shell de la aplicación en caché, datos siempre desde la red. */

const VERSION = 'asiste-muni-v35';
const SHELL_CACHE = `${VERSION}-shell`;
const STATIC_CACHE = `${VERSION}-static`;

const SHELL_ASSETS = [
  '/',
  '/index.html',
  '/app.html',
  '/css/base.css',
  '/css/site.css',
  '/css/app.css',
  '/js/site.js',
  '/js/app.js',
  '/js/theme.js',
  '/js/lib.js',
  '/js/webauthn.js',
  '/js/views/auth.js',
  '/js/views/shared.js',
  '/js/views/dashboard.js',
  '/js/views/attendance.js',
  '/js/views/practitioners.js',
  '/js/views/supervisors.js',
  '/js/views/justifications.js',
  '/js/views/reports.js',
  '/js/views/settings.js',
  '/js/views/profile.js',
  '/icons/icon.svg',
  '/icons/muni-icon.png',
  '/icons/muni-fondo.jpg',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) =>
        Promise.allSettled(SHELL_ASSETS.map((asset) => cache.add(new Request(asset, { cache: 'reload' })))),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => !key.startsWith(VERSION)).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('.apk')) return;
  if (url.pathname.startsWith('/api/')) return;
  if (
    url.pathname === '/favicon.ico' ||
    url.pathname === '/favicon.png' ||
    url.pathname === '/apple-touch-icon.png'
  ) {
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      caches.match(request, { ignoreSearch: false }).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(SHELL_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(async () => {
            if (cached) return cached;
            return (
              (await caches.match(url.pathname === '/' ? '/index.html' : '/app.html')) ||
              (await caches.match('/app.html')) ||
              new Response('Sin conexión. Abre la aplicación cuando tengas internet.', {
                status: 503,
                headers: { 'Content-Type': 'text/plain; charset=utf-8' },
              })
            );
          });
        return cached || network;
      }),
    );
    return;
  }

  const isCode = /\.(css|js|webmanifest)$/.test(url.pathname);

  if (isCode) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const network = fetch(request)
          .then((response) => {
            if (response.ok) {
              const copy = response.clone();
              caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => cached);
        return cached || network;
      }),
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            caches.open(STATIC_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => cached);
      return cached || network;
    }),
  );
});
