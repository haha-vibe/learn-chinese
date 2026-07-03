# Poem games (诗歌游戏) — overall design

Games that build a **feel for Chinese writing and taste for the language**
(字形 character form, 字音 sound, 词感 word sense, 诗句节奏 line rhythm) on top
of the poems the student is already reading in `poems.html`.

## Goals & constraints

- **Many games over time.** The game catalog will keep growing; adding a game
  must not require surgery on `poems.html`.
- **Minimal impact on `poems.html`.** The main app keeps its single-file,
  no-dependency, offline-first character. Games are *loadable plug-ins*: one
  classic-script JS file per game under `poems/games/`, loaded on demand.
- **Works everywhere `poems.html` works** — hosted (GitHub Pages), offline via
  the service worker, and `file://` (classic `<script src>` injection works on
  `file://`, unlike `fetch()` and ES modules — this is why games are classic
  scripts registering into a global, *not* ES modules and *not* a fetched JSON
  manifest).
- CSP already allows same-origin scripts (`script-src 'self'`); game sounds use
  the Web Audio API (synthesized, no media files → no `media-src` change).

## Architecture

```
poems.html                        ← host: ~100 lines, stable API, rarely touched
  window.PoemGames.define([…])    ← called by manifest.js (game catalog)
  window.PoemGames.defineCompanion({…}) ← called by manifest.js (进化伙伴 data)
  window.PoemGames.register({…})  ← called by each game file (implementation)
  route "#game/<gameId>/<poemId>"
poems/games/manifest.js           ← catalog (id/icon/name/desc) + 进化伙伴 LINEAGE/cheers/worries data
poems/games/<gameId>.js           ← one self-contained file per game (JS + its CSS)
```

### Host responsibilities (in `poems.html`)

1. **🎮 button** in the poem-view toolbar. Click → uses `manifest.js` (already
   preloaded at boot, see below; re-fetches only if that failed) → if one
   game, start it; if several, show a chooser modal.
2. **Routing**: `#game/<gameId>/<poemId>`. Entering the route stops all media
   (audio would read out the answers!), lazily injects
   `poems/games/<gameId>.js` (once), and calls the game's `create(ctx)`.
   Leaving the route (back button, `exit()`) calls the game's `destroy()`.
3. **Context (`ctx`) passed to `create`** — the whole API surface a game sees:
   - `poem` — the poem object (`lines[]` with `text`/`pinyin`, `chars[]` with
     per-char `pinyin`/`zh`/`en`, `title`, `author`, …).
   - `poems` — all loaded poems (distractor material).
   - `root` — the DOM element to render into (the page `#root`; the game owns
     it until destroy).
   - `el(tag, cls, text)` — the host's element helper.
   - `exit()` — navigate back to the poem view.
   - `speak(text)` — TTS (zh voice) for *already-solved* text as a reward;
     never use it on unsolved answers.
   - `playPoemAudio()` — play the poem's real recitation (真人朗读) if one is
     linked in `poems-media.json`; returns `false` when there is none.
   - `stopAllMedia()` — stop audio/TTS/video.
   - `recordWin(stars)` — report a completed game (1–3 stars). The host
     persists it and drives the star badges + 印章 stamp collection (below).
   - `companion` — the in-game buddy widget (see "Evolving companion" below).
     Host-owned; the game only sends signals:
     - `companion.cheer()` — call on progress (a line locked, a win): bounce +
       particles + a happy speech bubble.
     - `companion.worry()` — call on setbacks (wrong lines, fail): wobble +
       an encouraging bubble.
     - `companion.say(text, ms?)` — make the buddy talk (custom tips).
     - `companion.onHint(fn)` — opt into the **feed-a-⭐ hint**. `fn` must
       perform one hint and return `true`, or return `false` when no hint is
       possible right now (host then charges no star). The host owns the
       button, the star check, and the deduction; the game only implements
       what a hint *does*.
     The buddy also **introduces the game on entry** (its bubble shows the
     manifest's `icon`+`zh`+`desc`, plus the feed-hint tip; tapping the buddy
     repeats it) — so games should NOT put their icon in the poem-card title;
     the game's identity lives on the companion.

### Progress, star badges & 印章 stamps (host-owned)

- `localStorage["poems.games.v1"]` = `{ <gameId>: { <poemId>: { stars, wins,
  last } } }`, written only via `ctx.recordWin` (best stars kept).
- Index cards (按年级 / 已读 views) show a small ⭐ badge for the poem's best
  result across games; a new **印章** index view renders one seal per poem
  (red = collected by winning any game on it, with its star count; grey
  dashed = not yet), grouped by grade.
- The 💾 read-backup export is **schema v2**: `{app:"poems-read", version:2,
  viewed, games}`; import still accepts v1 files and merges `games` keeping
  the best stars/wins per poem.

### Evolving companion (进化伙伴)

A single creature that levels up through a **40-stage, kid-intuitive power
ladder** — 细菌 → 海洋小生物 → 鱼 → 两栖 → 爬行 → 恐龙 → 鸟 → 哺乳动物 →
麒麟 → 龙 — deliberately *not* strict taxonomy: popular animals ordered by
size/power within their group, so each upgrade reads as obvious to a child.
The **data** (`lineage`, `evoStep`, `iconBase`, `cheers`, `worries`) lives in
`poems/games/manifest.js` via `window.PoemGames.defineCompanion({…})` —
grouped there with the game catalog it accompanies, so it's one place to
retune. The **rendering logic** (`evoImg`, the chip/panel/strip builders, the
star economy, the in-game widget) stays in `poems.html`, since it's wired to
that file's `el()` helper, CSS classes, and localStorage keys — see the
`LINEAGE` declaration + rationale comment there. One form per `evoStep`
(=5) ⭐. Icons are **self-hosted Twemoji SVGs**
(`poems/twemoji/<codepoint>.svg`, CC BY 4.0, credited in the page footer),
rendered big and crisp via the host's `evoImg()`. Surfaced as:
- a **chip** in the index header (`current form · Lv.N`, links to 印章 view);
- a **panel** atop the 印章 view: big form, name, level, ⭐ 能量, a progress
  bar to the next evolution; the full 40-stage **lineage strip** is collapsed
  by default and expands on clicking the card (past forms in colour, current
  ringed, future forms greyed as visible goals);
- an **in-game buddy** (top-right fixed widget below the toolbar row,
  host-created on game entry, removed on exit): big current form (~104px,
  72px on narrow screens) + a feed button, speech bubble opening leftwards.
  On entry it **introduces the game** (manifest icon+name+desc + feed tip;
  tap the buddy to hear it again), reacts to the game's `cheer()`/`worry()`
  signals, and sells hints — see the star economy below.
- When a game win (`ctx.recordWin`) pushes net ⭐ across a 5-star boundary,
  the host shows a full-screen **evolution overlay** (old form shakes → white
  flash → new form pops in with its name/fact, jingle, confetti), scheduled
  ~1.6 s after the win so the game's own banner lands first. A win adds ≤ 3 ⭐,
  so at most one boundary is ever crossed per win.

**Star economy (feed-a-⭐ hints).** Stars double as hint currency. The games
store carries a reserved `_spent` counter (a plain number — every object
iterator over the store naturally skips it), incremented by the host's
`spendStar()`. Evolution and all displays run on **net stars**
(`netStars()` = earned − spent). Feeding draws only on `feedableStars()` —
the surplus above the current form's 5-star threshold — so **the companion
can never de-evolve**; with no surplus the feed button dims and the buddy
asks for more stars instead. One feed = one hint = 1 ⭐, charged only after
the game's `onHint` handler returns `true`. `_spent` lives inside the games
store, so it rides the v2 💾 backup automatically; import merges it with
`max()` (re-importing can't mint spent stars back).

**Why `manifest.js` is fetched eagerly, unlike per-game files.** The chip
lives in the page header and renders on every view, not just inside a game —
so unlike `poems/games/<id>.js` (only needed once a game is actually opened),
`manifest.js` is loaded at page boot, in parallel with the poem-data fetches,
*before* the first render (see the boot IIFE in `poems.html`). A load failure
there is non-fatal: `LINEAGE`/`CG_CHEERS`/`CG_WORRIES` keep a built-in
1-stage fallback so the rest of the app still works — the companion just
freezes at Lv.0 until a reload succeeds. `ensureManifest()` is idempotent
(guarded by `GAME_INDEX.length`), so the 🎮 button's own call is normally a
no-op and only actually fetches if the eager boot load failed.

### Game module contract (in `poems/games/<id>.js`)

```js
(function(){
  window.PoemGames.register({
    id: "puzzle",                    // must equal the filename stem
    create(ctx){                     // build UI inside ctx.root
      …
      return { destroy(){ … } };     // remove document/window listeners, timers
    }
  });
})();
```

- **CSS**: each game injects its own `<style>` (id-guarded, prefixed class
  names e.g. `.pz-*`) — the game stays one file, and `poems.html`'s stylesheet
  stays game-free.
- **Cleanup**: `destroy()` must remove any `document`/`window` listeners and
  timers. The host clears `root` itself.
- **Persistence**: games must not touch the app's localStorage keys; if a game
  needs to save anything (best scores…), use the `poems.game.<id>.` prefix.
- **UI language**: simplified Chinese, matching `poems.html`.
- **No answer leaks**: don't attach `data-tip` (the host tooltip would reveal
  glosses), don't auto-play readings, don't show pinyin of unfilled answers.

### Service worker

Game files are `CORE_ASSETS` in `sw.js` (offline after first visit; ETag-based
"content updated" detection covers them like any other asset). Adding a game =
new `poems/games/<id>.js` + one entry in `manifest.js` + one line in
`CORE_ASSETS` — the last touches `sw.js`, so it rides the usual
once-per-working-set cache bump rule.

## Game roadmap

| # | Game | Trains | Status |
| --- | --- | --- | --- |
| 1 | 🧩 补全诗句 (fill-in puzzle, below) | 字形辨析, 词感, 记诵 | **implemented** |
| 2 | 🔀 诗句排序 — reorder shuffled lines of a poem | 篇章结构, 韵律 | idea |
| 3 | 🔗 对句连线 — match upper and lower lines (出句/对句) across poems of a theme | 对仗, 语感 | idea |
| 4 | 🎵 押韵挑选 — pick the rhyming character for the line end | 韵脚, 字音 | idea |
| 5 | 🎧 听音辨字 — hear a line (TTS/recording), assemble it from characters | 听力, 字音→字形 | idea |

---

## Game 1 — 🧩 补全诗句 (multiple-choice fill-in puzzle)

The poem body starts **empty** (every 汉字 is a blank slot; punctuation stays
visible; title/author shown). Below it sits a shuffled **pool** of candidate
tiles. Fill every slot, then check.

### Pool composition

Tiles are single characters **and 2-character words**. Correct tiles exactly
cover the poem: each line is randomly partitioned into single-char tiles and
adjacent-pair word tiles (~35% pairing), so the partition differs every game.
Distractors are added to make the pool **roughly half incorrect**, drawn from
four generators (in falling priority, quotas rebalanced when a category runs
dry):

| Type | Source | Example (poem has 明月) |
| --- | --- | --- |
| 同音/近音字 | chars from *other* poems whose toneless pinyin matches a poem char (`chars[]` gives every char's pinyin) | 名 for 明 |
| 形近字 | curated confusable groups (未/末, 己/已, 人/入, 鸟/乌 …) | 用 for 月 |
| 半对词 (partial-word trap) | a real adjacent pair from the poem with **one char swapped** for a homophone/confusable — the word *looks* usable but plants one wrong char; the right move is picking the single-char tiles instead | 明日 |
| 无关字/词 | random chars & real adjacent pairs from other poems, containing no char of this poem | 春风 |

Guards: a distractor single is never a char of this poem (it would just be a
spare correct tile); a distractor word is never an actual adjacent pair of the
poem; pool distractor texts are deduplicated. Distractor count ≈ correct-tile
count, capped at 18 for long poems.

### Adaptive distractors (弱字)

Distractor selection **prefers 弱字** — characters any student answered wrong
in the 认汉字 app (same-origin `localStorage["students"]`: negative `mastery`
count in practice or quiz, unioned across students since the poems app has no
student concept). Applied wherever a candidate set is drawn (homophones,
confusables, trap-word replacements, irrelevant fill), so the puzzle quietly
re-tests exactly what the learner confuses. Absent/unparseable data degrades
to the uniform behavior.

### Interaction

- **Click a pool tile** → it *flies* (animated clone) to a **random unfilled
  slot**; a word tile flies to a random pair of adjacent free slots in one line
  (if no such pair exists, the tile shakes and stays).
- **Words split on landing**: each char occupies its own slot; afterwards all
  in-poem manipulation is per-char (keeps the slot model uniform — a slot holds
  exactly 0 or 1 char — so swaps are always well-defined).
- **Drag** (pointer events, mouse + touch): pool tile → slot; placed char →
  another slot (**swap** if occupied); placed char → pool area (return). The
  move only commits on release; anywhere else cancels.
- **Double-click** a placed char → returns to the pool (as a single tile).
- **Tap any slot showing a 汉字** (placed, locked-green, hinted-grey, or
  revealed after a fail) → `ctx.speak` sounds it out. Pool tiles stay silent
  on purpose: hearing a candidate would give its reading away for free, while
  a char already in a slot is visible anyway — speaking it only reinforces
  字音. (The click that trails a drag is muted.)
- Slots of a line that has been checked correct are **locked** (green, inert
  except tap-to-speak).
- Placement plays a short pop whose **pitch rises** as the line fills.

### Stages (关) for long poems

Poems longer than a 绝句 (> 28 汉字 or > 4 lines) are split into **stages** of
consecutive lines (≤ 28 chars & ≤ 4 lines each; a tail of < 12 chars merges
into the previous stage — a 律诗 becomes 2×4 lines, 两小儿辩日 several 关).
Only the current stage's lines are active; earlier stages stay solved and
locked, later ones are dimmed and inert. Each stage gets its **own pool and
own 5 hearts**. The stage indicator (第 x/y 关) hides for single-stage poems.

### Checking — 5 ❤️, and the check button doubles as the hint button

Checks are shown as five hearts. A check that **locks at least one new line is
free**; a check with **no newly completed line costs one heart** (it breaks
with a small animation) and doubles as a hint. Per check, each not-yet-locked
line of the current stage:

- **incomplete** → skipped;
- **complete & correct** → locked green + staggered per-char bounce + happy
  arpeggio + **TTS reads the solved line aloud** (reward that reinforces
  pronunciation — only ever solved text; skipped on the stage/game-completing
  check, where the fanfare and then the real recitation own the soundstage —
  otherwise the recording would cut the TTS off mid-line);
- **complete & wrong** → shake.

On a no-progress check (including pressing 检查 with nothing filled — that's
just buying a hint), the first empty slot is **revealed** in a grey "given"
style: the correct char appears, the slot locks, and the matching tile
**stays in the pool** as leftover noise. If that gift completes a line, the
line is evaluated immediately (locks if correct); the heart is still spent —
it paid for the hint.

The **companion's paid hint** (`companionHint`, wired via
`ctx.companion.onHint`) is the same gift — reveal the first empty slot, same
grey style, same may-complete-a-line/stage follow-through — but costs **1 ⭐
instead of a heart** (the host charges it). Returns `false` (no charge) when
the game is frozen or no slot is empty. The two hint paths coexist: hearts
are the free-but-lossy way, stars the spend-progress way.

### Win / fail / stars

Stage cleared → small confetti + 4-note fanfare + 下一关. All stages cleared →
**win**: big confetti, fanfare, then — after the fanfare has fully played out
(~1.4 s), never overlapping it — the poem's real recitation
(`ctx.playPoemAudio()`) as the victory lap, and `ctx.recordWin(stars)` mints
the 印章 stamp. **Stars** (per stage, by hearts lost): 3 = none lost, 2 = up
to two, 1 = any win; a multi-stage game scores the **minimum** across stages. A retry
after seeing the answer regenerates the pool (new partition + distractors), so
re-earning stars still requires recall — deliberately no star cap after a
fail: memorizing the answer *is* the learning goal.

Hearts exhausted → **fail**: interaction freezes, **查看答案** reveals the
answer — green outline where the student was right, plain correct chars
elsewhere, hinted slots keep their grey. 重试本关 (multi-stage) retries just
that stage; 再玩一次 restarts the poem.

### Out of scope (deliberate)

- No pinyin display in-game (would neutralize the homophone distractors).
- No word-segmentation dictionary — "words" are adjacent pairs of the actual
  text, which for classical poetry are at least true prosodic units.
- No timer / speed pressure — the app's tone stays gentle.
