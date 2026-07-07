/* Shared Google-Drive sync driver for both Learn Chinese apps.
 *
 * Why a separate file (an exception to the one-HTML-file-per-app rule, like
 * sw.js): this logic was previously duplicated verbatim in learnchinese.html
 * and poems.html and had already diverged — in comment language, in status
 * UI, and in one real bug: both copies used the SAME localStorage state key,
 * and since the two apps share an origin (and therefore localStorage), each
 * app adopted the other's Drive fileId and clobbered the other's sync file.
 * Extracting network-only functionality costs the single-file philosophy
 * nothing: OAuth refuses file:// origins anyway, so a copied-alone HTML file
 * only degrades the ☁️ button (each page's adapter no-ops when
 * window.DriveSync is missing) while offline export/import stays inline.
 *
 * The driver is PAYLOAD-AGNOSTIC. Each app passes buildPayload() /
 * mergePayload() — the same functions its file export/import uses — so the
 * Drive copy is always byte-compatible with the downloaded backup file and
 * the merge semantics cannot drift between the two entry points. The driver
 * never inspects payload contents; mergePayload must validate its own `app`
 * field (it already does, to reject foreign backup files).
 *
 * cfg = {
 *   clientId,            // OAuth Web client id (public, fine to commit)
 *   filename,            // per-app file name in Drive's hidden appDataFolder
 *   stateKey,            // localStorage key for {fileId, lastKnownRemoteTime}
 *                        //   MUST be unique per app (see collision above)
 *   enabledKey,          // localStorage key, '1' once the user has connected;
 *                        //   gates the silent on-load check (unique per app)
 *   buildPayload(),      // -> full payload object (identical to file export)
 *   mergePayload(json),  // -> {ok, msg}; merges remote into local state
 *   collectTimestamps(payload), // optional -> [ms…]: every last-modified
 *                        //   stamp inside the payload; powers the clock-skew
 *                        //   gate below. Only fields that participate in
 *                        //   newest-wins merging need to be listed (max-merge
 *                        //   fields are clock-independent).
 *   status(phase, info), // 'connecting' | 'canceled' | 'synced' | 'error'
 *                        //   | 'clock-skew'
 *                        //   info: {mergeMsg} on synced, {message} on error,
 *                        //   {source:'local'|'remote', aheadMs} on clock-skew;
 *                        //   the page renders in its own language/UI
 *   bannerText, bannerAction, bannerLater,  // strings for the update banner
 * }
 *
 * Clock-skew gate: the newest-wins merge trusts device wall clocks, so a
 * device with a wrong clock can silently win (clock ahead) or lose (clock
 * behind) every same-item conflict. sync() therefore refuses to run when the
 * local payload contains stamps beyond CLOCK_SKEW_TOLERANCE_MS in the future
 * of this device's own clock (clock was moved backwards, or the stamps were
 * written while it ran fast) — checked before any network traffic — and
 * equally refuses to merge or push when the pulled REMOTE payload contains
 * stamps from our future. The remote check is what quarantines a clock-ahead
 * peer: that device cannot detect its own fault (its stamps look fine
 * against its own clock), but every healthy device will refuse to accept or
 * overwrite its data until the clock is fixed.
 *
 * Returned API: { sync(), checkOnLoad() }.
 *  - sync(): interactive push/pull — pulls and merges first if Drive has a
 *    version we haven't seen, then pushes local state.
 *  - checkOnLoad(): silent (no popup) check; shows a dismissible banner if
 *    Drive holds something newer than last seen. Never merges on its own,
 *    never throws — sync is auxiliary and must not break page load.
 *
 * Tokens live in memory only. The GIS library is lazy-loaded on first use,
 * never at page load, so offline/file:// startup is unaffected.
 */
'use strict';
(function () {
  var SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
  // Honest clocks disagree by seconds; anything minutes into the future is a
  // set-back or fast clock, not NTP drift.
  var CLOCK_SKEW_TOLERANCE_MS = 5 * 60 * 1000;
  var gisReady = null; // shared across instances: the GIS <script> is global

  function loadGis() {
    if (gisReady) return gisReady;
    gisReady = new Promise(function (resolve, reject) {
      if (window.google && window.google.accounts && window.google.accounts.oauth2) { resolve(); return; }
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.async = true; s.defer = true;
      s.onload = function () { resolve(); };
      s.onerror = function () { gisReady = null; reject(new Error('Google sign-in library failed to load (offline?)')); };
      document.head.appendChild(s);
    });
    return gisReady;
  }

  window.DriveSync = function (cfg) {
    var tokenClient = null;

    function readState() { try { return JSON.parse(localStorage.getItem(cfg.stateKey) || '{}'); } catch (e) { return {}; } }
    function writeState(patch) {
      try {
        var s = readState();
        for (var k in patch) s[k] = patch[k];
        localStorage.setItem(cfg.stateKey, JSON.stringify(s));
      } catch (e) {}
    }

    function getToken(interactive) {
      return new Promise(function (resolve) {
        if (!tokenClient) {
          tokenClient = google.accounts.oauth2.initTokenClient({
            client_id: cfg.clientId, scope: SCOPE, callback: function () {},
          });
        }
        tokenClient.callback = function (resp) { resolve(resp && resp.access_token ? resp.access_token : null); };
        try { tokenClient.requestAccessToken({ prompt: interactive ? 'consent' : '' }); }
        catch (e) { resolve(null); }
      });
    }

    function api(token, path, opts) {
      opts = opts || {};
      var headers = {};
      for (var k in (opts.headers || {})) headers[k] = opts.headers[k];
      headers.Authorization = 'Bearer ' + token;
      return fetch('https://www.googleapis.com/drive/v3/' + path, {
        method: opts.method, body: opts.body, headers: headers,
      }).then(function (res) {
        if (!res.ok) throw new Error('Drive API ' + res.status);
        return res;
      });
    }

    function findOrCreate(token) {
      var state = readState();
      var verify = state.fileId
        ? api(token, 'files/' + state.fileId + '?fields=id').then(function () { return state.fileId; })
        : Promise.reject();
      return verify.catch(function () {
        // stale/missing fileId: search by name, else create with current state
        var q = encodeURIComponent("name='" + cfg.filename + "'");
        return api(token, 'files?spaces=appDataFolder&q=' + q + '&fields=files(id)')
          .then(function (res) { return res.json(); })
          .then(function (list) {
            if (list.files && list.files.length) {
              writeState({ fileId: list.files[0].id });
              return list.files[0].id;
            }
            var body = '--driveboundary\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n'
              + JSON.stringify({ name: cfg.filename, parents: ['appDataFolder'] })
              + '\r\n--driveboundary\r\nContent-Type: application/json\r\n\r\n'
              + JSON.stringify(cfg.buildPayload()) + '\r\n--driveboundary--';
            return fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
              method: 'POST',
              headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'multipart/related; boundary=driveboundary' },
              body: body,
            }).then(function (res) {
              if (!res.ok) throw new Error('Drive API ' + res.status);
              return res.json();
            }).then(function (created) {
              writeState({ fileId: created.id });
              return created.id;
            });
          });
      });
    }

    function modifiedTime(token, fileId) {
      return api(token, 'files/' + fileId + '?fields=modifiedTime')
        .then(function (res) { return res.json(); })
        .then(function (j) { return j.modifiedTime; });
    }

    function pull(token, fileId) {
      return api(token, 'files/' + fileId + '?alt=media').then(function (res) { return res.json(); });
    }

    function push(token, fileId, payload) {
      return fetch('https://www.googleapis.com/upload/drive/v3/files/' + fileId + '?uploadType=media', {
        method: 'PATCH',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).then(function (res) {
        if (!res.ok) throw new Error('Drive API ' + res.status);
        return modifiedTime(token, fileId);
      }).then(function (t) {
        writeState({ fileId: fileId, lastKnownRemoteTime: t });
      });
    }

    // -> ms the worst stamp lies beyond now+tolerance, or 0 when payload is sane
    function clockSkewOf(payload) {
      if (!cfg.collectTimestamps) return 0;
      var list;
      try { list = cfg.collectTimestamps(payload) || []; } catch (e) { list = []; }
      var now = Date.now(), worst = 0;
      for (var i = 0; i < list.length; i++) {
        var t = list[i];
        if (typeof t === 'number' && isFinite(t) && t - now > CLOCK_SKEW_TOLERANCE_MS && t - now > worst) worst = t - now;
      }
      return worst;
    }

    function sync() {
      // local clock-sanity gate BEFORE any network work (see file header)
      var localAhead = clockSkewOf(cfg.buildPayload());
      if (localAhead) { cfg.status('clock-skew', { source: 'local', aheadMs: localAhead }); return Promise.resolve(); }
      cfg.status('connecting');
      return loadGis().then(function () {
        return getToken(true);
      }).then(function (token) {
        if (!token) { cfg.status('canceled'); return; }
        try { localStorage.setItem(cfg.enabledKey, '1'); } catch (e) {}
        return findOrCreate(token).then(function (fileId) {
          var state = readState();
          return modifiedTime(token, fileId).then(function (remoteTime) {
            var maybeMerge = (remoteTime && remoteTime !== state.lastKnownRemoteTime)
              ? pull(token, fileId).then(function (remote) {
                  // remote clock-sanity gate: refuse to merge OR push (pushing
                  // without merging would clobber data that may be legitimate
                  // — our own clock might be the slow one)
                  var remoteAhead = clockSkewOf(remote);
                  if (remoteAhead) { var err = new Error('remote clock skew'); err._skewAheadMs = remoteAhead; throw err; }
                  var r = cfg.mergePayload(remote);
                  return (r && r.ok && r.msg) ? r.msg : '';
                })
              : Promise.resolve('');
            return maybeMerge.then(function (mergeMsg) {
              return push(token, fileId, cfg.buildPayload()).then(function () {
                cfg.status('synced', { mergeMsg: mergeMsg });
              });
            });
          });
        });
      }).catch(function (e) {
        if (e && e._skewAheadMs) cfg.status('clock-skew', { source: 'remote', aheadMs: e._skewAheadMs });
        else cfg.status('error', { message: (e && e.message) || String(e) });
      });
    }

    function showBanner() {
      if (document.getElementById('driveSyncBanner')) return;
      var bar = document.createElement('div');
      bar.id = 'driveSyncBanner';
      bar.setAttribute('style', 'position:fixed;left:0;right:0;bottom:0;z-index:99999;display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap;padding:10px 16px;background:#2b2520;color:#fdf6e9;font:14px/1.4 system-ui,-apple-system,sans-serif;box-shadow:0 -2px 12px rgba(0,0,0,.25)');
      var msg = document.createElement('span'); msg.textContent = cfg.bannerText;
      var btn = document.createElement('button'); btn.textContent = cfg.bannerAction;
      btn.setAttribute('style', 'border:0;border-radius:999px;padding:6px 16px;cursor:pointer;background:#f0a868;color:#2b2520;font:600 14px system-ui,sans-serif');
      btn.onclick = function () { bar.remove(); sync(); };
      var x = document.createElement('button'); x.textContent = '✕'; x.title = cfg.bannerLater || '';
      x.setAttribute('style', 'border:0;background:transparent;color:#fdf6e9;cursor:pointer;font-size:16px;opacity:.7');
      x.onclick = function () { bar.remove(); };
      bar.appendChild(msg); bar.appendChild(btn); bar.appendChild(x);
      document.body.appendChild(bar);
    }

    function checkOnLoad() {
      try { if (localStorage.getItem(cfg.enabledKey) !== '1') return Promise.resolve(); } catch (e) { return Promise.resolve(); }
      return loadGis().then(function () {
        return getToken(false);   // silent: give up quietly if no cached grant
      }).then(function (token) {
        if (!token) return;
        var state = readState();
        if (!state.fileId) return;
        return modifiedTime(token, state.fileId).then(function (t) {
          if (t && t !== state.lastKnownRemoteTime) showBanner();
        });
      }).catch(function () { /* auxiliary feature: never break page load */ });
    }

    return { sync: sync, checkOnLoad: checkOnLoad };
  };
})();
