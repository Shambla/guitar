/**
 * 12-Key Color-Coded Chord Progression Generator & Guitar Voicing Engine
 * Modeled on Brian Streckfus's Chord Progression Generator across all 12 keys:
 *   - Major:          I(Blue), ii(Yellow), iii(Blue), IV(Yellow), V(Red), vi(Blue), vii°(Red)
 *   - Natural Minor:  i(Blue), ii°(Yellow), III(Blue), iv(Yellow), v(Red), VI(Blue), VII(Red)
 *   - Harmonic Minor: i(Blue), ii°(Yellow), III+(Red), iv(Yellow), V(Red), VI(Blue), vii°(Red)
 */

import {
  noteNameToPitchClass,
  formatDisplayNote,
  SHARP_NAMES,
  FLAT_NAMES,
  getCapoKeyContext,
} from './music-theory.js?v=36';

// Open MIDI pitches ordered Low E (string 6) -> High E (string 1)
const OPEN_MIDIS_6_TO_1 = [40, 45, 50, 55, 59, 64];

export const DIFFICULTY_TIERS = {
  beginner: {
    id: 'beginner',
    label: 'Beginner',
    shortLabel: '1 · Beginner',
    description: 'Open chords, easy 3-string triads (no barres), and Open/Pentatonic scale focus',
    defaultVoicing: 'triads',
    defaultScaleFilter: 'pentatonic',
  },
  intermediate: {
    id: 'intermediate',
    label: 'Intermediate',
    shortLabel: '2 · Interm.',
    description: 'Key-anchored 5 CAGED positions, full E/A barres, and movable 7ths',
    defaultVoicing: 'triads',
    defaultScaleFilter: 'full',
  },
  advanced: {
    id: 'advanced',
    label: 'Advanced',
    shortLabel: '3 · Advanced',
    description: '3-Notes-Per-String (3NPS) diagonal shapes, Jazz Shell (R-3-7) & Drop-2 voicings',
    defaultVoicing: 'jazz7',
    defaultScaleFilter: 'full',
  },
  fusion: {
    id: 'fusion',
    label: 'Fusion',
    shortLabel: '4 · Fusion',
    description: 'Extended 9th/11th/13th & Quartal color voicings with modal tension targeting',
    defaultVoicing: 'jazz7',
    defaultScaleFilter: 'full',
  },
  poly_pro: {
    id: 'poly_pro',
    label: 'Poly Pro',
    shortLabel: '5 · Poly Pro',
    description: 'Polyphonic chord-melody, rootless/Drop-2 inversions, and auto minimal voice-leading',
    defaultVoicing: 'jazz7',
    defaultScaleFilter: 'full',
  },
};

export const CHORD_INTERVALS = {
  '5': [0, 7],
  maj: [0, 4, 7],
  min: [0, 3, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  '7': [0, 4, 7, 10],
  m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  mMaj7: [0, 3, 7, 11],
  augMaj7: [0, 4, 8, 11],
  // Extended & altered Jazz / Fusion qualities (TODO #27)
  add9: [0, 4, 7, 2],
  mAdd9: [0, 3, 7, 2],
  maj9: [0, 4, 7, 11, 2],
  m9: [0, 3, 7, 10, 2],
  '9': [0, 4, 7, 10, 2],
  mMaj9: [0, 3, 7, 11, 2],
  '7s9': [0, 4, 7, 10, 3],
  '7b9': [0, 4, 7, 10, 1],
  '11': [0, 4, 7, 10, 2, 5],
  m11: [0, 3, 7, 10, 5],
  '13': [0, 4, 7, 10, 9],
  maj13: [0, 4, 7, 11, 9],
};

// Clear, publisher-standard suffixes: Cdim / Caug are self-explanatory; extensions match exact fretboard grips
export const QUALITY_SUFFIX = {
  '5': '5',
  maj: '',
  min: 'm',
  dim: 'dim',
  aug: 'aug',
  maj7: 'maj7',
  m7: 'm7',
  '7': '7',
  m7b5: 'm7(♭5)',
  dim7: 'dim7',
  mMaj7: 'm(maj7)',
  augMaj7: 'aug(maj7)',
  add9: 'add9',
  mAdd9: 'm(add9)',
  maj9: 'maj9',
  m9: 'm9',
  '9': '9',
  mMaj9: 'm(maj9)',
  '7s9': '7(♯9)',
  '7b9': '7(♭9)',
  '11': '11',
  m11: 'm11',
  '13': '13',
  maj13: 'maj13',
};

/**
 * Extract the root spelling prefix (e.g. 'B♭', 'F♯', 'C') from a chord symbol string.
 */
export function extractRootFromSymbol(symbol, rootPc, useFlats = false) {
  if (typeof symbol === 'string') {
    const m = symbol.trim().match(/^([A-G][♯♭#b𝄪𝄫]?)/);
    if (m) return formatDisplayNote(m[1]);
  }
  const pc = ((Number(rootPc) || 0) % 12 + 12) % 12;
  return useFlats ? FLAT_NAMES[pc] : SHARP_NAMES[pc];
}

// Brian Streckfus's exact Chord Function Color Coding per mode
const MODE_CHORD_SPECS = {
  major: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'tonic', 'dominant'],
    triads: [
      { roman: 'I', quality: 'maj' },
      { roman: 'ii', quality: 'min' },
      { roman: 'iii', quality: 'min' },
      { roman: 'IV', quality: 'maj' },
      { roman: 'V', quality: 'maj' },
      { roman: 'vi', quality: 'min' },
      { roman: 'vii°', quality: 'dim' },
    ],
    jazz7: [
      { roman: 'Imaj7', quality: 'maj7' },
      { roman: 'iim7', quality: 'm7' },
      { roman: 'iiim7', quality: 'm7' },
      { roman: 'IVmaj7', quality: 'maj7' },
      { roman: 'V7', quality: '7' },
      { roman: 'vim7', quality: 'm7' },
      { roman: 'viim7(♭5)', quality: 'm7b5' },
    ],
  },
  minor: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'tonic', 'dominant'],
    triads: [
      { roman: 'i', quality: 'min' },
      { roman: 'ii°', quality: 'dim' },
      { roman: 'III', quality: 'maj' },
      { roman: 'iv', quality: 'min' },
      { roman: 'v', quality: 'min' },
      { roman: 'VI', quality: 'maj' },
      { roman: 'VII', quality: 'maj' },
    ],
    jazz7: [
      { roman: 'im7', quality: 'm7' },
      { roman: 'iim7(♭5)', quality: 'm7b5' },
      { roman: 'IIImaj7', quality: 'maj7' },
      { roman: 'ivm7', quality: 'm7' },
      { roman: 'vm7', quality: 'm7' },
      { roman: 'VImaj7', quality: 'maj7' },
      { roman: 'VII7', quality: '7' },
    ],
  },
  harmonicMinor: {
    // Raised 7th pulls III+, V, and vii° into Red Dominant function!
    funcs: ['tonic', 'predominant', 'dominant', 'predominant', 'dominant', 'tonic', 'dominant'],
    triads: [
      { roman: 'i', quality: 'min' },
      { roman: 'ii°', quality: 'dim' },
      { roman: 'III+', quality: 'aug' },
      { roman: 'iv', quality: 'min' },
      { roman: 'V', quality: 'maj' },
      { roman: 'VI', quality: 'maj' },
      { roman: 'vii°', quality: 'dim' },
    ],
    jazz7: [
      { roman: 'im(maj7)', quality: 'mMaj7' },
      { roman: 'iim7(♭5)', quality: 'm7b5' },
      { roman: 'III+maj7', quality: 'augMaj7' },
      { roman: 'ivm7', quality: 'm7' },
      { roman: 'V7', quality: '7' },
      { roman: 'VImaj7', quality: 'maj7' },
      { roman: 'vii°7', quality: 'dim7' },
    ],
  },
  // Pages 8-12 of Brian Streckfus's Modal Chord Progression Generators:
  dorian: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'predominant', 'dominant'],
    triads: [
      { roman: 'i', quality: 'min' },
      { roman: 'ii', quality: 'min' },
      { roman: 'III', quality: 'maj' },
      { roman: 'IV', quality: 'maj' },
      { roman: 'v', quality: 'min' },
      { roman: 'vi°', quality: 'dim' },
      { roman: 'VII', quality: 'maj' },
    ],
    jazz7: [
      { roman: 'im7', quality: 'm7' },
      { roman: 'iim7', quality: 'm7' },
      { roman: 'IIImaj7', quality: 'maj7' },
      { roman: 'IV7', quality: '7' },
      { roman: 'vm7', quality: 'm7' },
      { roman: 'viø7', quality: 'm7b5' },
      { roman: 'VIImaj7', quality: 'maj7' },
    ],
  },
  phrygian: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'predominant', 'tonic'],
    triads: [
      { roman: 'i', quality: 'min' },
      { roman: 'II', quality: 'maj' },
      { roman: 'III', quality: 'maj' },
      { roman: 'iv', quality: 'min' },
      { roman: 'v°', quality: 'dim' },
      { roman: 'VI', quality: 'maj' },
      { roman: 'vii', quality: 'min' },
    ],
    jazz7: [
      { roman: 'im7', quality: 'm7' },
      { roman: 'IImaj7', quality: 'maj7' },
      { roman: 'III7', quality: '7' },
      { roman: 'ivm7', quality: 'm7' },
      { roman: 'vø7', quality: 'm7b5' },
      { roman: 'VImaj7', quality: 'maj7' },
      { roman: 'viim7', quality: 'm7' },
    ],
  },
  lydian: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'tonic', 'dominant'],
    triads: [
      { roman: 'I', quality: 'maj' },
      { roman: 'II', quality: 'maj' },
      { roman: 'iii', quality: 'min' },
      { roman: '♯iv°', quality: 'dim' },
      { roman: 'V', quality: 'maj' },
      { roman: 'vi', quality: 'min' },
      { roman: 'vii', quality: 'min' },
    ],
    jazz7: [
      { roman: 'Imaj7', quality: 'maj7' },
      { roman: 'II7', quality: '7' },
      { roman: 'iiim7', quality: 'm7' },
      { roman: '♯ivø7', quality: 'm7b5' },
      { roman: 'Vmaj7', quality: 'maj7' },
      { roman: 'vim7', quality: 'm7' },
      { roman: 'viim7', quality: 'm7' },
    ],
  },
  mixolydian: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'tonic', 'dominant'],
    triads: [
      { roman: 'I', quality: 'maj' },
      { roman: 'ii', quality: 'min' },
      { roman: 'iii°', quality: 'dim' },
      { roman: 'IV', quality: 'maj' },
      { roman: 'v', quality: 'min' },
      { roman: 'vi', quality: 'min' },
      { roman: 'VII', quality: 'maj' },
    ],
    jazz7: [
      { roman: 'I7', quality: '7' },
      { roman: 'iim7', quality: 'm7' },
      { roman: 'iiiø7', quality: 'm7b5' },
      { roman: 'IVmaj7', quality: 'maj7' },
      { roman: 'vm7', quality: 'm7' },
      { roman: 'vim7', quality: 'm7' },
      { roman: 'VIImaj7', quality: 'maj7' },
    ],
  },
  locrian: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'tonic', 'dominant'],
    triads: [
      { roman: 'i°', quality: 'dim' },
      { roman: 'II', quality: 'maj' },
      { roman: 'iii', quality: 'min' },
      { roman: 'iv', quality: 'min' },
      { roman: 'V', quality: 'maj' },
      { roman: 'VI', quality: 'maj' },
      { roman: 'vii', quality: 'min' },
    ],
    jazz7: [
      { roman: 'iø7', quality: 'm7b5' },
      { roman: 'IImaj7', quality: 'maj7' },
      { roman: 'iiim7', quality: 'm7' },
      { roman: 'ivm7', quality: 'm7' },
      { roman: 'Vmaj7', quality: 'maj7' },
      { roman: 'VI7', quality: '7' },
      { roman: 'viim7', quality: 'm7' },
    ],
  },
};

// Authentic open-position guitar voicings [s6, s5, s4, s3, s2, s1] matching Brian's PDF
const OPEN_VOICINGS = {
  '0:maj': [-1, 3, 2, 0, 1, 0],     // C
  '0:maj7': [-1, 3, 2, 0, 0, 0],    // Cmaj7
  '0:augMaj7': [-1, 3, 2, 1, 0, 0], // C+maj7
  '0:aug': [-1, 3, 2, 1, 1, -1],    // C+
  '2:maj': [-1, -1, 0, 2, 3, 2],    // D
  '2:min': [-1, -1, 0, 2, 3, 1],    // Dm
  '2:m7': [-1, -1, 0, 2, 1, 1],     // Dm7
  '2:7': [-1, -1, 0, 2, 1, 2],      // D7
  '2:maj7': [-1, -1, 0, 2, 2, 2],   // Dmaj7
  '4:maj': [0, 2, 2, 1, 0, 0],      // E
  '4:min': [0, 2, 2, 0, 0, 0],      // Em
  '4:m7': [0, 2, 0, 0, 0, 0],       // Em7
  '4:7': [0, 2, 0, 1, 0, 0],        // E7
  '5:maj': [1, 3, 3, 2, 1, 1],      // F
  '5:maj7': [-1, -1, 3, 2, 1, 0],   // Fmaj7
  '7:maj': [3, 2, 0, 0, 0, 3],      // G
  '7:7': [3, 2, 0, 0, 0, 1],        // G7
  '9:maj': [-1, 0, 2, 2, 2, 0],     // A
  '9:min': [-1, 0, 2, 2, 1, 0],     // Am
  '9:m7': [-1, 0, 2, 0, 1, 0],      // Am7
  '9:7': [-1, 0, 2, 0, 2, 0],       // A7
  '9:mMaj7': [-1, 0, 2, 1, 1, 0],   // Am(maj7)
  '11:dim': [-1, -1, 0, 4, 0, 1],   // B° (Brian's PDF: D, B, F)
  '11:m7b5': [-1, 2, 3, 2, 3, -1],  // Bm7(b5)
};

// Movable shapes anchored on String 5 (root offset 0 on s5) or String 6 (root offset 0 on s6)
const MOVABLE_S5 = {
  '5': [-1, 0, 2, 2, -1, -1],
  maj: [-1, 0, 2, 2, 2, 0],
  min: [-1, 0, 2, 2, 1, 0],
  dim: [-1, 0, 1, 2, 1, -1],
  aug: [-1, 0, 3, 2, 2, -1],
  maj7: [-1, 0, 2, 1, 2, 0],
  m7: [-1, 0, 2, 0, 1, 0],
  '7': [-1, 0, 2, 0, 2, 0],
  m7b5: [-1, 0, 1, 0, 1, -1],
  mMaj7: [-1, 0, 2, 1, 1, 0],
  augMaj7: [-1, 0, 3, 1, 2, -1],
};

const MOVABLE_S6 = {
  '5': [0, 2, 2, -1, -1, -1],
  maj: [0, 2, 2, 1, 0, 0],
  min: [0, 2, 2, 0, 0, 0],
  dim: [0, 1, 2, 0, -1, -1],
  aug: [0, -1, 2, 1, 1, -1],
  maj7: [0, -1, 1, 1, 0, -1],
  m7: [0, -1, 0, 0, 0, -1],
  '7': [0, -1, 0, 1, 0, -1],
  mMaj7: [0, -1, 1, 0, 0, -1],
  augMaj7: [0, -1, 1, 1, 1, -1],
};

// String-4 root movable diminished 7th: s4=root(0), s3=b5(+1), s2=bb7(0), s1=b3(+1)
const MOVABLE_S4_DIM7 = [-1, -1, 0, 1, 0, 1];

// Beginner: Easy 3-4 string upper-register triads (no full 6-string barres; null = muted)
const MOVABLE_EASY_S4 = {
  maj: [null, null, 0, -1, -2, -2],  // e.g. Easy F (r4=3): x x 3 2 1 1
  min: [null, null, 0, -2, -2, -2],  // e.g. Easy Fm (r4=3): x x 3 1 1 1
  dim: [null, null, 0, -2, -1, -2],
  aug: [null, null, 0, -1, -1, -2],
};

// Advanced: Jazz Shell Voicings (R-3-7, 3 fingers, zero clutter; null = muted)
const MOVABLE_SHELL_S6 = {
  maj7: [0, null, 1, 1, null, null],
  m7: [0, null, 0, 0, null, null],
  '7': [0, null, 0, 1, null, null],
  m7b5: [0, null, 0, 0, null, null],
  mMaj7: [0, null, 1, 0, null, null],
  augMaj7: [0, null, 1, 1, null, null],
  maj: [0, null, 2, 1, null, null],
  min: [0, null, 2, 0, null, null],
};

const MOVABLE_SHELL_S5 = {
  maj7: [null, 0, -1, 1, null, null],
  m7: [null, 0, -2, 0, null, null],
  '7': [null, 0, -1, 0, null, null],
  m7b5: [null, 0, -2, 0, null, null],
  mMaj7: [null, 0, -2, 1, null, null],
  maj: [null, 0, -1, 2, null, null],
  min: [null, 0, -2, 2, null, null],
};

// Advanced / Poly Pro: Drop-2 Voicings on top 4 strings (strings 4-3-2-1)
const MOVABLE_DROP2_S4 = {
  maj7: [null, null, 0, 2, 2, 2],
  m7: [null, null, 0, 2, 1, 1],
  '7': [null, null, 0, 2, 1, 2],
  m7b5: [null, null, 0, 1, 1, 1],
  dim7: [null, null, 0, 1, 0, 1],
  mMaj7: [null, null, 0, 2, 2, 1],
  augMaj7: [null, null, 0, 3, 2, 2],
  maj: [null, null, 0, 2, 3, 2],
  min: [null, null, 0, 2, 3, 1],
};

// Fusion / Poly Pro: Extended 9th / 11th / 13th & Neo-Soul color grips (null = muted)
const MOVABLE_FUSION_S5 = {
  maj7: [null, 0, -1, 1, 0, null],   // Maj9 (R-3-7-9)
  m7: [null, 0, -2, 0, 0, null],     // m9 (R-b3-b7-9)
  '7': [null, 0, -1, 0, 0, null],    // Dom9 (R-3-b7-9)
  m7b5: [null, 0, 1, 0, 1, null],    // m7b5
  mMaj7: [null, 0, -2, 1, 0, null],  // m(maj9)
  maj: [null, 0, -1, 2, 0, null],    // add9
  min: [null, 0, -2, 2, 0, null],    // m(add9)
};

const MOVABLE_FUSION_S6 = {
  '7': [0, null, 0, 1, 2, null],     // Dom13 (R-b7-3-13)
  m7: [0, null, 0, 0, -2, null],     // m11 (R-b7-b3-11)
  maj7: [0, null, 1, 1, 2, null],    // Maj13 (R-7-3-13)
};

function applyShape(shape, rootFret) {
  const out = [];
  for (let i = 0; i < shape.length; i += 1) {
    const offset = shape[i];
    if (offset === null || offset === undefined) {
      out.push(-1);
    } else {
      const f = rootFret + offset;
      // Reject immediately if a relative negative offset falls below open string 0
      if (f < 0 || f > 12) return null;
      out.push(f);
    }
  }
  return out;
}

function applyLegacyShape(shape, rootFret) {
  const out = [];
  for (let i = 0; i < shape.length; i += 1) {
    const offset = shape[i];
    if (offset === -1) {
      out.push(-1);
    } else {
      const f = rootFret + offset;
      if (f < 0 || f > 12) return null;
      out.push(f);
    }
  }
  return out;
}

function finalizeVoicing(frets, rootPc, quality, label, extraIntervals = [], voicingSuffix = null) {
  if (!frets) return null;
  for (let i = 0; i < frets.length; i += 1) {
    if (frets[i] < -1 || frets[i] > 12) return null;
  }
  const playedFrets = frets.filter((f) => f > 0);
  const minFret = playedFrets.length ? Math.min(...playedFrets) : 0;
  const maxFret = playedFrets.length ? Math.max(...playedFrets) : 0;
  // Ergonomic left-hand span check
  if (playedFrets.length && maxFret - minFret > 4) return null;

  const baseFret = maxFret <= 4 ? 1 : minFret;
  const centerFret = playedFrets.length ? (minFret + maxFret) / 2 : 0;

  const midis = [];
  frets.forEach((f, idx) => {
    if (f >= 0) midis.push(OPEN_MIDIS_6_TO_1[idx] + f);
  });
  if (midis.length < 3) return null;

  const baseIntervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.maj;
  const chordPcs = new Set([...baseIntervals, ...extraIntervals].map((iv) => (rootPc + iv) % 12));

  return {
    frets,
    baseFret,
    centerFret,
    midis,
    chordPcs,
    rootPc,
    positionLabel: label,
    voicingSuffix: voicingSuffix !== null ? voicingSuffix : (QUALITY_SUFFIX[quality] ?? ''),
  };
}

// Exact Fusion / Poly Pro extension metadata for each 5th-string & 6th-string color grip
const FUSION_S5_META = {
  maj7: { label: 'Maj9', extra: [2], suffix: 'maj9' },
  m7: { label: 'm9', extra: [2], suffix: 'm9' },
  '7': { label: 'Dom9', extra: [2], suffix: '9' },
  m7b5: { label: 'm7(♭5)', extra: [], suffix: 'm7(♭5)' },
  mMaj7: { label: 'm(maj9)', extra: [2], suffix: 'm(maj9)' },
  maj: { label: 'add9', extra: [2], suffix: 'add9' },
  min: { label: 'm(add9)', extra: [2], suffix: 'm(add9)' },
};

const FUSION_S6_META = {
  '7': { label: 'Dom13', extra: [9], suffix: '13' },
  m7: { label: 'm11', extra: [5], suffix: 'm11' },
  maj7: { label: 'Maj13', extra: [9], suffix: 'maj13' },
};

/**
 * Generate all ergonomic, playable guitar voicing positions for (rootPc, quality)
 * ordered appropriately for the selected difficulty tier (beginner -> poly_pro).
 */
export function buildGuitarVoicings(rootPc, quality, difficulty = 'beginner') {
  const candidates = [];
  const seen = new Set();

  const pushCandidate = (frets, label, extraIntervals = [], voicingSuffix = null) => {
    if (!frets) return;
    const key = frets.join(',');
    if (seen.has(key)) return;
    const v = finalizeVoicing(frets, rootPc, quality, label, extraIntervals, voicingSuffix);
    if (v) {
      seen.add(key);
      candidates.push(v);
    }
  };

  const openKey = `${rootPc}:${quality}`;
  const r6 = (rootPc - 4 + 12) % 12;
  const r5 = (rootPc - 9 + 12) % 12;
  const r4 = (rootPc - 2 + 12) % 12;

  const isFullBarre = (frets) => frets && frets.filter((f) => f > 0).length >= 5 && !frets.includes(0);

  const tryOpen = (skipFullBarres = false) => {
    const ov = OPEN_VOICINGS[openKey];
    if (ov && (!skipFullBarres || !isFullBarre(ov))) {
      pushCandidate([...ov], 'Open');
    }
  };
  const tryEasy = () => {
    if (MOVABLE_EASY_S4[quality]) {
      pushCandidate(applyShape(MOVABLE_EASY_S4[quality], r4), 'Easy 3-Str');
      if (r4 + 12 <= 12) pushCandidate(applyShape(MOVABLE_EASY_S4[quality], r4 + 12), 'Easy High');
    }
  };
  const tryBarres = () => {
    if (quality === 'dim7') {
      const dimBase = r4 % 3;
      pushCandidate(applyLegacyShape(MOVABLE_S4_DIM7, dimBase), 'Dim7 Low');
      pushCandidate(applyLegacyShape(MOVABLE_S4_DIM7, dimBase + 3), 'Dim7 Mid');
      pushCandidate(applyLegacyShape(MOVABLE_S4_DIM7, dimBase + 6), 'Dim7 High');
      return;
    }
    if (MOVABLE_S6[quality]) pushCandidate(applyLegacyShape(MOVABLE_S6[quality], r6 === 0 ? 12 : r6), 'E-Shape');
    if (MOVABLE_S5[quality]) pushCandidate(applyLegacyShape(MOVABLE_S5[quality], r5 === 0 ? 12 : r5), 'A-Shape');
  };
  const tryShells = () => {
    if (MOVABLE_SHELL_S6[quality]) pushCandidate(applyShape(MOVABLE_SHELL_S6[quality], r6 === 0 ? 12 : r6), 'Shell 6');
    if (MOVABLE_SHELL_S5[quality]) pushCandidate(applyShape(MOVABLE_SHELL_S5[quality], r5), 'Shell 5');
  };
  const tryDrop2 = () => {
    if (MOVABLE_DROP2_S4[quality]) {
      pushCandidate(applyShape(MOVABLE_DROP2_S4[quality], r4), 'Drop-2');
      if (r4 === 0) pushCandidate(applyShape(MOVABLE_DROP2_S4[quality], 12), 'Drop-2 High');
    }
  };
  const tryFusion = () => {
    if (MOVABLE_FUSION_S5[quality]) {
      const meta = FUSION_S5_META[quality] || { label: 'Ext 9th', extra: [2], suffix: QUALITY_SUFFIX[quality] ?? '' };
      pushCandidate(applyShape(MOVABLE_FUSION_S5[quality], r5), meta.label, meta.extra, meta.suffix);
    }
    if (MOVABLE_FUSION_S6[quality]) {
      const meta = FUSION_S6_META[quality] || { label: 'Ext 13th', extra: [9], suffix: QUALITY_SUFFIX[quality] ?? '' };
      pushCandidate(applyShape(MOVABLE_FUSION_S6[quality], r6 === 0 ? 12 : r6), meta.label, meta.extra, meta.suffix);
    }
    // Altered dominant color grips (7♯9 Hendrix & 7♭9) in Fusion / Poly Pro
    if (quality === '7') {
      pushCandidate(applyShape([null, 0, -1, 0, 1, null], r5), 'Alt ♯9', [3], '7(♯9)');
      pushCandidate(applyShape([null, 0, -1, 0, -1, null], r5), 'Alt ♭9', [1], '7(♭9)');
    }
  };

  if (quality === '5') {
    if (r6 === 0) pushCandidate([0, 2, 2, -1, -1, -1], 'Open E5');
    if (r5 === 0) pushCandidate([-1, 0, 2, 2, -1, -1], 'Open A5');
    if (r4 === 0) pushCandidate([-1, -1, 0, 2, 3, -1], 'Open D5');
    pushCandidate(applyLegacyShape(MOVABLE_S6['5'], r6 === 0 ? 12 : r6), 'Power 6');
    pushCandidate(applyLegacyShape(MOVABLE_S5['5'], r5 === 0 ? 12 : r5), 'Power 5');
    return candidates;
  }

  if (difficulty === 'beginner') {
    // True no-barre first: open chords without full 6-string barres, then Easy 3-Str (e.g. Easy F: xx3211), then barres as fallback
    tryOpen(true);
    tryEasy();
    tryOpen(false);
    tryBarres();
  } else if (difficulty === 'intermediate') {
    tryOpen(false);
    tryBarres();
    tryDrop2();
  } else if (difficulty === 'advanced') {
    tryShells();
    tryDrop2();
    tryBarres();
    tryOpen(false);
  } else if (difficulty === 'fusion') {
    tryFusion();
    tryDrop2();
    tryShells();
    tryBarres();
  } else {
    // poly_pro: prioritize Drop-2, Extensions, Shells, and Barres for smooth voice-leading across the neck
    tryDrop2();
    tryFusion();
    tryShells();
    tryBarres();
    tryOpen(false);
  }

  // Fallback guarantee: always return at least 1 voicing
  if (!candidates.length) {
    const fallback = buildGuitarVoicing(rootPc, quality);
    candidates.push({ ...fallback, centerFret: fallback.baseFret, positionLabel: 'Standard' });
  }

  return candidates;
}

/**
 * Pick the voicing whose average fret position is closest to targetCenterFret
 * for smooth minimal-movement voice leading in Poly Pro mode.
 */
export function pickVoiceLedVoicingIndex(voicings, targetCenterFret = 5) {
  if (!voicings || !voicings.length) return 0;
  let bestIdx = 0;
  let bestDist = Infinity;
  voicings.forEach((v, idx) => {
    const dist = Math.abs((v.centerFret ?? v.baseFret) - targetCenterFret);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

function buildGuitarVoicing(rootPc, quality) {
  const openKey = `${rootPc}:${quality}`;
  let frets;

  if (OPEN_VOICINGS[openKey]) {
    frets = [...OPEN_VOICINGS[openKey]];
  } else if (quality === 'dim7') {
    // Diminished 7th is symmetrical every 3 frets, so r4 % 3 yields an effortless 4-note voicing on frets 0..3
    const r4 = ((rootPc - 2 + 12) % 12) % 3;
    frets = applyShape(MOVABLE_S4_DIM7, r4);
  } else {
    // Pick whichever movable root (string 6 or string 5) lands lower & cleaner on frets 1..7
    const r6 = (rootPc - 4 + 12) % 12;
    const r5 = (rootPc - 9 + 12) % 12;
    const canS6 = Boolean(MOVABLE_S6[quality]);
    const canS5 = Boolean(MOVABLE_S5[quality]);

    if (canS6 && (!canS5 || (r6 >= 1 && r6 <= 7 && (r5 === 0 || r6 <= r5)))) {
      frets = applyLegacyShape(MOVABLE_S6[quality], r6) || [0, 2, 2, 1, 0, 0];
    } else if (canS5) {
      frets = applyLegacyShape(MOVABLE_S5[quality], r5) || [-1, 0, 2, 2, 2, 0];
    } else {
      frets = applyLegacyShape(MOVABLE_S6[quality], r6) || [0, 2, 2, 1, 0, 0];
    }
  }

  const playedFrets = frets.filter((f) => f > 0);
  const minFret = playedFrets.length ? Math.min(...playedFrets) : 1;
  const maxFret = playedFrets.length ? Math.max(...playedFrets) : 1;
  const baseFret = maxFret <= 4 ? 1 : minFret;

  const midis = [];
  frets.forEach((f, idx) => {
    if (f >= 0) midis.push(OPEN_MIDIS_6_TO_1[idx] + f);
  });

  const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.maj;
  const chordPcs = new Set(intervals.map((iv) => (rootPc + iv) % 12));

  return {
    frets,
    baseFret,
    midis,
    chordPcs,
    rootPc,
  };
}

export function getDiatonicChords(ctx, voicingStyle = 'triads', options = {}) {
  const {
    difficulty = 'beginner',
    positionOverrides = {},
    voiceLeadCenter = null,
    capo = 0,
  } = options;
  const safeCapo = Math.max(0, Math.min(7, Math.round(Number(capo) || 0)));
  const shapeCtx = (safeCapo > 0 && ctx?.key?.id)
    ? getCapoKeyContext(ctx.key.id, ctx.focusMode, safeCapo)
    : ctx;
  const modeSpec = MODE_CHORD_SPECS[ctx.focusMode] || MODE_CHORD_SPECS.major;
  const list = voicingStyle === 'jazz7'
    ? modeSpec.jazz7
    : voicingStyle === 'power5'
      ? modeSpec.triads.map((t) => ({ roman: `${t.roman.replace(/[°+]/g, '').toUpperCase()}5`, quality: '5' }))
      : modeSpec.triads;

  return list.map((item, idx) => {
    const soundingSpelling = ctx.activeScale[idx];
    const soundingDisplay = formatDisplayNote(soundingSpelling);
    const soundingRootPc = noteNameToPitchClass(soundingSpelling);

    const shapeSpelling = shapeCtx.activeScale[idx] || soundingSpelling;
    const shapeDisplay = formatDisplayNote(shapeSpelling);
    const shapeRootPc = noteNameToPitchClass(shapeSpelling);

    const func = modeSpec.funcs[idx];
    const rawVoicings = buildGuitarVoicings(shapeRootPc, item.quality, difficulty);
    const voicings = safeCapo > 0
      ? rawVoicings.map((v) => ({
        ...v,
        midis: (v.midis || []).map((m) => m + safeCapo),
        chordPcs: new Set([...(v.chordPcs || [])].map((pc) => (pc + safeCapo) % 12)),
        rootPc: soundingRootPc,
        shapeRootPc,
      }))
      : rawVoicings;

    let activePosIdx = 0;
    if (typeof positionOverrides[idx] === 'number') {
      activePosIdx = ((positionOverrides[idx] % voicings.length) + voicings.length) % voicings.length;
    } else if (difficulty === 'poly_pro' && typeof voiceLeadCenter === 'number') {
      activePosIdx = pickVoiceLedVoicingIndex(voicings, voiceLeadCenter);
    }

    const voicing = voicings[activePosIdx] || voicings[0];
    // Name always reflects the ACTUAL fretboard grip (e.g. Fmaj9 / Gm11 / C13 / Bdim / Caug)
    const activeSuffix = typeof voicing?.voicingSuffix === 'string'
      ? voicing.voicingSuffix
      : (QUALITY_SUFFIX[item.quality] || '');
    const symbol = `${shapeDisplay}${activeSuffix}`;
    const soundingSymbol = `${soundingDisplay}${activeSuffix}`;

    // Collect readable sounding chord tone names from the active sounding scale
    const chordToneNames = ctx.activeScale
      .filter((sp) => voicing.chordPcs.has(noteNameToPitchClass(sp)))
      .map(formatDisplayNote);

    return {
      degreeIndex: idx,
      roman: item.roman,
      quality: item.quality,
      func,
      symbol,
      soundingSymbol,
      capo: safeCapo,
      rootSpelling: shapeSpelling,
      rootDisplay: shapeDisplay,
      soundingRootDisplay: soundingDisplay,
      shapeRootPc,
      chordToneNames,
      voicings,
      activePosIdx,
      ...voicing,
      rootPc: soundingRootPc,
    };
  });
}

export function getProgressionPresets(focusMode = 'major') {
  if (focusMode === 'dorian') {
    return [
      { id: 'dorianVamp', label: 'Dorian Vamp (i – IV – i – VII)', degrees: [0, 3, 0, 6] },
      { id: 'dorianFunk', label: 'Funk Groove (i – ii – IV – i)', degrees: [0, 1, 3, 0] },
      { id: 'dorianSoul', label: 'Modal Soul (i – III – IV – v)', degrees: [0, 2, 3, 4] },
    ];
  }
  if (focusMode === 'phrygian') {
    return [
      { id: 'phrygSpan', label: 'Spanish Pull (i – II – III – II)', degrees: [0, 1, 2, 1] },
      { id: 'phrygDark', label: 'Dark Modal (i – II – iv – i)', degrees: [0, 1, 3, 0] },
    ];
  }
  if (focusMode === 'lydian') {
    return [
      { id: 'lydDream', label: 'Lydian Lift (I – II – I – V)', degrees: [0, 1, 0, 4] },
      { id: 'lydFloat', label: 'Floating Cine (I – II – iii – II)', degrees: [0, 1, 2, 1] },
    ];
  }
  if (focusMode === 'mixolydian') {
    return [
      { id: 'mixoRock', label: 'Classic Rock (I – VII – IV – I)', degrees: [0, 6, 3, 0] },
      { id: 'blues12', label: '12-Bar Blues (I – IV – I – V – IV – I)', degrees: [0, 0, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4] },
      { id: 'mixoJam', label: 'Jam Band (I – v – IV – VII)', degrees: [0, 4, 3, 6] },
    ];
  }
  if (focusMode === 'locrian') {
    return [
      { id: 'locDark', label: 'Locrian Tension (i° – II – iv – i°)', degrees: [0, 1, 3, 0] },
      { id: 'locShift', label: 'Diminished Pull (i° – V – II – i°)', degrees: [0, 4, 1, 0] },
    ];
  }
  if (focusMode === 'minor') {
    return [
      { id: 'epic', label: 'Epic Minor (i – VI – III – VII)', degrees: [0, 5, 2, 6] },
      { id: 'groove', label: 'Minor Groove (i – iv – v – i)', degrees: [0, 3, 4, 0] },
      { id: 'andalusian', label: 'Andalusian (i – VII – VI – v)', degrees: [0, 6, 5, 4] },
      { id: 'jazzMinor', label: 'Minor Jazz (ii° – v – i – VI)', degrees: [1, 4, 0, 5] },
    ];
  }
  if (focusMode === 'harmonicMinor') {
    return [
      { id: 'neoclassical', label: 'Neoclassical (i – iv – V – i)', degrees: [0, 3, 4, 0] },
      { id: 'harmJazz', label: 'Harmonic Jazz (i – VI – ii° – V)', degrees: [0, 5, 1, 4] },
      { id: 'dramatic', label: 'Dramatic (i – III+ – iv – V)', degrees: [0, 2, 3, 4] },
      { id: 'tension', label: 'Leading Pull (i – V – VI – vii°)', degrees: [0, 4, 5, 6] },
    ];
  }
  return [
    { id: 'pop', label: 'Pop Anthem (I – V – vi – IV)', degrees: [0, 4, 5, 3] },
    { id: 'blues12', label: '12-Bar Blues (I – IV – I – V – IV – I)', degrees: [0, 0, 0, 0, 3, 3, 0, 0, 4, 3, 0, 4] },
    { id: 'jazz', label: 'Jazz Turnaround (ii – V – I – vi)', degrees: [1, 4, 0, 5] },
    { id: 'classic', label: 'Classic Cadence (I – IV – V – I)', degrees: [0, 3, 4, 0] },
    { id: 'axis', label: 'Axis Flow (vi – IV – I – V)', degrees: [5, 3, 0, 4] },
    { id: 'cycle', label: 'Functional Cycle (I – vi – ii – V)', degrees: [0, 5, 1, 4] },
  ];
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs = {}, text = null) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) n.setAttribute(k, String(v));
  }
  if (text !== null) n.textContent = text;
  return n;
}

/**
 * Render a crisp compact 6-string x 4-fret mini chord-box SVG diagram.
 */
export function renderMiniChordSVG(chord) {
  const w = 102;
  const h = 76;
  const left = 31;
  const top = 16;
  const colGap = 11.5;
  const rowGap = 13;
  const right = left + colGap * 5;
  const bottom = top + rowGap * 4;

  const svg = svgEl('svg', {
    class: `mini-chord-svg func-${chord.func}`,
    viewBox: `0 0 ${w} ${h}`,
    'aria-hidden': 'true',
  });

  // Top nut or fret indicator
  const capoFret = Math.max(0, Math.min(7, Math.round(Number(chord.capo) || 0)));
  if (chord.baseFret === 1) {
    svg.appendChild(svgEl('line', {
      x1: left - 0.5,
      y1: top,
      x2: right + 0.5,
      y2: top,
      class: capoFret > 0 ? 'mc-nut is-capo-nut' : 'mc-nut',
    }));
    if (capoFret > 0) {
      svg.appendChild(svgEl('text', {
        x: left - 6,
        y: top + 3.5,
        class: 'mc-capo-badge',
        'text-anchor': 'end',
      }, `C${capoFret}`));
    }
  } else {
    svg.appendChild(svgEl('text', {
      x: left - 7,
      y: top + 10,
      class: 'mc-fret-badge',
      'text-anchor': 'end',
    }, `${chord.baseFret}fr`));
  }

  // Horizontal fret lines
  for (let r = 0; r <= 4; r += 1) {
    const y = top + r * rowGap;
    svg.appendChild(svgEl('line', { x1: left, y1: y, x2: right, y2: y, class: 'mc-grid' }));
  }
  // Vertical string lines (s6 left -> s1 right)
  for (let s = 0; s < 6; s += 1) {
    const x = left + s * colGap;
    svg.appendChild(svgEl('line', { x1: x, y1: top, x2: x, y2: bottom, class: 'mc-grid' }));
  }

  // X / O markers & fretted dots
  chord.frets.forEach((f, idx) => {
    const x = left + idx * colGap;
    if (f === -1) {
      svg.appendChild(svgEl('text', {
        x,
        y: top - 4,
        class: 'mc-mute',
        'text-anchor': 'middle',
      }, '×'));
    } else if (f === 0) {
      svg.appendChild(svgEl('circle', {
        cx: x,
        cy: top - 7,
        r: 3.1,
        class: 'mc-open',
      }));
    } else {
      const rel = f - chord.baseFret + 1;
      if (rel >= 1 && rel <= 4) {
        const cy = top + (rel - 0.5) * rowGap;
        svg.appendChild(svgEl('circle', {
          cx: x,
          cy,
          r: 4.1,
          class: 'mc-dot',
        }));
      }
    }
  });

  return svg;
}

/**
 * Normalize detector / JSON chord objects so fretboard targeting + mini diagrams work.
 * Live Tab and saved timelines often have names/tones but no frets or a non-Set chordPcs.
 */
export function normalizeChordPcs(rawPcs, rootPc = 0, quality = 'maj') {
  if (rawPcs instanceof Set) return rawPcs;
  if (Array.isArray(rawPcs)) return new Set(rawPcs.map((n) => Number(n)).filter((n) => Number.isFinite(n)));
  if (rawPcs && typeof rawPcs === 'object') {
    const vals = Object.values(rawPcs).map((n) => Number(n)).filter((n) => Number.isFinite(n));
    if (vals.length) return new Set(vals);
  }
  const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.maj;
  return new Set(intervals.map((iv) => (Number(rootPc) + iv) % 12));
}

/**
 * Attach a playable guitar voicing (frets / baseFret / midis / degreeIndex) to a detected chord.
 */
export function ensurePlayableChord(raw, ctx, options = {}) {
  if (!raw) return null;
  const { difficulty = 'beginner', voicingStyle = 'triads', capo = 0 } = options;
  const safeCapo = Math.max(0, Math.min(7, Math.round(Number(capo) || 0)));
  const quality = raw.quality || 'maj';
  const soundingRootPc = Number.isFinite(raw.soundingRootPc)
    ? raw.soundingRootPc
    : (Number.isFinite(raw.rootPc) ? raw.rootPc : 0);
  const shapeRootPc = ((soundingRootPc - safeCapo) % 12 + 12) % 12;
  const chordPcs = normalizeChordPcs(raw.chordPcs, soundingRootPc, quality);
  const useFlats = ctx?.key?.sigType === 'flat';
  const rawSoundingSym = raw.soundingSymbol || raw.symbol;
  const soundingRootDisplay = extractRootFromSymbol(rawSoundingSym, soundingRootPc, useFlats);
  const shapeCtx = (safeCapo > 0 && ctx?.key?.id)
    ? getCapoKeyContext(ctx.key.id, ctx.focusMode, safeCapo)
    : ctx;
  const shapeUseFlats = shapeCtx?.key?.sigType === 'flat';
  const shapeRootDisplay = safeCapo > 0
    ? (shapeUseFlats ? FLAT_NAMES : SHARP_NAMES)[shapeRootPc]
    : soundingRootDisplay;

  // Only reuse cached frets if they were already voiced for the CURRENT difficulty tier AND capo fret
  if (
    raw.voicedForDifficulty === difficulty
    && (raw.voicedForCapo ?? 0) === safeCapo
    && Array.isArray(raw.frets)
    && raw.frets.length === 6
    && Number.isFinite(raw.baseFret)
  ) {
    return {
      ...raw,
      rootPc: soundingRootPc,
      soundingRootPc,
      shapeRootPc,
      capo: safeCapo,
      quality,
      chordPcs,
      frets: raw.frets,
      baseFret: raw.baseFret,
    };
  }

  if (ctx) {
    const pool = [
      ...getDiatonicChords(ctx, voicingStyle, { difficulty, capo: safeCapo }),
      ...(voicingStyle === 'triads' ? getDiatonicChords(ctx, 'jazz7', { difficulty, capo: safeCapo }) : []),
    ];
    const qualityAliases = {
      maj: ['maj', 'maj7'],
      maj7: ['maj7', 'maj'],
      min: ['min', 'm7'],
      m7: ['m7', 'min'],
      '7': ['7'],
      dim: ['dim', 'm7b5'],
      m7b5: ['m7b5', 'dim'],
    };
    const aliases = qualityAliases[quality] || [quality];
    let match = pool.find((ch) => ch.rootPc === soundingRootPc && ch.quality === quality);
    if (!match) {
      for (const alias of aliases) {
        match = pool.find((ch) => ch.rootPc === soundingRootPc && ch.quality === alias);
        if (match) break;
      }
    }
    if (match && Array.isArray(match.frets)) {
      const suffix = typeof match.voicingSuffix === 'string'
        ? match.voicingSuffix
        : (QUALITY_SUFFIX[match.quality] ?? '');
      const displaySymbol = safeCapo > 0 ? match.symbol : `${soundingRootDisplay}${suffix}`;
      const soundingSym = `${soundingRootDisplay}${suffix}`;
      return {
        ...raw,
        rootPc: soundingRootPc,
        soundingRootPc,
        shapeRootPc,
        capo: safeCapo,
        quality: match.quality,
        chordPcs: match.chordPcs || chordPcs,
        frets: match.frets,
        baseFret: match.baseFret,
        midis: match.midis,
        degreeIndex: match.degreeIndex,
        positionLabel: match.positionLabel,
        voicingSuffix: suffix,
        voicedForDifficulty: difficulty,
        voicedForCapo: safeCapo,
        roman: raw.roman && raw.roman !== 'chr' ? raw.roman : match.roman,
        func: raw.func || match.func,
        symbol: displaySymbol,
        soundingSymbol: soundingSym,
        chordToneNames: (raw.chordToneNames && raw.chordToneNames.length)
          ? raw.chordToneNames
          : match.chordToneNames,
      };
    }
  }

  const voicings = buildGuitarVoicings(shapeRootPc, quality, difficulty);
  const voicing = voicings[0];
  if (!voicing) {
    return { ...raw, rootPc: soundingRootPc, soundingRootPc, shapeRootPc, capo: safeCapo, quality, chordPcs };
  }
  const suffix = typeof voicing.voicingSuffix === 'string'
    ? voicing.voicingSuffix
    : (QUALITY_SUFFIX[quality] ?? '');
  const soundingPcs = safeCapo > 0
    ? new Set([...(voicing.chordPcs || [])].map((pc) => (pc + safeCapo) % 12))
    : (voicing.chordPcs || chordPcs);
  const soundingMidis = safeCapo > 0
    ? (voicing.midis || []).map((m) => m + safeCapo)
    : voicing.midis;
  return {
    ...raw,
    rootPc: soundingRootPc,
    soundingRootPc,
    shapeRootPc,
    capo: safeCapo,
    quality,
    symbol: `${shapeRootDisplay}${suffix}`,
    soundingSymbol: `${soundingRootDisplay}${suffix}`,
    chordPcs: soundingPcs,
    frets: voicing.frets,
    baseFret: voicing.baseFret,
    midis: soundingMidis,
    positionLabel: voicing.positionLabel,
    voicingSuffix: suffix,
    voicedForDifficulty: difficulty,
    voicedForCapo: safeCapo,
    centerFret: voicing.centerFret,
  };
}
