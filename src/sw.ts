/// <reference lib="webworker" />
import { clientsClaim } from 'workbox-core';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
};
precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();
registerRoute(
  new NavigationRoute(createHandlerBoundToURL('index.html'), { denylist: [/^\/api\//] }),
);
self.addEventListener('message', (e) => {
  if (e.data?.type === 'SKIP_WAITING') void self.skipWaiting();
});
// No skipWaiting() on install: a new version must WAIT, so the page sees it (workbox 'waiting'), and
// applies it with a reload when no round is running (usePWA). Skipping here took control silently:
// open apps kept running old code while the old cached chunks were deleted under them.
clientsClaim();
// Future PNGs load only when selected, with a bounded same-origin offline cache.
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    url.origin !== self.location.origin ||
    !url.pathname.includes('/characters/') ||
    !/\.(png|webp)$/i.test(url.pathname)
  )
    return;
  event.respondWith(
    (async () => {
      const cache = await caches.open('roulette-character-art-v2'),
        cached = await cache.match(event.request);
      if (cached) return cached;
      const response = await fetch(event.request);
      if (response.ok) {
        await cache.put(event.request, response.clone());
        const keys = await cache.keys();
        for (const key of keys.slice(0, Math.max(0, keys.length - 600))) await cache.delete(key);
      }
      return response;
    })(),
  );
});

// MCoC champion portraits: bundled copies (/mcoc/) and remote MCOCHUB images, cache-first and
// persistent, so champions shown once keep their art offline and are never re-requested.
const MCOC_CACHE = 'roulette-mcoc-portraits-v1';
self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  const local = url.origin === self.location.origin && url.pathname.includes('/mcoc/champions/');
  const remote = url.hostname === 'mcochub.insaneskull.com' && /^\/(images\/champions|storage\/featured)\//.test(url.pathname);
  if (!local && !remote) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(MCOC_CACHE),
        cached = await cache.match(event.request, { ignoreVary: true });
      if (cached) return cached;
      try {
        const response = await fetch(event.request);
        // remote images arrive opaque (no CORS); they still display and can be cached
        if (response.ok || response.type === 'opaque') {
          await cache.put(event.request, response.clone());
          const keys = await cache.keys();
          for (const key of keys.slice(0, Math.max(0, keys.length - 1200))) await cache.delete(key);
        }
        return response;
      } catch {
        return Response.error();
      }
    })(),
  );
});
