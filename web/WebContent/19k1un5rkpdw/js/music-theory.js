/**
 * 12 Keys Interactive Guitar Studio — Music Theory & Functional Harmony Engine
 *
 * Standard tuning (concert pitch MIDI):
 *   String 1 (High E): E4 = 64
 *   String 2 (B):      B3 = 59
 *   String 3 (G):      G3 = 55
 *   String 4 (D):      D3 = 50
 *   String 5 (A):      A2 = 45
 *   String 6 (Low E):  E2 = 40
 *
 * Functional Harmony / Tendency Tone Mapping:
 *   - Tonic (Blue):            degrees {1, 6} in Major; {1} in Natural & Harmonic Minor
 *   - Context / Bridge (Yellow): degrees {2, 3, 5} in Major; {2, ♭3, 5, ♭7} in Natural Minor; {2, ♭3, 5} in Harmonic Minor
 *   - Tendency Pull (Red):     degrees {4, 7} in Major (4 → 3, 7 → 1); {4, ♭6} in Natural Minor; {4, ♭6, 7} in Harmonic Minor
 */

export const STRINGS = [
  { number: 1, name: 'E', openMidi: 64, gauge: 1.0 },
  { number: 2, name: 'B', openMidi: 59, gauge: 1.35 },
  { number: 3, name: 'G', openMidi: 55, gauge: 1.75 },
  { number: 4, name: 'D', openMidi: 50, gauge: 2.25 },
  { number: 5, name: 'A', openMidi: 45, gauge: 2.85 },
  { number: 6, name: 'E', openMidi: 40, gauge: 3.45 },
];

export const FRET_COUNT = 12;

export const LETTER_TO_PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export const LETTER_TO_DIATONIC = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };

// Canonical chromatic pitch-class display tables (single source of truth across all modules)
export const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
export const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
export const NEUTRAL_PC_LABELS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

export const FUNCTION_META = {
  tonic: {
    id: 'tonic',
    label: 'Tonic',
    short: 'T',
    colorName: 'Blue',
    majorDegrees: '1, 6',
    minorDegrees: '1',
    harmonicMinorDegrees: '1',
    tendencyMajor: 'Home & resolution',
    tendencyMinor: 'Minor home & resolution',
    tendencyHarmonicMinor: 'Minor home & resolution',
  },
  predominant: {
    id: 'predominant',
    label: 'Context / Bridge',
    short: 'Y',
    colorName: 'Yellow',
    majorDegrees: '2, 3, 5',
    minorDegrees: '2, ♭3, 5, ♭7',
    harmonicMinorDegrees: '2, ♭3, 5',
    tendencyMajor: 'Context-dependent (3 imperfect cadence)',
    tendencyMinor: 'Context-dependent bridge',
    tendencyHarmonicMinor: 'Context-dependent bridge',
  },
  dominant: {
    id: 'dominant',
    label: 'Tendency Pull',
    short: 'R',
    colorName: 'Red',
    majorDegrees: '4, 7',
    minorDegrees: '4, ♭6',
    harmonicMinorDegrees: '4, ♭6, 7',
    tendencyMajor: '4 → 3, 7 → 1',
    tendencyMinor: '4 → ♭3, ♭6 → 5',
    tendencyHarmonicMinor: '4 → ♭3, ♭6 → 5, 7 → 1',
  },
};

export function noteNameToPitchClass(noteName) {
  const letter = noteName[0].toUpperCase();
  const base = LETTER_TO_PC[letter];
  let offset = 0;
  for (let i = 1; i < noteName.length; i += 1) {
    const ch = noteName[i];
    if (ch === '#' || ch === '♯') offset += 1;
    else if (ch === 'b' || ch === '♭') offset -= 1;
    else if (ch === '𝄪') offset += 2;
    else if (ch === '𝄫') offset -= 2;
  }
  return ((base + offset) % 12 + 12) % 12;
}

export function raiseNoteSemitone(noteName) {
  if (noteName.endsWith('b')) return noteName.slice(0, -1);
  return `${noteName}#`;
}

export function formatDisplayNote(noteName) {
  return noteName
    .replace(/##/g, '𝄪')
    .replace(/bb/g, '𝄫')
    .replace(/#/g, '♯')
    .replace(/b/g, '♭');
}

export function getMidi(stringNumber, fret) {
  const s = STRINGS.find((st) => st.number === stringNumber);
  if (!s) throw new Error(`Invalid string number: ${stringNumber}`);
  return s.openMidi + fret;
}

export function midiToFrequency(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Key-aware pitch speller with exact boundary-octave adjustment.
 * Handles enharmonic boundary crossings (e.g., MIDI 60 in C# major -> B#3, MIDI 59 in Cb major -> Cb4).
 *
 * @param {number} midi - Concert MIDI pitch (0..127)
 * @param {object|string|null} [keyCtxOrId=null] - getKeyContext() object, key ID ('F', 'Cs', 'Cb', etc.), or null
 * @returns {{ midi: number, pc: number, name: string, display: string, octave: number, full: string }}
 */
export function spellPitch(midi, keyCtxOrId = null) {
  const m = Math.round(Number(midi) || 0);
  const pc = ((m % 12) + 12) % 12;

  let ctx = null;
  if (keyCtxOrId && typeof keyCtxOrId === 'object' && keyCtxOrId.pcMap) {
    ctx = keyCtxOrId;
  } else if (typeof keyCtxOrId === 'string') {
    const k = KEYS.find((entry) => entry.id === keyCtxOrId);
    if (k) ctx = getKeyContext(k.id, 'major');
  }

  let display = '';
  let name = '';
  if (ctx?.pcMap?.has(pc)) {
    const info = ctx.pcMap.get(pc);
    display = info.display;
    name = info.name || info.display;
  } else if (typeof keyCtxOrId === 'string' && keyCtxOrId === 'Cb') {
    const cbMap = { 11: 'C♭', 0: 'D𝄫', 1: 'D♭', 3: 'E♭', 4: 'F♭', 6: 'G♭', 8: 'A♭', 10: 'B♭' };
    display = cbMap[pc] || FLAT_NAMES[pc];
    name = display;
  } else if (typeof keyCtxOrId === 'string' && keyCtxOrId === 'Cs') {
    const csMap = { 0: 'B♯', 1: 'C♯', 3: 'D♯', 5: 'E♯', 6: 'F♯', 8: 'G♯', 10: 'A♯', 11: 'B' };
    display = csMap[pc] || SHARP_NAMES[pc];
    name = display;
  } else if (ctx?.key?.sigType === 'flat') {
    display = FLAT_NAMES[pc];
    name = display;
  } else if (ctx?.key?.sigType === 'sharp') {
    display = SHARP_NAMES[pc];
    name = display;
  } else {
    display = NEUTRAL_PC_LABELS[pc];
    name = display;
  }

  let accOffset = 0;
  for (let i = 1; i < display.length; i += 1) {
    const ch = display[i];
    if (ch === '#' || ch === '♯') accOffset += 1;
    else if (ch === 'b' || ch === '♭') accOffset -= 1;
    else if (ch === '𝄪') accOffset += 2;
    else if (ch === '𝄫') accOffset -= 2;
  }
  const octave = Math.floor((m - accOffset) / 12) - 1;
  return {
    midi: m,
    pc,
    name,
    display,
    octave,
    full: `${display}${octave}`,
  };
}

/**
 * Compute treble-clef staff step relative to E4 (bottom line = 0) for written guitar pitch.
 * Guitar sounds one octave lower than written, so concert C3 (MIDI 48) is written C4 (step -2).
 */
export function getWrittenStaffStep(concertMidi, noteSpelling) {
  const letter = noteSpelling[0].toUpperCase();
  let accidentalOffset = 0;
  for (let i = 1; i < noteSpelling.length; i += 1) {
    const ch = noteSpelling[i];
    if (ch === '#' || ch === '♯') accidentalOffset += 1;
    else if (ch === 'b' || ch === '♭') accidentalOffset -= 1;
    else if (ch === '𝄪') accidentalOffset += 2;
    else if (ch === '𝄫') accidentalOffset -= 2;
  }
  const writtenMidi = concertMidi + 12;
  // Natural MIDI without accidental tells us the exact written octave for this letter
  const naturalMidi = writtenMidi - accidentalOffset;
  const writtenOctave = Math.floor(naturalMidi / 12) - 1;
  // E4 is step 0 (C4 = -2, D4 = -1, E4 = 0, F4 = 1, ..., F5 = 8)
  const c4Step = -2;
  return c4Step + (writtenOctave - 4) * 7 + LETTER_TO_DIATONIC[letter];
}

// Key signature glyph positions on treble clef (relative to E4 = 0)
// Sharps: F5(8), C5(5), G5(9), D5(6), A4(3), E5(7), B4(4)
export const SHARP_SIG_STEPS = [8, 5, 9, 6, 3, 7, 4];
// Flats: B4(4), E5(7), A4(3), D5(6), G4(2), C5(5), F4(1)
export const FLAT_SIG_STEPS = [4, 7, 3, 6, 2, 5, 1];

export const KEYS = [
  {
    id: 'C',
    majorName: 'C Major',
    minorName: 'A minor',
    sigLabel: '0♯',
    sigDescription: "No ♯'s or ♭'s",
    enharmonicSubtitle: '',
    sigType: 'none',
    sigCount: 0,
    majorScale: ['C', 'D', 'E', 'F', 'G', 'A', 'B'],
    majorTab: [
      [5, 3], [4, 0], [4, 2], [4, 3], [3, 0], [3, 2], [2, 0], [2, 1],
    ],
    minorTab: [
      [5, 0], [5, 2], [5, 3], [4, 0], [4, 2], [4, 3], [3, 0], [3, 2],
    ],
    harmonicMinorTab: [
      [5, 0], [5, 2], [5, 3], [4, 0], [4, 2], [4, 3], [3, 1], [3, 2],
    ],
  },
  {
    id: 'G',
    majorName: 'G Major',
    minorName: 'E minor',
    sigLabel: '1♯',
    sigDescription: '1♯ (F♯)',
    enharmonicSubtitle: '',
    sigType: 'sharp',
    sigCount: 1,
    majorScale: ['G', 'A', 'B', 'C', 'D', 'E', 'F#'],
    majorTab: [
      [3, 0], [3, 2], [2, 0], [2, 1], [2, 3], [1, 0], [1, 2], [1, 3],
    ],
    minorTab: [
      [4, 2], [4, 4], [3, 0], [3, 2], [2, 0], [2, 1], [2, 3], [1, 0],
    ],
    harmonicMinorTab: [
      [4, 2], [4, 4], [3, 0], [3, 2], [2, 0], [2, 1], [2, 4], [1, 0],
    ],
  },
  {
    id: 'D',
    majorName: 'D Major',
    minorName: 'B minor',
    sigLabel: '2♯',
    sigDescription: '2♯ (F♯, C♯)',
    enharmonicSubtitle: '',
    sigType: 'sharp',
    sigCount: 2,
    majorScale: ['D', 'E', 'F#', 'G', 'A', 'B', 'C#'],
    majorTab: [
      [4, 0], [4, 2], [4, 4], [3, 0], [3, 2], [2, 0], [2, 2], [2, 3],
    ],
    minorTab: [
      [5, 2], [5, 4], [4, 0], [4, 2], [4, 4], [3, 0], [3, 2], [2, 0],
    ],
    harmonicMinorTab: [
      [5, 2], [5, 4], [4, 0], [4, 2], [4, 4], [3, 0], [3, 3], [2, 0],
    ],
  },
  {
    id: 'A',
    majorName: 'A Major',
    minorName: 'F♯ minor',
    sigLabel: '3♯',
    sigDescription: '3♯ (F♯, C♯, G♯)',
    enharmonicSubtitle: '',
    sigType: 'sharp',
    sigCount: 3,
    majorScale: ['A', 'B', 'C#', 'D', 'E', 'F#', 'G#'],
    majorTab: [
      [3, 2], [2, 0], [2, 2], [2, 3], [1, 0], [1, 2], [1, 4], [1, 5],
    ],
    minorTab: [
      [4, 4], [3, 1], [3, 2], [2, 0], [2, 2], [2, 3], [1, 0], [1, 2],
    ],
    harmonicMinorTab: [
      [4, 4], [3, 1], [3, 2], [2, 0], [2, 2], [2, 3], [1, 1], [1, 2],
    ],
  },
  {
    id: 'E',
    majorName: 'E Major',
    minorName: 'C♯ minor',
    sigLabel: '4♯',
    sigDescription: '4♯ (F♯, C♯, G♯, D♯)',
    enharmonicSubtitle: '',
    sigType: 'sharp',
    sigCount: 4,
    majorScale: ['E', 'F#', 'G#', 'A', 'B', 'C#', 'D#'],
    majorTab: [
      [4, 2], [4, 4], [3, 1], [3, 2], [2, 0], [2, 2], [2, 4], [1, 0],
    ],
    minorTab: [
      [5, 4], [4, 1], [4, 2], [4, 4], [3, 1], [3, 2], [2, 0], [2, 2],
    ],
    harmonicMinorTab: [
      [5, 4], [4, 1], [4, 2], [4, 4], [3, 1], [3, 2], [2, 1], [2, 2],
    ],
  },
  {
    id: 'B',
    majorName: 'B Major',
    minorName: 'G♯ minor',
    sigLabel: '5♯',
    sigDescription: '5♯ (F♯, C♯, G♯, D♯, A♯)',
    enharmonicSubtitle: 'or C♭ Major / A♭ minor (7♭)',
    sigType: 'sharp',
    sigCount: 5,
    majorScale: ['B', 'C#', 'D#', 'E', 'F#', 'G#', 'A#'],
    majorTab: [
      [2, 0], [2, 2], [2, 4], [1, 0], [1, 2], [1, 4], [1, 6], [1, 7],
    ],
    minorTab: [
      [3, 1], [3, 3], [2, 0], [2, 2], [2, 4], [1, 0], [1, 2], [1, 4],
    ],
    harmonicMinorTab: [
      [3, 1], [3, 3], [2, 0], [2, 2], [2, 4], [1, 0], [1, 3], [1, 4],
    ],
  },
  {
    id: 'Fs',
    majorName: 'F♯ Major',
    minorName: 'D♯ minor',
    sigLabel: '6♯',
    sigDescription: '6♯ (F♯, C♯, G♯, D♯, A♯, E♯)',
    enharmonicSubtitle: 'or G♭ Major / E♭ minor (6♭)',
    sigType: 'sharp',
    sigCount: 6,
    majorScale: ['F#', 'G#', 'A#', 'B', 'C#', 'D#', 'E#'],
    majorTab: [
      [4, 4], [3, 1], [3, 3], [2, 0], [2, 2], [2, 4], [1, 1], [1, 2],
    ],
    minorTab: [
      [4, 1], [4, 3], [4, 4], [3, 1], [3, 3], [2, 0], [2, 2], [2, 4],
    ],
    harmonicMinorTab: [
      [4, 1], [4, 3], [4, 4], [3, 1], [3, 3], [2, 0], [2, 3], [2, 4],
    ],
  },
  {
    id: 'Db',
    majorName: 'D♭ Major',
    minorName: 'B♭ minor',
    sigLabel: '5♭',
    sigDescription: '5♭ (B♭, E♭, A♭, D♭, G♭)',
    enharmonicSubtitle: 'or C♯ Major / A♯ minor (7♯)',
    sigType: 'flat',
    sigCount: 5,
    majorScale: ['Db', 'Eb', 'F', 'Gb', 'Ab', 'Bb', 'C'],
    majorTab: [
      [5, 4], [4, 1], [4, 3], [4, 4], [3, 1], [3, 3], [2, 1], [2, 2],
    ],
    minorTab: [
      [5, 1], [5, 3], [5, 4], [4, 1], [4, 3], [4, 4], [3, 1], [3, 3],
    ],
    harmonicMinorTab: [
      [5, 1], [5, 3], [5, 4], [4, 1], [4, 3], [4, 4], [3, 2], [3, 3],
    ],
  },
  {
    id: 'Ab',
    majorName: 'A♭ Major',
    minorName: 'F minor',
    sigLabel: '4♭',
    sigDescription: '4♭ (B♭, E♭, A♭, D♭)',
    enharmonicSubtitle: '',
    sigType: 'flat',
    sigCount: 4,
    majorScale: ['Ab', 'Bb', 'C', 'Db', 'Eb', 'F', 'G'],
    majorTab: [
      [3, 1], [3, 3], [2, 1], [2, 2], [2, 4], [1, 1], [1, 3], [1, 4],
    ],
    minorTab: [
      [4, 3], [3, 0], [3, 1], [3, 3], [2, 1], [2, 2], [2, 4], [1, 1],
    ],
    harmonicMinorTab: [
      [4, 3], [3, 0], [3, 1], [3, 3], [2, 1], [2, 2], [1, 0], [1, 1],
    ],
  },
  {
    id: 'Eb',
    majorName: 'E♭ Major',
    minorName: 'C minor',
    sigLabel: '3♭',
    sigDescription: '3♭ (B♭, E♭, A♭)',
    enharmonicSubtitle: '',
    sigType: 'flat',
    sigCount: 3,
    majorScale: ['Eb', 'F', 'G', 'Ab', 'Bb', 'C', 'D'],
    majorTab: [
      [4, 1], [4, 3], [3, 0], [3, 1], [3, 3], [2, 1], [2, 3], [2, 4],
    ],
    minorTab: [
      [5, 3], [4, 0], [4, 1], [4, 3], [3, 0], [3, 1], [3, 3], [2, 1],
    ],
    harmonicMinorTab: [
      [5, 3], [4, 0], [4, 1], [4, 3], [3, 0], [3, 1], [2, 0], [2, 1],
    ],
  },
  {
    id: 'Bb',
    majorName: 'B♭ Major',
    minorName: 'G minor',
    sigLabel: '2♭',
    sigDescription: '2♭ (B♭, E♭)',
    enharmonicSubtitle: '',
    sigType: 'flat',
    sigCount: 2,
    majorScale: ['Bb', 'C', 'D', 'Eb', 'F', 'G', 'A'],
    majorTab: [
      [3, 3], [2, 1], [2, 3], [2, 4], [1, 1], [1, 3], [1, 5], [1, 6],
    ],
    minorTab: [
      [3, 0], [3, 2], [3, 3], [2, 1], [2, 3], [2, 4], [1, 1], [1, 3],
    ],
    harmonicMinorTab: [
      [3, 0], [3, 2], [3, 3], [2, 1], [2, 3], [2, 4], [1, 2], [1, 3],
    ],
  },
  {
    id: 'F',
    majorName: 'F Major',
    minorName: 'D minor',
    sigLabel: '1♭',
    sigDescription: '1♭ (B♭)',
    enharmonicSubtitle: '',
    sigType: 'flat',
    sigCount: 1,
    majorScale: ['F', 'G', 'A', 'Bb', 'C', 'D', 'E'],
    majorTab: [
      [4, 3], [3, 0], [3, 2], [3, 3], [2, 1], [2, 3], [1, 0], [1, 1],
    ],
    minorTab: [
      [4, 0], [4, 2], [4, 3], [3, 0], [3, 2], [3, 3], [2, 1], [2, 3],
    ],
    harmonicMinorTab: [
      [4, 0], [4, 2], [4, 3], [3, 0], [3, 2], [3, 3], [2, 2], [2, 3],
    ],
  },
];

export const MODE_META = {
  major: {
    id: 'major',
    label: 'Major (Ionian)',
    shortLabel: 'Major',
    rotation: 0,
    degreeLabels: ['1', '2', '3', '4', '5', '6', '7'],
    funcPattern: ['tonic', 'predominant', 'predominant', 'dominant', 'predominant', 'tonic', 'dominant'],
    legend: {
      tonic: { deg: '1, 6', tend: 'Home & resolution' },
      predominant: { deg: '2, 3, 5', tend: 'Context-dependent (3 imperfect cadence)' },
      dominant: { deg: '4, 7', tend: '4 → 3, 7 → 1' },
    },
  },
  dorian: {
    id: 'dorian',
    label: 'Dorian',
    shortLabel: 'Dorian',
    rotation: 1,
    degreeLabels: ['1', '2', '♭3', '4', '5', '6', '♭7'],
    funcPattern: ['tonic', 'predominant', 'predominant', 'dominant', 'predominant', 'dominant', 'predominant'],
    legend: {
      tonic: { deg: '1', tend: 'Dorian minor home' },
      predominant: { deg: '2, ♭3, 5, ♭7', tend: 'Context / minor pentatonic bridge' },
      dominant: { deg: '4, 6', tend: '4 → ♭3, bright ♮6 modal pull' },
    },
  },
  phrygian: {
    id: 'phrygian',
    label: 'Phrygian',
    shortLabel: 'Phrygian',
    rotation: 2,
    degreeLabels: ['1', '♭2', '♭3', '4', '5', '♭6', '♭7'],
    funcPattern: ['tonic', 'dominant', 'predominant', 'predominant', 'predominant', 'dominant', 'predominant'],
    legend: {
      tonic: { deg: '1', tend: 'Phrygian home' },
      predominant: { deg: '♭3, 4, 5, ♭7', tend: 'Context / minor bridge' },
      dominant: { deg: '♭2, ♭6', tend: '♭2 → 1, ♭6 → 5 half-step pull' },
    },
  },
  lydian: {
    id: 'lydian',
    label: 'Lydian',
    shortLabel: 'Lydian',
    rotation: 3,
    degreeLabels: ['1', '2', '3', '♯4', '5', '6', '7'],
    funcPattern: ['tonic', 'predominant', 'predominant', 'dominant', 'predominant', 'tonic', 'dominant'],
    legend: {
      tonic: { deg: '1, 6', tend: 'Lydian bright home' },
      predominant: { deg: '2, 3, 5', tend: 'Context / bridge' },
      dominant: { deg: '♯4, 7', tend: '♯4 → 5 bright lift, 7 → 1' },
    },
  },
  mixolydian: {
    id: 'mixolydian',
    label: 'Mixolydian',
    shortLabel: 'Mixolydian',
    rotation: 4,
    degreeLabels: ['1', '2', '3', '4', '5', '6', '♭7'],
    funcPattern: ['tonic', 'predominant', 'predominant', 'dominant', 'predominant', 'tonic', 'dominant'],
    legend: {
      tonic: { deg: '1, 6', tend: 'Mixolydian dominant home' },
      predominant: { deg: '2, 3, 5', tend: 'Context / bridge' },
      dominant: { deg: '4, ♭7', tend: '4 → 3, ♭7 blues/rock pull' },
    },
  },
  minor: {
    id: 'minor',
    label: 'Natural Minor (Aeolian)',
    shortLabel: 'Natural Minor',
    rotation: 5,
    degreeLabels: ['1', '2', '♭3', '4', '5', '♭6', '♭7'],
    funcPattern: ['tonic', 'predominant', 'predominant', 'dominant', 'predominant', 'dominant', 'predominant'],
    legend: {
      tonic: { deg: '1', tend: 'Minor home & resolution' },
      predominant: { deg: '2, ♭3, 5, ♭7', tend: 'Context-dependent bridge' },
      dominant: { deg: '4, ♭6', tend: '4 → ♭3, ♭6 → 5' },
    },
  },
  locrian: {
    id: 'locrian',
    label: 'Locrian',
    shortLabel: 'Locrian',
    rotation: 6,
    degreeLabels: ['1', '♭2', '♭3', '4', '♭5', '♭6', '♭7'],
    funcPattern: ['tonic', 'dominant', 'predominant', 'predominant', 'dominant', 'predominant', 'predominant'],
    legend: {
      tonic: { deg: '1', tend: 'Locrian diminished center' },
      predominant: { deg: '♭3, 4, ♭6, ♭7', tend: 'Context / bridge' },
      dominant: { deg: '♭2, ♭5', tend: '♭2 → 1, ♭5 tritone tension' },
    },
  },
  harmonicMinor: {
    id: 'harmonicMinor',
    label: 'Harmonic Minor',
    shortLabel: 'Harmonic Minor',
    rotation: 5,
    degreeLabels: ['1', '2', '♭3', '4', '5', '♭6', '7'],
    funcPattern: ['tonic', 'predominant', 'predominant', 'dominant', 'predominant', 'dominant', 'dominant'],
    legend: {
      tonic: { deg: '1', tend: 'Minor home & resolution' },
      predominant: { deg: '2, ♭3, 5', tend: 'Context-dependent bridge' },
      dominant: { deg: '4, ♭6, 7', tend: '4 → ♭3, ♭6 → 5, 7 → 1' },
    },
  },
};

export function getDegreeFunction(degreeIndex, focusMode = 'major') {
  const mode = MODE_META[focusMode] || MODE_META.major;
  return mode.funcPattern[degreeIndex % 7];
}

export function getDegreeTendency(degreeIndex, focusMode = 'major') {
  if (degreeIndex === 0) return `${(MODE_META[focusMode] || MODE_META.major).shortLabel} Root (Home)`;
  if (focusMode === 'dorian' && degreeIndex === 5) return 'Dorian ♮6 (signature bright pull)';
  if (focusMode === 'phrygian' && degreeIndex === 1) return 'Phrygian ♭2 (half-step pull → 1)';
  if (focusMode === 'lydian' && degreeIndex === 3) return 'Lydian ♯4 (bright lift → 5)';
  if (focusMode === 'mixolydian' && degreeIndex === 6) return 'Mixolydian ♭7 (dominant pull)';
  if (focusMode === 'locrian' && degreeIndex === 4) return 'Locrian ♭5 (tritone tension)';
  const isMinorFamily = focusMode === 'minor' || focusMode === 'harmonicMinor' || focusMode === 'dorian' || focusMode === 'phrygian' || focusMode === 'locrian';
  if (degreeIndex === 1) return 'Context bridge (pulls to 1 or 3)';
  if (degreeIndex === 2) return isMinorFamily ? 'Minor 3rd (context / imperfect cadence)' : 'Major 3rd (context / imperfect cadence)';
  if (degreeIndex === 3) return isMinorFamily ? 'Tendency pull (4 → ♭3)' : 'Tendency pull (4 → 3)';
  if (degreeIndex === 4) return 'Dominant 5th (context pillar)';
  if (degreeIndex === 5) return isMinorFamily ? 'Tendency pull (♭6 → 5)' : 'Relative Minor Root (Home)';
  if (focusMode === 'harmonicMinor') return 'Raised Leading Tone (7 → 1 pull)';
  return isMinorFamily ? 'Subtonic ♭7 (context bridge)' : 'Leading Tone (7 → 1 pull)';
}

/**
 * Build an idiomatic 1-octave ascending 8-note guitar TAB path on strings 5->1 (frets 0..7)
 * for any rotated modal scale.
 */
function buildModalTab(activeScale) {
  const pcs = activeScale.map(noteNameToPitchClass);
  const rootPc = pcs[0];
  // Choose a comfortable starting root MIDI between A2 (45) and G3 (55)
  let rootMidi = 45;
  for (let m = 45; m <= 56; m += 1) {
    if (m % 12 === rootPc) {
      rootMidi = m;
      break;
    }
  }
  // Build exact ascending 8-note MIDI targets across 1 octave
  const targets = [rootMidi];
  let prev = rootMidi;
  for (let i = 1; i <= 7; i += 1) {
    const targetPc = pcs[i % 7];
    let next = prev + 1;
    while (next % 12 !== targetPc) next += 1;
    targets.push(next);
    prev = next;
  }

  // Pick idiomatic [string, fret] (preferring open/first-position frets 0..5, then up to 7)
  return targets.map((midi) => {
    let best = null;
    for (const s of [...STRINGS].reverse()) { // string 6 -> 1
      const fret = midi - s.openMidi;
      if (fret >= 0 && fret <= 7) {
        const penalty = (fret === 0 ? 0 : fret <= 4 ? fret * 0.4 : 4 + fret) + (s.number === 6 ? 6 : 0);
        if (!best || penalty < best.penalty) {
          best = { pair: [s.number, fret], penalty };
        }
      }
    }
    if (best) return best.pair;
    // fallback up to fret 12
    for (const s of STRINGS) {
      const fret = midi - s.openMidi;
      if (fret >= 0 && fret <= 12) return [s.number, fret];
    }
    return [1, 0];
  });
}

/**
 * Return active scale ordered from modal root (7 notes), pitch-class map, and 8-note TAB sequence.
 */
export function getKeyContext(keyId, focusMode = 'major') {
  const key = KEYS.find((k) => k.id === keyId) || KEYS[0];
  const mode = MODE_META[focusMode] || MODE_META.major;
  const isHarmonic = focusMode === 'harmonicMinor';
  const rot = mode.rotation;

  const activeScale = rot === 0
    ? [...key.majorScale]
    : [...key.majorScale.slice(rot), ...key.majorScale.slice(0, rot)];

  let raisedSeventhAccidental = '';
  if (isHarmonic) {
    const orig7 = activeScale[6];
    const raised = raiseNoteSemitone(orig7);
    activeScale[6] = raised;
    if (raised.endsWith('##')) raisedSeventhAccidental = '𝄪';
    else if (raised.endsWith('#')) raisedSeventhAccidental = '♯';
    else raisedSeventhAccidental = '♮';
  }

  const degreeLabels = mode.degreeLabels;
  const pcMap = new Map();
  const relMajorIdx = (7 - rot) % 7;

  activeScale.forEach((spelling, idx) => {
    const pc = noteNameToPitchClass(spelling);
    const fn = getDegreeFunction(idx, focusMode);
    pcMap.set(pc, {
      pc,
      spelling,
      display: formatDisplayNote(spelling),
      degreeIndex: idx,
      degreeLabel: degreeLabels[idx],
      func: fn,
      funcShort: FUNCTION_META[fn].short,
      funcLabel: FUNCTION_META[fn].label,
      tendency: getDegreeTendency(idx, focusMode),
      isActiveRoot: idx === 0,
      isRelativeRoot: rot === 0 ? idx === 5 : idx === relMajorIdx,
      needsExplicitAccidental: isHarmonic && idx === 6,
      explicitAccidental: isHarmonic && idx === 6 ? raisedSeventhAccidental : '',
    });
  });

  let rawTab;
  if (focusMode === 'major') rawTab = key.majorTab;
  else if (focusMode === 'minor') rawTab = key.minorTab;
  else if (focusMode === 'harmonicMinor') rawTab = key.harmonicMinorTab;
  else rawTab = buildModalTab(activeScale);

  const scaleSequence = rawTab.map(([stringNumber, fret], seqIdx) => {
    const midi = getMidi(stringNumber, fret);
    const pc = midi % 12;
    const info = pcMap.get(pc);
    const degreeIndex = seqIdx % 7;
    const fallbackFn = getDegreeFunction(degreeIndex, focusMode);
    return {
      seqIdx,
      stringNumber,
      fret,
      midi,
      pc,
      spelling: info ? info.spelling : activeScale[degreeIndex],
      display: info ? info.display : formatDisplayNote(activeScale[degreeIndex]),
      degreeIndex,
      degreeLabel: degreeLabels[degreeIndex],
      func: info ? info.func : fallbackFn,
      funcShort: info ? info.funcShort : FUNCTION_META[fallbackFn].short,
      isActiveRoot: degreeIndex === 0,
      isRelativeRoot: info ? info.isRelativeRoot : false,
      needsExplicitAccidental: Boolean(info?.needsExplicitAccidental),
      explicitAccidental: info?.explicitAccidental || '',
      staffStep: getWrittenStaffStep(midi, info ? info.spelling : activeScale[degreeIndex]),
    };
  });

  const fretboardNotes = [];
  for (const s of STRINGS) {
    for (let fret = 0; fret <= FRET_COUNT; fret += 1) {
      const midi = s.openMidi + fret;
      const pc = midi % 12;
      const info = pcMap.get(pc);
      if (info) {
        fretboardNotes.push({
          stringNumber: s.number,
          fret,
          midi,
          ...info,
        });
      }
    }
  }

  const modalRootDisplay = formatDisplayNote(activeScale[0]);
  let headline;
  if (focusMode === 'major') headline = `${key.majorName} / ${key.minorName}`;
  else if (focusMode === 'minor') headline = `${key.minorName} / ${key.majorName}`;
  else if (focusMode === 'harmonicMinor') headline = `${key.minorName.replace('minor', 'Harmonic minor')} / ${key.majorName}`;
  else headline = `${modalRootDisplay} ${mode.shortLabel} (${key.majorName} / ${key.minorName})`;

  return {
    key,
    focusMode,
    modeMeta: mode,
    modalRootDisplay,
    activeScale,
    pcMap,
    scaleSequence,
    fretboardNotes,
    headline,
  };
}

/**
 * Find the unique parent Major KEYS entry whose active modal tonic in `focusMode`
 * matches `tonicPc` (0..11). Guarantees that selecting F + Lydian yields F Lydian
 * (parent C Major, 0♯/0♭) and F + Mixolydian yields F Mixolydian (parent B♭ Major, 2♭).
 */
export function findParentKeyForModalTonic(tonicPc, focusMode = 'major') {
  const targetPc = ((Math.round(Number(tonicPc) || 0) % 12) + 12) % 12;
  for (const k of KEYS) {
    const ctx = getKeyContext(k.id, focusMode);
    if (noteNameToPitchClass(ctx.activeScale[0]) === targetPc) {
      return k;
    }
  }
  return KEYS[0];
}

/**
 * Given a sounding key (`keyId`, `focusMode`) and a guitar `capo` fret (0..7),
 * return the capo-transposed "shape" key context (`soundingTonic - capo` semitones).
 * Example: F Major + Capo 5 -> C Major shapes (sounding in F Major).
 */
export function getCapoKeyContext(keyId, focusMode = 'major', capo = 0) {
  const safeCapo = Math.max(0, Math.min(7, Math.round(Number(capo) || 0)));
  const soundingCtx = getKeyContext(keyId, focusMode);
  if (safeCapo === 0) return soundingCtx;
  const soundingTonicPc = noteNameToPitchClass(soundingCtx.activeScale[0]);
  const shapeTonicPc = ((soundingTonicPc - safeCapo) % 12 + 12) % 12;
  const shapeKey = findParentKeyForModalTonic(shapeTonicPc, focusMode);
  return getKeyContext(shapeKey.id, focusMode);
}

export function getPentatonicPitchClasses(ctx) {
  const isMajorPent = ctx.focusMode === 'major' || ctx.focusMode === 'lydian' || ctx.focusMode === 'mixolydian';
  const indices = isMajorPent ? [0, 1, 2, 4, 5] : [0, 2, 3, 4, 6];
  const pcs = new Set();
  for (const i of indices) {
    if (ctx.activeScale[i]) pcs.add(noteNameToPitchClass(ctx.activeScale[i]));
  }
  return pcs;
}

/**
 * 6-note Blues scale:
 *   - Major Blues (Major / Lydian / Mixolydian): Major Pentatonic + ♭3 blue note
 *   - Minor Blues (Minor / Dorian / Phrygian / Locrian / Harmonic Minor): Minor Pentatonic + ♭5 blue note
 */
export function getBluesScaleInfo(ctx) {
  const isMajorBlues = ctx.focusMode === 'major' || ctx.focusMode === 'lydian' || ctx.focusMode === 'mixolydian';
  const pcs = getPentatonicPitchClasses(ctx);
  const tonicPc = ctx.activeScale?.[0] ? noteNameToPitchClass(ctx.activeScale[0]) : 0;
  const blueNotePc = (tonicPc + (isMajorBlues ? 3 : 6)) % 12;
  pcs.add(blueNotePc);
  const blueNoteSpelling = FLAT_NAMES[blueNotePc];
  return {
    pcs,
    isMajorBlues,
    blueNotePc,
    blueNoteSpelling,
    blueNoteDisplay: formatDisplayNote(blueNoteSpelling),
    blueNoteDegree: isMajorBlues ? '♭3' : '♭5',
    blueNoteSolfege: isMajorBlues ? 'Me' : 'Se',
    blueNoteFuncLabel: isMajorBlues ? 'Blue Note (♭3)' : 'Blue Note (♭5)',
  };
}
