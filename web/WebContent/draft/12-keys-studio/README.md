# 12 Keys Interactive Guitar Studio

Interactive 12-key guitar studio: modal chord progression generator, Web Audio guitar synth, mic pitch tuner, print/PDF export, and optional YouTube play-along + local audio chord detection.

**Repo of record for studio code:** this folder in `Rustyribcage/MIDI_manipulator`.  
A sandbox copy also lives on the site tree at `Shambla/guitar` → `web/WebContent/draft/12-keys-studio/` (not live-linked yet).

Companion docs (ops — **app JS/CSS not rewritten just for these**):

| File | Purpose |
|------|---------|
| `REQUIREMENTS.md` | What to install (and what you can skip) |
| `requirements.txt` | Pip pins (none required; stdlib only) |
| `TODO.md` | Shared checklist + improvement ideas |
| `FLOW_PROMPTS.md` | Google Flow / Nano Banana layer prompts |

---

## Quick start (no Homebrew required)

Requires Python 3 (stdlib only). No extra tools or YouTube downloaders are required — YouTube audio downloading was removed for ToS compliance.

```bash
cd 12-keys-guitar-studio
python3 server.py 8142
```

Then open **http://127.0.0.1:8142** (pass `--lan` explicitly only if testing from another device on your local network).

YouTube play-along uses the **official YouTube IFrame embed** paired with pre-saved chord timelines (`timelines/{id}.json`), client-side **Local Audio** analysis, or **Live Tab Audio** (`getDisplayMedia`). Zero YouTube audio is downloaded or stored.

Serving this folder binds to localhost by default — it does not deploy the live site.  
**Ask before any `brew install`** (see `REQUIREMENTS.md`).

---

## Highlights

- **12 Keys × 8 Modes** (Major, Natural Minor, Harmonic Minor, Dorian, Phrygian, Lydian, Mixolydian, Locrian) with dual Blue / Yellow / Red functional color-coding.
- **Chordify-style progression studio & jam looper** (Triads & Jazz 7ths) + CAGED / Pentatonic filters.
- **YouTube play-along & chord timeline cache** (official IFrame embed + `timelines/{id}.json` + Local Audio / Live Tab Audio — no YouTube audio downloaded).
- **Live guitar mic pitch detection** and **12-key print-friendly PDF export**.

---

## Frozen original (do not edit that branch)

The first imported studio is saved so later edits cannot erase it:

| Kind | Name | Points at |
|------|------|-----------|
| **Tag** | `12-keys-studio-original` | Commit that first added this folder |
| **Branch** | `archive/12-keys-guitar-studio-original` | Same snapshot — leave untouched |

Work on **`main`** (or feature branches). Do **not** commit on the archive branch.

Restore that snapshot locally anytime:

```bash
git fetch origin
git switch --detach 12-keys-studio-original
# or: git switch archive/12-keys-guitar-studio-original
```

On GitHub: **Branches** → `archive/12-keys-guitar-studio-original`, or **Tags** → `12-keys-studio-original`.

---

## Teammate note

Before editing `js/*`, pull latest `main`. Brian’s site wiring / Stripe stubs stay commented until Payment Link is ready. Prefer branches + short PRs for non-trivial studio changes.
