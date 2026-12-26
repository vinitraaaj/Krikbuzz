/* Offline app shell only. Authenticated API responses and secrets are never cached. */
const CACHE = 'krikbuzz-shell-v11';
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      const response = await fetch('/', { cache: 'reload' });
      if (!response.ok) throw new Error('App shell is unavailable');
      const html = await response.clone().text();
      // Capture hashed Vite assets on the first visit, before the worker controls
      // the page. Merely caching assets as they are requested misses this visit.
      const assets = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
        .map((match) => new URL(match[1], self.location.origin))
        .filter(
          (url) =>
            url.origin === self.location.origin &&
            (url.pathname.startsWith('/assets/') ||
              url.pathname === '/icon.svg' ||
              url.pathname === '/manifest.webmanifest'),
        )
        .map((url) => url.href);
      await cache.put('/', response);
      // Normalize before deduplication: Cache.addAll rejects duplicate request
      // URLs even when one was written relatively and the other absolutely.
      const precache = [
        '/india.svg',
        '/australia.svg',
        '/barlow.ttf',
        '/arena.svg',
        '/icon.svg?v=6',
        '/manifest.webmanifest',
        ...assets,
      ].map((asset) => new URL(asset, self.location.origin).href);
      await cache.addAll([...new Set(precache)]);
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('krikbuzz-shell-') && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/ws')
  )
    return;
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const copy = response.clone();
            void caches.open(CACHE).then((cache) => cache.put('/', copy));
          }
          return response;
        })
        .catch(() => caches.match('/')),
    );
    return;
  }
  event.respondWith(
    caches.match(request).then((cached) => {
      const network = fetch(request).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          void caches.open(CACHE).then((cache) => cache.put(request, copy));
        }
        return response;
      });
      if (cached) {
        void network.catch(() => {});
        return cached;
      }
      return network;
    }),
  );
});

// Browser push wakes this worker even with no Krikbuzz window open.
self.addEventListener('push', (event) => {
  const data = event.data?.json();
  if (!Number.isSafeInteger(data?.seq) || typeof data.body !== 'string') return;
  event.waitUntil(
    self.registration.showNotification('WICKET · Krikbuzz Live', {
      body: data.body,
      icon: '/icon.svg?v=6',
      tag: 'wicket-' + data.seq,
      data: { seq: data.seq },
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const match = windows.find((client) => new URL(client.url).origin === self.location.origin);
      if (match) return match.focus();
      return self.clients.openWindow('/');
    })(),
  );
});
