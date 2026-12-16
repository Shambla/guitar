# 12 Keys Interactive Guitar Studio

**Draft sandbox** for brianstreckfus.com — not linked from live nav.  
See `DO_NOT_DEPLOY_YET.txt` and `../12-KEYS_STUDIO_WIRING_DRAFT.md`.

Interactive 12-key guitar studio: modal chord progression generator, Web Audio guitar synth, mic pitch tuner, print/PDF export, and optional YouTube play-along + local audio chord detection.

Companion docs (added for ops — **original app code not rewritten for this**):

| File | Purpose |
|------|---------|
| `REQUIREMENTS.md` | What to install (and what you can skip) |
| `requirements.txt` | Pip pins (none required; yt-dlp optional) |
| `TODO.md` | Checklist before ship / remote |
| `FLOW_PROMPTS.md` | Google Flow / Nano Banana layer prompts |

---

## Can I run this locally without hurting anything?

**Yes.** Serving this folder only reads local files and binds to `127.0.0.1`. It does not deploy, push, or change the live site.

You **already have** the rough draft on disk:

```text
/Users/olivia2/Documents/GitHub/guitar/web/WebContent/draft/12-keys-studio/
```

(There is also a Desktop copy under `MIDI_manipulator/12-keys-guitar-studio/`.)  
GitHub SSH/`gh` issues do **not** block opening or running these files.

---

## Quick start (no Homebrew)

Requires Python 3 (stdlib). **yt-dlp is optional** — only for YouTube audio download APIs.

```bash
cd /Users/olivia2/Documents/GitHub/guitar/web/WebContent/draft/12-keys-studio
python3 server.py 8142
```

Then open **http://127.0.0.1:8142**

Without yt-dlp: fretboard, modes, synth, mic tuner, print, YouTube **embed** still work.  
With yt-dlp on PATH: `/api/yt-resolve` and `/api/yt-stream` work for chord-detect.

**Do not `brew install` anything for this preview unless you decide it’s worth it** (see `REQUIREMENTS.md`).

---

## Highlights

- **12 Keys × 8 Modes** (Major, Natural Minor, Harmonic Minor, Dorian, Phrygian, Lydian, Mixolydian, Locrian) with dual Blue / Yellow / Red functional color-coding.
- **Chordify-style progression studio & jam looper** (Triads & Jazz 7ths) + CAGED / Pentatonic filters.
- **YouTube play-along & audio chord detector** (needs `server.py` + yt-dlp for the download path).
- **Live guitar mic pitch detection** and **12-key print-friendly PDF export**.
