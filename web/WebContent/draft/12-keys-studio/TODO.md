# TODO — 12 Keys studio

Shared checklist for Brian + teammate. Docs / wiring / ops first — don’t treat as a green light to casually rewrite all of `js/*`. See [`COMPETITIVE_STRATEGY.md`](COMPETITIVE_STRATEGY.md) for the Chordify competitive teardown & 5-pillar product roadmap.

---

## 👋 Note for Brian (`Rustyribcage`) — Full Plain-English Review of What We Just Added (Dec 18–21)

When you pull this commit and open the studio in your browser, you’ll also see a one-time dismissible **“What’s New”** banner at the top (and a permanent changelog in [`WHATS_NEW.md`](WHATS_NEW.md)). Here is the full breakdown of everything we added, fixed, and verified across the whole repo:

### 1. YouTube Terms-of-Service Safety (Zero IP-Blacklist Risk)
- **Removed all YouTube audio downloading:** Stripped `yt-dlp` and `.cache/yt/` audio caching completely out of `server.py`. Legacy `/api/yt-resolve` and `/api/yt-stream` endpoints now permanently return `410 GONE`.
- **Official Embed Only:** The app now uses only YouTube’s official IFrame player, automatically pauses YouTube when you hide the YouTube panel, and catches blocked/removed videos (YouTube Errors `100`/`101`/`150`) with a clear fallback message.
- **Local Server Hardening:** `server.py` defaults to `127.0.0.1` (localhost-only) unless you explicitly pass `--lan`, validates timeline JSON strictly, and prevents path traversal.

### 2. Chordify-Style Play-Along Upgrades & All of Your TODO Items (`#10–#14`)
- **Scrolling Lookahead Chord Ribbon (`#5`):** Upgraded `#yt-timeline` to a 48px time-proportional scrolling chord ribbon with a fixed playhead needle, smooth draining active-chord bar, click-to-seek, and **1-second next-chord ghost preview rings** on the guitar fretboard.
- **3-Tier Instant Cache (`#6`):** Loading a YouTube song checks saved `timelines/{id}.json` first, then browser `localStorage` (40-song cache), then Local Audio / Live Tab capture. Saving a timeline auto-cleans `<0.6s` flicker glitches and merges duplicate chords (shrunk `IMU0ctb7E60.json` from 337 → 150 clean segments).
- **Modulation Tracking & Borrowed Notes (`#7`):** Added a 14-second sliding-window key tracker that auto-updates the scale when a song changes key (with a non-blocking toast badge) and highlights borrowed/out-of-key chord tones in amber on the neck.
- **Key Accuracy & F Major / B♭ Fix (`#10`):** Fixed *indigo la End — 夏夜のマジック* (`timelines/IMU0ctb7E60.json`) to **F Major / D minor** with flat chord spellings (`B♭`, `E♭`, `G♭`) and added **79 BPM** beat-grid metadata. Added modal key profiles (`Dorian`, `Mixolydian`, `Lydian`), vocal-scoop filtering, and **1-click Circle-of-Fifths ±1 accidental / modal chips** right next to the detected key so you can flip between C Major / F Major / F Lydian in one click.
- **Bigger Mobile-First Chord Diagrams (`#11`):** Enlarged `NOW` and `NEXT` chord diagrams (`116px`–`124px`) and fonts, added a mini fretboard diagram to `NEXT`, and moved the chord diagrams **above** the YouTube video on phones (`<= 920px`).
- **Live Tab Audio Warning (`#12`):** Added a quick pre-flight popup before screen-sharing that reminds you to flip ON **“Also share tab audio”** (with a “Don’t show again” checkbox).
- **Beginner 1-Position Default + Paywall Hook (`#13`):** Beginner difficulty now defaults to a single position (`Open 0–4`), your position filter is remembered, and `STRIPE_12KEYS_MEMBERSHIP.gateHigherPositions` is wired up (`false` for now — flip to `true` when ready to keep Open + Pos 2 free and gate Pos 3–5 behind the `$4.99/mo` membership).
- **Mic Chord/Scale Hint + Optional Web MIDI (`#14`):** Live guitar mic now shows a 6-second rolling chord/scale hint (`#mic-chord-hint`), and Chrome/Edge users with a USB/Bluetooth MIDI controller get an automatic **🎹 MIDI In** button.

### 3. New Practice & Sheet Music Features (Gen Jam Roadmap Steps 1–4)
- **🎯 Guide-Tone & Beat Improv Coach:** Click **🎯 Coach** on the fretboard toolbar while playing with your guitar mic or MIDI controller. It grades every note locally in memory (**★ Guide Tone** 3rd/7th, **✓ Chord Tone**, **Scale**, or **Outside**) plus **On Beat / Off Beat** timing against the Jam Loop or any YouTube timeline that has a BPM beat grid (like `IMU0ctb7E60` at 79 BPM).
- **Rhythmic Multi-Bar Sheet Music (`Jam Rhythm (4/4)`):** Open **Sheet Music** and switch from `Scale & TAB` to **Jam Rhythm (4/4)** to see your Jam Loop engraved with proper 4/4 half-bar ties across beat 3, half-bar beaming, key-signature accidentals, and live in-place beat highlighting during Jam Loop playback.
- **Automatic Tempo / Beat-Grid Estimation:** Local Audio analysis now estimates BPM and first-beat phase automatically and saves optional `bpm`, `firstBeatSec`, and `beatsPerBar` fields in `timelines/*.json`.
- **Unified Theory & `ClipV1` Shared Contract:** Consolidated duplicate note-spelling and chord-interval tables into a single source of truth (`spellPitch`, `CHORD_INTERVALS`), routed `.mid` export through a shared `ClipV1` JSON format (`js/clip-contract.js` ↔ `agents/studio_agents.py`), and added a symbolic-only local **`coach` agent** (`python agents/run_agent.py coach`) that gives structured coaching feedback from practice stats without ever touching YouTube audio.

### 4. NoteSmith (`midi-manipulator/`) Cleanup & Reliability Fixes
- **Removed ~3,000 duplicate lines:** Replaced the copied `midi_manipulator_lan_server.py` with a 50-line wrapper around `notesmith.py`, deleted the obsolete `MIDI_manipulator_XML_MASTER3.py`, defaulted LAN hosting to localhost (`127.0.0.1`), and capped the download cache (`20` files / `128 MB`).
- **Real MIDI & MusicXML Bug Fixes:** Fixed a bug where thinning unisons could erase pitches across the whole song (now per-beat, per-channel, and skips GM drum channel 10), preserved multi-track Type 1 MIDIs and mid-score meter/key changes, fixed measure-local offset collisions in MusicXML export, fixed `bb`/`Fb`/`Cb` spellings, and made the `.bat` / `.command` launchers skip slow `pip install` when packages are already up to date.
- **Studio Bug & Visual Fixes:** Fixed XSS-prone `innerHTML` paths, fixed `F Lydian` vs `C Lydian` modal rotation, fixed `DrumEngine` tempo-slider flam glitches, fixed `11fr` mini-chord overlap, derived the 12-bar pitch spectrum from saved timelines so it isn’t flat on load, and fixed mobile `390px` filter wrapping.

---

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

10. The guitar neck fretboard could match the song better. 1st Indigo la en song has Bb's but the scaale chart is showing B naturals. Maybe the scanner does really thinks B naturals are in it because the audio bar for B naturals wasa higher, but really the song uses Bbs, i dont know how to fix that. For some reason the B natural bar was louder even though it felt like it wasnt happening in the song, coould be the singing scooping with microtones, but the enter song thought B naturals. Ai can have some input on this but my mind goes to it needs to be on guard for modes, where it needs to not be music illeritate and vet that it know the difference between C Major and F Lydian and F major, and that close by guesses are probably one accidental away on the circle of fifths if my main point. Or the explanation for what happened is the code is too simple and automatically thought
    - **Progress:** Added modal KS profiles (`Dorian`/`Mixolydian`/`Lydian`), `detectKeyAndMode()` combining chroma + chord-duration gravity, Circle-of-Fifths ±1 accidental / modal 1-click vetting chips (`#yt-key-alternates`), Gaussian pitch-center + `1/freq` weighting in `analyzeLiveAnalyser`, lighter live diatonic prior (`0.025`), and fixed `timelines/IMU0ctb7E60.json` to **F Major / D minor** with flat chord spellings (`B♭`, `E♭`, `G♭`).
11. Chord diagrams could be bigger. Youtube player should maybe just be below it? Larger fonts just seem better, we dont know if tons of people will view this on a cellphone so the diagrams kind of need to be front and center, everything else is just a behind the scenes param.
    - **Progress:** Enlarged `NOW` + `NEXT` chord diagrams (`116px` desktop / `124px` mobile) and fonts (`1.85rem` symbol), rendered mini diagrams in `NEXT` too, and placed `.yt-chords-col` above the YouTube player on `<= 920px` screens.
12. Remember to share with audio under live tab audio, that is an easy button to forget to switch, but theres nothing we can do because i think that is an OS permission. Best we can do is give people a warning, you obviously have to share audio for the live tab audio to work but its still an easy button to miss.
    - **Progress:** Added `#tab-audio-dialog` pre-flight warning modal emphasizing **"Also share tab audio"** (with "Don't show again" toggle) and a clearer error message if audio was left off.
13. The neck fretboard was a bit off putting at first, and felt overwhelming but right now it's really good for making the guitar player play out of the box creative things which is actually fun. The next difficulty probably still needs a lot of find tuning, beginner should just have one position on the neck by default. If we. have to paywall only parts of the site, showing higher positions should be  behind a paywall, positions 1 and 2 should be free, anything hardeer and its considered advanced.
    - **Progress:** Persisted `boxFilter`, defaulted `Beginner` to single position (`open` / Open 0–4), and scaffolded `gateHigherPositions: false` paywall hook in `STRIPE_12KEYS_MEMBERSHIP` (`open` + `pos2` free, `pos3–pos5` lockable when flipped live).
14. Since we already have the live mic, we could let it listen to the guitar to tell the player what chord or what scale they are playing, but i dont know if the technology would be good enough for that but i know that can work with MIDI. MIDI functionality is a low priority improvement, but could really boost it in the eyes of producer type people.
    - **Progress:** Added 6s rolling mic pitch-class chord/scale hint (`#mic-chord-hint`) plus optional Web MIDI In listener (`#btn-midi-in`, hidden automatically when browser has no Web MIDI support).

The above seems to be done but worth double checking.
15. The app should default to beginner. Right now I think it is defaulting to intermediate right away.
16. Threshold for analyzing chords, sometimes songs will just have wind and talking in the beginning and those shouldn't get chords. We'd have to backtest what that decibel threshold would be, but at the beginning of the indigo la en song there are some strange chord choices from very quiet sounds. Just a guess but maybe anything below -30 LUFS?
17. Double check the +1 -1 modes thing. +0 should be major/minor -1 is Mixolydian/Phyrigian and +1 is /Lydian/Dorian. The website looks wrong because it says something like 4#s or something for F lydian? That is wrong. A good examplle is the F Major / d minor song, we essentially try to code an option that shows nearby keys to that, which would be: Bb Major/G minor (Mixolydian/Phyrigian) and then C Major/A minor (lyidian/dorian). Partly because some songs work that way, the other part is just in case the scanner is wrong but just aa little bit users can experiment with playing slightly brighter or daarker to match the mood better.
18. Confirm the the lower Youtube play button works? Seems to get stuck on a certain time but that could have just been computer lag or local problems. 
19. Confirm that save JSON actually works. It worked in th. past but didnt work this time. Could have been because it was running locally from a different place than normal. NEVERMIND there is a success message that comes up. 
20. Should the JSON include key and BPM? That seems like it would be a nice feature and help to solve the neck problems where the neck can automatically snap to the songs key. 
21. The scanner did pick up Bb's for the 1st indigo la en song which is more correct, and there were more Gm7 and Bbmaj7 chords which seemed correct. 
22. Wonder if the scanner could avoid scanning vocals? I would be careful and be ready to revert for that kind of experimentation. Just a thought. 
23. Youtube player could still be moved lower or somewhere else to make the chord diagrams as large as possible. Youtube player is more entertaining than anything, users dont HAVE to see it to play to it, so it could be put a section below or above the chord diagrams. 
24. Similiar to the last comment, we would have to audit what it feels like on a cell phone or mobile device, thats why i want the chord and scale diagrams as large as possible as well.
25. Tutorial button that walks users throough the app and tells them how to use it. That is one problem with the Youttube player being low is that users might not notice the youtube player and chord diagrams at first since you have to scroll, so a tutorial with pop up tool tips would help remind them that itis there. 
26. For some reason switching between beginner, intermediate and others would not be consistent with the key. Beginner was showing B naturals but intermediate was showing Bb's. We should audit that to make sure it's consistent. The different difficulties mostly have to do with only showing portions of the neck more than anything but perhaps future implementations could show harder/easier scales. By the way, pentatonic is the easiest, so that should also be on the beginner tab. SEEMS DONE.
27. Chord diagrams show the more advanced chords such as 9s, 11s, and 13s but it doesn't display the names properly and still just simplified them to 7ths, perhaps becausee that is what the JSON already has? 
28. We would have to store the JSONs as a server? the more people use the app the more it would already be trained on te songs? 
29. Capo button doesn't really do anything? It needs to be smart enough to transpose the chords to a new key. For example, the 1st indigo la en video is in F Major, and a capo at fret 5 would then transfer all chords to the "pretend" key of C major, with a famous C Major chord as the first chord. Capo 5 should also maybe block and hide that part of the fretboard on the scale neck. 
30. Should just have a youtube search bar? Inputting the url ending is a little awkards aand tedious.
31. The mode +1 -1 funcion could use some more vetting. It should kind of max out at the two neaarby keys and not keep going deeper and deeper. 
32. What does sync studio key do?
33. I still think chord diagrams could be larger. Having the volume bars of chromatic pitches be as large as it is is a bit silly, chord diagrams are by far the most import thing visually, and chordify makes them quite big. 
34. Mobile version might have to have users flip the phone sideways, at least for scales. Maybe not for chord diagrams.   
35. The neck should really automatically snap to be the key of the song that was just loaded. SEEMS DONE

36. Rare and rare chords. 
37. Remove weird text errors that we dont users to see. All of the text should be professional looking, if there is an error or something i need to remember just put it in commented out code,
38. NoteSmith could have more images?
39. NoteSmith needs vercel and to be on a private URL.
40. Notesmith and 12 keys need to use the new UI improvements on 
41. Tendency tone explanation to make that obvious.
42. Is there a way we can add emojis or generate pictures for things? 
43. Is there a way we can kind of cache the buffer on youtube so that we have a lookahead of 5-10 seconds on the first listen? That would also be a large improvement.
44. The scanning brain still needs to be vetted a bit more. It's decent but still a little bit easily fooled, I feel like it switches keys more often than the song actually does, which is a good thing and a bad thing. Good thing big it is very wholesome and challenging and vivid, annoying because deep down I'm thinking "Yea the lasst 10 seconds was just E minor chords, we didn't have to do all that changing, maybe it is being fooled by microtones in scooping vocals? Is omit the vocals for scans worth looking into? Then the reverse, scaning for the singers range and vocal hints would need the opposite track isolation with vocals only." 
45. 3 dimensional room as UI with google flow SVG?
46. Scanning brain should be a bit simplified for beginner mode? Seems like it over thinks it a bit and overly analyzes the chords, with more key changes than the original song. 
47. Bass was just incorporated. 
48 Trying to make NoteSmith UI better with more symbols and visuals.
49. TODO /SEO audit. DONE

Other website things: Free PDF marketing. 
50. Free PDF marketing
51. Starting a mailing list. 
52. Mobile versions on everything really needs to be vetted. 
53. Crypto tax software?
54. Spotify
55. Youtube Kids?
56. Chord dectector still a bit too sensitive? It should be back tested with heavier assumptions that the chord progression will stick the the established key. For example, on Santeria by Sublime a lot of E minor chords kept coming up even though E Major is probably the answer, so it made me think, are we removing vocals at all or at 100% or what is the situation with that. If we code a way to give weight to IN key chords, then a song with the first chord being G# minor would have a strong guess for E Major, and would have to be proven STRONGLY that E minor did indeed happen. However E minor isn't completely wrong, there is a high chance that the singer is singing G naturals to be bluesy, but I don't think a G natural ever happens in the guitar playing. Or if that all is too difficult to pull of live, we have some sort of clean up function afterwards that cleans up silly guesses, an E minor chord for .25 beats with a song with a starting chord of G# minor sounds MOST LIKELY like a wrong answer right off the bat without even hearing it. Any other ways you can think to improve the scanner? Also maybe each instrument should have it's own scanner, dont know if bass would benefit from a different way of thinking about things. 
57. Drums? If scanner doesn't work well we can still train on common beats and rudiaments. An SVG drum kit would be cooll if we could somehow incorporate that. 
58. Ask about lookahead?

49. Audio engineering. 
50. Two Media's the first one should 
51. Social media at end? Bio first. 
52. "Free 18 Value" Subscribe to my new letter. 
53. We need to audit thee Gran Vals I had a user experience where it kepts playing even though t says paused at the top right. 
Shared Database / Storage (best long-term)
54. Prompt to write a prompt.
55. Hermes
56. Build UI for trading

Point the existing save/load API in 12-keys-guitar-studio at a lightweight cloud store (e.g., Supabase, Neon Postgres, or Cloudflare R2 / S3).
Every user save writes to the shared store keyed by videoId, so the next person who loads that song gets the saved timeline automatically.
Add a status / source field (auto, user_edit, verified) so a bad user edit doesn't overwrite a known-good timeline.

Hybrid Opt-In for Training (best for data quality)

Keep localStorage for instant personal saves.
Send anonymized corrections to a shared backend table (with a simple opt-in toggle like "Share this correction to help improve chord detection").
Keep public playback on verified/consensus timelines and raw edits in a separate log you can export anytime for model training.

Simplest Zero-DB Starting Point

Add a small "Submit Timeline" button that posts the JSON to a serverless endpoint (or emails/uploads it to a private bucket) so you can review and drop the best ones into timelines/ without standing up a full database yet.
https://github.com/gohugoio/hugo
https://github.com/givanz/VvvebJs
https://github.com/nextlevelbuilder/ui-ux-pro-max-skill


36. Bill Muri - Country example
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
