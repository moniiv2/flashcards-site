const CACHE_VERSION = 'flashlearn-v2.0.0';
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
  '/icons.js',
  '/pwa-icons/icon-192.png',
  '/pwa-icons/icon-512.png',
  '/src/styles/tokens.css',
  '/src/styles/base.css',
  '/src/styles/components.css',
  '/src/styles/shell.css',
  '/src/styles/study.css',
  '/src/services/storageService.js',
  '/src/services/authService.js',
  '/src/services/pdfService.js',
  '/src/services/aiService.js',
  '/src/services/pwaService.js',
  '/src/ui/appShell.js',
  '/src/ui/states.js',
  '/src/ui/pdfPreviewModal.js',
  '/src/ui/generationPanel.js',
  '/src/pages/landing.js',
  '/src/pages/auth.js',
  '/src/pages/dashboard.js',
  '/src/pages/library.js',
  '/src/pages/upload.js',
  '/src/pages/flashcards.js',
  '/src/pages/quiz.js',
  '/src/pages/results.js',
  '/src/pages/settings.js',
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

  // Never intercept or fake API calls or external Google OAuth endpoints
  if (
    url.origin !== self.location.origin ||
    url.pathname.startsWith('/api/')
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

  // Stale-while-revalidate for static assets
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
