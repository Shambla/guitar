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

// Standard 4-string bass tuning (1 octave below guitar's low 4 strings): G2, D2, A1, E1
export const BASS_STRINGS = [
  { number: 1, name: 'G', openMidi: 43, gauge: 1.9 },
  { number: 2, name: 'D', openMidi: 38, gauge: 2.7 },
  { number: 3, name: 'A', openMidi: 33, gauge: 3.6 },
  { number: 4, name: 'E', openMidi: 28, gauge: 4.7 },
];

// Standard 4-course (8-string paired) mandolin tuning in 5ths (same as violin): E5, A4, D4, G3
export const MANDOLIN_STRINGS = [
  { number: 1, name: 'E', openMidi: 76, gauge: 0.95 },
  { number: 2, name: 'A', openMidi: 69, gauge: 1.25 },
  { number: 3, name: 'D', openMidi: 62, gauge: 1.65 },
  { number: 4, name: 'G', openMidi: 55, gauge: 2.15 },
];

// Standard 5-string Open-G Banjo tuning: D4, B3, G3, D3, and short 5th drone string g4 (starts at fret 5!)
export const BANJO_STRINGS = [
  { number: 1, name: 'D', openMidi: 62, gauge: 1.0 },
  { number: 2, name: 'B', openMidi: 59, gauge: 1.25 },
  { number: 3, name: 'G', openMidi: 55, gauge: 1.6 },
  { number: 4, name: 'D', openMidi: 50, gauge: 2.2 },
  { number: 5, name: 'g', openMidi: 67, gauge: 1.0, startFret: 5 },
];

// Standard High-G Re-entrant Ukulele tuning: A4, E4, C4, G4
export const UKULELE_STRINGS = [
  { number: 1, name: 'A', openMidi: 69, gauge: 1.15 },
  { number: 2, name: 'E', openMidi: 64, gauge: 1.4 },
  { number: 3, name: 'C', openMidi: 60, gauge: 1.75 },
  { number: 4, name: 'G', openMidi: 67, gauge: 1.25 },
];

export function getInstrumentStrings(instrument = 'guitar') {
  if (instrument === 'bass') return BASS_STRINGS;
  if (instrument === 'mandolin') return MANDOLIN_STRINGS;
  if (instrument === 'banjo') return BANJO_STRINGS;
  if (instrument === 'ukulele') return UKULELE_STRINGS;
  return STRINGS;
}

export function getStringFretMidi(stringSpec, fret) {
  const startFret = stringSpec.startFret || 0;
  return stringSpec.openMidi + (fret - startFret);
}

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
    tendencyMajor: 'Context-dependent (3 imperfect cadences)',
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

export function lowerNoteSemitone(noteName) {
  if (noteName.endsWith('#')) return noteName.slice(0, -1);
  return `${noteName}b`;
}

export function formatDisplayNote(noteName) {
  return noteName
    .replace(/##/g, '𝄪')
    .replace(/bb/g, '𝄫')
    .replace(/#/g, '♯')
    .replace(/b/g, '♭');
}

export function getMidi(stringNumber, fret, instrument = 'guitar') {
  const strings = getInstrumentStrings(instrument);
  const s = strings.find((st) => st.number === stringNumber);
  if (!s) throw new Error(`Invalid string number: ${stringNumber}`);
  return getStringFretMidi(s, fret);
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

const TERTIAN_LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const DEFAULT_FLAT_ROOT_PCS = new Set([1, 3, 8, 10]); // Db, Eb, Ab, Bb

/**
 * Circle-of-Fifths chord root spelling helper:
 * - Prefers active key-signature diatonic spelling (e.g. Bb in Gm/Bb Major, F# in G Major/Em).
 * - Avoids awkward 9–10-sharp roots (A#/D# major/7/maj7/5) in sharp keys.
 * - Uses standard Circle-of-Fifths defaults in C Major / A minor (Db, Eb, F#, Ab, Bb).
 */
export function spellChordRoot(rootPc, keyCtx = null, quality = 'maj') {
  const pc = ((Math.round(Number(rootPc) || 0) % 12) + 12) % 12;
  if (keyCtx?.pcMap?.has(pc)) {
    return keyCtx.pcMap.get(pc).display;
  }
  const sigType = keyCtx?.key?.sigType;
  if (sigType === 'flat') return FLAT_NAMES[pc];
  if (sigType === 'sharp') {
    if ((pc === 10 || pc === 3) && (quality === 'maj' || quality === '7' || quality === 'maj7' || quality === '5')) {
      return FLAT_NAMES[pc];
    }
    return SHARP_NAMES[pc];
  }
  if (DEFAULT_FLAT_ROOT_PCS.has(pc)) return FLAT_NAMES[pc];
  if (pc === 6) return SHARP_NAMES[pc];
  return SHARP_NAMES[pc];
}

/**
 * Spell chord tones in strict tertian letter-name order (stacked 3rds) from the root spelling
 * so e.g. Gmaj7 -> ['G', 'B', 'D', 'F♯'] (never 'G♭'), Gm7 -> ['G', 'B♭', 'D', 'F'], B♭ -> ['B♭', 'D', 'F'].
 */
export function spellChordTonesTertian(rootName, quality = 'maj', intervals = null) {
  const safeRoot = String(rootName || 'C').trim() || 'C';
  const rootLetter = safeRoot[0].toUpperCase();
  const rootLetterIdx = TERTIAN_LETTERS.indexOf(rootLetter);
  const safeIdx = rootLetterIdx >= 0 ? rootLetterIdx : 0;
  const rootPc = noteNameToPitchClass(safeRoot);
  const ivList = Array.isArray(intervals) && intervals.length ? intervals : [0, 4, 7];
  const rootIsFlat = /[♭b]/.test(safeRoot);

  const stepForInterval = (iv) => {
    const normIv = ((Math.round(Number(iv) || 0) % 12) + 12) % 12;
    switch (normIv) {
      case 0: return 0;
      case 1: return 1;
      case 2: return 1;
      case 3: return (quality === '7s9' || quality === '7alt') ? 1 : 2;
      case 4: return 2;
      case 5: return 3;
      case 6: return (quality === 'dim' || quality === 'dim7' || quality === 'm7b5' || quality === '7b5') ? 4 : 3;
      case 7: return 4;
      case 8: return (quality === 'aug' || quality === 'augMaj7' || quality === '7s5' || quality === '7alt') ? 4 : 5;
      case 9: return quality === 'dim7' ? 6 : 5;
      case 10: return 6;
      case 11: return 6;
      default: return 0;
    }
  };

  const out = [];
  const seen = new Set();
  for (const iv of ivList) {
    const targetPc = (rootPc + ((Math.round(Number(iv) || 0) % 12) + 12) % 12) % 12;
    if (seen.has(targetPc)) continue;
    seen.add(targetPc);
    const step = stepForInterval(iv);
    const targetLetter = TERTIAN_LETTERS[(safeIdx + step) % 7];
    const natPc = LETTER_TO_PC[targetLetter];
    const diff = ((targetPc - natPc + 18) % 12) - 6;
    if (diff === 0) out.push(targetLetter);
    else if (diff === 1) out.push(`${targetLetter}♯`);
    else if (diff === -1) out.push(`${targetLetter}♭`);
    else if (diff === -2 && quality === 'dim7') out.push(`${targetLetter}𝄫`);
    else out.push((rootIsFlat ? FLAT_NAMES : SHARP_NAMES)[targetPc]);
  }
  return out;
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
      predominant: { deg: '2, 3, 5', tend: 'Context-dependent (3 imperfect cadences)' },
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
  doubleHarmonicMajor: {
    id: 'doubleHarmonicMajor',
    label: 'Double Harmonic Major (Byzantine)',
    shortLabel: 'Double Harmonic Major',
    rotation: 0,
    degreeLabels: ['1', '♭2', '3', '4', '5', '♭6', '7'],
    funcPattern: ['tonic', 'dominant', 'predominant', 'predominant', 'predominant', 'dominant', 'dominant'],
    legend: {
      tonic: { deg: '1', tend: 'Byzantine major home & resolution' },
      predominant: { deg: '3, 4, 5', tend: 'Major 3rd & pillar bridge tones' },
      dominant: { deg: '♭2, ♭6, 7', tend: '♭2 → 1, ♭6 → 5, 7 → 1 half-step pulls' },
    },
  },
  pelog: {
    id: 'pelog',
    label: 'Pélog (Javanese Pentatonic)',
    shortLabel: 'Pélog',
    rotation: 0,
    degreeLabels: ['1', '♭2', '♭3', '5', '♭6'],
    funcPattern: ['tonic', 'dominant', 'predominant', 'predominant', 'dominant'],
    legend: {
      tonic: { deg: '1', tend: 'Pélog home center' },
      predominant: { deg: '♭3, 5', tend: 'Minor 3rd & open 5th pillars' },
      dominant: { deg: '♭2, ♭6', tend: '♭2 → 1, ♭6 → 5 haunting half-step pulls' },
    },
  },
  hirajoshi: {
    id: 'hirajoshi',
    label: 'Hirajoshi (Japanese Pentatonic)',
    shortLabel: 'Hirajoshi',
    rotation: 0,
    degreeLabels: ['1', '2', '♭3', '5', '♭6'],
    funcPattern: ['tonic', 'predominant', 'predominant', 'predominant', 'dominant'],
    legend: {
      tonic: { deg: '1', tend: 'Hirajoshi koto home center' },
      predominant: { deg: '2, ♭3, 5', tend: '2 → ♭3 & open 5th bridge tones' },
      dominant: { deg: '♭6', tend: '♭6 → 5 expressive half-step pull' },
    },
  },
  sakura: {
    id: 'sakura',
    label: 'Sakura / Miyako-bushi',
    shortLabel: 'Sakura',
    rotation: 0,
    degreeLabels: ['1', '♭2', '4', '5', '♭6'],
    funcPattern: ['tonic', 'dominant', 'predominant', 'predominant', 'dominant'],
    legend: {
      tonic: { deg: '1', tend: 'Sakura home center' },
      predominant: { deg: '4, 5', tend: 'Suspended 4th & 5th pillars' },
      dominant: { deg: '♭2, ♭6', tend: '♭2 → 1, ♭6 → 5 cherry-blossom half-step pulls' },
    },
  },
  insen: {
    id: 'insen',
    label: 'Insen (Japanese Pentatonic)',
    shortLabel: 'Insen',
    rotation: 0,
    degreeLabels: ['1', '♭2', '4', '5', '♭7'],
    funcPattern: ['tonic', 'dominant', 'predominant', 'predominant', 'predominant'],
    legend: {
      tonic: { deg: '1', tend: 'Insen home center' },
      predominant: { deg: '4, 5, ♭7', tend: 'Open 4th, 5th & dark ♭7 color' },
      dominant: { deg: '♭2', tend: '♭2 → 1 dramatic half-step pull' },
    },
  },
  iwato: {
    id: 'iwato',
    label: 'Iwato (Dark Japanese Pentatonic)',
    shortLabel: 'Iwato',
    rotation: 0,
    degreeLabels: ['1', '♭2', '4', '♭5', '♭7'],
    funcPattern: ['tonic', 'dominant', 'predominant', 'dominant', 'predominant'],
    legend: {
      tonic: { deg: '1', tend: 'Iwato dark home center' },
      predominant: { deg: '4, ♭7', tend: 'Suspended 4th & dark ♭7 bridge' },
      dominant: { deg: '♭2, ♭5', tend: '♭2 → 1 & ♭5 tritone tension' },
    },
  },
  yo: {
    id: 'yo',
    label: 'Yo (Bright Japanese Folk Pentatonic)',
    shortLabel: 'Yo',
    rotation: 0,
    degreeLabels: ['1', '2', '4', '5', '6'],
    funcPattern: ['tonic', 'predominant', 'predominant', 'predominant', 'tonic'],
    legend: {
      tonic: { deg: '1, 6', tend: 'Open bright folk home & warmth' },
      predominant: { deg: '2, 4, 5', tend: 'No semitones — floating pentatonic motion' },
      dominant: { deg: '—', tend: 'Pure modal drift without leading-tone pull' },
    },
  },
  ragaZeelaf: {
    id: 'ragaZeelaf',
    label: 'Raga Zeelaf (Indian Pentatonic)',
    shortLabel: 'Raga Zeelaf',
    rotation: 0,
    degreeLabels: ['1', '3', '4', '5', '♭6'],
    funcPattern: ['tonic', 'predominant', 'dominant', 'predominant', 'dominant'],
    legend: {
      tonic: { deg: '1', tend: 'Raga Zeelaf drone home center' },
      predominant: { deg: '3, 5', tend: 'Major 3rd & open 5th resonance pillars' },
      dominant: { deg: '4, ♭6', tend: '4 → 3 & ♭6 → 5 expressive half-step pulls' },
    },
  },
};

/* ============================================================================
 * RESEARCH / DESIGN DRAFT (COMMENTED OUT — NOT YET ACTIVE AT RUNTIME)
 * Modal Functional Color Coding & Tendency-Tone Strength Map
 * ----------------------------------------------------------------------------
 * Theoretical grounding from modal harmony literature:
 *   - Ron Miller ("Modal Jazz Composition & Harmony", Univ. of Miami Frost):
 *       Classifies modal degrees/chords into Tonic, Characteristic (Cadential),
 *       and Avoid (parent-Major tritone traps that collapse the modal center).
 *   - Vincent Persichetti ("Twentieth-Century Harmony", Juilliard):
 *       Ranks modes by brightness and distinguishes Primary (Tonic) vs.
 *       Characteristic color degrees vs. Ionian-pulling secondary tones.
 *   - Barrie Nettles / Berklee Harmony:
 *       Maps modal harmony into Tonic (T), Cadential (CAD — carries the mode's
 *       signature pitch), and Avoid (contains parent Ionian's tritone).
 *   - Nicole Biamonte ("Triadic Modal & Pentatonic Patterns in Rock Music",
 *     Music Theory Spectrum 2010) & Ken Stephenson:
 *       Documents weaker/deceptive modal dominants (e.g., ♭VII → I, IV → i,
 *       ♭II → i, II → I) in modern rock, folk, and film music.
 *
 * Key insight for 12 Keys color coding (Brian's Half-Step vs. Whole-Step Rule):
 *   1. Every mode MUST re-center degree 1 as Blue (Tonic). (We already do this
 *      in MODE_META above, so D Dorian makes D = Blue and C = Yellow, NOT
 *      C = Blue / D = Yellow.)
 *   2. BRIAN'S CORE RULE — Half-Step = Red, Whole-Step = Yellow:
 *        - RED (strong tendency pull): Reserved for TRUE HALF-STEP pulls into
 *          stable chord/pillar tones (1, 3/♭3, 5):
 *            • Ionian (Major):  4 → 3, 7 → 1  (both half-steps → Red)
 *            • Lydian (F):      ♯4 → 5 (B → C), 7 → 1 (E → F)  (both Red)
 *            • Phrygian (E):    ♭2 → 1 (F → E), ♭6 → 5 (C → B) (both Red)
 *            • Mixolydian (G):  4 → 3 (C → B) is Red; ♭7 → 1 (F → G) is a WHOLE
 *                               step, so ♭7 moves to Yellow! (Explains why
 *                               Mixolydian feels looser/groovier than Major.)
 *            • Dorian (D):      4 → ♭3 (G → F) & ♭7 → 1 (C → D) are WHOLE steps
 *                               (Yellow!). Half-steps are 2 → ♭3 (E → F) and
 *                               ♮6 → ♭7 (B → C) — making ♮6 the lone bright
 *                               modal Red (or optional "Color" accent).
 *            • Aeolian (Am):    ♭6 → 5 (F → E) is a true half-step (Red);
 *                               4 → ♭3 (D → C) & ♭7 → 1 (G → A) are whole steps
 *                               (so 4 could stay Yellow in strict half-step mode,
 *                               while Harmonic Minor adds 7 → 1 as a 2nd Red!).
 *            • Locrian (B):     ♭2 → 1 (C → B) & ♭5 → 4 (F → E / tritone) = Red.
 *        - YELLOW (context / softer pull): Whole-step pulls still have motion
 *          (like ♭7 → 1 in Mixolydian/Dorian or 4 → ♭3 in Dorian/Aeolian),
 *          but feel much weaker and more "context/bridge" than half-steps.
 *        - GRAVITY TRAP (deceptive): The parent Ionian's tritone (4–7 of parent
 *          Major) can hijack the listener's ear back to the parent Major key if
 *          emphasized too hard (e.g., F + B in D Dorian pulls toward C Major!).
 *   3. Future UI idea: Keep Blue / Yellow / Red for simplicity (using the
 *      strict Half-Step = Red, Whole-Step = Yellow rule above), OR optionally
 *      add a 4th accent / ring badge ("Modal Color Tone" — e.g. teal/purple
 *      halo) for each mode's signature note (♮6, ♭2, ♯4, ♭7, ♭5) so players
 *      instantly see WHICH single note makes the mode sound like that mode.
 *
 * const MODAL_COLOR_THEORY_DRAFT = {
 *   // 1. IONIAN (Major): 1  2  3  4  5  6  7
 *   //    Baseline classical tonal gravity. Strongest V7 → I tritone (4 + 7).
 *   major: {
 *     blue_tonic:       ['1', '6'],        // 1 = primary home; 6 = deceptive/relative home
 *     yellow_bridge:    ['2', '3', '5'],   // 2, 5 = pillars; 3 = imperfect cadence color
 *     red_tendency:     ['4', '7'],        // HALF-STEPS: 4 → 3, 7 → 1
 *     characteristic:   '4 + 7 (tritone resolves inward to 3 + 1)',
 *     pullProfile:      'Strong classical tonal gravity (two half-step pulls)',
 *     gravityTrap:      'None — Ionian IS the gravitational center of the diatonic set.',
 *   },
 *
 *   // 2. DORIAN (e.g. D Dorian = D E F G A B C): 1  2  ♭3  4  5  ♮6  ♭7
 *   //    Half-step rule: 4 → ♭3 (G→F) and ♭7 → 1 (C→D) are WHOLE steps → Yellow!
 *   dorian: {
 *     blue_tonic:       ['1'],                  // D is the ONLY true Blue home (C/♭7 is away!)
 *     yellow_bridge:    ['2', '♭3', '4', '5', '♭7'], // 4 & ♭7 move to Yellow (soft whole-step pulls)
 *     red_tendency:     ['♮6'],                 // B → C half-step + signature bright Dorian color
 *     // Note: 2 → ♭3 (E → F) is also a half-step, though 2 usually acts as a Yellow passing bridge.
 *     characteristic:   '♮6 (the single note that separates Dorian from Natural Minor)',
 *     pullProfile:      'Groovy & balanced — no half-step into 1 or 5; relies on ♮6 and soft ♭7→1',
 *     gravityTrap:      '♭3 + ♮6 (F + B in D Dorian) is parent C Major’s tritone (V7→I in C).',
 *   },
 *
 *   // 3. PHRYGIAN (e.g. E Phrygian = E F G A B C D): 1  ♭2  ♭3  4  5  ♭6  ♭7
 *   //    Half-step rule: F → E (♭2 → 1) and C → B (♭6 → 5) are crisp half-steps → Red!
 *   phrygian: {
 *     blue_tonic:       ['1'],                  // E is Blue home
 *     yellow_bridge:    ['♭3', '4', '5', '♭7'], // Whole-step bridges & drone pillars
 *     red_tendency:     ['♭2', '♭6'],           // HALF-STEPS: ♭2 → 1 (F→E), ♭6 → 5 (C→B)
 *     characteristic:   '♭2 (upper leading tone — pulls DOWN a half-step to 1)',
 *     pullProfile:      'Strong downward gravity (♭2 → 1 is as tense as 7 → 1, just inverted)',
 *     gravityTrap:      '♭2 + 5 (F + B in E Phrygian) can pull toward C Major or A minor if 5 is voiced as V.',
 *   },
 *
 *   // 4. LYDIAN (e.g. F Lydian = F G A B C D E): 1  2  3  ♯4  5  6  7
 *   //    Half-step rule: B → C (♯4 → 5) and E → F (7 → 1) are upward half-steps → Red!
 *   lydian: {
 *     blue_tonic:       ['1'],                  // Drop 6 from Blue so D doesn't pull back to Dm/C
 *     yellow_bridge:    ['2', '3', '5', '6'],   // Whole-step bridges & triad pillars
 *     red_tendency:     ['♯4', '7'],            // HALF-STEPS: ♯4 → 5 (B→C), 7 → 1 (E→F)
 *     characteristic:   '♯4 (eliminates the 4→3 downward pull; floats upward toward 5)',
 *     pullProfile:      'Weightless & bright — both half-step pulls lift UPWARD (♯4→5, 7→1)',
 *     gravityTrap:      '1 + ♯4 (F + B in F Lydian) is parent C Major’s tritone; over-resolving it snaps to C!',
 *   },
 *
 *   // 5. MIXOLYDIAN (e.g. G Mixolydian = G A B C D E F): 1  2  3  4  5  6  ♭7
 *   //    Half-step rule: C → B (4 → 3) is Red; F → G (♭7 → 1) is a WHOLE step → Yellow!
 *   mixolydian: {
 *     blue_tonic:       ['1'],                  // Drop 6 from Blue; only G is home
 *     yellow_bridge:    ['2', '3', '5', '6', '♭7'], // ♭7 (F) is Yellow (weaker whole-step rock pull → 1)
 *     red_tendency:     ['4'],                  // HALF-STEP: 4 → 3 (C → B) is the sole Red pull!
 *     characteristic:   '♭7 (removes the 7→1 half-step leading tone, creating the relaxed ♭VII → I pull)',
 *     pullProfile:      'Bluesy & open — only 4→3 has half-step bite; ♭7→1 is a softer Yellow pull',
 *     gravityTrap:      '3 + ♭7 (B + F in G Mixolydian) is literally G7 → wants to resolve to C Major (IV)!',
 *   },
 *
 *   // 6. AEOLIAN / NATURAL MINOR (e.g. A minor = A B C D E F G): 1  2  ♭3  4  5  ♭6  ♭7
 *   //    Half-step rule: F → E (♭6 → 5) is Red; D → C (4 → ♭3) & G → A (♭7 → 1) are whole steps (Yellow).
 *   aeolian: {
 *     blue_tonic:       ['1'],                  // 1 = minor home
 *     yellow_bridge:    ['2', '♭3', '4', '5', '♭7'], // Strict half-step option moves 4 to Yellow (keep 4 Red if matching traditional Am view)
 *     red_tendency:     ['♭6'],                 // HALF-STEP: ♭6 → 5 (F → E); Harmonic Minor adds 7 → 1 (G♯ → A)!
 *     characteristic:   '♭6 + ♭7 (dark subtonic minor without a raised leading tone)',
 *     pullProfile:      'Melancholic — ♭6→5 is the sole half-step into 1/5; ♭7→1 is a softer whole-step',
 *     gravityTrap:      '2 + ♭6 (B + F in A minor) can pull toward relative Major (C) if voiced over ♭7 (G).',
 *   },
 *
 *   // 7. LOCRIAN (e.g. B Locrian = B C D E F G A): 1  ♭2  ♭3  4  ♭5  ♭6  ♭7
 *   //    Half-step rule: C → B (♭2 → 1) and F → E (♭5 → 4) are half-steps → Red!
 *   locrian: {
 *     blue_tonic:       ['1'],                  // Fragile tonic — requires pedal/drone to hold Blue status
 *     yellow_bridge:    ['♭3', '4', '♭6', '♭7'],
 *     red_tendency:     ['♭2', '♭5'],           // HALF-STEPS: ♭2 → 1 (C→B), ♭5 → 4 (F→E, plus tritone vs 1)
 *     characteristic:   '♭5 (destroys the stable 1–5 anchor; tritone lives inside the tonic itself)',
 *     pullProfile:      'Hyper-unstable / ominous — ♭2→1 is the only true cadential anchor',
 *     gravityTrap:      '1 + ♭5 (B + F) IS the parent Ionian tritone — almost any chord pulls to C Major or A minor.',
 *   },
 * };
 * ============================================================================ */

/**
 * Brian Streckfus Half-Step Modal Color Rule (opt-in alternative to Classic MODE_META):
 *   - Blue (tonic):        True modal home (re-centered on degree 1; only Ionian keeps relative 6 as Blue).
 *   - Red (dominant):      True HALF-STEP tendency pulls into stable chord/pillar tones.
 *   - Yellow (predominant): Whole-step pulls & context/bridge tones (e.g., Mixolydian ♭7, Dorian 4 & ♭7, Aeolian 4 & ♭7).
 */
export const MODAL_COLOR_RULES = Object.freeze({
  classic: 'classic',
  halfstep: 'halfstep',
});

export const HALF_STEP_MODE_META = {
  major: {
    funcPattern: ['tonic', 'predominant', 'predominant', 'dominant', 'predominant', 'tonic', 'dominant'],
    legend: {
      tonic: { deg: '1, 6', tend: 'Home & relative resolution' },
      predominant: { deg: '2, 3, 5', tend: 'Whole-step bridge & pillars' },
      dominant: { deg: '4, 7', tend: 'Half-steps: 4 → 3, 7 → 1' },
    },
    gravityTrap: 'None — Ionian is the gravitational center of the diatonic set.',
  },
  dorian: {
    funcPattern: ['tonic', 'predominant', 'predominant', 'predominant', 'predominant', 'dominant', 'predominant'],
    legend: {
      tonic: { deg: '1', tend: 'Dorian minor home' },
      predominant: { deg: '2, ♭3, 4, 5, ♭7', tend: 'Whole-step pulls (4 → ♭3, ♭7 → 1) & pillars' },
      dominant: { deg: '♮6', tend: 'Half-step ♮6 → ♭7 · signature bright Dorian color' },
    },
    gravityTrap: '♭3 + ♮6 is parent Major’s tritone — over-voicing it pulls back to parent Major.',
  },
  phrygian: {
    funcPattern: ['tonic', 'dominant', 'predominant', 'predominant', 'predominant', 'dominant', 'predominant'],
    legend: {
      tonic: { deg: '1', tend: 'Phrygian home' },
      predominant: { deg: '♭3, 4, 5, ♭7', tend: 'Whole-step bridges & drone pillars' },
      dominant: { deg: '♭2, ♭6', tend: 'Half-steps: ♭2 → 1, ♭6 → 5' },
    },
    gravityTrap: '♭2 + 5 can pull toward parent Major if voiced as V7.',
  },
  lydian: {
    funcPattern: ['tonic', 'predominant', 'predominant', 'dominant', 'predominant', 'predominant', 'dominant'],
    legend: {
      tonic: { deg: '1', tend: 'Lydian bright home (6 stays bridge)' },
      predominant: { deg: '2, 3, 5, 6', tend: 'Whole-step bridges & triad pillars' },
      dominant: { deg: '♯4, 7', tend: 'Upward half-steps: ♯4 → 5, 7 → 1' },
    },
    gravityTrap: '1 + ♯4 is parent Major’s tritone — keep 1 anchored as a drone.',
  },
  mixolydian: {
    funcPattern: ['tonic', 'predominant', 'predominant', 'dominant', 'predominant', 'predominant', 'predominant'],
    legend: {
      tonic: { deg: '1', tend: 'Mixolydian dominant home' },
      predominant: { deg: '2, 3, 5, 6, ♭7', tend: 'Whole-step ♭7 → 1 rock pull & pillars' },
      dominant: { deg: '4', tend: 'Sole half-step pull: 4 → 3' },
    },
    gravityTrap: '3 + ♭7 forms I7, which wants to resolve down a 5th to IV (parent Major).',
  },
  minor: {
    funcPattern: ['tonic', 'predominant', 'predominant', 'predominant', 'predominant', 'dominant', 'predominant'],
    legend: {
      tonic: { deg: '1', tend: 'Aeolian minor home' },
      predominant: { deg: '2, ♭3, 4, 5, ♭7', tend: 'Whole-step pulls (4 → ♭3, ♭7 → 1) & pillars' },
      dominant: { deg: '♭6', tend: 'Sole half-step into pillar: ♭6 → 5' },
    },
    gravityTrap: '2 + ♭6 over ♭7 pulls toward relative Major.',
  },
  locrian: {
    funcPattern: ['tonic', 'dominant', 'predominant', 'predominant', 'dominant', 'predominant', 'predominant'],
    legend: {
      tonic: { deg: '1', tend: 'Locrian diminished center' },
      predominant: { deg: '♭3, 4, ♭6, ♭7', tend: 'Whole-step bridges & context' },
      dominant: { deg: '♭2, ♭5', tend: 'Half-steps: ♭2 → 1, ♭5 → 4 (tritone)' },
    },
    gravityTrap: '1 + ♭5 IS parent Major’s tritone — hold a pedal on 1.',
  },
  harmonicMinor: {
    funcPattern: ['tonic', 'predominant', 'predominant', 'predominant', 'predominant', 'dominant', 'dominant'],
    legend: {
      tonic: { deg: '1', tend: 'Harmonic minor home' },
      predominant: { deg: '2, ♭3, 4, 5', tend: 'Whole-step 4 → ♭3 & triad pillars' },
      dominant: { deg: '♭6, 7', tend: 'Half-steps: ♭6 → 5, raised 7 → 1' },
    },
    gravityTrap: 'Raised 7 creates strong V7 → i minor tonal gravity.',
  },
};

/**
 * Signature single-note "Modal Color Tone" for each mode (used by optional Modal Color Tone Halo).
 */
export const MODAL_SIGNATURE_DEGREE = {
  major: null,
  minor: null,
  dorian: { degreeIndex: 5, label: '♮6', description: 'Bright major 6th (separates Dorian from Natural Minor)' },
  phrygian: { degreeIndex: 1, label: '♭2', description: 'Dark upper leading tone (half-step pull → 1)' },
  lydian: { degreeIndex: 3, label: '♯4', description: 'Floating raised 4th (lifts upward → 5)' },
  mixolydian: { degreeIndex: 6, label: '♭7', description: 'Relaxed flat 7th (whole-step rock/blues pull → 1)' },
  locrian: { degreeIndex: 4, label: '♭5', description: 'Diminished 5th (tritone tension inside tonic)' },
  harmonicMinor: { degreeIndex: 6, label: '♮7', description: 'Raised leading tone (adds crisp 7 → 1 half-step pull)' },
};

export function getModeLegend(focusMode = 'major', colorRule = 'classic') {
  if (colorRule === 'halfstep' && HALF_STEP_MODE_META[focusMode]?.legend) {
    return HALF_STEP_MODE_META[focusMode].legend;
  }
  return (MODE_META[focusMode] || MODE_META.major).legend;
}

export function getDegreeFunction(degreeIndex, focusMode = 'major', colorRule = 'classic') {
  if (colorRule === 'halfstep' && HALF_STEP_MODE_META[focusMode]) {
    const pattern = HALF_STEP_MODE_META[focusMode].funcPattern;
    return pattern[degreeIndex % pattern.length];
  }
  const mode = MODE_META[focusMode] || MODE_META.major;
  return mode.funcPattern[degreeIndex % mode.funcPattern.length];
}

export function getDegreeTendency(degreeIndex, focusMode = 'major', colorRule = 'classic') {
  if (degreeIndex === 0) return `${(MODE_META[focusMode] || MODE_META.major).shortLabel} Root (Home)`;
  const isHalfStep = colorRule === 'halfstep';
  if (focusMode === 'dorian' && degreeIndex === 5) return isHalfStep ? 'Dorian ♮6 (half-step → ♭7 · signature bright color)' : 'Dorian ♮6 (signature bright pull)';
  if (focusMode === 'phrygian' && degreeIndex === 1) return 'Phrygian ♭2 (half-step pull → 1)';
  if (focusMode === 'lydian' && degreeIndex === 3) return 'Lydian ♯4 (half-step bright lift → 5)';
  if (focusMode === 'mixolydian' && degreeIndex === 6) return isHalfStep ? 'Mixolydian ♭7 (whole-step rock/blues pull → 1)' : 'Mixolydian ♭7 (dominant pull)';
  if (focusMode === 'locrian' && degreeIndex === 4) return 'Locrian ♭5 (half-step → 4 · tritone tension)';
  if (focusMode === 'doubleHarmonicMajor' && degreeIndex === 1) return 'Double Harmonic ♭2 (half-step pull → 1)';
  if (focusMode === 'doubleHarmonicMajor' && degreeIndex === 5) return 'Double Harmonic ♭6 (half-step pull → 5)';
  if (focusMode === 'doubleHarmonicMajor' && degreeIndex === 6) return 'Leading Tone (7 → 1 half-step pull)';
  if (focusMode === 'pelog') {
    if (degreeIndex === 1) return 'Pélog ♭2 (half-step pull → 1)';
    if (degreeIndex === 2) return 'Minor 3rd (gamelan color pillar)';
    if (degreeIndex === 3) return 'Perfect 5th (open resonance pillar)';
    if (degreeIndex === 4) return 'Pélog ♭6 (half-step pull → 5)';
  }
  if (focusMode === 'hirajoshi') {
    if (degreeIndex === 1) return 'Major 2nd (pulls → ♭3)';
    if (degreeIndex === 2) return 'Minor 3rd (koto color pillar)';
    if (degreeIndex === 3) return 'Perfect 5th (anchor pillar)';
    if (degreeIndex === 4) return 'Hirajoshi ♭6 (half-step pull → 5)';
  }
  if (focusMode === 'sakura') {
    if (degreeIndex === 1) return 'Sakura ♭2 (half-step pull → 1)';
    if (degreeIndex === 2) return 'Perfect 4th (suspended pillar)';
    if (degreeIndex === 3) return 'Perfect 5th (anchor pillar)';
    if (degreeIndex === 4) return 'Sakura ♭6 (half-step pull → 5)';
  }
  if (focusMode === 'insen') {
    if (degreeIndex === 1) return 'Insen ♭2 (half-step pull → 1)';
    if (degreeIndex === 2) return 'Perfect 4th (open pillar)';
    if (degreeIndex === 3) return 'Perfect 5th (anchor pillar)';
    if (degreeIndex === 4) return 'Minor 7th (dark modal lift)';
  }
  if (focusMode === 'iwato') {
    if (degreeIndex === 1) return 'Iwato ♭2 (half-step pull → 1)';
    if (degreeIndex === 2) return 'Perfect 4th (suspended pillar)';
    if (degreeIndex === 3) return 'Iwato ♭5 (tritone tension)';
    if (degreeIndex === 4) return 'Minor 7th (dark modal bridge)';
  }
  if (focusMode === 'yo') {
    if (degreeIndex === 1) return 'Major 2nd (bright folk step)';
    if (degreeIndex === 2) return 'Perfect 4th (open folk pillar)';
    if (degreeIndex === 3) return 'Perfect 5th (open folk pillar)';
    if (degreeIndex === 4) return 'Major 6th (warm pentatonic lift)';
  }
  if (focusMode === 'ragaZeelaf') {
    if (degreeIndex === 1) return 'Major 3rd (warm raga pillar)';
    if (degreeIndex === 2) return 'Perfect 4th (half-step pull → 3)';
    if (degreeIndex === 3) return 'Perfect 5th (drone anchor pillar)';
    if (degreeIndex === 4) return 'Raga ♭6 (half-step pull → 5)';
  }
  const isMinorFamily = focusMode === 'minor' || focusMode === 'harmonicMinor' || focusMode === 'dorian' || focusMode === 'phrygian' || focusMode === 'locrian';
  if (degreeIndex === 1) return 'Context bridge (pulls to 1 or 3)';
  if (degreeIndex === 2) return isMinorFamily ? 'Minor 3rd (context / imperfect cadence)' : 'Major 3rd (context / imperfect cadence)';
  if (degreeIndex === 3) {
    if (isMinorFamily) {
      return isHalfStep ? 'Perfect 4th (whole-step bridge → ♭3)' : 'Tendency pull (4 → ♭3)';
    }
    return 'Tendency pull (4 → 3 half-step)';
  }
  if (degreeIndex === 4) return 'Dominant 5th (context pillar)';
  if (degreeIndex === 5) {
    if (isMinorFamily) return 'Tendency pull (♭6 → 5 half-step)';
    if (isHalfStep && (focusMode === 'lydian' || focusMode === 'mixolydian')) return 'Major 6th (context / bridge)';
    return 'Relative Minor Root (Home)';
  }
  if (focusMode === 'harmonicMinor') return 'Raised Leading Tone (7 → 1 half-step pull)';
  return isMinorFamily ? 'Subtonic ♭7 (whole-step bridge → 1)' : 'Leading Tone (7 → 1 half-step pull)';
}

/**
 * Build an idiomatic 1-octave ascending 8-note guitar TAB path on strings 5->1 (frets 0..7)
 * for any rotated modal scale.
 */
function buildModalTab(activeScale, instrument = 'guitar') {
  const isBass = instrument === 'bass';
  const isMandolin = instrument === 'mandolin';
  const isBanjo = instrument === 'banjo';
  const isUkulele = instrument === 'ukulele';
  const strings = getInstrumentStrings(instrument);
  const playableStrings = isBanjo ? strings.filter((s) => !s.startFret) : strings;
  const pcs = activeScale.map(noteNameToPitchClass);
  const rootPc = pcs[0];
  // Choose a comfortable starting root MIDI (Guitar: A2..G3, Bass: E1..D#2, Mandolin: G3..F#4, Banjo: D3..C#4, Uke: C4..B4)
  const minRoot = isBass ? 28 : (isMandolin ? 55 : (isBanjo ? 50 : (isUkulele ? 60 : 45)));
  const maxRoot = isBass ? 39 : (isMandolin ? 66 : (isBanjo ? 61 : (isUkulele ? 71 : 56)));
  let rootMidi = minRoot;
  for (let m = minRoot; m <= maxRoot; m += 1) {
    if (m % 12 === rootPc) {
      rootMidi = m;
      break;
    }
  }
  // Build exact ascending 1-octave MIDI targets (N+1 notes: 8 for 7-note scales, 6 for 5-note scales)
  const scaleLen = Math.max(1, pcs.length);
  const targets = [rootMidi];
  let prev = rootMidi;
  for (let i = 1; i <= scaleLen; i += 1) {
    const targetPc = pcs[i % scaleLen];
    let next = prev + 1;
    while (next % 12 !== targetPc) next += 1;
    targets.push(next);
    prev = next;
  }

  // Pick idiomatic [string, fret] (preferring open/first-position frets 0..5, then up to 7)
  return targets.map((midi) => {
    let best = null;
    for (const s of [...playableStrings].reverse()) { // low -> high string
      const fret = midi - s.openMidi;
      if (fret >= 0 && fret <= 7) {
        const lowPenalty = (!isBass && !isMandolin && !isBanjo && !isUkulele && s.number === 6) ? 6 : 0;
        const penalty = (fret === 0 ? 0 : fret <= 4 ? fret * 0.4 : 4 + fret) + lowPenalty;
        if (!best || penalty < best.penalty) {
          best = { pair: [s.number, fret], penalty };
        }
      }
    }
    if (best) return best.pair;
    // fallback up to fret 12
    for (const s of playableStrings) {
      const fret = midi - s.openMidi;
      if (fret >= 0 && fret <= 12) return [s.number, fret];
    }
    return [1, 0];
  });
}

/**
 * Return active scale ordered from modal root (7 notes), pitch-class map, and 8-note TAB sequence.
 */
export function getKeyContext(keyId, focusMode = 'major', instrument = 'guitar', options = {}) {
  const isBass = instrument === 'bass';
  const isMandolin = instrument === 'mandolin';
  const isBanjo = instrument === 'banjo';
  const isUkulele = instrument === 'ukulele';
  const isPiano = instrument === 'piano';
  const activeStrings = getInstrumentStrings(instrument);
  const key = KEYS.find((k) => k.id === keyId) || KEYS[0];
  const mode = MODE_META[focusMode] || MODE_META.major;
  const colorRule = options?.colorRule === 'halfstep' ? 'halfstep' : 'classic';
  const signatureDegree = MODAL_SIGNATURE_DEGREE[focusMode] || null;
  const modeLegend = getModeLegend(focusMode, colorRule);
  const isHarmonic = focusMode === 'harmonicMinor';
  const isDoubleHarmonic = focusMode === 'doubleHarmonicMajor';
  const isExoticPent = ['pelog', 'hirajoshi', 'sakura', 'insen', 'iwato', 'yo', 'ragaZeelaf'].includes(focusMode);
  const rot = mode.rotation;

  let activeScale = rot === 0
    ? [...key.majorScale]
    : [...key.majorScale.slice(rot), ...key.majorScale.slice(0, rot)];

  const explicitAccidentals = new Map();
  const markExplicit = (idx, sp) => {
    if (sp.endsWith('bb')) explicitAccidentals.set(idx, '𝄫');
    else if (sp.endsWith('b')) explicitAccidentals.set(idx, '♭');
    else if (sp.endsWith('##')) explicitAccidentals.set(idx, '𝄪');
    else if (sp.endsWith('#')) explicitAccidentals.set(idx, '♯');
    else explicitAccidentals.set(idx, '♮');
  };

  if (isHarmonic) {
    const orig7 = activeScale[6];
    const raised = raiseNoteSemitone(orig7);
    activeScale[6] = raised;
    markExplicit(6, raised);
  } else if (isDoubleHarmonic) {
    // Lower degrees 2 (idx 1 -> ♭2) and 6 (idx 5 -> ♭6): 1, ♭2, 3, 4, 5, ♭6, 7
    for (const idx of [1, 5]) {
      const lowered = lowerNoteSemitone(activeScale[idx]);
      activeScale[idx] = lowered;
      markExplicit(idx, lowered);
    }
  } else if (isExoticPent) {
    // Build exact 5-note spellings from parent Major scale degrees [0..6]
    const ms = key.majorScale;
    const EXOTIC_SPECS = {
      pelog:     [[0, 0], [1, -1], [2, -1], [4, 0],  [5, -1]], // 1, ♭2, ♭3, 5, ♭6
      hirajoshi: [[0, 0], [1, 0],  [2, -1], [4, 0],  [5, -1]], // 1, 2, ♭3, 5, ♭6
      sakura:    [[0, 0], [1, -1], [3, 0],  [4, 0],  [5, -1]], // 1, ♭2, 4, 5, ♭6
      insen:     [[0, 0], [1, -1], [3, 0],  [4, 0],  [6, -1]], // 1, ♭2, 4, 5, ♭7
      iwato:      [[0, 0], [1, -1], [3, 0],  [4, -1], [6, -1]], // 1, ♭2, 4, ♭5, ♭7
      yo:         [[0, 0], [1, 0],  [3, 0],  [4, 0],  [5, 0]],  // 1, 2, 4, 5, 6
      ragaZeelaf: [[0, 0], [2, 0],  [3, 0],  [4, 0],  [5, -1]], // 1, 3, 4, 5, ♭6
    };
    const spec = EXOTIC_SPECS[focusMode];
    activeScale = spec.map(([degIdx, alt], outIdx) => {
      const sp = alt === -1 ? lowerNoteSemitone(ms[degIdx]) : (alt === 1 ? raiseNoteSemitone(ms[degIdx]) : ms[degIdx]);
      if (alt !== 0) markExplicit(outIdx, sp);
      return sp;
    });
  }

  const degreeLabels = mode.degreeLabels;
  const pcMap = new Map();
  const relMajorIdx = (7 - rot) % 7;

  activeScale.forEach((spelling, idx) => {
    const pc = noteNameToPitchClass(spelling);
    const fn = getDegreeFunction(idx, focusMode, colorRule);
    const hasExplicit = explicitAccidentals.has(idx);
    const isModalColorTone = Boolean(signatureDegree && idx === signatureDegree.degreeIndex);
    pcMap.set(pc, {
      pc,
      spelling,
      display: formatDisplayNote(spelling),
      degreeIndex: idx,
      degreeLabel: degreeLabels[idx],
      func: fn,
      funcShort: FUNCTION_META[fn].short,
      funcLabel: FUNCTION_META[fn].label,
      tendency: getDegreeTendency(idx, focusMode, colorRule),
      isActiveRoot: idx === 0,
      isRelativeRoot: (isDoubleHarmonic || isExoticPent) ? false : (rot === 0 ? idx === 5 : idx === relMajorIdx),
      isModalColorTone,
      needsExplicitAccidental: hasExplicit,
      explicitAccidental: hasExplicit ? explicitAccidentals.get(idx) : '',
    });
  });

  let rawTab;
  if (isBass) rawTab = buildModalTab(activeScale, 'bass');
  else if (isMandolin) rawTab = buildModalTab(activeScale, 'mandolin');
  else if (isBanjo) rawTab = buildModalTab(activeScale, 'banjo');
  else if (isUkulele) rawTab = buildModalTab(activeScale, 'ukulele');
  else if (focusMode === 'major') rawTab = key.majorTab;
  else if (focusMode === 'minor') rawTab = key.minorTab;
  else if (focusMode === 'harmonicMinor') rawTab = key.harmonicMinorTab;
  else rawTab = buildModalTab(activeScale, 'guitar');

  const scaleLen = activeScale.length || 7;
  let scaleSequence;
  if (isPiano) {
    const rootPc = noteNameToPitchClass(activeScale[0]);
    const startMidi = 60 + rootPc; // C4..B4 tonic
    const pianoMidis = [startMidi];
    let prev = startMidi;
    for (let i = 1; i <= scaleLen; i += 1) {
      const targetPc = noteNameToPitchClass(activeScale[i % scaleLen]);
      let next = prev + 1;
      while (next % 12 !== targetPc) next += 1;
      pianoMidis.push(next);
      prev = next;
    }
    scaleSequence = pianoMidis.map((midi, seqIdx) => {
      const pc = midi % 12;
      const info = pcMap.get(pc);
      const degreeIndex = seqIdx % scaleLen;
      const fallbackFn = getDegreeFunction(degreeIndex, focusMode, colorRule);
      // Piano sounds at written treble pitch (compensate for getWrittenStaffStep's +12 guitar transposition)
      const staffMidi = midi - 12;
      return {
        seqIdx,
        stringNumber: 1,
        fret: Math.max(0, midi - 48),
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
        isModalColorTone: info ? info.isModalColorTone : Boolean(signatureDegree && degreeIndex === signatureDegree.degreeIndex),
        needsExplicitAccidental: Boolean(info?.needsExplicitAccidental),
        explicitAccidental: info?.explicitAccidental || '',
        staffStep: getWrittenStaffStep(staffMidi, info ? info.spelling : activeScale[degreeIndex]),
      };
    });
  } else {
    scaleSequence = rawTab.map(([stringNumber, fret], seqIdx) => {
      const midi = getMidi(stringNumber, fret, instrument);
      const pc = midi % 12;
      const info = pcMap.get(pc);
      const degreeIndex = seqIdx % scaleLen;
      const fallbackFn = getDegreeFunction(degreeIndex, focusMode, colorRule);
      // Guitar sounds 1 octave below written; Bass 2 octaves below; Mandolin & Ukulele sound AT written treble pitch
      const staffMidi = isBass ? midi + 12 : ((isMandolin || isUkulele) ? midi - 12 : midi);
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
        isModalColorTone: info ? info.isModalColorTone : Boolean(signatureDegree && degreeIndex === signatureDegree.degreeIndex),
        needsExplicitAccidental: Boolean(info?.needsExplicitAccidental),
        explicitAccidental: info?.explicitAccidental || '',
        staffStep: getWrittenStaffStep(staffMidi, info ? info.spelling : activeScale[degreeIndex]),
      };
    });
  }

  const fretboardNotes = [];
  if (isPiano) {
    for (let midi = 48; midi <= 72; midi += 1) {
      const pc = midi % 12;
      const info = pcMap.get(pc);
      if (info) {
        fretboardNotes.push({
          stringNumber: 1,
          fret: midi - 48,
          midi,
          ...info,
        });
      }
    }
  } else {
    for (const s of activeStrings) {
      const startFret = s.startFret || 0;
      for (let fret = startFret; fret <= FRET_COUNT; fret += 1) {
        const midi = getStringFretMidi(s, fret);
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
  }

  const modalRootDisplay = formatDisplayNote(activeScale[0]);
  let headline;
  if (focusMode === 'major') headline = `${key.majorName} / ${key.minorName}`;
  else if (focusMode === 'minor') headline = `${key.minorName} / ${key.majorName}`;
  else if (focusMode === 'harmonicMinor') headline = `${key.minorName.replace('minor', 'Harmonic minor')} / ${key.majorName}`;
  else headline = `${modalRootDisplay} ${mode.shortLabel} (${key.majorName} / ${key.minorName})`;

  const signaturePc = signatureDegree && activeScale[signatureDegree.degreeIndex]
    ? noteNameToPitchClass(activeScale[signatureDegree.degreeIndex])
    : null;

  return {
    key,
    focusMode,
    colorRule,
    modeLegend,
    signatureDegree,
    signaturePc,
    instrument: isPiano ? 'piano' : (isBass ? 'bass' : (isMandolin ? 'mandolin' : (isBanjo ? 'banjo' : (isUkulele ? 'ukulele' : 'guitar')))),
    strings: activeStrings,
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
export function getCapoKeyContext(keyId, focusMode = 'major', capo = 0, instrument = 'guitar', options = {}) {
  const safeCapo = Math.max(0, Math.min(7, Math.round(Number(capo) || 0)));
  const soundingCtx = getKeyContext(keyId, focusMode, instrument, options);
  if (safeCapo === 0) return soundingCtx;
  const soundingTonicPc = noteNameToPitchClass(soundingCtx.activeScale[0]);
  const shapeTonicPc = ((soundingTonicPc - safeCapo) % 12 + 12) % 12;
  const shapeKey = findParentKeyForModalTonic(shapeTonicPc, focusMode);
  return getKeyContext(shapeKey.id, focusMode, instrument, options);
}

export function getPentatonicPitchClasses(ctx) {
  if (Array.isArray(ctx.activeScale) && ctx.activeScale.length <= 5) {
    return new Set(ctx.activeScale.map(noteNameToPitchClass));
  }
  const isMajorPent = ctx.focusMode === 'major' || ctx.focusMode === 'lydian' || ctx.focusMode === 'mixolydian' || ctx.focusMode === 'doubleHarmonicMajor';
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
