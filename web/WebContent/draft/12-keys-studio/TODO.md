# TODO — 12 Keys studio

Shared checklist for Brian + teammate. Docs / wiring / ops first — don’t treat as a green light to casually rewrite all of `js/*`.

## Product / UX ideas (improv guitar app)

1. Guitar neck should stretch vertically — see it as large as possible. DONE pretty much, still slightly worth explroing though.
2. Option for **view mode**: keep all info panels, but add a toggle to focus on **scale**, **chord**, or a third focus if useful. DONE
3. Longer run: drums, electric bass, banjo, mandolin, etc.
4. MIDI Manipulator eventually if we scan for MIDI — regulatory/legal caution if scanning a melody and displaying it. Chords (esp. simple/famous progressions) are more fair game. MIDI Manipulator may stay a **secondary, nearby** surface with a toggle labeled something like “Tools for composers/arrangers.” Perhaps need for the drums so that drum music is scanned.
5. Need lookahead visuals so that users can time drum or guitar notes. A song said B minor chord, which was correct but it waas hard to know how long it would last? 1 beat 8 beats? Made me feel on edge to much. Scrolling lookahead visuals. Look at piano player Youtube videos to sort of get that vibe.
6. Bug with server.py where it saved stuff on local but doeesnt work with the redeploy? Some menu items like load and analyze are obsolete because they don't work any more? Workaround: One clean workaround that works on S3 with zero YouTube audio stored is **pre-saved chord timelines** (tiny JSON files with just timestamps, chord names, and key) for your most-requested YouTube songs. Which makes sense because chordify is sort of like that, and if it's a rare song no one has don't before you have to analyze it into a json first.
7. Scale didn't really update properly with songs that change key? It stand on A minor the entire time on the seecond indigo la end song even though it ended up having a lot of sharps later?
8. Name change? Tasty Jams? **Play Over It: Music Improv for Any Song on YouTube**.
9. Could add piano player, too, low priority. 


---

## Now / safe

- [x] Studio lives in this repo under `12-keys-guitar-studio/`
- [x] Site sandbox copy: `Shambla/guitar` → `web/WebContent/draft/12-keys-studio/` (unlinked from live nav)
- [x] Document requirements / installs (`REQUIREMENTS.md`, `requirements.txt`)
- [x] Local preview works: `python3 server.py 8142` → http://127.0.0.1:8142
- [x] Click-through QA: keys / print / synth / mic (verified on `feat/studio-ux-audit-and-view-modes`, zero console errors)
- [x] Decide: install **yt-dlp** or not — optional & local-only (static Vercel host now falls back cleanly to YouTube Embed + Live Tab Audio + Local Audio file analysis; local `.cache/yt/` capped at 60 MB / 24h)
- [ ] Get live site / remote deploy path healthy (Phase 0 wiring)

---

## Before any public ship (brianstreckfus.com)

- [ ] Site chrome: header/nav/footer matching improv-practice
- [x] Landing “Improv Practice” → `/12-keys/` first; classic `improv-practice.html` via bottom / banner links
- [ ] Optional prettier URL later (`/improv/` etc.) — redirect old paths; not urgent
- [x] Mobile CSS pass
- [ ] Soft-deprecate or keep PDF “Free gift — 12 Keys” section strategy
- [ ] Stripe $4.99/mo: create Payment Link, paste URL, uncomment stubs (scaffolded in `index.html`)
- [x] Branding rename (“Nano Banana” → Brian Streckfus — 12 Keys Guitar Studio)

---

## Later / harder

- [ ] Phase 2: key sync with improv-practice / practice-lab
- [ ] Phase 3: YouTube audio proxy on a real host (or keep `server.py` laptop-only)
- [ ] Harden membership beyond `localStorage` + `?member=true` if traffic warrants
- [ ] Push accepted studio fixes here first; mirror into site `draft/` when promoting

---

## Explicit non-goals (for now)

- [ ] Do **not** auto-deploy the site `draft/` folder
- [ ] Do **not** `brew install` anything without weighing it first
- [ ] Do **not** require `gh` just to run the studio locally
