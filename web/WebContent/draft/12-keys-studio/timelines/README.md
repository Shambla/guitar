# Chord timelines (Chordify-style cache)

Tiny JSON files keyed by YouTube video id: `timelines/{videoId}.json`.

## How it works

1. **Hit** — User pastes a YouTube URL → Load. If `{id}.json` exists here, chords appear immediately (embed only; no audio downloaded).
2. **Miss** — User runs **Local Audio** or **Live Tab Audio**, then **Save Timeline JSON**.
3. **Promote** — Commit the new file in this folder (and mirror into the site `draft/12-keys-studio/timelines/` when shipping). Next deploy = free for everyone.

## Rules

- Store **timestamps + chord names + key only** — never YouTube audio.
- Prefer Local Audio for cleaner timelines; Live Tab is good for a first pass.
- One file per video id. Overwrite when a better analysis exists.

## Example

`IMU0ctb7E60.json` → Load that video id → chords without re-analysis.
