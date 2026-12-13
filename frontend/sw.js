'use strict';

const shell = 'weatherfit-shell-v4';
const paths = [
  '/index.html', '/offline.js', '/icons.js', '/app.js', '/auth.js', '/weather-plan.js',
  '/ai.js', '/products.js', '/modeling.js', '/fit.js', '/model-preview.js', '/style.css', '/auth.css', '/weather-plan.css',
  '/ai.css', '/products.css', '/wardrobe-insights.js', '/wardrobe-insights.css', '/modeling.css', '/fit.css', '/embedded.css', '/assets/favicon.svg',
  '/assets/thumbnail-placeholder.svg'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(shell).then(cache => cache.addAll(paths)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('weatherfit-shell-') && name !== shell) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  const cachePath = url.pathname === '/legacy' ? '/index.html' : url.pathname;
  if (url.origin !== self.location.origin || request.method !== 'GET' || !paths.includes(cachePath)) return;
  event.respondWith((async () => {
    const cache = await caches.open(shell);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);
    try {
      const result = await fetch(request, { signal: controller.signal });
      if (result.ok) return result;
      if (result.status < 500) return result;
    } catch {
      // A trusted, precached application shell can render the saved data.
    } finally { clearTimeout(timeout); }
    return await cache.match(cachePath) || Response.error();
  })());
});
