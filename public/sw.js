// Classic service worker for art a player imported on this origin, and ([CUSTOM 2026-12-01]) a keep of the art the
// game has already loaded.
// Keep these three lines in sync with public/js/assetCache.js (that module documents why this file is not a module).
const IMPORTED_ASSET_CACHE = 'sp-imported-assets-v1';
const IMPORTED_ASSET_CACHE_PREFIX = 'sp-imported-assets-';
const IMPORTED_ASSET_PATH = /^\/(?:assets|fonts|media)\/~[0-9a-f]{16}\//;
// [CUSTOM 2026-12-01] (owner: "with an unstable connection, the card images aren't showing … those images had been loaded
// many times before. Should be on the machine. This is during prep phase, where connection shouldn't matter") the
// browser's HTTP cache is all that kept a card's picture, and a phone's WebView evicts it freely (a small cache, shared
// with every site): a dropped connection then left the shop and reward cards blank. Content-hashed art (/assets/~…/,
// /fonts/~…/ — a URL never changes its bytes) the game fetched is kept here too, and answered from here first, so a
// picture seen once shows again with no network. RUNTIME_ASSET_MAX entries [ASSUMED] (the oldest dropped first);
// /media/ (audio, large, often ranged) is left to the HTTP cache. Keep these three lines in sync with assetCache.js too.
const RUNTIME_ASSET_CACHE = 'sp-runtime-assets-v1';
const RUNTIME_ASSET_CACHE_PREFIX = 'sp-runtime-assets-';
const RUNTIME_ASSET_PATH = /^\/(?:assets|fonts)\/~[0-9a-f]{16}\//;
const RUNTIME_ASSET_MAX = 4000;

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => (name.startsWith(IMPORTED_ASSET_CACHE_PREFIX) && name !== IMPORTED_ASSET_CACHE)
        || (name.startsWith(RUNTIME_ASSET_CACHE_PREFIX) && name !== RUNTIME_ASSET_CACHE))
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

// Entries in the runtime cache (counted once per worker life, then kept up to date), and one trim at a time.
let runtimeCount = null;
let trimming = null;

async function keepRuntime(key, response) {
  const cache = await caches.open(RUNTIME_ASSET_CACHE);
  await cache.put(key, response);
  if (runtimeCount == null) runtimeCount = (await cache.keys()).length;
  else runtimeCount++;
  if (runtimeCount <= RUNTIME_ASSET_MAX || trimming) return;
  trimming = (async () => {
    // keys() lists in insertion order: drop the oldest tenth
    const keys = await cache.keys();
    const drop = keys.slice(0, Math.max(0, keys.length - Math.floor(RUNTIME_ASSET_MAX * 0.9)));
    for (const k of drop) await cache.delete(k);
    runtimeCount = keys.length - drop.length;
  })().finally(() => { trimming = null; });
  await trimming;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (request.headers.has('range')) return;
  let url;
  try { url = new URL(request.url); } catch { return; }
  if (url.origin !== self.location.origin) return;
  if (!IMPORTED_ASSET_PATH.test(url.pathname)) return;
  event.respondWith((async () => {
    // The exact key: an import stores each URL without a query, so the path is the key. `ignoreSearch` would make
    // Chrome scan every entry — about 4 s per request once a whole pack (some 43,000 entries) is imported.
    const key = url.origin + url.pathname;
    const cache = await caches.open(IMPORTED_ASSET_CACHE);
    const hit = await cache.match(key);
    if (hit) return hit;
    const runtime = RUNTIME_ASSET_PATH.test(url.pathname);
    if (runtime) {
      const kept = await (await caches.open(RUNTIME_ASSET_CACHE)).match(key);
      if (kept) return kept;
    }
    const response = await fetch(request);
    // Only a whole same-origin answer is kept (not a 304 / 206 / error, nor an opaque one).
    if (runtime && response && response.status === 200 && (response.type === 'basic' || response.type === 'default')) {
      event.waitUntil(keepRuntime(key, response.clone()).catch(() => {}));
    }
    return response;
  })());
});
