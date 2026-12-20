# Requirements — 12 Keys Interactive Guitar Studio

**Status:** local / draft preview. Not a production deploy by itself.  
**Code:** this file documents what the app already needs — no forced rewrites.

---

## What you need (by feature)

| Feature | Needs | Notes |
|--------|--------|--------|
| Fretboard, keys, modes, chords, synth, print PDF | Browser only | Open via any static HTTP server (or `server.py`) |
| Mic pitch tuner | Browser + mic permission | No install |
| YouTube embed play-along & chord timelines | Browser + network | Official iframe API + `timelines/{id}.json` (zero audio stored); Local Audio / Live Tab Audio work client-side |

No remote production server or YouTube audio downloader is required. Static hosting serves the studio and `timelines/{id}.json` directly.

---

## Software checklist

### Required for local preview (static + most of the studio)

| Item | Notes |
|------|--------|
| Python 3 | `server.py` uses **stdlib only**. README historically said 3.10+; 3.9+ is fine for the stdlib server. |
| Modern browser | Chrome / Safari / Firefox — ES modules must be served over `http://`, not `file://` |

### Not required

- No Node / npm
- No Python packages in `requirements.txt` (stdlib only)
- No `yt-dlp` / `ffmpeg` (YouTube audio downloading is permanently removed for ToS compliance)
- No Homebrew installs for local preview
- No `gh` CLI for running the studio

---

## Running locally (zero extra installs)

```bash
cd 12-keys-guitar-studio
python3 server.py 8142
```

Open: **http://127.0.0.1:8142** (pass `--lan` only when you intentionally want to expose the preview server on your local network).

---

## Python deps file

See `requirements.txt` — intentionally empty of pip packages (stdlib only; YouTube audio downloading removed for ToS compliance).
