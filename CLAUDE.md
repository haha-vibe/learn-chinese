# Learn Chinese (認漢字) — Project Guide

Reference for the author and for Claude Code agents working on this repo.
Keep this file updated when features or design decisions change.

## What it is

A self-contained Chinese character–learning web app for a single learner
(originally built for the author's child). Students see a character and either
recall it (**練習 / practice**) or take a multiple-choice + pinyin quiz
(**測驗 / quiz**), with per-student progress tracked locally.

## Running it

- **No build, no server.** Open [`learnchinese.html`](learnchinese.html)
  directly in a browser.
  When served, the app auto-fetches the dictionary from [`hanzi/`](hanzi/); when
  opened via `file://`, click **選擇 JSON 檔** and select both
  [`hanzi/tps-dictionary.json`](hanzi/tps-dictionary.json) and
  [`hanzi/cedict-supplement.json`](hanzi/cedict-supplement.json). They are
  loaded into **IndexedDB** (too large for localStorage) and persist.
- [`hanzi/build-dict.py`](hanzi/build-dict.py) regenerates the dictionary JSONs
  from CC-CEDICT + the TPS frequency list + [`hanzi/progressive-dictionary.txt`].

## File layout

The repo holds **three apps**: `learnchinese.html` (认汉字), `poems.html` (小学古诗)
and `math.html` (Math Terms 数学词汇).
The HTML files and the shared `sw.js` live at the root; each app's data and
scripts live in its own subfolder (`hanzi/`, `poems/`, `math/`).

| File | Role |
| --- | --- |
| `learnchinese.html` | The 认汉字 app — HTML, CSS, and JS in one file (root). |
| `poems.html` | The 小学古诗 app — single file (root). See "Poem media system" below. |
| `index.html` | Site front page: only redirects to `math.html` (keeps `?query`/`#hash`). `sw.js` caches it as both `./` and `./index.html` so the bare site URL opens offline. |
| `math.html` | The Math Terms app — single file (root). See "Math terms" below. |
| `sw.js` | Shared service worker; caches all apps' shells + subfolder data (root). |
| `sw-updates.js` | Data-update detection half of the SW (bytes-as-truth check); loaded by `sw.js` via `importScripts`, shares its globals. Never add it to `CORE_ASSETS` — the SW registration caches it. |
| `drive-sync.js` | Shared Google-Drive sync driver (root); loaded by both pages via a plain `<script src>` (no `defer` — must define `window.DriveSync` before the pages' inline boot code runs). Payload-agnostic: each page passes an adapter (`filename`, per-app `stateKey`/`enabledKey`, `buildPayload`/`mergePayload` — the same functions its file export/import uses, plus status/banner strings). IS in `CORE_ASSETS`. |
| `hanzi/build-dict.py` | Offline script to (re)build the dictionary data (reads `../learnchinese.html`). |
| `hanzi/tps-dictionary.json` | Generated dictionary the app consumes (readings, defs, examples, frequency rank, graded example words). |
| `hanzi/cedict-supplement.json` | Supplemental CC-CEDICT entries. |
| `hanzi/progressive-dictionary.txt` | Source word list for the build. |
| `math/terms.json` | Math term data, the source of truth. Field docs are in its `meta.fields`. |
| `math/terms.js` | **Generated** from `terms.json`; the same data as a classic script. Never edit by hand. |
| `math/build-local.py` | Validates `terms.json` and writes `terms.js` (`--check` only verifies). |

Each app is intentionally **one HTML file**: easy to share, host anywhere, or
run offline. Prefer keeping it that way over splitting into modules. The
shared files are `sw.js` + `sw-updates.js` (browsers forbid inline/`blob:` SW
registration, so the worker must be separate; its update-check half is split
out into `sw-updates.js`) and `drive-sync.js` (network-only functionality —
OAuth refuses `file://` anyway — previously duplicated in both pages, where
it had already diverged and grown a state-key collision bug; each page
degrades gracefully to a hint on the ☁️ button if the file is missing);
SW registration lives inline in each page's `<head>`. The dividing line for
future extractions: **offline-capable features stay inline; shared
network-only features may live in a common file.**

## Offline & auto-update (`sw.js`)

- **Network-first, with an anti-hang timeout.** Each same-origin GET goes to the
  network first and refreshes the cache; the cache is served when the network
  fails. So a reload always shows the latest content. `CORE_ASSETS` is precached
  on install for first-load offline support. **Minimize `CACHE` bumps: bump
  only when the worker code itself (`sw.js`/`sw-updates.js`) changes**, and at
  most once per working set — never
  per edit. A bump drops stale caches and is what signals a code update to open
  tabs; data-only JSON/HTML changes are already covered by the ETag check below
  and need no bump. When iterating on `sw.js` across several uncommitted edits,
  collapse them into a single bump relative to the last *committed* version
  (intermediate bumps in the same diff are pure noise). The network fetch is raced against a **6 s timeout,
  armed only when a cached fallback exists** — this works around a real
  WebKit/Safari bug where a post-sleep/wake `fetch()` from a SW hangs forever
  (neither resolves nor rejects), which used to leave the page blank with
  reloads stuck. On a cache miss (first visit) the timeout is *not* armed:
  aborting with nothing to fall back to would only break slow connections.
  `poems.html`'s `loadData()` fires all its fetches in parallel for the same
  reason — sequential awaits would stack that 6 s timeout per stage.
- **Two update prompts → one banner.** A long-open tab won't otherwise notice a
  deploy, so each page, on a 30-min timer + on tab-focus, does two checks:
  1. `reg.update()` — the browser byte-compares `sw.js` **and its
     `importScripts`'ed `sw-updates.js`** (registration passes
     `updateViaCache:"none"` so the import is checked against the network,
     not the HTTP cache); a changed worker installs and *waits* (install no
     longer calls `skipWaiting`), surfacing a **"new version"** banner.
  2. `postMessage({type:'CHECK_UPDATES'})` — the SW (`checkCoreUpdates` in
     `sw-updates.js`) compares each cached `CORE_ASSET` against the server
     with **bytes as the truth**. A cheap `HEAD` validator check
     (`ETag`/`Last-Modified`, **compared weakly** — `W/` stripped) is only a
     *hint*: GitHub Pages' CDN serves several validator strings for
     byte-identical content (`W/"x"` gzipped edge hit vs `"x"` origin miss;
     mtime-based ETags drifting a second between edge generations after a
     deploy — all observed live, and the source of phantom banners on every
     sleep/wake). On a validator mismatch the SW does a full `GET`,
     **byte-compares** the body against the cached copy, posts `DATA_CHANGED`
     `{url, tag}` pairs only for real content changes, and **replaces the
     cached entry either way**, healing the mismatch so unfetched files
     (twemoji SVGs, game JS) aren't re-downloaded for comparison on every
     later check. The SW is **stateless**
     (an idle SW is routinely killed, wiping any in-memory dedup); the *page*
     dedups against `localStorage["sw-notified-tags"]` and only shows the
     **"content updated"** banner for tags it hasn't surfaced before — the
     map keeps, per URL, **every already-surfaced tag** (bounded to the last
     8; legacy bare-string entries still read), not just the last one, so
     validator ping-pong between generations can't re-banner.
     Both `sw.js` and the pages log `[sw]`/`[page]`-prefixed diagnostics for
     this whole flow (SW logs: DevTools → Application → Service Workers →
     inspect).
- **Reload button** always activates a waiting worker first (`SKIP_WAITING` →
  `controllerchange` → reload) if one exists, else a plain reload — so one click
  picks up a data change, a code change, or both at once. A `controllerchange`
  reload is gated by an `updating` flag so the first-install `clients.claim()`
  never triggers a surprise reload.
- Why the page drives it (not the SW alone): a SW has no DOM (can't show the
  banner or reload) and is killed when idle (no reliable timer). The SW owns the
  cache + diff + messaging; the page owns the timer + UI. Data detection only
  works when hosted (needs server validators); irrelevant on `file://`.

## Data model

All learner state lives in the browser — which means the browser can also
destroy it (Safari's ITP wipes all script-writable storage after ~7 days of
Safari use without visiting the site; quota pressure can evict too). Two
defenses, both added deliberately and worth preserving:

- **`navigator.storage.persist()`** is requested on load by both apps (logged
  as `[page] storage.persist() -> …`). Browsers may decline; it reduces but
  does not eliminate eviction risk.
- **Manual export/import backup** is the only reliable *offline* protection:
  `learnchinese.html` has a 進度備份 匯出/匯入 row on the setup screen
  (downloads `renhanzi-progress-YYYY-MM-DD.json`, schema v2
  `{app:"renhanzi-progress", version, exportedAt, students}`). `poems.html`
  has 💾/📥 buttons in the header (schema v3 `{app:"poems-read", version,
  exportedAt, viewed, viewedMeta, games}` — `games` is the poem-game
  star/stamp progress). Both validate the `app` field and reject foreign
  files; older-version files are still accepted (see merge fallback below).
  Both apps' import logic is factored into a standalone merge function
  (`mergeIncomingStudents` / `mergeIncomingRead`) shared with Google Drive
  sync below, so the two entry points can never drift apart on merge
  semantics.
- **Merges are per-item newest-wins, not add-only/replace** — this is what
  makes *removals* sync correctly (un-marking a poem as read; a character
  leaving 弱字 when its count recovers to ≥0). Add-only merging would
  resurrect them from any older copy, and wholesale replacement would clobber
  whichever device synced first. Concretely: every mastery count write in
  `learnchinese.html` stamps `pAt`/`tAt` (ms; the only write points are
  `bumpCount`/`setCountRaw` — keep it that way), and every read-status change
  in `poems.html` goes through `setViewed`, which stamps
  `localStorage["poems.viewedMeta.v1"]` `{id:{on,at}}` (with `on:false` as a
  tombstone; the legacy `poems.viewed.v1` id array is still maintained for
  rendering and backward compat). Merge rules: mastery per char per mode by
  newer stamp; viewed per poem by newer stamp; `stats`/`progress`/`games` are
  monotone counters merged by element-wise max. Data from old-format files
  without stamps is treated as stamped at the file's `exportedAt` (local
  unstamped data counts as 0/ancient).

### Google Drive sync (optional)

Chrome's account/profile sync does **not** cover a site's `localStorage`/
IndexedDB (that's a hard platform fact, not a gap in this app), and
`chrome.storage.sync` is extension-only — a plain webpage has no API into
either. So cross-device sync here works by scripting the same backup JSON
against the user's own **Google Drive** instead of a downloaded file:

- **Mechanism**: implemented once in the shared **`drive-sync.js`**
  (`window.DriveSync(cfg)` → `{sync, checkOnLoad}`); each page passes a small
  adapter — `filename`, per-app state keys, `buildPayload`/`mergePayload`
  (the *same* functions its file export/import uses, so the Drive copy is
  always format-identical to the downloaded backup and merge semantics can't
  drift between entry points), and status/banner strings in the page's own
  language. Google Identity Services (`accounts.google.com/gsi/client`,
  loaded lazily on first use only — never on page load, so offline/`file://`
  use is unaffected) issues an in-memory OAuth access token via
  `google.accounts.oauth2.initTokenClient` with the narrow
  `drive.appdata` scope (access to files this app itself creates — not the
  user's whole Drive). The sync payload is stored as one JSON file
  (`renhanzi-progress-sync.json` / `poems-read-sync.json`) in Drive's
  **`appDataFolder`**, a per-app space hidden from the user's normal Drive
  view. No backend: every request is a direct `fetch()` to
  `googleapis.com`; the Drive file's own `fileId` and last-seen
  `modifiedTime` are cached in `localStorage["driveSyncState.renhanzi"]` /
  `["driveSyncState.poems"]` purely to avoid a redundant list-search API
  call on every sync, not as a source of truth. **These keys (and
  `driveSyncEnabled.*`) must stay unique per app**: both pages share one
  origin and therefore one localStorage — when they briefly shared a single
  `driveSyncState` key, each app adopted the other's `fileId` and clobbered
  the other's Drive file.
- **Trigger**: manual only, matching both apps' explicit-button style — a
  ☁️ button next to 匯出/匯入 (💾/📥) calls `syncWithDrive()`, which pulls
  (merging via the shared merge function above) if the remote is newer than
  last seen, then pushes local state. On page load, `maybeCheckDriveOnLoad()`
  silently checks (only if the user has connected at least once — tracked by
  `localStorage["driveSyncEnabled.<app>"]`; a silent, no-popup token request) and
  shows a dismissible bottom banner if Drive has something newer — it never
  auto-merges or blocks load.
- **Clock-skew gate**: the newest-wins merge trusts device wall clocks, so
  the driver refuses to sync when timestamps look impossible. Before any
  network work it scans the local payload (via the adapter's
  `collectTimestamps` — ms stamps only: `pAt`/`tAt`, `viewedMeta.at`,
  `exportedAt`; max-merged fields and local-date keys are exempt) for stamps
  more than 5 minutes in this device's future (= clock was set back, or ran
  fast earlier) and blocks the push. After pulling it applies the same check
  to the *remote* payload and blocks both merge and push — that's what
  quarantines a clock-*ahead* peer, which cannot detect its own fault
  locally. Status phase `clock-skew` `{source:'local'|'remote', aheadMs}`;
  each page renders the message. Known limitation: a device whose clock ran
  fast and was then corrected keeps its future stamps until wall time
  catches up, so its own gate blocks it that whole while — if that bites in
  practice, the fix is a deliberate repair action (clamp future stamps to
  now), not loosening the gate.
- **Setup (one-time, per deployment, done by the site owner — not
  scriptable from inside the app)**: create a Google Cloud project, enable
  the Drive API, configure the OAuth consent screen for **Testing** mode
  (not Production — avoids Google's verification review, which is
  disproportionate for a personal/family tool), add the intended users'
  Google accounts as test users (cap: 100), create a **Web application**
  OAuth 2.0 Client ID with the deployed origin(s) as authorized JavaScript
  origins, and paste that Client ID (not a secret — fine to commit) into the
  `GOOGLE_CLIENT_ID` constant in both `learnchinese.html` and `poems.html`.
  **Testing mode means sync only works for the allowlisted accounts** —
  everyone else gets a Google verification error when they click the ☁️
  button, but every other part of the app is completely unaffected. OAuth
  also flatly refuses `file://` origins, so testing the sync feature
  specifically requires the app to be served over http(s) (a local
  `python3 -m http.server` or the real deployment), unlike the rest of the
  app which is designed to run via `file://`.
- **Platform note**: this was chosen over the browser's File System Access
  API (auto-backup to an OS-synced folder) specifically because that API is
  unimplemented on iOS in *any* browser (Apple mandates WebKit for every iOS
  browser, and WebKit has never shipped the local-folder pickers) — Drive
  sync works everywhere a browser can make an HTTPS request, iOS included.

- **`localStorage["students"]`** — `{ "<name>": { stats, mastery, progress } }`
  - `stats[simp] = [seen, wrong]` — used for 弱字 ordering (weak-first sort).
  - `mastery[simp] = { p: <count>, t: <count>, pAt: <ms>, tAt: <ms> }` —
    correctness count per mode (`p` = practice, `t` = quiz) plus the
    last-modified stamp per mode (powers the newest-wins sync merge; absent on
    entries untouched since the feature landed). Answer right → `+1`, wrong →
    `-1`, clamped to **`[-5, 1]`** (`COUNT_MIN`/`COUNT_MAX`).
    - count `≥ 1` → "learned" for that mode (`isLearned`); removed from random
      selection (sequential mode still shows it).
    - count `< 0` → "weak" (shown in the 需加強 list and pulled by 弱字 mode).
  - `progress[date] = { L12:[p,t], L3:[p,t], L4:[p,t], L5:[p,t] }` —
    end-of-day cumulative *learned* counts (per level, per mode) for the
    progress chart + completion prediction. **Only written on days with
    activity** (`recordProgress` upserts the `YYYY-MM-DD` key on every
    `markCorrect`/`markWrong`/`undo`), so idle days never appear — the series
    is a list of *practice days*, gaps collapsed. `predictCompletion` takes a
    **moving average of the last 5 practice-day increments** as the rate and
    projects practice-days remaining to reach the level's full character count.
- **IndexedDB** — the dictionary entries, keyed by simplified character.

`simpToWord` maps simplified char → word object; `ZH_GLOSS` holds the short
Chinese gloss shown under each character.

## Features & options

Setup screen (hidden `<select>`s driven by segmented buttons):

- **Mode**: 練習 (practice) / 測驗 (quiz).
- **Level**: `L12` (L1–L2), `L3`, `L4`, `L5` — see `WORDS` and `LEVEL_LABEL`.
- **Script**: 簡體 (simplified) / 繁體 (traditional).
- **Order**:
  - 隨機 (random) — weighted random, weaker (more negative count) characters
    surface earlier; "learned" characters are excluded.
  - 順序 (sequential) — fixed order, includes everything.
  - **弱字 (weak) — only characters answered wrong (negative `mastery` count in
    practice *or* quiz). Weakest-first. Alerts if there are none yet.**
- **Session size**: 20 / 50 / 100 / 全部.
- **Hint visibility (練習 only)**: 點擊 (tap) / 延遲 (delay 3s) / 始終 (always) /
  關閉 (off).
- **Audio (練習 only)**: 手動 (manual) / 自動 (auto) / 關閉 (off), via Web Speech
  synthesis. Off in quiz to avoid leaking the answer.

### Practice mode

- Always shows the character, its Chinese gloss (`ZH_GLOSS`), and trad/simp
  alternate.
- **Pinyin practice field** (`#practicePyInput`): auto-focused each character.
  Student types pinyin, presses **確認 / Enter**:
  - matching is **tone-insensitive** (`normPy` strips tone marks & numbers);
  - reveals the description/hint panel **with `force: true`** (shows even if the
    hint setting is tap/off) plus the correct pinyin;
  - colors the field green/red;
  - **a wrong pinyin blocks "+1" for that character** (`_practicePyWrong` →
    `markCorrect` refuses, +1 button disabled). Empty submit = just reveal, no
    penalty. No dictionary entry = no grading.
- Hint panel content: pinyin, English/tagged defs, graded example words,
  frequency rank.

### Quiz mode

- Pinyin input + multiple-choice meaning (distractors from same level).
- Auto-scores; reveals correct answer and hint on submit.

### Scoring, review, undo

- `markCorrect`/`markWrong` adjust score + `mastery` count + `stats`.
- Wrong characters are **re-inserted ~5 positions later** so they recur until
  correct.
- **Undo** restores the previous state from `history` snapshots.

### Progress chart & completion prediction (setup page)

- **Hidden by default.** Each practice/quiz bar in the per-student progress
  panel (`renderStudentProgress`) is clickable (`toggleProgressChart(lvl,key)`):
  clicking a bar opens an inline-SVG line chart of cumulative learned characters
  over **practice days** for *that* level + mode, inserted directly beneath its
  row. **At most one chart is open** — clicking another bar switches; clicking
  the active bar again closes it (`chartSel` holds `{lvl,key}` or `null`, reset
  on student switch).
- A dashed green segment projects the curve to 100%; the caption gives the rate
  (avg characters/practice-day) and **estimated practice-days remaining** to
  finish the level. States: `done` (🎉), `insufficient` (<2 practice days),
  `stalled` (rate ≤ 0, can't project), `ok` (shows the estimate).
- Inline SVG only — keeps the no-dependency, single-file rule. Don't reach for
  a charting library.

### Keyboard shortcuts (test page)

| Key | Action |
| --- | --- |
| `=` / `+` | +1 (blocked if pinyin was wrong in practice) |
| `-` / `_` | +0 (mark wrong) |
| `Space` | toggle hint (practice, unless 始終) |
| `P` | speak (when not typing in the pinyin field) |
| `Enter` | submit (practice pinyin / quiz) |
| `Backspace` | return to previous character (outside the pinyin field) |
| `←` | return to previous character (works **inside** the pinyin field too) |
| `1`–`4` | select quiz option (when input not focused) |

**Pinyin field input rule:** only **alphanumerics** are typed into
`#practicePyInput` (pinyin letters + tone digits); editing keys (Backspace,
Delete, →, etc.) work normally; modifier combos pass through; **all other keys
are routed to the hotkeys** instead of being typed. Because Backspace is used
for editing here, `←` is the in-field "go back" shortcut.

## Notable design decisions

- **Single-file, offline-first, no dependencies.** Runs by double-clicking.
- **Per-student local state**, no accounts/backend. Multiple students by name.
- **弱字 = wrong-answer set**, derived automatically from `mastery` counts (no
  manual marking) — characters earn their way in by being missed.
- **Tone-insensitive pinyin matching** keeps input forgiving for young learners.
- **Reveal-with-descriptions**: in practice the correct pinyin is shown together
  with the meaning, not before — so the student recalls first.
- **Quiz never auto-plays audio** (would leak the answer).
- **Translation disabled** (`<html translate="no">`, `notranslate` meta + body
  class) so browser/extension auto-translate doesn't convert the very
  characters being taught.

## Poem media system

### Files

| File | Role |
| --- | --- |
| `poems/poems-g1.json` – `poems-g10.json` | Poem data (id, title, author, lines, per-char pinyin/meaning, notes, sandhi, **`tags`**) for grades 1–10. Grades 1–6 are the primary-school 统编 list; g7–g9 are middle school (g7 also holds 课标外 classics: 临江仙, 青玉案·元夕, 如梦令·昨夜雨疏风骤); **g10 is the single combined high-school file** (`grade:10`, label 高中; volume 上 = 必修上, 下 = 选择性必修). Every poem in every grade file now carries a full per-char `chars` glossary (largest: 琵琶行 at 373 entries). Sandhi entries are generated algorithmically from the base-tone line pinyin (rules in each file's `meta.fields.sandhi`; units are punctuation-blind han sequences per line/title, 半去声 only on even han-index 2-char feet, 一/不 count at citation tone as pair-second). |
| `poems/categories.json` | Theme-category definitions (`key`, zh/en label, optional `group`, bilingual desc; poem counts are computed live by the app, not stored). Each poem's `tags` array holds these keys (multi-label). Powers the **按主题** (theme) view in `poems.html`: index has a 按年级/按主题 toggle; theme view lists each category (title·author·first line) and expands to a grid of full-text **compare cards**. 19 categories: 送别/思乡/怀人/山水/田园/隐逸/咏物/边塞/爱国/节日/咏月/童趣/哲理/劳动悯农/文言寓言 + 季节(春夏秋冬). The three relationship tags are disjoint by precedence: a parting event → 送别; else longing for home → 思乡; else missing a specific person → 怀人. **山水 = genuine scenery only** (~8 poems); a poem also carrying a more specific tag drops 山水 (the specific tag wins). Poems matching **no** theme (e.g. 夜宿山寺 夸张, 画 题画) are left **untagged** — an empty `tags` array is allowed; they show in the 按年级 view but under no 按主题 category. |
| `poems/poems-edb.json` | EDB-curriculum poems not yet in the grade files (title only; to be expanded). When a poem graduates into a grade file with full content, **remove it here** (黄鹤楼, 春望, 短歌行 → g8/g10; 木兰辞 → g7). |
| `poems/poems-media.json` | Maps poem id → `{ audio, audioStart, video, videoStart }`. Top-level `_credits` array declares allowed sources in priority order. |
| `poems/fetch-playlist-videos.py` | Syncs `poems-media.json` video links from credited YouTube playlists. Requires `yt-dlp` and `zhconv` on PATH / installed. |
| `poems/playlist-cache/<ID>.html` | Browser-exported playlist HTML used as fallback when yt-dlp cannot enumerate all items (e.g. members-only content). |
| `poems/playlist-cache/<ALBUM_ID>.xml` | Cached podcast RSS feed for a ximalaya audio album credited in `poems-media.json` (e.g. `224846.xml` for 白云出岫's 《小学生必背古诗词》) — a local snapshot of the feed's per-episode `<enclosure>` URLs, kept alongside the YouTube playlist caches above. |
| `poems/games/DESIGN.md` | Overall design of the poem-game plug-in system + per-game designs. Read this before adding or changing a game. |
| `poems/games/manifest.js` | Game catalog (`PoemGames.define`) — id/icon/name/desc per game — plus the 进化伙伴 companion data (`PoemGames.defineCompanion`: `lineage`/`evoStep`/`iconBase`/`cheers`/`worries`). Fetched **eagerly at boot** (unlike per-game files), since the companion chip renders on every page view. |
| `poems/games/puzzle.js` | 🧩 补全诗句 fill-in puzzle (game #1), self-contained (own CSS + WebAudio sounds). |
| `poems/twemoji/<codepoint>.svg` | Self-hosted [Twemoji](https://github.com/jdecked/twemoji) icon assets (~40 files) for the 进化伙伴 evolving companion — see below. CC BY 4.0, credited in the page footer. |

### Poem games (`poems/games/`)

Learning games launched from the 🎮 button in the poem view. A deliberate
exception to the single-file rule (like `sw.js`): each game is a
**classic-script plug-in** (`poems/games/<id>.js`) loaded on demand by a small
host layer in `poems.html` (`window.PoemGames` registry, `#game/<gameId>/<poemId>`
route, chooser modal). Classic scripts — not ES modules, not a fetched JSON
manifest — so games also work on `file://`. Conventions: games inject their own
prefixed CSS, synthesize sounds with WebAudio (no `media-src` CSP changes),
must not leak answers (no `data-tip`, no pinyin of unfilled slots, no
auto-play readings — the host stops all media on game entry; TTS/recordings
only for *already-solved* text via `ctx.speak`/`ctx.playPoemAudio`), and
return `{destroy()}` from `create(ctx)` for cleanup. Wins are reported via
`ctx.recordWin(stars)` → host-owned `localStorage["poems.games.v1"]`, which
drives ⭐ badges on index cards, the **印章 stamp-collection** index view, and
the **进化伙伴 evolving companion** (a creature that levels up through a
40-stage power ladder — 细菌 → … → 麒麟 → 龙 — one form per 5 total ⭐; header
chip + panel in 印章 view + a full-screen evolution overlay on crossing a
threshold). The panel's full 40-stage strip is **hidden by default**
(`compStripOpen`, reset to closed on every page load) — only the current
stage's big icon/name/progress card shows; clicking that card expands the
strip (caret hint toggles 查看全部/收起), mirroring the click-to-expand
progress charts in `learnchinese.html`. The companion also **tags along
in-game** (host-owned top-right widget, `ctx.companion`): it introduces the
current game on entry (manifest icon+name+desc — game icons stay off the
poem-card title, where they crowded the heading); games signal
`cheer()`/`worry()` and can opt into the **feed-a-⭐ hint** via `onHint(fn)` —
1 ⭐ buys one hint, charged by the host only when `fn` returns true. Spending
is tracked as a reserved `_spent` number inside the games store; evolution
runs on **net stars** (earned − spent) and feeding is capped at the surplus
above the current form's threshold, so the companion never de-evolves. All of
it derives from the stars store and rides the 💾 backup (schema v2; `_spent`
merges by max on import). In the puzzle, tapping any slot showing a 汉字
speaks it (pool tiles stay silent — that would leak readings); full details
in `DESIGN.md`. Adding a game: new JS file +
`manifest.js` entry + `CORE_ASSETS` line in `sw.js`. Full plug-in contract and
per-game designs live in [`poems/games/DESIGN.md`](poems/games/DESIGN.md).

**进化伙伴 lineage design.** The 40-stage `LINEAGE` array (plus `EVO_STEP`,
`CG_CHEERS`/`CG_WORRIES`) lives in `poems/games/manifest.js` (search
`defineCompanion`), grouped with the game catalog — `poems.html` only holds a
1-stage fallback (search `let LINEAGE=`) used if that file fails to load. It
is deliberately **not** strict biology — stages are popular, recognizable
animals/plants ordered by
size/power within their own group (microbe → sea life → fish → amphibian →
reptile → dinosaur → bird → mammal → myth) so each "upgrade" reads as obvious
to a child with no science background (an earlier version used the real
evolutionary tree; it was replaced because most stages — 领鞭毛虫, 提塔利克鱼,
古菌 — meant nothing to a kid). Each entry is a flat `{tw, e, zh, en, fact}`
object with nothing else depending on its content, so the mapping is meant to
be retuned freely — reorder, rename, or swap animals without touching any
other code. `tw` is a Twemoji codepoint filename (e.g. `1f9a0` for 🦠) served
from `poems/twemoji/<tw>.svg`; `e` is kept only as the native-emoji `alt`-text
fallback. Icons render as `<img>` via the `evoImg()` helper rather than
plain emoji text, so they look identical and crisp across every platform at a
large size — the system emoji font varied wildly and rendered small. When
adding a new stage: pick an emoji, resolve its Twemoji codepoint (e.g. via the
`@twemoji/parser` npm package — don't hand-derive hex from memory, variation
selectors/ZWJ sequences make that error-prone), copy the matching SVG from
`@twemoji/svg` into `poems/twemoji/`, and add the `CORE_ASSETS` line in
`sw.js`. Twemoji graphics are © Twitter, Inc and contributors, CC BY 4.0 —
attribution lives in the page's overall credits footer (`renderCreditsFooter`),
not duplicated per-panel.

### `_credits` structure

Each entry in the `_credits` array of `poems-media.json`:

```json
{
  "name": "Display name",
  "url": "https://www.youtube.com/playlist?list=PLAYLIST_ID",
  "note": "optional free-text",
  "titleOnly": true   // omit or false to require author in video title too
}
```

- Entries are processed in order; first match wins.
- `titleOnly: true` skips the author check (used for playlists whose video titles don't include the poet's name, e.g. 可可读课本).
- Classical-text authors stored as `《孟子》` have their brackets stripped before matching.

### Audio sources

`audio` in `poems-media.json` comes from one of two credited sources, distinguished by URL domain (see `audioSourceLabel()` in `poems.html`, which sets the 🎙️ button's tooltip accordingly):

- **香港教育局** (`edb.gov.hk`) — the official curriculum mp3s; audio numbers are looked up by grepping the cached `poems/playlist-cache/jilei.html`-style page (see "Updating video links" workflow) for the poem's title, since titles don't map to a predictable file number.
- **白云出岫《小学生必背古诗词》** (`ximalaya.com` / `xmcdn.com`, m4a) — supplements poems the EDB list doesn't cover. There is no script for this yet (unlike video); episodes are matched by hand against `poems/playlist-cache/224846.xml` (the album's RSS feed, snapshotted locally since Ximalaya's live track-list API blocks scripted access with an anti-bot `webtk` check). When parsing that XML, match CDATA content up to the first literal `]]>`, not the first `]` — some episode titles contain a literal `]` (e.g. `[常记溪亭]`) that breaks naive `[^\]]*`-style regexes and silently drops the item. Convert titles traditional→simplified (`zhconv`) before matching authors — the feed mixes scripts (e.g. 曾幾 vs 曾几).
- **Any new audio host must be added to `poems.html`'s CSP `media-src` allowlist** or playback fails silently (no HTTP error — the browser blocks the request outright; `curl` checks won't catch this).

### Matching logic (`fetch-playlist-videos.py`)

- Video title is converted from traditional → simplified (`zhconv`) before matching.
- Author: plain substring match (brackets stripped).
- Poem title: word-boundary match (no adjacent Han character on either side) **or** prefix match (≥ 4 chars, left-boundary only — handles abbreviated local titles like 十五夜望月 matching 十五夜望月寄杜郎中).
- Trailing qualifiers like `（其一）` are stripped and the bare title is also tried.

### Updating video links

```bash
# Dry run — show proposed changes without writing
python fetch-playlist-videos.py --dry-run

# Apply — only adds links for poems that have none
python fetch-playlist-videos.py

# Force — upgrade to higher-priority source even if already linked
python fetch-playlist-videos.py --force

# Purge and reassign from scratch (use after reordering _credits)
python fetch-playlist-videos.py --purge
```

**Manually-pinned links.** A `video` URL that carries a playlist reference
(`&list=…`) is treated as **manually pinned** — `fetch-playlist-videos.py` never
replaces, upgrades, or purges it (`is_pinned()`), even under `--force`/`--purge`.
Use this to hand-pick a specific video for a poem (e.g. the two 《绝句》); the
links the script writes are bare `watch?v=ID` URLs, so they're never pinned. The
player (`openVideo` in `poems.html`) extracts the video id and ignores the
`list`/`index` params, so a pinned URL still plays just that one video.

### Browser-export fallback for large / members-only playlists

yt-dlp can only enumerate public playlist items (YouTube serves 100 per page,
and members-only items are invisible without authentication). For any playlist
that needs full coverage:

1. Open the playlist URL in Chrome (log in if needed for members-only content).
2. Scroll to the bottom so all videos are loaded.
3. In DevTools → Elements, find `<div id="contents">`, right-click →
   **Copy → Copy outerHTML**.
4. Save the clipboard to `poems/playlist-cache/<PLAYLIST_ID>.html`
   (the playlist ID is the `list=…` value in the URL).

`fetch_playlist()` checks for this file first; if found it parses the HTML
instead of calling yt-dlp, giving access to the full list including
members-only items that were visible when you exported.

**"Basic" poem entries.** A poem can be added with only `lines[].{text,pinyin,zh,en}`
+ `titlePinyin`/`titleEn` and empty `chars`/`notes`/`sandhi` — the app only
*requires* per-line pinyin (`buildLine` splits it 1:1 against han characters)
and a `chars` array (the glossary reads `poem.chars.length`; empty renders as
"Characters (0)", harmless). Per-line `zh`/`en`, `notes`, line `rhetoric`, and
`sandhi` are all optional/gated — this is how 春江花月夜 was added to g7
without the full per-character glossary treatment of its neighbors. Upgrading
a basic entry to full later only means filling in `chars`/`notes` and running
the sandhi generator (see previous paragraph) — the `lines[]` don't change.
**Source-text substitution**: the app's `isHan` is `/[一-鿿]/` (BMP
U+4E00–U+9FFF only) — a source character outside that range (e.g. the CJK
Ext-B variant 𢭏 in some 春江花月夜 transcriptions, in `捣衣`) is treated as
punctuation by `buildLine`/`buildTitle`, desyncing every pinyin syllable after
it from its character. Swap such variants for their standard-range equivalent
before adding a poem, and check with `[...text].filter(isHan).length ===
pinyin.trim().split(/\s+/).length` per line.

## Math terms (`math.html`)

English → Chinese vocabulary for grades 4–9 plus US Prealgebra, Algebra 1 and
Geometry and later trigonometry: 468 terms in 24 topic groups, UI in
English with short Chinese glosses, terms in simplified characters.

- **Data loading**: `math/terms.json` by `fetch` when served; on `file://`
  (fetch is blocked) `math/terms.js` through a `<script>` tag, so a
  double-clicked page loads by itself; a file picker only if both are missing.
  **After editing `terms.json`, run `python3 math/build-local.py`** or local
  mode shows old data.
- **Grades** are approximate, one per system: `us` = California CCSSM, `cn` =
  2022 national curriculum in 人教版 order, including the 2024–2026 books (e.g.
  solving equations is now grade 7; 数对, 负数 and 百分数 are grade 6). Beijing
  has no separate standard. California sets no grades in high school: `us` 9 =
  the usual Algebra 1 year, 10 = later (Geometry on). `4` = grade 4 or earlier; `9`/`10`/`0` are defined in
  `meta.fields`. The grade filter matches exactly, not cumulatively.
  The system switch is California / Beijing / **Both**. Blue (`--us`) is always
  California and red (`--cn`) always Beijing. In Both, a grade shows terms taught
  in that grade in *either* system, and each card's stripe says which (split =
  both; with All grades it means "taught somewhere in 4–9").
- **Course** (`course`: any of `pre`, `alg`, `geo`) is a separate filter that
  combines with the grade filter. It is absent on elementary basics and on terms
  those courses do not use. Terms first taught after grade 9 in both systems show only with grade All, and have no
  stripe in Both.
- **Hint**: opens on hover, keyboard focus or tap of the Chinese term, with
  pinyin, both descriptions, all formulas and any US/China difference (`note`).
  Clicking the term also speaks it. The card shows every `eq`, one per line.
- **Chinese speech**: rate 0.5. `pickVoices()` puts Apple's character voices
  (Eddy, Flo…) last because they misread terms; `poems.html` (`pickVoice`) and
  `learnchinese.html` (`pickZhVoice`) do the same, so keep the three lists equal. `sayZh()` swaps characters that
  voices misread for a one-reading homophone (相 xiàng→象, 差→插, 率→律, 称→趁, 分子→芬子),
  in the spoken text only. Add to `SAY` when another misreading turns up.
- **Formulas** use a small backslash-free syntax (`frac{a}{b}`, `sqrt{x}`,
  `x^2`…; `sin`, `cos`… and Greek letters are typed plainly) that `toMath()` turns into native MathML: no math library. A new
  command must be added in both `toMath()` and `COMMANDS` in `build-local.py`.
- **Progress**: `localStorage["math.progress.v1"]` = `{id:{v,s,at}}` (views,
  times spoken, last ms). A view is a hint kept open 0.7 s, or a click, once per
  opening. Term `id`s are the storage keys, so **never rename an id**. There is
  no backup file or Drive sync for it. `math.prefs.v1` holds the filter settings.

## Conventions for future edits

- Keep everything in `learnchinese.html` unless there's a strong reason not to.
- UI text is **Traditional Chinese**; match the surrounding tone and wording.
- After editing the JS, sanity-check syntax (the script is one big block).
- Update this file when you add a mode, option, shortcut, or data-model change.

## Privacy

This guide contains no secrets and is safe to commit publicly. (There is no way
to make a single file private inside a public GitHub repo — to keep it private,
add it to `.gitignore` so it stays local only.)

## License

CC BY-NC-SA 4.0 — see [`LICENSE`](LICENSE) and [`README.md`](README.md).
Copyright © 2026 [haha-vibe](https://github.com/haha-vibe). The author retains
all rights and may relicense commercially.
