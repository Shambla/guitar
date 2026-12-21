# TODO — 12 Keys studio

Shared checklist for Brian + teammate. Docs / wiring / ops first — don’t treat as a green light to casually rewrite all of `js/*`. See [`COMPETITIVE_STRATEGY.md`](COMPETITIVE_STRATEGY.md) for the Chordify competitive teardown & 5-pillar product roadmap.

## Product / UX ideas (improv guitar app)

1. Guitar neck should stretch vertically — see it as large as possible. DONE pretty much, still slightly worth explroing though.
2. Option for **view mode**: keep all info panels, but add a toggle to focus on **scale**, **chord**, or a third focus if useful. DONE
3. Longer run: drums, electric bass, banjo, mandolin, etc.
4. MIDI Manipulator eventually if we scan for MIDI — regulatory/legal caution if scanning a melody and displaying it. Chords (esp. simple/famous progressions) are more fair game. MIDI Manipulator may stay a **secondary, nearby** surface with a toggle labeled something like “Tools for composers/arrangers.” Perhaps need for the drums so that drum music is scanned.
5. Need lookahead visuals so that users can time drum or guitar notes. A song said B minor chord, which was correct but it waas hard to know how long it would last? 1 beat 8 beats? Made me feel on edge to much. Scrolling lookahead visuals. Look at piano player Youtube videos to sort of get that vibe.
    - **In progress (swarm sprint):** Upgrading `#yt-timeline` to a **48px time-proportional scrolling lookahead ribbon** (Blue/Yellow/Red functional coding, fixed playhead needle, `performance.now()` interpolation, active-block drain fill, click-to-seek) + **1s Fretboard Ghost Preview** (`.next-chord-ghost-ring` dashed rings on upcoming chord tones). Follow-up: 4-beat bar rails + `3-2-1` count-off (see [`COMPETITIVE_STRATEGY.md`](COMPETITIVE_STRATEGY.md)).
6. Bug with server.py where it saved stuff on local but doeesnt work with the redeploy? Some menu items like load and analyze are obsolete because they don't work any more? Workaround: One clean workaround that works on S3 with zero YouTube audio stored is **pre-saved chord timelines** (tiny JSON files with just timestamps, chord names, and key) for your most-requested YouTube songs. Which makes sense because chordify is sort of like that, and if it's a rare song no one has don't before you have to analyze it into a json first.
    - Workflow: analyze (Local Audio / Live Tab) → Save → file lands in `12-keys-guitar-studio/timelines/{id}.json` → **commit that JSON** on `feat/yt-chord-timelines` (see `timelines/README.md`). Redeploy / static host then serves instant Load.
    - **In progress (swarm sprint):** **3-tier cold start + `onError` guard** — `./timelines/{id}.json` → `localStorage` (`yt_tl_{id}`, 40-song LRU cache) with `cleanTimelineSegments()` (`<0.6s` flicker merge) & `detectKeyFromChroma()` key inference → Local Audio / Live Tab capture + `POST ./api/chord-timeline` (preserving `rootPc`, `quality`, and `keyChanges`). Official embed `onError` catches YouTube Error `100/101/150` with actionable fallback guidance. Cleaned `timelines/IMU0ctb7E60.json`.
7. Scale didn't really update properly with songs that change key? It stand on A minor the entire time on the seecond indigo la end song even though it ended up having a lot of sharps later?
    - **In progress (swarm sprint):** **Sliding-window modulation tracking + borrowed-tone overlay** — 14s Krumhansl–Schmuckler sliding window (`2s` hop, hysteresis `> 0.12` for `>= 6s`) returns `keyChanges` from `analyzeAudioBuffer()`, `#chk-yt-autosync` updates key/mode with a non-blocking `.yt-mod-toast` badge, and non-diatonic chord tones render as `.is-borrowed-target` badges across frets `0..12`.
8. Name change? Tasty Jams? **Play Over It** *(branding note: keep "YouTube" / "YT" out of the product name itself to comply with YouTube branding guidelines — say "compatible with YouTube" in plain description copy instead).*
9. Could add piano player, too, low priority. 

The above seems done but worth double checking.

10. The guitar neck fretboard could match the song better. 1st Indigo la en song has Bb's but the scaale chart is showing B naturals. Maybe the scanner does really thinks B naturals are in it because the audio bar for B naturals wasa higher, but really the song uses Bbs, i dont know how to fix that. For some reason the B natural bar was louder even though it felt like it wasnt happening in the song, coould be the singing scooping with microtones, but the enter song thought B naturals. Ai can have some input on this but my mind goes to it needs to be on guard for modes, where it needs to not be music illeritate and vet that it know the difference between C Major and F Lydian and F major, and that close by guesses are probably one accidental away on the circle of fifths if my main point. Or the explanation for what happened is the code is too simple and automatically thought the first chord decides the key which happens often but not always. 
11. Chord diagrams could be bigger. Youtube player should maybe just be below it? Larger fonts just seem better, we dont know if tons of people will view this on a cellphone so the diagrams kind of need to be front and center, everything else is just a behind the scenes param. 
12. Remember to share with audio under live tab audio, that is an easy button to forget to switch, but theres nothing we can do because i think that is an OS permission. Best we can do is give people a warning, you obviously have to share audio for the live tab audio to work but its still an easy button to miss. 
13. The neck fretboard was a bit off putting at first, and felt overwhelming but right now it's really good for making the guitar player play out of the box creative things which is actually fun. The next difficulty probably still needs a lot of find tuning, beginner should just have one position on the neck by default. If we. have to paywall only parts of the site, showing higher positions should be  behind a paywall, positions 1 and 2 should be free, anything hardeer and its considered advanced.
14. Since we already have the live mic, we could let it listen to the guitar to tell the player what chord or what scale they are playing, but i dont know if the technology would be good enough for that but i know that can work with MIDI. MIDI functionality is a low priority improvement, but could really boost it in the eyes of producer type people.

The above seems to be done but worth double checking.
15. The app should default to beginner. Right now I think it is defaulting to intermediate right away.
16. Threshold for analyzing chords, sometimes songs will just have wind and talking in the beginning and those shouldn't get chords. We'd have to backtest what that decibel threshold would be, but at the beginning of the indigo la en song there are some strange chord choices from very quiet sounds. Just a guess but maybe anything below -30 LUFS?
17. Double check the +1 -1 modes thing. +0 should be major/minor -1 is Mixolydian/Phyrigian and +1 is /Lydian/Dorian. The website looks wrong because it says something like 4#s or something for F lydian? That is wrong. A good examplle is the F Major / d minor song, we essentially try to code an option that shows nearby keys to that, which would be: Bb Major/G minor (Mixolydian/Phyrigian) and then C Major/A minor (lyidian/dorian). Partly because some songs work that way, the other part is just in case the scanner is wrong but just aa little bit users can experiment with playing slightly brighter or daarker to match the mood better.
18. Confirm the the lower Youtube play button works? Seems to get stuck on a certain time but that could have just been computer lag or local problems. 
19. Confirm that save JSON actually works. It worked in th. past but didnt work this time. Could have been because it was running locally from a different place than normal.
20. Should the JSON include key and BPM? That seems like it would be a nice feature and help to solve the neck problems. The neck should really automatically snap to be the key of the song that was just loaded. 
21. The scanner did pick up Bb's for the 1st indigo la en song which is more correct, and there were more Gm7 and Bbmaj7 chords which seemed correct. 
22. Wonder if the scanner could avoid scanning vocals? I would be careful and be ready to revert for that kind of experimentation. Just a thought. 
23. Youtube player could still be moved lower or somewhere else to make the chord diagrams as large as possible. Youtube player is more entertaining than anything, users dont HAVE to see it to play to it, so it could be put a section below or above the chord diagrams. 
24. Similiar to the last comment, we would have to audit what it feels like on a cell phone or mobile device, thats why i want the chord and scale diagrams as large as possible as well.
25. Tutorial button that walks users throough the app and tells them how to use it. That is one problem with the Youttube player being low is that users might not notice the youtube player and chord diagrams at first since you have to scroll, so a tutorial with pop up tool tips would help remind them that itis there. 
26. For some reason switching between beginner, intermediate and others would not be consistent with the key. Beginner was showing B naturals but intermediate was showing Bb's. We shoullld audit that to make sure it's consistent. The different difficulties mostly have to do with only showing portions of the neck more than anything but perhaps future implementations could show harder/easier scales. By the way, pentatonic is the easiest, so that should also be on the beginner tab. 


---

## Now / safe

- [x] Studio lives in this repo under `12-keys-guitar-studio/`
- [x] Site sandbox copy: `Shambla/guitar` → `web/WebContent/draft/12-keys-studio/` (unlinked from live nav)
- [x] Document requirements / installs (`REQUIREMENTS.md`, `requirements.txt`)
- [x] Local preview works: `python3 server.py 8142` → http://127.0.0.1:8142
- [x] Click-through QA: keys / print / synth / mic (verified on `feat/studio-ux-audit-and-view-modes`, zero console errors)
- [x] Remove `yt-dlp` and `.cache/yt/` audio caching from `server.py` and docs for YouTube ToS compliance (studio uses official YouTube embed + `timelines/{id}.json` + Local Audio + Live Tab Audio; `/api/yt-resolve` & `/api/yt-stream` return `410 GONE`)
- [ ] Get live site / remote deploy path healthy (Phase 0 wiring)

---

## Before any public ship (brianstreckfus.com)

- [ ] Site chrome: header/nav/footer matching improv-practice
- [x] Landing “Improv Practice” → `/12-keys/` first; classic `improv-practice.html` via bottom / banner links
- [ ] Optional prettier URL later (`/improv/` etc.) — redirect old paths; not urgent
- [x] Mobile CSS pass
- [ ] Soft-deprecate or keep PDF “Free gift — 12 Keys” section strategy
- [x] Stripe $4.99/mo + 7-day trial: wired test Payment Link in studio topbar (`buy.stripe.com/test_…`, plink/prod/price IDs in `index.html`)
- [ ] Stripe **live** mode: recreate product/price/Payment Link after identity (liveness) check clears; swap URL + set success redirect to `?member=true`
- [x] Branding rename (“Nano Banana” → Brian Streckfus — 12 Keys Guitar Studio)

---

## Later / harder

- [ ] Phase 2: key sync with improv-practice / practice-lab
- [x] ~~Phase 3: YouTube audio proxy on a real host~~ — **Dropped (won't do)**: violates YouTube ToS and risks IP blacklisting; replaced by static `timelines/{id}.json` + official embed + Local Audio / Live Tab Audio
- [ ] Harden membership beyond `localStorage` + `?member=true` if traffic warrants
- [ ] Push accepted studio fixes here first; mirror into site `draft/` when promoting

---

## Explicit non-goals (for now)

- [ ] Do **not** auto-deploy the site `draft/` folder
- [ ] Do **not** `brew install` anything without weighing it first
- [ ] Do **not** require `gh` just to run the studio locally
