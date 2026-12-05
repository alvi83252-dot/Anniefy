/* Anniefy service worker.
 *
 * Scope: the app shell only. It never caches audio streams, authenticated API
 * responses, Spotify/iframes or anything cross-origin, so protected music and
 * user data are not written to disk by the browser cache.
 */
const VERSION = 'v1';
const SCOPE = new URL('./', self.location.href).pathname;
const SHELL_CACHE = `anniefy-shell-${VERSION}`;
const KEEP = [SHELL_CACHE];

const SHELL = [
  SCOPE,
  `${SCOPE}index.html`,
  `${SCOPE}offline.html`,
  `${SCOPE}manifest.json`,
  `${SCOPE}logo.png`,
  `${SCOPE}favicon.svg`,
  `${SCOPE}icons/icon-192.png`,
  `${SCOPE}icons/icon-512.png`,
  `${SCOPE}icons/maskable-192.png`,
  `${SCOPE}icons/maskable-512.png`,
  `${SCOPE}icons/apple-touch-icon.png`,
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await Promise.all(
        SHELL.map(async (url) => {
          try {
            await cache.add(new Request(url, { cache: 'reload' }));
          } catch {
            /* A single missing file must not fail the whole install. */
          }
        }),
      );
      await self.skipWaiting();
    })(),
  );
});

/**
 * Caches the hashed JS/CSS referenced by the built index.html. Those files are
 * fetched before the service worker controls the page, so without this the very
 * first offline launch would have a shell but no bundle.
 */
async function primeShell() {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(`${SCOPE}index.html`, { cache: 'no-store' });
    if (!response.ok) return;
    await cache.put(`${SCOPE}index.html`, response.clone());
    const html = await response.text();
    const urls = [...html.matchAll(/(?:src|href)="([^"]+)"/g)]
      .map((match) => match[1])
      .filter((url) => url.startsWith('/') || url.startsWith('./'))
      .map((url) => new URL(url, self.location.href).href)
      .filter((url) => new URL(url).origin === self.location.origin);

    await Promise.all(
      urls.map(async (url) => {
        try {
          const asset = await fetch(url, { cache: 'no-store' });
          if (asset.ok) await cache.put(url, asset);
        } catch {
          /* A single asset must not break activation. */
        }
      }),
    );
  } catch {
    /* Offline install: the shell list above is still cached. */
  }
}

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith('anniefy-') && !KEEP.includes(name))
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
      await primeShell();
    })(),
  );
});

/** Audio, video and anything that could carry a token stays out of the cache. */
function cacheable(request, url) {
  if (request.destination === 'audio' || request.destination === 'video') return false;
  if (/\.(mp3|m4a|aac|ogg|oga|wav|flac|webm|mp4)(\?|$)/i.test(url.pathname)) return false;
  if (/\/(stream|audio|tracks\/[^/]+\/stream)(\/|\?|$)/i.test(url.pathname)) return false;
  return true;
}

async function networkFirstNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok && response.type === 'basic') {
      // Keep the shell fresh, but never store a deep-link document under its
      // own URL: the SPA routes are served by index.html.
      const url = new URL(request.url);
      if (url.pathname === SCOPE || url.pathname === `${SCOPE}index.html`) {
        const copy = response.clone();
        void cache.put(`${SCOPE}index.html`, copy).catch(() => undefined);
      }
    }
    return response;
  } catch {
    const shell =
      (await cache.match(`${SCOPE}index.html`)) ||
      (await cache.match(SCOPE)) ||
      (await cache.match(`${SCOPE}offline.html`));
    if (shell) return shell;
    return new Response('You are offline and Anniefy has not been cached yet.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(SHELL_CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok && response.type === 'basic') {
        const copy = response.clone();
        void cache.put(request, copy).catch(() => undefined);
      }
      return response;
    })
    .catch(() => undefined);

  if (cached) {
    void network;
    return cached;
  }
  const response = await network;
  return response || new Response('', { status: 504, statusText: 'Offline' });
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.headers.has('range') || request.headers.has('authorization')) return;
  if (url.pathname.startsWith(`${SCOPE}__`) || url.searchParams.has('token')) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }

  if (!cacheable(request, url)) return;
  event.respondWith(staleWhileRevalidate(request));
});
