const CACHE_VERSION = 'flashlearn-v3.0.0';
const APP_SHELL_ASSETS = [
  '/',
  '/index.html',
  '/auth.html',
  '/dashboard.html',
  '/library.html',
  '/upload.html',
  '/flashcards.html',
  '/quiz.html',
  '/results.html',
  '/settings.html',
  '/offline.html',
  '/manifest.webmanifest',
  '/icons.ts',
  '/pwa-icons/icon-192.png',
  '/pwa-icons/icon-512.png',
  '/src/styles/tokens.css',
  '/src/styles/base.css',
  '/src/styles/components.css',
  '/src/styles/shell.css',
  '/src/styles/study.css',
  '/src/services/storageService.ts',
  '/src/services/firebase.ts',
  '/src/services/authService.ts',
  '/src/services/pdfService.ts',
  '/src/services/aiService.ts',
  '/src/services/pwaService.ts',
  '/src/ui/appShell.ts',
  '/src/ui/states.ts',
  '/src/ui/pdfPreviewModal.ts',
  '/src/ui/generationPanel.ts',
  '/src/pages/landing.ts',
  '/src/pages/auth.ts',
  '/src/pages/dashboard.ts',
  '/src/pages/library.ts',
  '/src/pages/upload.ts',
  '/src/pages/flashcards.ts',
  '/src/pages/quiz.ts',
  '/src/pages/results.ts',
  '/src/pages/settings.ts',
  '/vendor/pdfjs/pdf.min.mjs',
  '/vendor/pdfjs/pdf.worker.min.mjs'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION).then((cache) => cache.addAll(APP_SHELL_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_VERSION).map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept API calls, runtime Firebase config, or external origins
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/') ||
    url.pathname === '/firebase-applet-config.json'
  ) {
    return;
  }

  // Network-first for HTML navigations with cache + offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(request, { ignoreSearch: true });
          return cached || caches.match('/offline.html');
        })
    );
    return;
  }

  // Network-first for app modules so updates take effect immediately on reload
  if (url.pathname.startsWith('/src/') || url.pathname === '/icons.ts') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Stale-while-revalidate for static vendor/image assets
  event.respondWith(
    caches.match(request).then((cached) => {
      const fetchPromise = fetch(request)
        .then((response) => {
          if (response && response.status === 200) {
            const clone = response.clone();
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, clone));
          }
          return response;
        })
        .catch(() => cached);

      return cached || fetchPromise;
    })
  );
});
