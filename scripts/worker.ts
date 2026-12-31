declare const CACHE_NAME: string;
declare const PATHS: readonly string[];
declare const self: ServiceWorkerGlobalScope;

// The build prepends the revision and the list of public assets.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PATHS))
      // Replace an older worker at once. Waiting for every tab to close would
      // leave returning visitors on the previous version.
      .then(() => self.skipWaiting()),
  );
});

async function activate() {
  const keys = await caches.keys();
  const older = keys.filter(
    (key) => key.startsWith('klikeraj-') && key !== CACHE_NAME,
  );
  // Tabs opened before this update may still request the last version's files.
  const expired = older.slice(0, -1);
  await Promise.all(expired.map((key) => caches.delete(key)));
  await self.clients.claim();
}

self.addEventListener('activate', (event) => event.waitUntil(activate()));

async function serve(request: Request, path: string) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(path);
  return cached || fetch(request);
}

// Prefer the published page so a release shows on the next visit. Fall back to
// the saved copy when the network fails or takes too long.
async function page(request: Request, path: string) {
  const cache = await caches.open(CACHE_NAME);
  const cached = await cache.match(path);
  if (!cached) return fetch(request);
  const fresh = fetch(request).then((response) =>
    response.ok || response.type === 'opaqueredirect' ? response : cached,
  );
  const slow = new Promise<Response>((resolve) =>
    setTimeout(() => resolve(cached), 3000),
  );
  return Promise.race([fresh, slow]).catch(() => cached);
}

async function asset(request: Request) {
  return (await caches.match(request)) || fetch(request);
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
  if (event.request.method !== 'GET' || url.origin !== self.location.origin)
    return;
  if (url.pathname.startsWith('/assets/')) {
    // Names include a content hash, so a match from any version is correct.
    event.respondWith(asset(event.request));
  } else if (event.request.mode === 'navigate' && PATHS.includes(url.pathname)) {
    event.respondWith(page(event.request, url.pathname));
  } else if (PATHS.includes(url.pathname)) {
    event.respondWith(serve(event.request, url.pathname));
  }
});
