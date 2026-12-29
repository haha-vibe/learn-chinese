/* Learn Chinese apps — offline service worker.
 *
 * Why this exists: the apps have no runtime dependencies, but when hosted on
 * GitHub Pages the browser must still fetch the HTML/JSON shells over the
 * network on every visit. With no network, there is nothing to load. This
 * worker caches the page shells and poem JSON so the apps open offline after
 * one online visit.
 *
 * Strategy: network-first for same-origin GET requests — when online, always
 * fetch the latest copy and refresh the cache, so the author's updates show
 * immediately (no stale-load lag). When offline or the network fails, serve
 * the last cached copy. Cross-origin requests (e.g. speech-synthesis voices,
 * YouTube, EDB audio) are left untouched.
 *
 * Bump CACHE when you want to force-drop old caches.
 */
const CACHE = 'learn-chinese-v15';
const CORE_ASSETS = [
  './',
  './index.html',
  './learnchinese.html',
  './poems.html',
  './math.html',
  './drive-sync.js',
  './hanzi/tps-dictionary.json',
  './hanzi/cedict-supplement.json',
  './math/terms.json',
  './math/terms.js',
  './poems/poems-g1.json',
  './poems/poems-g2.json',
  './poems/poems-g3.json',
  './poems/poems-g4.json',
  './poems/poems-g5.json',
  './poems/poems-g6.json',
  './poems/poems-g7.json',
  './poems/poems-g8.json',
  './poems/poems-g9.json',
  './poems/poems-g10.json',
  './poems/poems-media.json',
  './poems/categories.json',
  './poems/rhetoric.json',
  './poems/games/manifest.js',
  './poems/games/puzzle.js',
  './poems/twemoji/1f33f.svg',
  './poems/twemoji/1f409.svg',
  './poems/twemoji/1f40a.svg',
  './poems/twemoji/1f40c.svg',
  './poems/twemoji/1f40d.svg',
  './poems/twemoji/1f412.svg',
  './poems/twemoji/1f418.svg',
  './poems/twemoji/1f419.svg',
  './poems/twemoji/1f41f.svg',
  './poems/twemoji/1f420.svg',
  './poems/twemoji/1f421.svg',
  './poems/twemoji/1f422.svg',
  './poems/twemoji/1f426.svg',
  './poems/twemoji/1f42c.svg',
  './poems/twemoji/1f42f.svg',
  './poems/twemoji/1f430.svg',
  './poems/twemoji/1f431.svg',
  './poems/twemoji/1f434.svg',
  './poems/twemoji/1f436.svg',
  './poems/twemoji/1f438.svg',
  './poems/twemoji/1f43a.svg',
  './poems/twemoji/1f43b.svg',
  './poems/twemoji/1f43c.svg',
  './poems/twemoji/1f980.svg',
  './poems/twemoji/1f981.svg',
  './poems/twemoji/1f984.svg',
  './poems/twemoji/1f985.svg',
  './poems/twemoji/1f988.svg',
  './poems/twemoji/1f989.svg',
  './poems/twemoji/1f98e.svg',
  './poems/twemoji/1f990.svg',
  './poems/twemoji/1f991.svg',
  './poems/twemoji/1f995.svg',
  './poems/twemoji/1f996.svg',
  './poems/twemoji/1f99e.svg',
  './poems/twemoji/1f9a0.svg',
  './poems/twemoji/1f9fd.svg',
  './poems/twemoji/1fab8.svg',
  './poems/twemoji/1fabc.svg',
  './poems/twemoji/2b50.svg',
];

// fetch() with a hard timeout. Works around a real WebKit/Safari bug: after
// macOS sleeps and wakes, a fetch() issued from a service worker can hang
// forever — neither resolving nor rejecting — because Safari's network stack
// doesn't cleanly recover in-flight requests across the sleep boundary. Plain
// network-first (below) has no defense against that: the fetch handler's
// catch only runs on an actual rejection, so a hang blocks page load
// indefinitely with no fallback, which is exactly "blank page, reload also
// hangs." Racing against a timeout turns a hang into an ordinary abort, which
// IS a rejection, so it falls through to the cache like any offline failure.
const FETCH_TIMEOUT_MS = 6000;
function fetchWithTimeout(input, init) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  return fetch(input, { ...init, signal: controller.signal }).finally(() => clearTimeout(timer));
}

self.addEventListener('install', (e) => {
  console.log('[sw] install', CACHE);
  // Precache shells/data, but do NOT skipWaiting here: let the new worker wait
  // so the open page can detect it and prompt the user to reload. The page asks
  // us to activate by posting {type:'SKIP_WAITING'} (see the message handler).
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE_ASSETS);
    console.log('[sw] install: precached', CORE_ASSETS.length, 'assets');
  })());
});

// Data-update detection (checkCoreUpdates) lives in sw-updates.js; classic
// importScripts shares this global scope (CACHE, CORE_ASSETS,
// fetchWithTimeout), and browsers byte-check imported files on reg.update()
// just like sw.js itself.
importScripts('sw-updates.js');

self.addEventListener('message', (e) => {
  const data = e.data || {};
  console.log('[sw] message received:', data.type, 'from', e.source && e.source.url);
  if (data.type === 'SKIP_WAITING') { console.log('[sw] skipWaiting()'); self.skipWaiting(); return; }
  if (data.type === 'CHECK_UPDATES') { e.waitUntil(checkCoreUpdates()); return; }
});

self.addEventListener('activate', (e) => {
  console.log('[sw] activate', CACHE);
  e.waitUntil((async () => {
    const keys = await caches.keys();
    const stale = keys.filter((k) => k !== CACHE);
    if (stale.length) console.log('[sw] activate: dropping stale caches', stale);
    await Promise.all(stale.map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  if (new URL(req.url).origin !== self.location.origin) return;

  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req);
    const t0 = Date.now();
    try {
      // Network-first: fetch fresh, and refresh the cache when it succeeds.
      // The anti-hang timeout (see fetchWithTimeout) is applied ONLY when a
      // cached fallback exists: on a cache miss (e.g. first-ever visit over a
      // slow connection) aborting early gains nothing — there is nothing to
      // fall back to — and would break genuinely slow networks.
      console.log('[sw] fetch: trying network for', req.url, cached ? '(cached fallback available, timeout armed)' : '(no cached copy, no timeout)');
      const res = cached ? await fetchWithTimeout(req) : await fetch(req);
      console.log('[sw] fetch: network responded for', req.url, 'in', Date.now() - t0, 'ms, ok =', res && res.ok);
      if (res && res.ok) cache.put(req, res.clone());
      return res;
    } catch (err) {
      // Offline / network error / timed-out: fall back to the cached copy.
      console.log('[sw] fetch: network failed/timed-out for', req.url, 'after', Date.now() - t0, 'ms:', err && err.name, err && err.message, '-> cache', cached ? 'HIT' : 'MISS');
      return cached || Response.error();
    }
  })());
});
