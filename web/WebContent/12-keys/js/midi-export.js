/**
 * Zero-dependency Standard MIDI File (SMF Type 0) exporter for 12 Keys Guitar Studio Jam Loops.
 * Exports the active chord progression + tempo directly to a .mid file compatible with
 * Ableton, Logic, MuseScore, and the companion midi-manipulator/ toolset.
 */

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
  const out = [];
  for (let i = 0; i < str.length; i += 1) {
    out.push(str.charCodeAt(i) & 0x7f);
  }
  return out;
}

export function buildJamLoopMidiBytes({ chords, loopDegrees, bpm = 96, keyLabel = 'C Major', capo = 0 }) {
  const tpq = 480; // ticks per quarter note
  const barTicks = tpq * 4;
  const usPerQuarter = Math.round(60_000_000 / Math.max(40, Math.min(220, bpm)));

  const track = [];

  // Track Name meta event (FF 03 len text)
  const nameBytes = asciiBytes(`12 Keys Studio - ${keyLabel}`);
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

  // Encode each bar in loopDegrees as a 4-beat sustained guitar voicing
  loopDegrees.forEach((deg) => {
    const ch = chords[deg];
    const midis = (ch?.midis || [])
      .map((m) => Math.max(0, Math.min(127, m + capo)))
      .filter((m, i, arr) => arr.indexOf(m) === i);

    if (!midis.length) return;

    // Slight 12-tick strum spread on Note-On for natural guitar feel
    const strumTicks = 12;
    let totalOnSpread = 0;
    midis.forEach((note, idx) => {
      const delta = idx === 0 ? 0 : strumTicks;
      totalOnSpread += delta;
      track.push(...encodeVarLen(delta), 0x90, note, 88);
    });

    // Note-Off at end of bar
    const sustainTicks = Math.max(tpq, barTicks - totalOnSpread - 24);
    midis.forEach((note, idx) => {
      const delta = idx === 0 ? sustainTicks : 0;
      track.push(...encodeVarLen(delta), 0x80, note, 0);
    });

    // Tiny gap before next bar downbeat
    track.push(...encodeVarLen(24), 0xb0, 123, 0); // All Notes Off safety / timing align
  });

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
