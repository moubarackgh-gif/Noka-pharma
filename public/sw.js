// NokaPharma Service Worker v2.4.0
// Versioned static + runtime stale-while-revalidate cache + push notifications.
// STRICT SECURITY: NEVER caches /api/*, Firestore, Firebase Auth/Storage, or medical documents.
const CACHE_VERSION = 'v2.4.0';
const CACHE_NAME = `nokapharma-static-${CACHE_VERSION}`;
const RUNTIME_CACHE_NAME = `nokapharma-runtime-${CACHE_VERSION}`;
const MAX_RUNTIME_ENTRIES = 80;

const STATIC_ASSETS = [
  '/',
  '/icon.svg',
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/manifest.webmanifest',
];

const ALLOWED_FONT_ORIGINS = [
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
];

async function trimRuntimeCache() {
  try {
    const cache = await caches.open(RUNTIME_CACHE_NAME);
    const keys = await cache.keys();
    if (keys.length <= MAX_RUNTIME_ENTRIES) return;
    const excess = keys.length - MAX_RUNTIME_ENTRIES;
    await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
  } catch {
    // Ignore cache trimming errors
  }
}

async function clearAllNokaPharmaCaches() {
  try {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith('nokapharma-'))
        .map((key) => caches.delete(key))
    );
  } catch {
    // Ignore cache clearing errors
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => undefined)
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter(
              (key) =>
                (key.startsWith('nokapharma-static-') && key !== CACHE_NAME) ||
                (key.startsWith('nokapharma-runtime-') && key !== RUNTIME_CACHE_NAME)
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;

  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }

  if (event.data.type === 'CLEAR_CACHES') {
    const replyPort = event.ports && event.ports[0];
    event.waitUntil(
      clearAllNokaPharmaCaches().then(() => {
        if (replyPort) {
          replyPort.postMessage({ ok: true });
        }
      })
    );
    return;
  }

  if (event.data.type === 'SHOW_NOTIFICATION' && event.data.title) {
    event.waitUntil(
      self.registration.showNotification(String(event.data.title), {
        body: String(event.data.body || ''),
        icon: '/pwa-192x192.png',
        badge: '/icon.svg',
        tag: event.data.tag ? String(event.data.tag) : undefined,
        data: { url: event.data.url || '/' },
      })
    );
  }
});

// Handle real server-pushed Web Push payloads when configured
self.addEventListener('push', (event) => {
  let payload = {
    title: 'NokaPharma',
    body: 'Vous avez une nouvelle notification.',
    url: '/',
    tag: 'nokapharma-alert',
  };
  try {
    if (event.data) {
      const parsed = event.data.json();
      payload = {
        title: parsed.title || payload.title,
        body: parsed.body || payload.body,
        url: parsed.url || '/',
        tag: parsed.tag || payload.tag,
      };
    }
  } catch {
    if (event.data) {
      payload.body = event.data.text();
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/pwa-192x192.png',
      badge: '/icon.svg',
      tag: payload.tag,
      data: { url: payload.url },
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || '/';
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientsArr) => {
      for (const client of clientsArr) {
        if ('focus' in client) {
          client.focus();
          return undefined;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  const isSameOrigin = url.origin === self.location.origin;
  const isAllowedFont = ALLOWED_FONT_ORIGINS.includes(url.origin);

  // Strictly bypass API calls, auth, Firestore, Storage, and Vite dev endpoints
  if (
    (!isSameOrigin && !isAllowedFont) ||
    (isSameOrigin &&
      (url.pathname.startsWith('/api/') ||
        url.pathname.startsWith('/@') ||
        url.pathname.startsWith('/src/') ||
        url.pathname.startsWith('/node_modules/')))
  ) {
    return;
  }

  // Network-first for HTML navigations so users always receive fresh releases, with offline fallback
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && isSameOrigin) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/', clone)).catch(() => undefined);
          }
          return res;
        })
        .catch(() => caches.match('/').then((res) => res || Response.error()))
    );
    return;
  }

  // Cache-first for core versioned static brand assets
  if (isSameOrigin && STATIC_ASSETS.includes(url.pathname)) {
    event.respondWith(
      caches.match(req).then((cached) => {
        if (cached) return cached;
        return fetch(req).then((res) => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, clone)).catch(() => undefined);
          }
          return res;
        });
      })
    );
    return;
  }

  // Stale-while-revalidate for built app assets (/assets/*) and Google Fonts
  const isCacheableRuntimeAsset =
    isAllowedFont ||
    (isSameOrigin &&
      (url.pathname.startsWith('/assets/') ||
        /\.(?:js|css|png|jpg|jpeg|webp|svg|woff2?)$/i.test(url.pathname)));

  if (isCacheableRuntimeAsset) {
    event.respondWith(
      caches.open(RUNTIME_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((res) => {
            if (res.ok) {
              cache
                .put(req, res.clone())
                .then(() => trimRuntimeCache())
                .catch(() => undefined);
            }
            return res;
          })
          .catch(() => undefined);

        if (cached) {
          event.waitUntil(networkPromise);
          return cached;
        }
        const netRes = await networkPromise;
        return netRes || Response.error();
      })
    );
  }
});
