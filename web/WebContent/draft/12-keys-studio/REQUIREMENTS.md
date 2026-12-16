# Requirements — 12 Keys Interactive Guitar Studio

**Status:** draft / local only. Do not deploy from this folder.  
**Code:** unchanged — this file documents what the app already needs.

---

## What you need (by feature)

| Feature | Needs | Notes |
|--------|--------|--------|
| Fretboard, keys, modes, chords, synth, print PDF | Browser only | Open via any static HTTP server (or `server.py`) |
| Mic pitch tuner | Browser + mic permission | No install |
| YouTube embed play-along | Browser + network | iframe API; no local install |
| YouTube **audio resolve / chord-detect stream** | `server.py` + **`yt-dlp` on PATH** | Optional; static studio works without it |

There is **no remote production server requirement** to preview the draft on your Mac. A remote server is only for later (live site / optional YouTube proxy).

---

## Software checklist

### Required for local preview (static + most of the studio)

| Item | Your machine (checked 2026-12-16) | Notes |
|------|-----------------------------------|--------|
| Python 3 | ✅ `/usr/bin/python3` → **3.9.6** | Friend’s README says 3.10+; `server.py` uses **stdlib only** and runs on 3.9 |
| Modern browser | Chrome / Safari / Firefox | ES modules (`import` in `js/`) — must be served over `http://`, not `file://` |

### Optional (YouTube audio analysis APIs only)

| Item | Your machine | Notes |
|------|--------------|--------|
| **yt-dlp** | ❌ not on PATH | Called by `server.py` as a subprocess (`yt-dlp …`). Not a pip import inside the app. |
| ffmpeg | usually not required for the formats yt-dlp downloads here | Only if you later change formats / post-process |

### Not required

- No Node / npm
- No Python packages in `requirements.txt` (stdlib only: `http.server`, `json`, `subprocess`, …)
- No Homebrew installs for basic local preview
- No `gh` CLI for running the studio

---

## Installs (do **not** run Homebrew until you weigh it)

### A) Preview only (recommended first — zero new installs)

```bash
cd /Users/olivia2/Documents/GitHub/guitar/web/WebContent/draft/12-keys-studio
python3 server.py 8142
```

Open: **http://127.0.0.1:8142**

This serves the draft folder only. It does **not** touch live brianstreckfus.com, S3, or git remotes.

### B) Optional: yt-dlp (YouTube chord-detect download)

Pick **one** path when you’re ready — ask before Homebrew:

1. **Homebrew** (system-wide; weigh carefully):  
   `brew install yt-dlp`  
2. **pipx** (isolated CLI, if you already use pipx):  
   `pipx install yt-dlp`  
3. **pip into a venv** (keeps it out of system Python):  
   `python3 -m venv .venv && source .venv/bin/activate && pip install -U yt-dlp`  
   then run `server.py` with that venv active so `yt-dlp` is on PATH.

Until yt-dlp is installed, `/api/yt-resolve` and `/api/yt-stream` will fail; everything else in the studio still works.

### C) Optional later: `gh` CLI

Your terminals show **`gh` not installed** and brew has no `gh` keg yet.  
Only needed for GitHub PR/issue workflows — **not** for running 12 Keys.  
If you want it later: weigh `brew install gh` the same way (don’t install until you say go).

---

## Network / git notes (from recent terminal checks)

- Local git (`/usr/bin/git`) works; Command Line Tools present.
- `ssh -T git@github.com` failed with hostname resolve (`-65563`) in that session — often sandbox/DNS, not “draft missing.”
- Draft files live on disk under `WebContent/draft/` — you do **not** need GitHub online to open or run them.

---

## Python deps file

See `requirements.txt` — intentionally empty of pip packages; comments point at optional yt-dlp.
