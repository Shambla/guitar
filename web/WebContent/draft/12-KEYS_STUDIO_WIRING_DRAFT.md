# Draft: wire 12 Keys Guitar Studio into brianstreckfus.com

**Status:** DRAFT only — does **not** affect the live site.  
**Created:** 2026-12-15  
**Source of friend’s code:** `Rustyribcage/MIDI_manipulator` → `12-keys-guitar-studio/`  
**Local git clone:** `Desktop/Pinescript Indicators/MIDI_manipulator/`  
**Draft copy on this site tree:** `WebContent/draft/12-keys-studio/` (unlinked; do not add to nav until ready)

---

## Goal

Swap / supplement the current **static PDF “12 Keys”** block on `improv-practice.html` with the friend’s **interactive** studio (fretboard, modes, print, neon UI), without breaking improv-practice, MP3 store, or live deploy until you say go.

---

## What exists today (live)

| Piece | Role |
|-------|------|
| `improv-practice.html` `#free-scales` / `#free-scales-harmonic` | PDF.js viewers for major + harmonic minor charts |
| `script/beauty-scales-viewer.js` | Page flip + download for those PDFs |
| `script/practice-lab.js` | Key dropdown ↔ beauty chart pages |
| YouTube PIP on improv-practice | Title → Ask-song / UG / AI (no audio DSP) |

---

## What the friend built

| Piece | Role | Live-site ready? |
|-------|------|------------------|
| `index.html` + `styles.css` + `js/*` | Full interactive studio | **Yes** as static files |
| Mic tuner / Web Audio synth / print | Browser-only | **Yes** |
| `server.py` + yt-dlp APIs | YouTube audio resolve/stream for chord detect | **No** on static host — Phase 2 / laptop only |

---

## Phased wiring plan

### Phase 0 — you (next couple days)
- Get **live site / local preview** of the guitar WebContent running again (deploy tooling, paths, whatever is broken).
- Do **not** link `draft/` from production nav yet.

### Phase 1 — static studio page (safe, recommended first ship)
1. Keep `draft/12-keys-studio/` as the integration sandbox.
2. Add site chrome later: shared header/nav (match `improv-practice.html` / index), footer, mobile CSS pass.
3. When ready to go live (separate decision):
   - Publish as e.g. `/12-keys/` or `/guitar-studio/` (copy or rename out of `draft/`).
   - Add **one** nav link from improv-practice (“Interactive 12 Keys”) + optional soft-deprecate PDF section (keep PDFs as “Print gift” or move below).
4. **Out of scope for Phase 1:** YouTube chord/key audio analysis (`server.py`).

### Phase 2 — improv-practice integration (optional)
- Shared key state: studio key change ↔ `#lab-key` / practice-lab chart.
- Deep link: `improv-practice.html?key=E&mode=minor` opens studio or flips chart.
- Do **not** merge the whole neon app into the improv first viewport — keep one job per surface (practice lab vs theory studio).

### Phase 3 — YouTube audio features (hard / later)
- Friend’s `/api/yt-resolve` + `/api/yt-stream` need a backend + yt-dlp.
- Options: keep as **local** `python server.py 8142` for teammate testing; or a small Cloudflare Worker / VPS later.
- Public site should keep existing PIP + Ask-song until Phase 3 is deliberate.

### Phase 4 — polish & push back to GitHub
- Improvements land in **`MIDI_manipulator` git clone** (Desktop path), then Push so teammate pulls.
- Mirror accepted changes into `WebContent/draft/` (or live path) when promoting.

---

## Teammate tag-team (don’t double-work)

**Repo of record for studio code:** `Rustyribcage/MIDI_manipulator`  
**Always:** Fetch → Pull before starting; branch for non-trivial work; short PR description.

| You (Brian) | Teammate |
|-------------|----------|
| Site chrome, deploy, improv-practice links, PDF section strategy | Core studio: fretboard, theory, chord engine, neon/print themes |
| Phase 2 key sync with practice-lab | YouTube sync / chord-detector / `server.py` (local) |
| Nav, branding, mobile QA on brianstreckfus.com | Flow assets / Nano Banana layers (`FLOW_PROMPTS.md`) |
| “Ship checklist” + when to leave `draft/` | Bugfixes inside `js/*` pushed to GitHub |

**Communication rule:** one-line Slack/text before starting a file (`starting chord-engine.js`) so you don’t both edit the same module.

**Avoid:** editing `Documents/GitHub/midi-manipulator` (old non-git copy). Use the Desktop clone for pushes.

---

## Suggested file map when going live (not done yet)

```
WebContent/
  draft/                          ← NOW (safe)
    12-KEYS_STUDIO_WIRING_DRAFT.md
    12-keys-studio/               ← copy of friend app
  12-keys/                        ← FUTURE live URL (copy from draft when ready)
    index.html
    styles.css
    js/
    assets/
  improv-practice.html            ← FUTURE: one link only; no big rewrite on day 1
```

---

## Local preview (draft only)

From the draft folder (once your site-running issue is fixed), either:

```bash
cd WebContent/draft/12-keys-studio
python3 server.py 8142
# open http://127.0.0.1:8142
```

Or open `draft/12-keys-studio/index.html` via whatever static server you use for WebContent — **static features work without yt-dlp**; YouTube audio analysis needs `server.py` + yt-dlp on PATH.

---

## Stripe membership stub — $4.99 / month (commented out)

**Status:** scaffolding only — not live, not linked.

Placeholders already in:

| File | What’s commented |
|------|------------------|
| `improv-practice.html` | Membership CTA under Free 12 Keys + JS `STRIPE_12KEYS_MEMBERSHIP` |
| `draft/12-keys-studio/index.html` | Topbar `$4.99 / mo` button + same JS stub |

**Turn on (when remote / Payment Link ready):**

1. Stripe Dashboard → Product (e.g. “12 Keys Studio”) → Price **$4.99** · **Recurring** · **Monthly**
2. Create a **Payment Link** from that price (same approach as MP3 / signals — no backend required for checkout)
3. After payment Success URL, e.g.  
   `https://brianstreckfus.com/improv-practice.html?member=true`  
   (or `/12-keys/?member=true` once that path is live)
4. Paste `https://buy.stripe.com/...` into both stubs; uncomment HTML + JS; set `enabled: true`
5. Optional: Stripe **Customer Portal** for cancel / update card  
6. Soft gate only for now (`localStorage` + `?member=true`) — same honesty as MP3 `?paid=true`; harden later with webhooks if needed

**Tax:** if you’ll charge US/EU customers, enable [Stripe Tax for recurring payments](https://docs.stripe.com/billing/taxes/collect-taxes) (product `tax_code`, price `tax_behavior`, active registrations) before flip-on.

---

## Open questions (fill in later)

- [ ] Live URL name: `/12-keys/` vs `/guitar-studio/` vs embed in improv?
- [ ] Keep both PDF charts permanently, or interactive-only after launch?
- [ ] Who owns `server.py` / yt-dlp for teammate demos?
- [ ] Any branding rename (“Nano Banana” → Brian Streckfus studio)?
- [ ] Membership gates interactive studio only, or also extras on improv-practice?

---

## Explicit non-goals for this draft

- No changes to live `improv-practice.html` nav in this pass.
- No deploy of `draft/` to production.
- No rewrite of MIDI manipulator LAN server in this doc.
