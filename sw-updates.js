/* Data-update detection for the Learn Chinese apps.
 *
 * Loaded by sw.js via importScripts() and shares its global scope: CACHE,
 * CORE_ASSETS and fetchWithTimeout are defined there. Browsers byte-compare
 * importScripts'ed files during reg.update() just like sw.js itself (the
 * pages register with updateViaCache:"none" so this file is checked against
 * the network, not the HTTP cache), so editing THIS file also surfaces the
 * "new version" banner. Do NOT add this file to CORE_ASSETS — it is cached
 * by the SW registration itself, not by our Cache API.
 *
 * Bytes are the truth. Validators (ETag/Last-Modified) are only a cheap
 * hint: GitHub Pages' ETags are nginx-style mtime-size, and its CDN serves
 * several validator strings for byte-identical content — W/"x" on a gzipped
 * edge hit vs "x" on an origin miss, and mtimes drifting a second between
 * edge generations after a deploy (all observed live; treating a validator
 * mismatch as a content change caused phantom "content updated" banners on
 * every sleep/wake). So a validator mismatch only triggers a full GET whose
 * decoded bytes are compared against the cached copy, and the page is
 * notified only when the content truly differs. Either way the fresh
 * response replaces the cached entry, healing the mismatch — without that,
 * files the page never refetches on reload (twemoji SVGs, game JS) would
 * keep their stale validators and be re-downloaded for comparison on every
 * later check.
 *
 * The SW stays stateless: an idle worker is routinely killed, wiping any
 * in-memory dedup, so "did I already tell the user about this version" is
 * the page's job (localStorage["sw-notified-tags"] — see poems.html).
 */

function sameBytes(a, b) {
  if (a.byteLength !== b.byteLength) return false;
  const x = new Uint8Array(a), y = new Uint8Array(b);
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

// Weak comparison: strip the W/ marker — the CDN flips it with gzip/edge
// state on unchanged files.
function tagOf(res) {
  const t = res && (res.headers.get('ETag') || res.headers.get('Last-Modified'));
  return t && t.replace(/^W\//, '');
}

async function checkCoreUpdates() {
  const t0 = Date.now();
  console.log('[sw] checkCoreUpdates: start, cache =', CACHE);
  const cache = await caches.open(CACHE);
  const changed = [];
  await Promise.all(CORE_ASSETS.map(async (url) => {
    try {
      const cached = await cache.match(url);
      const oldTag = tagOf(cached);
      if (!oldTag) { console.log('[sw]  ', url, '-> no cached tag (not yet cached / no validator), skipping'); return; }
      const head = await fetchWithTimeout(url, { method: 'HEAD', cache: 'no-store' });
      if (!head || !head.ok) { console.log('[sw]  ', url, '-> HEAD failed, status', head && head.status); return; }
      const newTag = tagOf(head);
      if (!newTag || newTag === oldTag) return;
      // Validator changed — fetch the body and verify the bytes really differ.
      const res = await fetchWithTimeout(url, { cache: 'no-store' });
      if (!res || !res.ok) { console.log('[sw]  ', url, '-> GET failed, status', res && res.status); return; }
      const [oldBuf, newBuf] = await Promise.all([cached.arrayBuffer(), res.clone().arrayBuffer()]);
      await cache.put(url, res); // heal the validator mismatch whether or not we notify
      if (sameBytes(oldBuf, newBuf)) { console.log('[sw]  ', url, '-> validator churn only (bytes identical), cache refreshed, no notify', { oldTag, newTag }); return; }
      // Report the tag of the response we cached (GET), so the page's dedup
      // record matches what future checks will compare against.
      const tag = tagOf(res) || newTag;
      console.log('[sw]  ', url, '-> content changed', { oldTag, newTag: tag });
      changed.push({ url, tag });
    } catch (err) { console.log('[sw]  ', url, '-> error (offline?):', err && err.message); }
  }));
  console.log('[sw] checkCoreUpdates: done in', Date.now() - t0, 'ms, changed =', changed);
  if (changed.length) {
    const clients = await self.clients.matchAll({ includeUncontrolled: true });
    console.log('[sw] posting DATA_CHANGED to', clients.length, 'client(s)');
    clients.forEach((c) => c.postMessage({ type: 'DATA_CHANGED', files: changed }));
  }
}
