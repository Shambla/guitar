# TODO — 12 Keys studio (draft)

Keep this list for **docs / wiring / ops**. Do not treat as a green light to rewrite friend’s `js/*` yet.

What should be in the TODO, start adding ideeas on how to improve a improv guitar app. 1. Guitar neck should be streched vertical, need to see it as large as possible. 
2. Perhaps we need to just have an option for view mode, and keep all 3 bits of information but it should also have a toggle that allows us to focus on scale, chord or maybe a 3rd thing if there is was. 
3. 

---

## Now / safe

- [x] Draft copy under `WebContent/draft/12-keys-studio/` (unlinked from live nav)
- [x] `DO_NOT_DEPLOY_YET.txt` + parent `draft/README.md`
- [x] Wiring plan: `../12-KEYS_STUDIO_WIRING_DRAFT.md`
- [x] Document requirements / installs (`REQUIREMENTS.md`, `requirements.txt`)
- [x] Confirm local preview: `python3 server.py 8142` → http://127.0.0.1:8142 (static 200s)
- [ ] You (Brian): open that URL in a browser and click through keys / print / synth
- [ ] Decide: install **yt-dlp** or not (needed only for YouTube audio APIs) — **ask before Homebrew**
- [ ] Get live site / remote deploy path healthy again (Phase 0 in wiring draft)

---

## Before any public ship

- [ ] Site chrome: header/nav/footer matching improv-practice
- [ ] Pick live URL: `/12-keys/` vs `/guitar-studio/` vs link-only from improv
- [ ] Mobile CSS pass
- [ ] Soft-deprecate or keep PDF “Free gift — 12 Keys” section strategy
- [ ] Stripe $4.99/mo: create Payment Link, paste URL, uncomment stubs (already scaffolded)
- [ ] Branding rename? (“Nano Banana” → Brian Streckfus studio)

---

## Later / harder

- [ ] Phase 2: key sync with improv-practice / practice-lab
- [ ] Phase 3: YouTube audio proxy on a real host (or keep `server.py` laptop-only)
- [ ] Harden membership beyond `localStorage` + `?member=true` (webhooks) if traffic warrants
- [ ] Push accepted studio fixes via Desktop `MIDI_manipulator` clone (teammate repo of record)

---

## Explicit non-goals (for now)

- [ ] Do **not** change original studio JS/CSS behavior casually
- [ ] Do **not** auto-deploy `draft/`
- [ ] Do **not** `brew install` anything without weighing it first
- [ ] Do **not** require `gh` just to run the draft locally
