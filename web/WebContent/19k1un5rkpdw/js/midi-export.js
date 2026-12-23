/**
 * Zero-dependency Standard MIDI File (SMF Type 0) exporter for 12 Keys Guitar Studio Jam Loops.
 * Converts the active chord progression through the shared ClipV1 contract, then encodes a .mid
 * file compatible with Ableton, Logic, MuseScore, and the companion midi-manipulator/ toolset.
 */

import { jamLoopToClipV1, validateClipV1 } from './clip-contract.js?v=36';

function encodeVarLen(value) {
  let v = Math.max(0, Math.floor(value));
  const bytes = [v & 0x7f];
  v >>= 7;
  while (v > 0) {
    bytes.unshift((v & 0x7f) | 0x80);
    v >>= 7;
  }
  return bytes;
}

function uint32BE(n) {
  return [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff];
}

function uint16BE(n) {
  return [(n >>> 8) & 0xff, n & 0xff];
}

function asciiBytes(str) {
  const safe = String(str ?? '')
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/♮/g, '')
    .replace(/𝄪/g, '##')
    .replace(/𝄫/g, 'bb')
    .replace(/·/g, '-')
    .replace(/[–—]/g, '-')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"');
  const out = [];
  for (let i = 0; i < safe.length; i += 1) {
    out.push(safe.charCodeAt(i) & 0x7f);
  }
  return out;
}

export function buildClipMidiBytes(clipInput) {
  const { valid, errors, clip } = validateClipV1(clipInput);
  if (!valid || !clip) {
    throw new Error(`Invalid ClipV1 for MIDI export: ${errors.join('; ')}`);
  }
  const tpq = 480; // ticks per quarter note
  const usPerQuarter = Math.round(60_000_000 / Math.max(20, Math.min(300, clip.bpm)));
  const track = [];

  // Track Name meta event (FF 03 len text)
  const nameBytes = asciiBytes(clip.name);
  track.push(0x00, 0xff, 0x03, ...encodeVarLen(nameBytes.length), ...nameBytes);

  // Set Tempo meta event (FF 51 03 tt tt tt)
  track.push(
    0x00, 0xff, 0x51, 0x03,
    (usPerQuarter >>> 16) & 0xff,
    (usPerQuarter >>> 8) & 0xff,
    usPerQuarter & 0xff
  );

  // Program Change: Channel 0 -> Electric Guitar (Clean = 27)
  track.push(0x00, 0xc0, 27);

  // Convert ClipV1 notes to absolute-tick note_on / note_off events (no CC 123 tail cut)
  const events = [];
  clip.notes.forEach((n, idx) => {
    const ch = n.channel & 0x0f;
    const onTick = Math.max(0, Math.round(n.startBeat * tpq));
    const offTick = Math.max(onTick + 1, Math.round((n.startBeat + n.durationBeats) * tpq));
    events.push({ tick: onTick, order: 1, idx, bytes: [0x90 | ch, n.pitch & 0x7f, n.velocity & 0x7f] });
    events.push({ tick: offTick, order: 0, idx, bytes: [0x80 | ch, n.pitch & 0x7f, 0] });
  });
  events.sort((a, b) => (a.tick !== b.tick ? a.tick - b.tick : (a.order !== b.order ? a.order - b.order : a.idx - b.idx)));

  let prevTick = 0;
  for (const ev of events) {
    const delta = Math.max(0, ev.tick - prevTick);
    prevTick = ev.tick;
    track.push(...encodeVarLen(delta), ...ev.bytes);
  }

  // End of Track meta event
  track.push(0x00, 0xff, 0x2f, 0x00);

  // SMF Header Chunk (MThd, length=6, format=0, ntrks=1, division=tpq)
  const header = [
    ...asciiBytes('MThd'),
    ...uint32BE(6),
    ...uint16BE(0),
    ...uint16BE(1),
    ...uint16BE(tpq),
  ];

  // Track Chunk (MTrk, length, track bytes)
  const mtrk = [
    ...asciiBytes('MTrk'),
    ...uint32BE(track.length),
    ...track,
  ];

  return new Uint8Array([...header, ...mtrk]);
}

export function buildJamLoopMidiBytes({ chords, loopDegrees, bpm = 96, keyLabel = 'C Major', capo = 0 }) {
  const clip = jamLoopToClipV1({ chords, loopDegrees, bpm, keyLabel, capo });
  return buildClipMidiBytes(clip);
}

export function downloadJamLoopMidi({ chords, loopDegrees, bpm, keyLabel, capo = 0 }) {
  const bytes = buildJamLoopMidiBytes({ chords, loopDegrees, bpm, keyLabel, capo });
  const blob = new Blob([bytes], { type: 'audio/midi' });
  const url = URL.createObjectURL(blob);
  const safeName = (keyLabel || 'jam_loop').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const a = document.createElement('a');
  a.href = url;
  a.download = `12keys_${safeName}_${bpm}bpm.mid`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
