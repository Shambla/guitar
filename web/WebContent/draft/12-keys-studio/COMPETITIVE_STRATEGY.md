# Competitive Strategy — Chordify Teardown & Product Roadmap

Strategic teardown of **Chordify** (`https://chordify.net`) and comparison against adjacent practice platforms (**Moises**, **Songsterr**, **Ultimate Guitar**, **Loopz**), paired with our **5-pillar differentiation roadmap** for **12 Keys Guitar Studio** (working rebrand candidates in [`TODO.md`](TODO.md): *Tasty Jams* / *Play Over It* — keeping "YouTube" / "YT" out of the product name per YouTube branding guidelines).

---

## 1. Executive Summary

Chordify proved massive organic demand for instant "paste a YouTube link → play along with synced chords" practice while hosting zero copyrighted audio. However, its product ceiling is low (**triad-only chords, zero improvisation guidance, aggressive paywalling of core practice utilities, and ad-blocked UX**), and its free tier increasingly burns user goodwill (e.g., counting broken Error 150 embeds against daily quotas).

**Our position:** Keep the frictionless zero-audio-hosting embed model, give away the **core practice essentials free** (speed, A–B loop, transpose, print/PDF, MIDI export), and win guitarists & improvising musicians on **timing clarity (lookahead + ghost preview), real harmonic intelligence (modulations + borrowed tones + functional Blue/Yellow/Red overlays), and an interactive Live Improv Coach (`$4.99/mo`)**.

---

## 2. What to Borrow from Chordify (Validated Mechanics)

These patterns drive acquisition, trust, and habit formation without creating YouTube ToS risk:

| Pattern | Why it works | How we implement it |
| --- | --- | --- |
| **Zero-audio-hosting YouTube embed + cached chord JSON** | Instant playback with zero copyrighted audio storage or proxy bandwidth cost | Official YouTube IFrame embed + static JSON files at [`timelines/{id}.json`](timelines/README.md) (timestamps, chord symbols, `rootPc`, `quality`, key, and `keyChanges` only); `/api/yt-resolve` & `/api/yt-stream` return `410 GONE`. |
| **Zero-signup try-first flow** | Visitors hear value in under 10 seconds before hitting an account wall | Open the studio directly into interactive keys, neck, synth, and pre-cached preset tracks (`IMU0ctb7E60`) with no login gate. |
| **4-beat bar rails** | Anchors rhythmic anticipation better than isolated chord text | Visual beat/bar structure inside the timeline so players feel phrase length and harmonic rhythm, not just chord names. |
| **`3-2-1` count-off** | Eliminates rushed downbeat entries after clicking Play or looping A–B | Planned lightweight visual + optional click count-off before playback/loop restart. |
| **Curated full-experience demos** | Guarantees a clean "wow" moment even for users who don't paste a link | Bundle verified, manually cleaned timelines (like `IMU0ctb7E60.json`) with clean embed playback and modulation annotations. |
| **Programmatic song pages** | High-intent SEO entry point (`"<song> chords"` / `"<song> key & scale"`) | Roadmap: static per-song study pages generated from verified `timelines/{id}.json` metadata plus scale/guide-tone breakdowns (see Pillar 5 `curriculum` agent). |

---

## 3. Chordify Friction Points & Competitive Gaps

Observed directly during live testing and echoed across musician reviews/forums:

1. **Broken embeds still consume daily quota:** When a YouTube video returns **Error 150** (embed disabled by rights holder), Chordify still deducts `1/2` of the user's daily free song quota — delivering zero playable value while pushing them toward a paywall.
2. **Restrictive daily song caps + degraded playback:** Hard `2/4` daily song caps and disabling chord sync on song `#3` interrupt real practice sessions mid-rehearsal.
3. **Paywalling basic practice tools & renewal friction:** Core practice mechanics — **playback speed, A–B looping, capo, transpose, PDF export, and MIDI export** — are locked behind Premium (`$8/mo` or `$42/yr`), and Premium Plus promotional pricing (`$1/mo` Yr1 → `$54/yr` renewal) generates recurring billing frustration.
4. **Intrusive display ads blocking UI controls:** Overlapping ad units physically obscure `+ more` action menus and playback controls during active use.
5. **Mobile layout defects:** Title clipping, cramped viewports, and hidden toolbars degrade phone/tablet practice on a music stand.
6. **Duplicate search entries:** Poor deduplication across YouTube uploads wastes quota clicks on dead or out-of-sync versions of the same song.
7. **Triad-only / zero-improv-guidance ceiling:** Chordify stops at basic chord labels. It cannot tell a guitarist *what scale fits*, *when a song modulates*, *which tones are borrowed*, or *which 3rd/7th guide tones to land on* when improvising.

### Adjacent Competitor Landscape

| Competitor | Strength | Blind Spot / Opportunity for Us |
| --- | --- | --- |
| **Chordify** | Fast paste-a-link chord diagrams + massive song SEO | Triad-only, Error 150 quota waste, aggressive paywall on speed/loop/transpose/PDF/MIDI, ad-blocked UI, zero improv coaching |
| **Moises** | Best-in-class stem separation, smart metronome, practice mixer | Heavy audio processing/licensing footprint; less focused on real-time fretboard theory, modal color-coding, and guide-tone soloing |
| **Songsterr** | Accurate crowd-curated tabs + synced multi-instrument playback | Note-for-note memorization focus; weak at modal improvisation, dynamic key/modulation framing, and ear/chord-tone targeting |
| **Ultimate Guitar** | Huge chord-sheet & tab catalog, community versions | Static text-scroll culture, heavy upsells/clutter, inconsistent transpositions, no live timing ribbon or pitch-scored improv feedback |
| **Loopz** | Clean lightweight jam loops & drum grooves for practice | Not tied to real songs/YouTube timelines, harmonic analysis, or dynamic chord-tone fretboard overlays |

---

## 4. Our 5-Pillar Differentiation Plan

### Pillar 1 — 48px Lookahead Playhead Ribbon + 1s Fretboard Ghost Preview
- **Problem solved:** Knowing the *current* chord (`Bm`) without knowing whether it lasts 1 beat or 8 beats creates constant anxiety when soloing or strumming (see [`TODO.md` #5](TODO.md)).
- **Solution:**
  - Upgrade `#yt-timeline` into a **48px time-proportional horizontal scrolling lookahead ribbon** (Piano-Roll / Synthesia-inspired intuition).
  - Block width scales proportionally to duration (`(seg.end - seg.start) * 64` px, `46px` minimum) with **Blue / Yellow / Red** functional harmony coding, a fixed left-offset playhead needle, smooth `performance.now()` CSS `transform: translateX(...)` interpolation between YouTube's ~4 Hz `getCurrentTime()` ticks, draining progress fill inside the active block, and click-to-seek on every segment.
  - **1s Fretboard Ghost Preview:** When the upcoming chord starts within `1.0s`, render subtle dashed outer rings (`.next-chord-ghost-ring`) on the next chord's target pitches on the SVG fretboard so players' fingers move *before* the downbeat.

### Pillar 2 — Sliding-Window Modulations + Borrowed-Tone Target Badges
- **Problem solved:** Songs that modulate or borrow out-of-key chords stay stuck on one stale scale (e.g., staying locked on A minor after a track shifts sharp — see [`TODO.md` #7](TODO.md)).
- **Solution:**
  - **14-second sliding Krumhansl–Schmuckler key-detection window** (`2s` hop) inside `analyzeAudioBuffer()` with hysteresis (candidate key must beat the active key score by `> 0.12` for `>= 6s`, snapped back to the nearest non-diatonic chord start), returning `keyChanges: [{ time, keyId, focusMode, keyLabel, confidence }]`.
  - Optional `#chk-yt-autosync` auto-switches the studio key/mode as playback enters a new key region, paired with a non-blocking modulation toast badge (`.yt-mod-toast`, e.g., `Modulation → F♯ Major`).
  - **Borrowed-Tone Target Badges:** Any `activeChord.chordPcs` tone outside the current key's diatonic `fretboardNotes` renders across strings/frets `0..12` as `.fret-note.is-chord-target.is-borrowed-target` (with `.is-chord-root` when matching `rootPc`, crisp amber/gold styling in neon mode and dashed styling in print mode).

### Pillar 3 — ToS-Safe 3-Tier Cold Start + YouTube `onError` Guard
- **Problem solved:** Redeploys dropping locally saved timelines, dead YouTube Error 150 embeds wasting user time, and legal/IP risk from audio downloading (see [`TODO.md` #6](TODO.md)).
- **Solution:**
  - **Tier 1 (Shared static cache):** Fetch `./timelines/${videoId}.json` first (instant load on static hosts like S3/Vercel/GitHub Pages with zero backend and zero audio stored).
  - **Tier 2 (Browser cache):** Fall back to `localStorage` (`yt_tl_${videoId}`, **40-song LRU cap**) after running `cleanTimelineSegments()` (merging `< 0.6s` flicker segments) and key inference via `detectKeyFromChroma()` when Live Tab confidence is `0`, so static users get instant replay without `server.py`.
  - **Tier 3 (Self-serve capture):** When no cached timeline exists, guide users into **Local Audio** analysis, **Live Tab Audio** (`getDisplayMedia`), or a planned **Tap-In Scratchpad** (tap chord changes live while listening, then save/export clean JSON). Optionally `POST ./api/chord-timeline` (preserving `rootPc`, `quality`, and `keyChanges`) or download JSON when running locally.
  - **`onError` Guard:** Official YouTube IFrame `onError` handler catches **Error 100 / 101 / 150** ("Video unavailable / embed disabled") and displays a clear, actionable message suggesting an alternate upload or Local Audio — never a silent dead-end or wasted quota.

### Pillar 4 — Anti-Chordify Free Core + `$4.99/mo` Live Improv Coach
- **Pricing stance:** Zero ads blocking controls. No daily song caps. Never charge to retry after an Error 150 embed.
- **Free forever (core practice utilities):**
  - 12 Keys × 8 Modes interactive fretboard & functional color-coding
  - Playback speed (`0.5x–1.0x`), A–B looping, transpose, capo/box filters
  - Print/PDF chord & scale sheets + zero-dep MIDI export
  - Cached & browser-local YouTube play-along timelines + Web Audio synth + basic mic pitch tuner
- **Paid tier — `$4.99/mo` (7-day trial, already wired in Stripe test mode):**
  - **Live Improv Coach** powered by `js/mic-tuner.js`: real-time **guide-tone landing scoring** (detects whether improvised notes hit the active chord's 3rd, 7th, root, or borrowed target on strong beats), phrase timing feedback, and session heatmaps.
  - Future add-on **Mastery Packs** (one-time purchases): curated multi-song genre packs (Neo-Soul, Blues Turnarounds, Jazz Standards, Rock Modulations) with annotated target-tone soloing studies and backing grooves.

### Pillar 5 — Planned `agents/` Content & QA Pipeline
Internal automation directory (`agents/`, planned roadmap — **not yet implemented**) to keep catalog quality high without manual drudgery:

| Agent Role | Responsibility | Safety / Scope Boundary |
| --- | --- | --- |
| **`qa`** (Timeline Refiner) | Audit `timelines/*.json` for sub-`0.6s` flickers, missing `rootPc`/`quality`, suspect enharmonic spellings, dead YouTube Error 100/101/150 video IDs, and duplicate uploads | Metadata JSON only — zero audio downloading/storage |
| **`curriculum`** (Song Study Packs) | Generate structured Song Study Packs & programmatic song pages from verified timelines: harmonic overview, key/modulation map, recommended Pentatonic/CAGED boxes, and 3rd/7th guide-tone drills | Educational analysis & practice prompts derived from chord symbols |
| **`arranger`** (Chord-Only MusicXML) | Produce clean, legally conservative **chord-only MusicXML** lead sheets (slash rhythm / harmonic changes + rehearsal marks) for arrangers and print workflows | Chords & structure only — no copyrighted melody transcription (aligned with [`TODO.md` #4](TODO.md)) |

---

## 5. Rollout Phasing

1. **Now (Core Play-Along & Harmony Sprint):**
   - Ship Pillars 1–3 (`48px` scrolling ribbon, `1s` ghost rings, 14s sliding-window `keyChanges` + borrowed-tone overlay, `localStorage` 40-song LRU + `cleanTimelineSegments`, YouTube `onError` guard, cleaned `IMU0ctb7E60.json`).
2. **Next (Public Ship & UX Polish):**
   - Wire Stripe live Payment Link (`$4.99/mo` + 7-day trial), add `3-2-1` count-off & 4-beat bar rails, finalize mobile stand-mode polish, and build the Tap-In Scratchpad fallback.
3. **Growth (Moat & Catalog Engine):**
   - Ship `mic-tuner.js` Live Improv Coach guide-tone scoring, launch `agents/` (`qa`, `curriculum`, `arranger`), and publish curated programmatic song study pages + Mastery Packs.

---

## 6. Metrics to Watch

- **Activation:** `%` of first-time visitors who load a preset/key and play `>= 60s` without signing up.
- **Timeline reliability:** `%` of YouTube loads hitting Tier 1 (`timelines/`) or Tier 2 (`localStorage`) vs Error `100/101/150` fallback rate.
- **Harmonic trust:** Manual chord correction / re-analysis rate per saved timeline and average segment duration after `cleanTimelineSegments`.
- **Conversion (fair monetization):** Free-to-trial conversion driven by **Live Improv Coach** value (not paywalling speed/loop/transpose/PDF).
