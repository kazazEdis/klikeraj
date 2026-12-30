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
  // A negotiated Markdown response must never come from the offline HTML cache.
  if (event.request.headers.get('Accept')?.includes('text/markdown')) return;
  const url = new URL(event.request.url);
  // Old QR labels and shortcuts also need to work without a network.
  if (
    event.request.mode === 'navigate' &&
    url.origin === self.location.origin &&
    /^\/(hr\/)?(equipment(?:\/(?:index\.html)?)?|inventory-tracker)$/.test(
      url.pathname,
    )
  ) {
    url.pathname = url.pathname.startsWith('/hr/')
      ? '/hr/inventory-tracker/'
      : '/inventory-tracker/';
    event.respondWith(Response.redirect(url.href, 301));
    return;
  }
  if (
    event.request.method === 'GET' &&
    url.origin === self.location.origin &&
    PATHS.includes(url.pathname)
  ) {
    event.respondWith(serve(event.request, url.pathname));
  }
});
