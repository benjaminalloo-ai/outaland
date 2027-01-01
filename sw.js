/* Service Worker — Outaland (Écho Sauvage) */
const CACHE_NAME = 'outaland-cache-v3.12.0';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './version.json',
  './icon-192.png',
  './icon-512.png'
];
const CRITICAL_CDN = [
  'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(async (cache) => {
      await cache.addAll(APP_SHELL).catch(() => {});
      await Promise.all(
        CRITICAL_CDN.map((u) =>
          fetch(u, { mode: 'cors' })
            .then((res) => (res && (res.ok || res.type === 'opaque') ? cache.put(u, res) : null))
            .catch(() => {})
        )
      );
    })
  );
  // Ne pas forcer skipWaiting() automatiquement :
  // on attend le clic de l'utilisateur sur le pop-up "Mettre à jour".
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.map((key) => (key !== CACHE_NAME ? caches.delete(key) : Promise.resolve()))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('message', (event) => {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  } else if (event.data.type === 'CLEAR_CACHE') {
    event.waitUntil(
      caches.keys().then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
    );
  }
});

function fetchWithTimeout(req, opts, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(req, Object.assign({}, opts, { signal: controller.signal })).finally(() => clearTimeout(timer));
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);

  // Ne jamais intercepter ni mettre en cache la signalisation WebRTC PeerJS
  if (url.hostname.includes('peerjs.com') || url.pathname.includes('/peerjs/')) {
    return;
  }

  // Toujours aller sur le réseau pour vérifier les nouvelles versions (jamais de cache figé)
  if (url.pathname.endsWith('/version.json') || url.pathname.endsWith('/sw.js')) {
    event.respondWith(
      fetchWithTimeout(req, { cache: 'no-store' }, 4000).catch(() => caches.match(req))
    );
    return;
  }

  // Stratégie Network-First rapide (timeout 4 s) pour les documents HTML afin de lancer vite hors ligne
  if (req.mode === 'navigate' || (req.headers.get('accept') || '').includes('text/html')) {
    event.respondWith(
      fetchWithTimeout(req, { cache: 'no-cache' }, 4000)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match('./index.html').then((r) => r || caches.match('./')))
    );
    return;
  }

  // Cache-First avec mise en cache dynamique pour les icônes, manifest et scripts CDN
  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && (res.ok || res.type === 'opaque')) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
