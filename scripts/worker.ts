declare const CACHE_NAME: string;
declare const PATHS: readonly string[];
declare const self: ServiceWorkerGlobalScope;

// The build prepends the revision and the list of public assets.
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(PATHS)));
});

async function activate() {
  const keys = await caches.keys();
  const expired = keys.filter(
    (key) => key.startsWith('klikeraj-') && key !== CACHE_NAME,
  );
  await Promise.all(expired.map((key) => caches.delete(key)));
  await self.clients.claim();
}

self.addEventListener('activate', (event) => event.waitUntil(activate()));

async function serve(request: Request, path: string) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(path);
  return cached || fetch(request);
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method === 'GET' &&
    url.origin === self.location.origin &&
    PATHS.includes(url.pathname)
  ) {
    event.respondWith(serve(event.request, url.pathname));
  }
});
