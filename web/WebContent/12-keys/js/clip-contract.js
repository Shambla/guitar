/**
 * Shared ClipV1 symbolic music contract (bridges 12 Keys Studio <-> agents/).
 * Mirrors ClipNoteV1 / ClipV1 Pydantic models in agents/studio_agents.py.
 * Deliberately does NOT flatten NoteSmith's full music21 Score IR.
 */

export const CLIP_SCHEMA_ID = 'clip.v1';

const PITCH_NAMES_SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export function midiPitchToCompactName(pitch) {
  const m = Math.max(0, Math.min(127, Math.round(Number(pitch) || 0)));
  const pc = m % 12;
  const oct = Math.floor(m / 12) - 1;
  return `${PITCH_NAMES_SHARP[pc]}${oct}`;
}

/**
 * Validate a ClipV1 object and return { valid, errors, clip }.
 */
export function validateClipV1(raw) {
  const errors = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, errors: ['Clip must be a plain object.'], clip: null };
  }
  const schema = raw.schema || CLIP_SCHEMA_ID;
  if (schema !== CLIP_SCHEMA_ID) {
    errors.push(`Unsupported schema "${schema}" (expected "${CLIP_SCHEMA_ID}").`);
  }
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : '';
  if (!id) errors.push('Missing non-empty id.');
  if (!name) errors.push('Missing non-empty name.');

  const bpm = Number(raw.bpm);
  if (!Number.isFinite(bpm) || bpm < 20 || bpm > 300) {
    errors.push('bpm must be a number in [20, 300].');
  }

  const ts = raw.timeSignature;
  if (
    !Array.isArray(ts)
    || ts.length !== 2
    || !Number.isInteger(ts[0]) || ts[0] < 1 || ts[0] > 16
    || !Number.isInteger(ts[1]) || ![1, 2, 4, 8, 16].includes(ts[1])
  ) {
    errors.push('timeSignature must be [beatsPerBar, beatUnit].');
  }

  if (!Array.isArray(raw.notes)) {
    errors.push('notes must be an array.');
  } else if (raw.notes.length > 4096) {
    errors.push('notes exceeds max length of 4096.');
  }

  const cleanNotes = [];
  if (Array.isArray(raw.notes)) {
    raw.notes.forEach((n, idx) => {
      if (!n || typeof n !== 'object') {
        errors.push(`notes[${idx}] must be an object.`);
        return;
      }
      const pitch = Number(n.pitch);
      const velocity = Number(n.velocity);
      const startBeat = Number(n.startBeat);
      const durationBeats = Number(n.durationBeats);
      const channel = n.channel === undefined ? 0 : Number(n.channel);

      if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127) {
        errors.push(`notes[${idx}].pitch must be integer 0..127.`);
      }
      if (!Number.isInteger(velocity) || velocity < 1 || velocity > 127) {
        errors.push(`notes[${idx}].velocity must be integer 1..127.`);
      }
      if (!Number.isFinite(startBeat) || startBeat < 0) {
        errors.push(`notes[${idx}].startBeat must be >= 0.`);
      }
      if (!Number.isFinite(durationBeats) || durationBeats <= 0) {
        errors.push(`notes[${idx}].durationBeats must be > 0.`);
      }
      if (!Number.isInteger(channel) || channel < 0 || channel > 15) {
        errors.push(`notes[${idx}].channel must be integer 0..15.`);
      }

      cleanNotes.push({
        id: typeof n.id === 'string' && n.id ? n.id : `n${idx + 1}`,
        pitch,
        velocity,
        startBeat,
        durationBeats,
        channel,
      });
    });
  }

  if (errors.length) {
    return { valid: false, errors, clip: null };
  }

  const key = typeof raw.key === 'string' && raw.key.trim() ? raw.key.trim() : null;
  const clip = {
    schema: CLIP_SCHEMA_ID,
    id,
    name,
    bpm: Math.round(bpm),
    timeSignature: [ts[0], ts[1]],
    ...(key ? { key } : {}),
    notes: cleanNotes,
  };
  return { valid: true, errors: [], clip };
}

/**
 * Compact human/LLM-friendly serialization mirroring agents/studio_agents.py format_clip_compact().
 * Example: "Jam Loop" (96 BPM, 4/4, F Major) F3@0:3.95 v88, A3@0.025:3.925 v88
 */
export function formatClipCompact(clip) {
  const num = (v) => {
    const r = Math.round(Number(v) * 1000) / 1000;
    return Number.isInteger(r) ? String(r) : String(r);
  };
  const keyPart = clip.key ? `, ${clip.key}` : '';
  const head = `"${clip.name}" (${clip.bpm} BPM, ${clip.timeSignature[0]}/${clip.timeSignature[1]}${keyPart})`;
  const notes = (clip.notes || [])
    .slice()
    .sort((a, b) => (a.startBeat !== b.startBeat ? a.startBeat - b.startBeat : a.pitch - b.pitch))
    .map((n) => `${midiPitchToCompactName(n.pitch)}@${num(n.startBeat)}:${num(n.durationBeats)} v${n.velocity}`);
  return notes.length ? `${head} ${notes.join(', ')}` : head;
}

/**
 * Convert an active 12 Keys Studio Jam Loop into a validated ClipV1 object.
 */
export function jamLoopToClipV1({
  chords,
  loopDegrees,
  bpm = 96,
  keyLabel = 'C Major',
  capo = 0,
  id = 'jam-loop-1',
  name = null,
}) {
  const notes = [];
  const strumBeats = 12 / 480; // 0.025 beat natural guitar strum offset
  let noteCounter = 1;

  (loopDegrees || []).forEach((deg, barIdx) => {
    const ch = chords?.[deg];
    const midis = (ch?.midis || [])
      .map((m) => Math.max(0, Math.min(127, Math.round(m + capo))))
      .filter((m, i, arr) => arr.indexOf(m) === i);
    if (!midis.length) return;

    const barStartBeat = barIdx * 4;
    midis.forEach((pitch, idx) => {
      const startBeat = Number((barStartBeat + idx * strumBeats).toFixed(4));
      const durationBeats = Number(Math.max(0.5, 4 - idx * strumBeats - 0.05).toFixed(4));
      notes.push({
        id: `n${noteCounter}`,
        pitch,
        velocity: 88,
        startBeat,
        durationBeats,
        channel: 0,
      });
      noteCounter += 1;
    });
  });

  const safeKey = String(keyLabel || 'C Major')
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/·/g, '-');

  return {
    schema: CLIP_SCHEMA_ID,
    id: String(id || 'jam-loop-1'),
    name: name || `12 Keys Studio - ${safeKey}`,
    bpm: Math.max(20, Math.min(300, Math.round(Number(bpm) || 96))),
    timeSignature: [4, 4],
    key: safeKey,
    notes,
  };
}
