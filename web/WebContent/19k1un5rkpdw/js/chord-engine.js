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
  spellPitch,
  spellChordTonesTertian,
  SHARP_NAMES,
  FLAT_NAMES,
  getCapoKeyContext,
} from './music-theory.js?v=83';

// Open MIDI pitches ordered Low E (string 6) -> High E (string 1)
const OPEN_MIDIS_6_TO_1 = [40, 45, 50, 55, 59, 64];
// Standard 4-string Bass open MIDI pitches ordered Low E (string 4) -> High G (string 1)
const OPEN_BASS_MIDIS_4_TO_1 = [28, 33, 38, 43];
// Standard 4-course Mandolin open MIDI pitches ordered Low G (course 4) -> High E (course 1)
const OPEN_MANDOLIN_MIDIS_4_TO_1 = [55, 62, 69, 76];
// Standard 5-string Open-G Banjo fretted 4 strings ordered Low D (str 4) -> High D (str 1)
const OPEN_BANJO_MIDIS_4_TO_1 = [50, 55, 59, 62];
// Standard High-G Re-entrant Ukulele open MIDI pitches ordered [G4, C4, E4, A4]
const OPEN_UKULELE_MIDIS_4_TO_1 = [67, 60, 64, 69];

// Authentic open-position 4-string Ukulele voicings [G4, C4, E4, A4]
const OPEN_UKULELE_VOICINGS = {
  '0:maj':  [0, 0, 0, 3], // C: G C E C
  '5:maj':  [2, 0, 1, 0], // F: A C F A
  '7:maj':  [0, 2, 3, 2], // G: G D G B
  '9:maj':  [2, 1, 0, 0], // A: A C# E A
  '2:maj':  [2, 2, 2, 0], // D: A D F# A
  '4:maj':  [4, 4, 4, 2], // E: B E G# B
  '10:maj': [3, 2, 1, 1], // Bb: Bb D F Bb
  '9:min':  [2, 0, 0, 0], // Am: A C E A
  '2:min':  [2, 2, 1, 0], // Dm: A D F A
  '4:min':  [0, 4, 3, 2], // Em: G E G B
  '7:min':  [0, 2, 3, 1], // Gm: G D G Bb
  '0:min':  [0, 3, 3, 3], // Cm: G Eb G C
  '7:7':    [0, 2, 1, 2], // G7: G D F B
  '0:7':    [0, 0, 0, 1], // C7: G C E Bb
  '5:7':    [2, 3, 1, 0], // F7: A Eb F A
  '2:7':    [2, 2, 2, 3], // D7: A D F# C
  '9:7':    [0, 1, 0, 0], // A7: G C# E A
  '4:7':    [1, 2, 0, 2], // E7: G# D E B
};

// Authentic Open-G Banjo 4-fretted-string voicings [D3, G3, B3, D4] (5th drone string g4 played open)
const OPEN_BANJO_VOICINGS = {
  '7:maj':  [0, 0, 0, 0], // G: D G B D
  '0:maj':  [2, 0, 1, 2], // C: E G C E
  '2:maj':  [4, 2, 3, 4], // D: F# A D F#
  '9:maj':  [2, 2, 2, 2], // A: E A C# E
  '4:maj':  [2, 1, 0, 2], // E: E G# B E
  '5:maj':  [3, 2, 1, 3], // F: F A C F
  '4:min':  [2, 0, 0, 2], // Em: E G B E
  '9:min':  [2, 2, 1, 2], // Am: E A C E
  '2:min':  [3, 2, 3, 0], // Dm: F A D D
  '11:min': [4, 4, 3, 4], // Bm: F# B D F#
  '7:min':  [5, 3, 3, 5], // Gm: G Bb D G
  '7:7':    [0, 0, 0, 3], // G7: D G B F
  '2:7':    [4, 2, 1, 0], // D7: F# A C D
  '0:7':    [2, 3, 1, 2], // C7: E Bb C E
  '9:7':    [2, 2, 2, 5], // A7: E A C# G
  '4:7':    [2, 1, 0, 0], // E7: E G# B D
};

// Authentic open-position 4-course Mandolin voicings [G, D, A, E]
const OPEN_MANDOLIN_VOICINGS = {
  '7:maj': [0, 0, 2, 3],   // G: G D B G
  '0:maj': [0, 2, 3, 0],   // C: G E C E
  '2:maj': [2, 0, 0, 2],   // D: A D A F#
  '9:maj': [2, 2, 4, 5],   // A: A E C# A
  '4:maj': [1, 2, 2, 0],   // E: G# E B E
  '5:maj': [5, 3, 0, 1],   // F: C F A F
  '9:min': [2, 2, 3, 0],   // Am: A E C E
  '4:min': [0, 2, 2, 0],   // Em: G E B E
  '2:min': [2, 0, 0, 1],   // Dm: A D A F
  '7:min': [0, 0, 1, 3],   // Gm: G D Bb G
  '0:min': [0, 1, 3, 3],   // Cm: G Eb C G
  '7:7':   [0, 0, 2, 1],   // G7: G D B F
  '0:7':   [3, 2, 3, 0],   // C7: Bb E C E
  '2:7':   [2, 0, 3, 2],   // D7: A D C F#
  '9:7':   [2, 2, 4, 3],   // A7: A E C# G
  '4:7':   [1, 0, 2, 0],   // E7: G# D B E
  '9:5':   [2, 2, 0, 0],   // A5: A E A E
};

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
  // Suspended, 6th & Extended / Altered Jazz-Fusion qualities (TODO #27)
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  add9: [0, 4, 7, 2],
  mAdd9: [0, 3, 7, 2],
  maj9: [0, 4, 7, 11, 2],
  m9: [0, 3, 7, 10, 2],
  '9': [0, 4, 7, 10, 2],
  mMaj9: [0, 3, 7, 11, 2],
  '7s9': [0, 4, 7, 10, 3],
  '7b9': [0, 4, 7, 10, 1],
  '7s5': [0, 4, 8, 10],
  '7b5': [0, 4, 6, 10],
  '7s11': [0, 4, 7, 10, 6],
  '7alt': [0, 4, 8, 10, 3],
  '11': [0, 4, 7, 10, 2, 5],
  m11: [0, 3, 7, 10, 5],
  '13': [0, 4, 7, 10, 9],
  maj13: [0, 4, 7, 11, 9],
  maj7s11: [0, 4, 7, 11, 6],
  maj9s11: [0, 4, 7, 11, 2, 6],
  m7b9: [0, 3, 7, 10, 1],
  m11b5: [0, 3, 6, 10, 5],
  '7b9b13': [0, 4, 7, 10, 1, 8],
};

// Clear, publisher-standard suffixes: Cdim / Caug are self-explanatory; extensions match exact fretboard grips
export const QUALITY_SUFFIX = {
  '5': '5',
  maj: '',
  min: 'm',
  dim: 'dim',
  aug: 'aug',
  sus2: 'sus2',
  sus4: 'sus4',
  '6': '6',
  m6: 'm6',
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
  '7s5': '7(♯5)',
  '7b5': '7(♭5)',
  '7s11': '7(♯11)',
  '7alt': '7alt',
  '11': '11',
  m11: 'm11',
  '13': '13',
  maj13: 'maj13',
  maj7s11: 'maj7(♯11)',
  maj9s11: 'maj9(♯11)',
  m7b9: 'm7(♭9)',
  m11b5: 'm11(♭5)',
  '7b9b13': '7(♭9♭13)',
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
  doubleHarmonicMajor: {
    // 1, ♭2, 3, 4, 5, ♭6, 7 (Byzantine / Misirlou): I, ♭II, iii, iv, V, ♭VI+, vii°
    funcs: ['tonic', 'dominant', 'predominant', 'predominant', 'dominant', 'predominant', 'dominant'],
    triads: [
      { roman: 'I', quality: 'maj' },
      { roman: '♭II', quality: 'maj' },
      { roman: 'iii', quality: 'min' },
      { roman: 'iv', quality: 'min' },
      { roman: 'V', quality: 'maj' },
      { roman: '♭VI+', quality: 'aug' },
      { roman: 'vii°', quality: 'dim' },
    ],
    jazz7: [
      { roman: 'Imaj7', quality: 'maj7' },
      { roman: '♭IImaj7', quality: 'maj7' },
      { roman: 'iiim7', quality: 'm7' },
      { roman: 'ivm(maj7)', quality: 'mMaj7' },
      { roman: 'V7', quality: '7' },
      { roman: '♭VI+maj7', quality: 'augMaj7' },
      { roman: 'vii°7', quality: 'dim7' },
    ],
  },
  pelog: {
    // 5-note Pélog (1, ♭2, ♭3, 5, ♭6 — e.g. E F G B C): i, ♭II, ♭III, v, ♭VI
    funcs: ['tonic', 'dominant', 'predominant', 'predominant', 'dominant'],
    triads: [
      { roman: 'i', quality: 'min' },
      { roman: '♭II', quality: 'maj' },
      { roman: '♭III', quality: 'maj' },
      { roman: 'v', quality: 'min' },
      { roman: '♭VI', quality: 'maj' },
    ],
    jazz7: [
      { roman: 'im7', quality: 'm7' },
      { roman: '♭IImaj7', quality: 'maj7' },
      { roman: '♭III7', quality: '7' },
      { roman: 'vm7', quality: 'm7' },
      { roman: '♭VImaj7', quality: 'maj7' },
    ],
  },
  hirajoshi: {
    // 1, 2, ♭3, 5, ♭6: i, ii°, ♭III, v, ♭VI
    funcs: ['tonic', 'predominant', 'predominant', 'predominant', 'dominant'],
    triads: [
      { roman: 'i', quality: 'min' },
      { roman: 'ii°', quality: 'dim' },
      { roman: '♭III', quality: 'maj' },
      { roman: 'v', quality: 'min' },
      { roman: '♭VI', quality: 'maj' },
    ],
    jazz7: [
      { roman: 'im7', quality: 'm7' },
      { roman: 'iiø7', quality: 'm7b5' },
      { roman: '♭IIImaj7', quality: 'maj7' },
      { roman: 'vm7', quality: 'm7' },
      { roman: '♭VImaj7', quality: 'maj7' },
    ],
  },
  sakura: {
    // 1, ♭2, 4, 5, ♭6: i, ♭II, iv, v, ♭VI
    funcs: ['tonic', 'dominant', 'predominant', 'predominant', 'dominant'],
    triads: [
      { roman: 'i', quality: 'min' },
      { roman: '♭II', quality: 'maj' },
      { roman: 'iv', quality: 'min' },
      { roman: 'v', quality: 'min' },
      { roman: '♭VI', quality: 'maj' },
    ],
    jazz7: [
      { roman: 'im7', quality: 'm7' },
      { roman: '♭IImaj7', quality: 'maj7' },
      { roman: 'ivm7', quality: 'm7' },
      { roman: 'vm7', quality: 'm7' },
      { roman: '♭VImaj7', quality: 'maj7' },
    ],
  },
  insen: {
    // 1, ♭2, 4, 5, ♭7: i, ♭II, iv, v, ♭VII
    funcs: ['tonic', 'dominant', 'predominant', 'predominant', 'predominant'],
    triads: [
      { roman: 'i', quality: 'min' },
      { roman: '♭II', quality: 'maj' },
      { roman: 'iv', quality: 'min' },
      { roman: 'v', quality: 'min' },
      { roman: '♭VII', quality: 'maj' },
    ],
    jazz7: [
      { roman: 'im7', quality: 'm7' },
      { roman: '♭IImaj7', quality: 'maj7' },
      { roman: 'ivm7', quality: 'm7' },
      { roman: 'vm7', quality: 'm7' },
      { roman: '♭VII7', quality: '7' },
    ],
  },
  iwato: {
    // 1, ♭2, 4, ♭5, ♭7: i°, ♭II, iv, ♭V, ♭VII
    funcs: ['tonic', 'dominant', 'predominant', 'dominant', 'predominant'],
    triads: [
      { roman: 'i°', quality: 'dim' },
      { roman: '♭II', quality: 'maj' },
      { roman: 'iv', quality: 'min' },
      { roman: '♭V', quality: 'maj' },
      { roman: '♭VII', quality: 'maj' },
    ],
    jazz7: [
      { roman: 'iø7', quality: 'm7b5' },
      { roman: '♭IImaj7', quality: 'maj7' },
      { roman: 'ivm7', quality: 'm7' },
      { roman: '♭Vmaj7', quality: 'maj7' },
      { roman: '♭VII7', quality: '7' },
    ],
  },
  yo: {
    // 1, 2, 4, 5, 6: I, ii, IV, V, vi
    funcs: ['tonic', 'predominant', 'predominant', 'predominant', 'tonic'],
    triads: [
      { roman: 'I', quality: 'maj' },
      { roman: 'ii', quality: 'min' },
      { roman: 'IV', quality: 'maj' },
      { roman: 'V', quality: 'maj' },
      { roman: 'vi', quality: 'min' },
    ],
    jazz7: [
      { roman: 'Imaj7', quality: 'maj7' },
      { roman: 'iim7', quality: 'm7' },
      { roman: 'IVmaj7', quality: 'maj7' },
      { roman: 'V7', quality: '7' },
      { roman: 'vim7', quality: 'm7' },
    ],
  },
  ragaZeelaf: {
    // 1, 3, 4, 5, ♭6: I, iii, iv, V, ♭VI+
    funcs: ['tonic', 'predominant', 'dominant', 'predominant', 'dominant'],
    triads: [
      { roman: 'I', quality: 'maj' },
      { roman: 'iii', quality: 'min' },
      { roman: 'iv', quality: 'min' },
      { roman: 'V', quality: 'maj' },
      { roman: '♭VI+', quality: 'aug' },
    ],
    jazz7: [
      { roman: 'Imaj7', quality: 'maj7' },
      { roman: 'iiim7', quality: 'm7' },
      { roman: 'ivm7', quality: 'm7' },
      { roman: 'V7', quality: '7' },
      { roman: '♭VI+maj7', quality: 'augMaj7' },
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

// Half-Step Rule chord-function mapping (opt-in counterpart to Classic MODE_CHORD_SPECS):
// Blue = true modal tonic, Red = chords carrying strong half-step tendency tones, Yellow = whole-step / context bridges.
export const HALF_STEP_CHORD_FUNCS = {
  major: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'tonic', 'dominant'],
  dorian: ['tonic', 'predominant', 'predominant', 'dominant', 'predominant', 'dominant', 'predominant'],
  phrygian: ['tonic', 'dominant', 'predominant', 'predominant', 'dominant', 'dominant', 'predominant'],
  lydian: ['tonic', 'dominant', 'predominant', 'dominant', 'dominant', 'predominant', 'dominant'],
  mixolydian: ['tonic', 'predominant', 'predominant', 'dominant', 'predominant', 'predominant', 'predominant'],
  minor: ['tonic', 'dominant', 'predominant', 'predominant', 'predominant', 'dominant', 'predominant'],
  locrian: ['tonic', 'dominant', 'predominant', 'predominant', 'dominant', 'predominant', 'predominant'],
  harmonicMinor: ['tonic', 'predominant', 'dominant', 'predominant', 'dominant', 'dominant', 'dominant'],
};

// Authentic open-position guitar voicings [s6, s5, s4, s3, s2, s1] matching Brian's PDF
const OPEN_VOICINGS = {
  '0:maj': [-1, 3, 2, 0, 1, 0],     // C
  '0:add9': [-1, 3, 2, 0, 3, 0],    // Cadd9
  '0:6': [-1, 3, 2, 2, 1, 0],       // C6
  '0:maj7': [-1, 3, 2, 0, 0, 0],    // Cmaj7
  '0:augMaj7': [-1, 3, 2, 1, 0, 0], // C+maj7
  '0:aug': [-1, 3, 2, 1, 1, -1],    // C+
  '2:maj': [-1, -1, 0, 2, 3, 2],    // D
  '2:min': [-1, -1, 0, 2, 3, 1],    // Dm
  '2:sus2': [-1, -1, 0, 2, 3, 0],   // Dsus2
  '2:sus4': [-1, -1, 0, 2, 3, 3],   // Dsus4
  '2:m6': [-1, -1, 0, 2, 0, 1],     // Dm6
  '2:m7': [-1, -1, 0, 2, 1, 1],     // Dm7
  '2:7': [-1, -1, 0, 2, 1, 2],      // D7
  '2:maj7': [-1, -1, 0, 2, 2, 2],   // Dmaj7
  '4:maj': [0, 2, 2, 1, 0, 0],      // E
  '4:min': [0, 2, 2, 0, 0, 0],      // Em
  '4:sus4': [0, 2, 2, 2, 0, 0],     // Esus4
  '4:6': [0, 2, 2, 1, 2, 0],        // E6
  '4:m6': [0, 2, 2, 0, 2, 0],       // Em6
  '4:m7': [0, 2, 0, 0, 0, 0],       // Em7
  '4:m9': [0, 2, 0, 0, 0, 2],       // Em9
  '4:7': [0, 2, 0, 1, 0, 0],        // E7
  '4:9': [0, 2, 0, 1, 0, 2],        // E9
  '5:maj': [1, 3, 3, 2, 1, 1],      // F
  '5:maj7': [-1, -1, 3, 2, 1, 0],   // Fmaj7
  '7:maj': [3, 2, 0, 0, 0, 3],      // G
  '7:add9': [3, 2, 0, 2, 0, 3],     // Gadd9
  '7:6': [3, 2, 0, 0, 0, 0],        // G6
  '7:7': [3, 2, 0, 0, 0, 1],        // G7
  '9:maj': [-1, 0, 2, 2, 2, 0],     // A
  '9:min': [-1, 0, 2, 2, 1, 0],     // Am
  '9:sus2': [-1, 0, 2, 2, 0, 0],    // Asus2
  '9:sus4': [-1, 0, 2, 2, 3, 0],    // Asus4
  '9:6': [-1, 0, 2, 2, 2, 2],       // A6
  '9:m6': [-1, 0, 2, 2, 1, 2],      // Am6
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
  sus2: [-1, 0, 2, 2, 0, 0],
  sus4: [-1, 0, 2, 2, 3, 0],
  '6': [-1, 0, 2, 2, 2, 2],
  m6: [-1, 0, 2, 2, 1, 2],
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
  sus4: [0, 2, 2, 2, 0, 0],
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
  sus2: [null, null, 0, 2, 3, 0],
};

// Fusion / Poly Pro: Extended 9th / 11th / 13th & Altered Dominant color grips (null = muted)
// NOTE: Altered dominants (7♯9, 7♭9, 7♯5, 7♭5, 7♯11, 7alt) are ONLY surfaced in Fusion / Poly Pro
// and are NEVER added to chord-detector.js templates so everyday songs stay clean.
const MOVABLE_FUSION_S5 = {
  maj7: [null, 0, -1, 1, 0, null],   // Maj9 (R-3-7-9)
  m7: [null, 0, -2, 0, 0, null],     // m9 (R-b3-b7-9)
  '7': [null, 0, -1, 0, 0, null],    // Dom9 (R-3-b7-9)
  m7b5: [null, 0, 1, 0, 1, null],    // m7b5
  mMaj7: [null, 0, -2, 1, 0, null],  // m(maj9)
  maj: [null, 0, -1, 2, 0, null],    // add9
  min: [null, 0, -2, 2, 0, null],    // m(add9)
  '7s9': [null, 0, -1, 0, 1, null],  // 7(#9) Hendrix
  '7b9': [null, 0, -1, 0, -1, null], // 7(b9)
  '7s5': [null, 0, -1, 0, null, 1],  // 7(#5) (R-3-b7-#5)
  '7b5': [null, 0, 1, 0, 2, null],   // 7(b5) (R-b5-b7-3)
  '7s11': [null, 0, 1, 0, 2, null],  // 7(#11) Lydian Dom (R-#11-b7-3)
  '7alt': [null, 0, -1, 0, 1, 1],    // 7alt (R-3-b7-#9-#5)
  m6: [null, 0, -2, -1, -2, null],   // m6 jazz grip
  // Direct extended qualities for Library & explicit chord rendering
  add9: [null, 0, -1, 2, 0, null],   // add9 (R-3-R-9)
  mAdd9: [null, 0, -2, 2, 0, null],  // m(add9) (R-b3-R-9)
  maj9: [null, 0, -1, 1, 0, null],   // Maj9 (R-3-7-9)
  m9: [null, 0, -2, 0, 0, null],     // m9 (R-b3-b7-9)
  '9': [null, 0, -1, 0, 0, 0],       // Dom9 (R-3-b7-9-5)
  mMaj9: [null, 0, -2, 1, 0, null],  // m(maj9) (R-b3-7-9)
  '11': [null, 0, 0, 0, 0, 0],       // Dom11 / 9sus4 (R-11-b7-9-5)
  m11: [null, 0, 0, 0, 1, null],     // m11 (R-11-b7-b3)
  '13': [null, 0, -1, 0, 2, 2],      // Dom13 (R-3-b7-3-13)
  maj13: [null, 0, -1, 1, 2, 2],     // Maj13 (R-3-7-3-13)
};

const MOVABLE_FUSION_S6 = {
  '7': [0, null, 0, 1, 2, null],     // Dom13 (R-b7-3-13)
  m7: [0, null, 0, 0, -2, null],     // m11 (R-b7-b3-11)
  maj7: [0, null, 1, 1, 2, null],    // Maj13 (R-7-3-13)
  '6': [0, null, -1, 1, 0, null],    // Maj6 jazz grip (R-6-3-5)
  m6: [0, null, -1, 0, 0, null],     // m6 gypsy-jazz grip (R-6-b3-5)
  '7s9': [0, null, 0, 1, null, 3],   // 7(#9) (R-b7-3-#9)
  '7b9': [0, null, 0, 1, null, 1],   // 7(b9) (R-b7-3-b9)
  '7s5': [0, null, 0, 1, 1, null],   // 7(#5) (R-b7-3-#5)
  '7b5': [0, null, 0, 1, -1, null],  // 7(b5) (R-b7-3-b5)
  '7s11': [0, null, 0, 1, -1, 0],    // 7(#11) (R-b7-3-#11-R)
  '7alt': [0, null, 0, 1, 1, 3],     // 7alt (R-b7-3-#5-#9)
  // Direct extended qualities (covers roots where S5 negative offset falls below open nut)
  add9: [0, 2, null, 1, 0, 2],       // add9 (R-5-3-5-9)
  mAdd9: [0, 2, null, 0, 0, 2],      // m(add9) (R-5-b3-5-9)
  maj9: [0, null, 1, 1, 0, 2],       // Maj9 (R-7-3-5-9)
  m9: [0, null, 0, 0, 0, 2],         // m9 (R-b7-b3-5-9)
  '9': [0, null, 0, 1, 0, 2],        // Dom9 (R-b7-3-5-9)
  mMaj9: [0, null, 1, 0, 0, 2],      // m(maj9) (R-7-b3-5-9)
  '11': [0, null, 0, 2, 0, 2],       // Dom11 (R-b7-11-5-9)
  m11: [0, null, 0, 0, -2, null],    // m11 (R-b7-b3-11)
  '13': [0, null, 0, 1, 2, null],    // Dom13 (R-b7-3-13)
  maj13: [0, null, 1, 1, 2, null],   // Maj13 (R-7-3-13)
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
  '7s9': { label: 'Alt ♯9', extra: [], suffix: '7(♯9)' },
  '7b9': { label: 'Alt ♭9', extra: [], suffix: '7(♭9)' },
  '7s5': { label: '7(♯5)', extra: [], suffix: '7(♯5)' },
  '7b5': { label: '7(♭5)', extra: [], suffix: '7(♭5)' },
  '7s11': { label: '7(♯11)', extra: [], suffix: '7(♯11)' },
  '7alt': { label: '7alt', extra: [], suffix: '7alt' },
  m6: { label: 'm6 Jazz', extra: [], suffix: 'm6' },
  add9: { label: 'add9', extra: [], suffix: 'add9' },
  mAdd9: { label: 'm(add9)', extra: [], suffix: 'm(add9)' },
  maj9: { label: 'Maj9', extra: [], suffix: 'maj9' },
  m9: { label: 'm9', extra: [], suffix: 'm9' },
  '9': { label: 'Dom9', extra: [], suffix: '9' },
  mMaj9: { label: 'm(maj9)', extra: [], suffix: 'm(maj9)' },
  '11': { label: 'Dom11', extra: [], suffix: '11' },
  m11: { label: 'm11', extra: [], suffix: 'm11' },
  '13': { label: 'Dom13', extra: [], suffix: '13' },
  maj13: { label: 'Maj13', extra: [], suffix: 'maj13' },
};

const FUSION_S6_META = {
  '7': { label: 'Dom13', extra: [9], suffix: '13' },
  m7: { label: 'm11', extra: [5], suffix: 'm11' },
  maj7: { label: 'Maj13', extra: [9], suffix: 'maj13' },
  '6': { label: '6th Jazz', extra: [], suffix: '6' },
  m6: { label: 'm6 Jazz', extra: [], suffix: 'm6' },
  '7s9': { label: 'Alt ♯9', extra: [], suffix: '7(♯9)' },
  '7b9': { label: 'Alt ♭9', extra: [], suffix: '7(♭9)' },
  '7s5': { label: '7(♯5)', extra: [], suffix: '7(♯5)' },
  '7b5': { label: '7(♭5)', extra: [], suffix: '7(♭5)' },
  '7s11': { label: '7(♯11)', extra: [], suffix: '7(♯11)' },
  '7alt': { label: '7alt', extra: [], suffix: '7alt' },
  add9: { label: 'add9 (6th)', extra: [], suffix: 'add9' },
  mAdd9: { label: 'm(add9) (6th)', extra: [], suffix: 'm(add9)' },
  maj9: { label: 'Maj9 (6th)', extra: [], suffix: 'maj9' },
  m9: { label: 'm9 (6th)', extra: [], suffix: 'm9' },
  '9': { label: 'Dom9 (6th)', extra: [], suffix: '9' },
  mMaj9: { label: 'm(maj9) (6th)', extra: [], suffix: 'm(maj9)' },
  '11': { label: 'Dom11 (6th)', extra: [], suffix: '11' },
  m11: { label: 'm11 (6th)', extra: [], suffix: 'm11' },
  '13': { label: 'Dom13 (6th)', extra: [], suffix: '13' },
  maj13: { label: 'Maj13 (6th)', extra: [], suffix: 'maj13' },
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
    if (MOVABLE_S6[quality]) {
      pushCandidate(applyLegacyShape(MOVABLE_S6[quality], r6 === 0 ? 12 : r6), 'E-Shape');
      if (r6 === 0) pushCandidate(applyLegacyShape(MOVABLE_S6[quality], 0), 'Open E');
    }
    if (MOVABLE_S5[quality]) {
      pushCandidate(applyLegacyShape(MOVABLE_S5[quality], r5 === 0 ? 12 : r5), 'A-Shape');
      if (r5 === 0) pushCandidate(applyLegacyShape(MOVABLE_S5[quality], 0), 'Open A');
    }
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
      pushCandidate(applyShape(MOVABLE_FUSION_S6[quality], r6 === 0 ? 0 : r6), meta.label, meta.extra, meta.suffix);
      if (r6 === 0) pushCandidate(applyShape(MOVABLE_FUSION_S6[quality], 12), meta.label, meta.extra, meta.suffix);
    }
    // Altered dominant color grips (7♯9, 7♭9, 7♯5, 7♭5, 7♯11, 7alt) — ONLY in Fusion / Poly Pro
    if (quality === '7') {
      const s6Root = r6 === 0 ? 12 : r6;
      pushCandidate(applyShape([null, 0, -1, 0, 1, null], r5), 'Alt ♯9', [3], '7(♯9)');
      pushCandidate(applyShape([null, 0, -1, 0, -1, null], r5), 'Alt ♭9', [1], '7(♭9)');
      pushCandidate(applyShape([0, null, 0, 1, 1, null], s6Root), 'Alt ♯5', [8], '7(♯5)');
      pushCandidate(applyShape([0, null, 0, 1, -1, null], s6Root), 'Alt ♭5', [6], '7(♭5)');
      pushCandidate(applyShape([0, null, 0, 1, -1, 0], s6Root), 'Lydian ♯11', [6], '7(♯11)');
      pushCandidate(applyShape([null, 0, -1, 0, 1, 1], r5), '7alt', [3, 8], '7alt');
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

  // Fallback guarantee: always return at least 1 voicing (including direct altered/extended/drop-2 lookup)
  if (!candidates.length) {
    tryDrop2();
    tryFusion();
    tryShells();
    tryBarres();
  }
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

/**
 * Build ergonomic 4-string Bass chord/arpeggio boxes ([E, A, D, G]) anchored on the main Root note
 * (solid circle) with surrounding chord tones (3rd, 5th, 7th, etc. rendered as dashed circles).
 */
export function buildBassVoicings(rootPc, quality) {
  const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.maj;
  const chordPcs = new Set(intervals.map((iv) => (rootPc + iv) % 12));
  const nonRootPcs = intervals.filter((iv) => iv !== 0).map((iv) => (rootPc + iv) % 12);
  const candidates = [];
  const seen = new Set();

  const buildAnchored = (rootStringIdx, rootFret, label) => {
    if (rootFret < 0 || rootFret > 11) return;
    const winStart = rootFret === 0 ? 0 : Math.max(1, rootFret - 1);
    const winEnd = Math.min(12, winStart + 3);
    const frets = [-1, -1, -1, -1];
    frets[rootStringIdx] = rootFret;
    const usedPcs = new Set([rootPc]);

    for (let s = rootStringIdx + 1; s < 4; s += 1) {
      const openMidi = OPEN_BASS_MIDIS_4_TO_1[s];
      let bestFret = -1;
      let bestScore = -Infinity;
      for (let f = winStart; f <= winEnd; f += 1) {
        const pc = (openMidi + f) % 12;
        if (!chordPcs.has(pc)) continue;
        let score = 0;
        if (nonRootPcs.includes(pc) && !usedPcs.has(pc)) score += 30;
        else if (pc !== rootPc) score += 15;
        else if (!usedPcs.has(pc)) score += 10;
        else score += 4;
        // Prefer closer frets to the root anchor
        score -= Math.abs(f - rootFret) * 1.5;
        if (score > bestScore) {
          bestScore = score;
          bestFret = f;
        }
      }
      if (bestFret >= 0) {
        frets[s] = bestFret;
        usedPcs.add((openMidi + bestFret) % 12);
      }
    }

    const played = frets.filter((f) => f > 0);
    const minFret = played.length ? Math.min(...played) : 0;
    const maxFret = played.length ? Math.max(...played) : 0;
    if (played.length && maxFret - minFret > 4) return;
    const midis = [];
    frets.forEach((f, idx) => {
      if (f >= 0) midis.push(OPEN_BASS_MIDIS_4_TO_1[idx] + f);
    });
    if (midis.length < 2) return;
    const key = frets.join(',');
    if (seen.has(key)) return;
    seen.add(key);

    candidates.push({
      frets,
      baseFret: maxFret <= 4 ? 1 : minFret,
      centerFret: played.length ? (minFret + maxFret) / 2 : 0,
      midis,
      chordPcs,
      rootPc,
      shapeRootPc: rootPc,
      isBass: true,
      stringCount: 4,
      positionLabel: label,
      voicingSuffix: QUALITY_SUFFIX[quality] ?? '',
    });
  };

  const rE = (rootPc - 4 + 12) % 12;
  const rA = (rootPc - 9 + 12) % 12;
  // Prefer lower, punchier bass root position first (E-string vs A-string)
  if (rE <= 5 || rE <= rA) {
    buildAnchored(0, rE, 'Bass E-Root');
    buildAnchored(1, rA, 'Bass A-Root');
  } else {
    buildAnchored(1, rA, 'Bass A-Root');
    buildAnchored(0, rE, 'Bass E-Root');
  }
  if (!candidates.length) {
    buildAnchored(0, rE === 0 ? 0 : Math.min(9, rE), 'Bass Root');
  }
  return candidates;
}

/**
 * Build ergonomic 4-course Mandolin voicings ([G, D, A, E]) using authentic open chords
 * plus a movable 4-course chord/chop solver across all 12 keys & 32 chord qualities.
 */
export function buildMandolinVoicings(rootPc, quality) {
  const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.maj;
  const chordPcs = new Set(intervals.map((iv) => (rootPc + iv) % 12));
  const candidates = [];
  const seen = new Set();

  const pushMando = (frets, label) => {
    if (!frets || frets.length !== 4) return;
    const played = frets.filter((f) => f > 0);
    const minFret = played.length ? Math.min(...played) : 0;
    const maxFret = played.length ? Math.max(...played) : 0;
    if (played.length && maxFret - minFret > 5) return;
    const midis = [];
    const coveredPcs = new Set();
    for (let i = 0; i < 4; i += 1) {
      const f = frets[i];
      if (f < -1 || f > 12) return;
      if (f >= 0) {
        const m = OPEN_MANDOLIN_MIDIS_4_TO_1[i] + f;
        const pc = m % 12;
        if (!chordPcs.has(pc)) return;
        midis.push(m);
        coveredPcs.add(pc);
      }
    }
    if (midis.length < 3 || !coveredPcs.has(rootPc)) return;
    const key = frets.join(',');
    if (seen.has(key)) return;
    seen.add(key);

    candidates.push({
      frets: [...frets],
      baseFret: maxFret <= 4 ? 1 : minFret,
      centerFret: played.length ? (minFret + maxFret) / 2 : 0,
      midis,
      chordPcs,
      rootPc,
      shapeRootPc: rootPc,
      isBass: false,
      isMandolin: true,
      stringCount: 4,
      positionLabel: label,
      voicingSuffix: QUALITY_SUFFIX[quality] ?? '',
    });
  };

  // 1. Check authentic open mandolin chords first
  const openKey = `${rootPc}:${quality}`;
  if (OPEN_MANDOLIN_VOICINGS[openKey]) {
    pushMando(OPEN_MANDOLIN_VOICINGS[openKey], 'Mando Open');
  }

  // 2. Search ergonomic 4-fret windows (and 5-fret chop windows) for full 4-course grips
  const essentialPcs = intervals.slice(0, 4).map((iv) => (rootPc + iv) % 12);
  const scored = [];
  for (let winStart = 0; winStart <= 8; winStart += 1) {
    const winEnd = Math.min(12, winStart + 4);
    const perCourse = OPEN_MANDOLIN_MIDIS_4_TO_1.map((openMidi) => {
      const opts = [];
      // Always allow open course 0 in low window
      if (winStart === 0 && chordPcs.has(openMidi % 12)) opts.push(0);
      for (let f = Math.max(1, winStart); f <= winEnd; f += 1) {
        if (chordPcs.has((openMidi + f) % 12)) opts.push(f);
      }
      if (!opts.length) opts.push(-1);
      return opts;
    });

    for (const f0 of perCourse[0]) {
      for (const f1 of perCourse[1]) {
        for (const f2 of perCourse[2]) {
          for (const f3 of perCourse[3]) {
            const frets = [f0, f1, f2, f3];
            const activeCount = frets.filter((f) => f >= 0).length;
            if (activeCount < 3) continue;
            const played = frets.filter((f) => f > 0);
            const span = played.length ? Math.max(...played) - Math.min(...played) : 0;
            if (span > 4) continue;
            const pcs = new Set();
            frets.forEach((f, i) => {
              if (f >= 0) pcs.add((OPEN_MANDOLIN_MIDIS_4_TO_1[i] + f) % 12);
            });
            if (!pcs.has(rootPc)) continue;
            const essentialHits = essentialPcs.filter((pc) => pcs.has(pc)).length;
            const avgFret = played.length ? played.reduce((a, b) => a + b, 0) / played.length : 0;
            const rootInBass = (f0 >= 0 && (OPEN_MANDOLIN_MIDIS_4_TO_1[0] + f0) % 12 === rootPc) ? 1 : 0;
            const score = essentialHits * 25 + activeCount * 8 + rootInBass * 5 - span * 3 - avgFret * 1.4;
            scored.push({ frets, score, isOpen: frets.includes(0) });
          }
        }
      }
    }
  }
  scored.sort((a, b) => b.score - a.score);
  for (const item of scored) {
    if (candidates.length >= 3) break;
    pushMando(item.frets, item.isOpen ? 'Mando Open' : 'Mando Chop');
  }

  return candidates;
}

/**
 * Build ergonomic Open-G Banjo 4-fretted-string voicings ([D3, G3, B3, D4]) using authentic
 * bluegrass/clawhammer shapes + a movable 4-string chord solver across all 12 keys & 32 qualities.
 */
export function buildBanjoVoicings(rootPc, quality) {
  const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.maj;
  const chordPcs = new Set(intervals.map((iv) => (rootPc + iv) % 12));
  const candidates = [];
  const seen = new Set();

  const pushBanjo = (frets, label) => {
    if (!frets || frets.length !== 4) return;
    const played = frets.filter((f) => f > 0);
    const minFret = played.length ? Math.min(...played) : 0;
    const maxFret = played.length ? Math.max(...played) : 0;
    if (played.length && maxFret - minFret > 4) return;
    const midis = [];
    const coveredPcs = new Set();
    for (let i = 0; i < 4; i += 1) {
      const f = frets[i];
      if (f < -1 || f > 12) return;
      if (f >= 0) {
        const m = OPEN_BANJO_MIDIS_4_TO_1[i] + f;
        const pc = m % 12;
        if (!chordPcs.has(pc)) return;
        midis.push(m);
        coveredPcs.add(pc);
      }
    }
    if (midis.length < 3 || !coveredPcs.has(rootPc)) return;
    const key = frets.join(',');
    if (seen.has(key)) return;
    seen.add(key);

    candidates.push({
      frets: [...frets],
      baseFret: maxFret <= 4 ? 1 : minFret,
      centerFret: played.length ? (minFret + maxFret) / 2 : 0,
      midis,
      chordPcs,
      rootPc,
      shapeRootPc: rootPc,
      isBass: false,
      isMandolin: false,
      isBanjo: true,
      stringCount: 4,
      positionLabel: label,
      voicingSuffix: QUALITY_SUFFIX[quality] ?? '',
    });
  };

  const openKey = `${rootPc}:${quality}`;
  if (OPEN_BANJO_VOICINGS[openKey]) {
    pushBanjo(OPEN_BANJO_VOICINGS[openKey], 'Banjo Open G');
  }

  const essentialPcs = intervals.slice(0, 4).map((iv) => (rootPc + iv) % 12);
  const scored = [];
  for (let winStart = 0; winStart <= 8; winStart += 1) {
    const winEnd = Math.min(12, winStart + 4);
    const perString = OPEN_BANJO_MIDIS_4_TO_1.map((openMidi) => {
      const opts = [];
      if (winStart === 0 && chordPcs.has(openMidi % 12)) opts.push(0);
      for (let f = Math.max(1, winStart); f <= winEnd; f += 1) {
        if (chordPcs.has((openMidi + f) % 12)) opts.push(f);
      }
      if (!opts.length) opts.push(-1);
      return opts;
    });

    for (const f0 of perString[0]) {
      for (const f1 of perString[1]) {
        for (const f2 of perString[2]) {
          for (const f3 of perString[3]) {
            const frets = [f0, f1, f2, f3];
            const activeCount = frets.filter((f) => f >= 0).length;
            if (activeCount < 3) continue;
            const played = frets.filter((f) => f > 0);
            const span = played.length ? Math.max(...played) - Math.min(...played) : 0;
            if (span > 4) continue;
            const pcs = new Set();
            frets.forEach((f, i) => {
              if (f >= 0) pcs.add((OPEN_BANJO_MIDIS_4_TO_1[i] + f) % 12);
            });
            if (!pcs.has(rootPc)) continue;
            const essentialHits = essentialPcs.filter((pc) => pcs.has(pc)).length;
            const avgFret = played.length ? played.reduce((a, b) => a + b, 0) / played.length : 0;
            const rootInBass = (f0 >= 0 && (OPEN_BANJO_MIDIS_4_TO_1[0] + f0) % 12 === rootPc) ? 1 : 0;
            const score = essentialHits * 25 + activeCount * 8 + rootInBass * 5 - span * 3 - avgFret * 1.4;
            scored.push({ frets, score, isOpen: frets.includes(0) });
          }
        }
      }
    }
  }
  scored.sort((a, b) => b.score - a.score);
  for (const item of scored) {
    if (candidates.length >= 3) break;
    pushBanjo(item.frets, item.isOpen ? 'Banjo Open' : 'Banjo Movable');
  }

  return candidates;
}

/**
 * Build ergonomic 4-string High-G Ukulele voicings ([G4, C4, E4, A4]) using authentic open chords
 * plus a movable 4-string chord solver across all 12 keys & 32 chord qualities.
 */
export function buildUkuleleVoicings(rootPc, quality) {
  const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.maj;
  const chordPcs = new Set(intervals.map((iv) => (rootPc + iv) % 12));
  const candidates = [];
  const seen = new Set();

  const pushUke = (frets, label) => {
    if (!frets || frets.length !== 4) return;
    const played = frets.filter((f) => f > 0);
    const minFret = played.length ? Math.min(...played) : 0;
    const maxFret = played.length ? Math.max(...played) : 0;
    if (played.length && maxFret - minFret > 4) return;
    const midis = [];
    const coveredPcs = new Set();
    for (let i = 0; i < 4; i += 1) {
      const f = frets[i];
      if (f < -1 || f > 12) return;
      if (f >= 0) {
        const m = OPEN_UKULELE_MIDIS_4_TO_1[i] + f;
        const pc = m % 12;
        if (!chordPcs.has(pc)) return;
        midis.push(m);
        coveredPcs.add(pc);
      }
    }
    if (midis.length < 3 || !coveredPcs.has(rootPc)) return;
    const key = frets.join(',');
    if (seen.has(key)) return;
    seen.add(key);

    candidates.push({
      frets: [...frets],
      baseFret: maxFret <= 4 ? 1 : minFret,
      centerFret: played.length ? (minFret + maxFret) / 2 : 0,
      midis,
      chordPcs,
      rootPc,
      shapeRootPc: rootPc,
      isBass: false,
      isMandolin: false,
      isBanjo: false,
      isUkulele: true,
      stringCount: 4,
      positionLabel: label,
      voicingSuffix: QUALITY_SUFFIX[quality] ?? '',
    });
  };

  const openKey = `${rootPc}:${quality}`;
  if (OPEN_UKULELE_VOICINGS[openKey]) {
    pushUke(OPEN_UKULELE_VOICINGS[openKey], 'Uke Open');
  }

  const essentialPcs = intervals.slice(0, 4).map((iv) => (rootPc + iv) % 12);
  const scored = [];
  for (let winStart = 0; winStart <= 8; winStart += 1) {
    const winEnd = Math.min(12, winStart + 4);
    const perString = OPEN_UKULELE_MIDIS_4_TO_1.map((openMidi) => {
      const opts = [];
      if (winStart === 0 && chordPcs.has(openMidi % 12)) opts.push(0);
      for (let f = Math.max(1, winStart); f <= winEnd; f += 1) {
        if (chordPcs.has((openMidi + f) % 12)) opts.push(f);
      }
      if (!opts.length) opts.push(-1);
      return opts;
    });

    for (const f0 of perString[0]) {
      for (const f1 of perString[1]) {
        for (const f2 of perString[2]) {
          for (const f3 of perString[3]) {
            const frets = [f0, f1, f2, f3];
            const activeCount = frets.filter((f) => f >= 0).length;
            if (activeCount < 3) continue;
            const played = frets.filter((f) => f > 0);
            const span = played.length ? Math.max(...played) - Math.min(...played) : 0;
            if (span > 4) continue;
            const pcs = new Set();
            frets.forEach((f, i) => {
              if (f >= 0) pcs.add((OPEN_UKULELE_MIDIS_4_TO_1[i] + f) % 12);
            });
            if (!pcs.has(rootPc)) continue;
            const essentialHits = essentialPcs.filter((pc) => pcs.has(pc)).length;
            const avgFret = played.length ? played.reduce((a, b) => a + b, 0) / played.length : 0;
            const openBonus = frets.filter((f) => f === 0).length * 2.5;
            const score = essentialHits * 25 + activeCount * 8 + openBonus - span * 3 - avgFret * 1.4;
            scored.push({ frets, score, isOpen: frets.includes(0) });
          }
        }
      }
    }
  }
  scored.sort((a, b) => b.score - a.score);
  for (const item of scored) {
    if (candidates.length >= 3) break;
    pushUke(item.frets, item.isOpen ? 'Uke Open' : 'Uke Movable');
  }

  return candidates;
}

/**
 * Build idiomatic close-position & inverted Piano chord voicings (C3..C5 concert pitch).
 */
export function buildPianoVoicings(rootPc, quality = 'maj') {
  const normRoot = ((Math.round(Number(rootPc) || 0) % 12) + 12) % 12;
  const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.maj;
  const chordPcs = new Set(intervals.map((iv) => (normRoot + iv) % 12));
  const suffix = QUALITY_SUFFIX[quality] ?? '';

  // Base root in C3..B3 (MIDI 48..59) so 9ths/11ths/13ths stay comfortably within C3..C5
  const baseRootMidi = 48 + normRoot;
  const rootMidis = [];
  for (let i = 0; i < intervals.length; i += 1) {
    let m = baseRootMidi + intervals[i];
    if (i > 0 && m <= rootMidis[rootMidis.length - 1]) {
      while (m <= rootMidis[rootMidis.length - 1]) m += 12;
    }
    if (m <= 76) rootMidis.push(m);
  }
  if (!rootMidis.length) rootMidis.push(baseRootMidi);

  const makeVoicing = (midis, label) => ({
    frets: [],
    baseFret: 1,
    centerFret: 0,
    midis: [...midis].sort((a, b) => a - b),
    chordPcs: new Set(chordPcs),
    rootPc: normRoot,
    shapeRootPc: normRoot,
    isBass: false,
    isMandolin: false,
    isBanjo: false,
    isUkulele: false,
    isPiano: true,
    stringCount: 0,
    positionLabel: label,
    voicingSuffix: suffix,
  });

  const voicings = [makeVoicing(rootMidis, 'Piano Root')];
  if (rootMidis.length >= 3) {
    const inv1 = [...rootMidis.slice(1), rootMidis[0] + 12].filter((m) => m <= 76);
    if (inv1.length >= 2) voicings.push(makeVoicing(inv1, 'Piano 1st Inv'));
  }
  const upperRoot = normRoot <= 7 ? 60 + normRoot : 48 + normRoot;
  const upperMidis = intervals.map((iv) => upperRoot + iv).filter((m) => m <= 76);
  if (upperMidis.length >= 2 && upperMidis.join(',') !== rootMidis.join(',')) {
    voicings.push(makeVoicing(upperMidis, 'Piano Upper'));
  }
  return voicings;
}

export function getDiatonicChords(ctx, voicingStyle = 'triads', options = {}) {
  const {
    difficulty = 'beginner',
    positionOverrides = {},
    voiceLeadCenter = null,
    capo = 0,
  } = options;
  const instrument = options.instrument || ctx?.instrument || 'guitar';
  const colorRule = options.colorRule || ctx?.colorRule || 'classic';
  const isBass = instrument === 'bass';
  const isMandolin = instrument === 'mandolin';
  const isBanjo = instrument === 'banjo';
  const isUkulele = instrument === 'ukulele';
  const isPiano = instrument === 'piano';
  const safeCapo = isPiano ? 0 : Math.max(0, Math.min(7, Math.round(Number(capo) || 0)));
  const shapeCtx = (safeCapo > 0 && ctx?.key?.id)
    ? getCapoKeyContext(ctx.key.id, ctx.focusMode, safeCapo, instrument, { colorRule })
    : ctx;
  const modeSpec = MODE_CHORD_SPECS[ctx.focusMode] || MODE_CHORD_SPECS.major;
  const activeFuncs = (colorRule === 'halfstep' && HALF_STEP_CHORD_FUNCS[ctx.focusMode])
    ? HALF_STEP_CHORD_FUNCS[ctx.focusMode]
    : modeSpec.funcs;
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

    const func = activeFuncs[idx] || modeSpec.funcs[idx];
    const rawVoicings = isPiano
      ? buildPianoVoicings(shapeRootPc, item.quality)
      : (isBass
        ? buildBassVoicings(shapeRootPc, item.quality)
        : (isMandolin
          ? buildMandolinVoicings(shapeRootPc, item.quality)
          : (isBanjo
            ? buildBanjoVoicings(shapeRootPc, item.quality)
            : (isUkulele
              ? buildUkuleleVoicings(shapeRootPc, item.quality)
              : buildGuitarVoicings(shapeRootPc, item.quality, difficulty)))));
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

    const hasModalColorTone = Number.isInteger(ctx?.signaturePc)
      && Boolean(voicing?.chordPcs?.has(ctx.signaturePc));

    return {
      degreeIndex: idx,
      roman: item.roman,
      quality: item.quality,
      func,
      symbol,
      soundingSymbol,
      capo: safeCapo,
      hasModalColorTone,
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
  if (focusMode === 'doubleHarmonicMajor') {
    return [
      { id: 'misirlou', label: 'Byzantine / Misirlou (I – ♭II – I – ♭II)', degrees: [0, 1, 0, 1] },
      { id: 'arabicCadence', label: 'Arabic Cadence (I – ♭II – iii – ♭II)', degrees: [0, 1, 2, 1] },
      { id: 'exoticDrama', label: 'Exotic Drama (I – iv – ♭II – I)', degrees: [0, 3, 1, 0] },
    ];
  }
  if (focusMode === 'pelog') {
    return [
      { id: 'gamelanDrift', label: 'Gamelan Drift (i – ♭VI – ♭II – i)', degrees: [0, 4, 1, 0] },
      { id: 'balinesePulse', label: 'Balinese Pulse (i – ♭II – i – ♭III)', degrees: [0, 1, 0, 2] },
      { id: 'shadowDrone', label: 'Shadow Drone (i – ♭VI – v – ♭II)', degrees: [0, 4, 3, 1] },
    ];
  }
  if (focusMode === 'hirajoshi') {
    return [
      { id: 'kotoEcho', label: 'Koto Echo (i – ♭VI – v – i)', degrees: [0, 4, 3, 0] },
      { id: 'nightGarden', label: 'Night Garden (i – ♭III – ♭VI – i)', degrees: [0, 2, 4, 0] },
    ];
  }
  if (focusMode === 'sakura') {
    return [
      { id: 'sakuraBlossom', label: 'Sakura Blossom (i – ♭II – iv – i)', degrees: [0, 1, 2, 0] },
      { id: 'miyakoFlow', label: 'Miyako Flow (i – ♭VI – ♭II – i)', degrees: [0, 4, 1, 0] },
    ];
  }
  if (focusMode === 'insen') {
    return [
      { id: 'insenMist', label: 'Insen Mist (i – ♭VII – ♭II – i)', degrees: [0, 4, 1, 0] },
      { id: 'zenPulse', label: 'Zen Pulse (i – iv – ♭II – i)', degrees: [0, 2, 1, 0] },
    ];
  }
  if (focusMode === 'iwato') {
    return [
      { id: 'iwatoShadow', label: 'Iwato Shadow (i° – ♭II – iv – i°)', degrees: [0, 1, 2, 0] },
      { id: 'tritoneMist', label: 'Tritone Mist (i° – ♭V – ♭II – i°)', degrees: [0, 3, 1, 0] },
    ];
  }
  if (focusMode === 'yo') {
    return [
      { id: 'yoFestival', label: 'Yo Folk (I – IV – V – I)', degrees: [0, 2, 3, 0] },
      { id: 'mountainAir', label: 'Mountain Air (I – ii – vi – IV)', degrees: [0, 1, 4, 2] },
    ];
  }
  if (focusMode === 'ragaZeelaf') {
    return [
      { id: 'zeelafDrone', label: 'Zeelaf Drone (I – iv – I – ♭VI+)', degrees: [0, 2, 0, 4] },
      { id: 'hindustaniLift', label: 'Hindustani Lift (I – iv – V – I)', degrees: [0, 2, 3, 0] },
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
 * Render a crisp compact 6-string (Guitar) or 4-string (Bass) mini chord-box SVG diagram.
 * In 4-string Bass mode, the main Root note renders as a solid circle and all other chord tones
 * render as dashed circles.
 */
export function renderMiniChordSVG(chord) {
  if (chord?.isPiano) {
    return renderMiniPianoChordSVG(chord);
  }
  const isMandolin = Boolean(chord?.isMandolin);
  const isBanjo = Boolean(chord?.isBanjo);
  const isUkulele = Boolean(chord?.isUkulele);
  const isBass = Boolean(chord?.isBass) || (!isMandolin && !isBanjo && !isUkulele && Array.isArray(chord?.frets) && chord.frets.length === 4);
  const isFourCourse = isBass || isMandolin || isBanjo || isUkulele;
  const stringCount = isFourCourse ? 4 : 6;
  const w = 102;
  const h = 76;
  const left = isFourCourse ? 30 : 31;
  const top = 16;
  const colGap = isFourCourse ? 17.5 : 11.5;
  const rowGap = 13;
  const right = left + colGap * (stringCount - 1);
  const bottom = top + rowGap * 4;

  const svg = svgEl('svg', {
    class: `mini-chord-svg func-${chord.func}${isBass ? ' is-bass-chord' : ''}${isMandolin ? ' is-mandolin-chord' : ''}${isBanjo ? ' is-banjo-chord' : ''}${isUkulele ? ' is-ukulele-chord' : ''}`,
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
  // Vertical string lines (Guitar: s6->s1, Bass: E A D G wound, Mandolin: G D A E paired courses)
  for (let s = 0; s < stringCount; s += 1) {
    const x = left + s * colGap;
    if (isMandolin) {
      svg.appendChild(svgEl('line', {
        x1: x - 1.0,
        y1: top,
        x2: x - 1.0,
        y2: bottom,
        class: 'mc-grid mc-mandolin-course',
      }));
      svg.appendChild(svgEl('line', {
        x1: x + 1.0,
        y1: top,
        x2: x + 1.0,
        y2: bottom,
        class: 'mc-grid mc-mandolin-course',
      }));
    } else {
      const strokeWidth = isBass ? (2.1 - s * 0.32).toFixed(2) : null;
      svg.appendChild(svgEl('line', {
        x1: x,
        y1: top,
        x2: x,
        y2: bottom,
        class: isBass ? 'mc-grid mc-bass-string' : 'mc-grid',
        'stroke-width': strokeWidth,
      }));
    }
  }

  const shapeRootPc = Number.isFinite(chord.shapeRootPc) ? chord.shapeRootPc : chord.rootPc;

  // X / O markers & fretted dots
  chord.frets.forEach((f, idx) => {
    const x = left + idx * colGap;
    const isBassRoot = isBass && f >= 0 && idx < 4
      && ((OPEN_BASS_MIDIS_4_TO_1[idx] + f) % 12 === shapeRootPc);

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
        r: isBass ? (isBassRoot ? 3.5 : 3.2) : 3.1,
        class: isBass ? (isBassRoot ? 'mc-open is-bass-root' : 'mc-open is-bass-tone') : 'mc-open',
        'stroke-dasharray': (isBass && !isBassRoot) ? '2.2 1.6' : null,
      }));
    } else {
      const rel = f - chord.baseFret + 1;
      if (rel >= 1 && rel <= 4) {
        const cy = top + (rel - 0.5) * rowGap;
        svg.appendChild(svgEl('circle', {
          cx: x,
          cy,
          r: isBass ? (isBassRoot ? 4.9 : 4.5) : 4.1,
          class: isBass ? (isBassRoot ? 'mc-dot is-bass-root' : 'mc-dot is-bass-tone') : 'mc-dot',
          'stroke-dasharray': (isBass && !isBassRoot) ? '3.1 2.1' : null,
        }));
      }
    }
  });

  return svg;
}

const MINI_PIANO_WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
const MINI_PIANO_BLACK_OFFSETS = [
  { pc: 1, afterWhite: 0 },
  { pc: 3, afterWhite: 1 },
  { pc: 6, afterWhite: 3 },
  { pc: 8, afterWhite: 4 },
  { pc: 10, afterWhite: 5 },
];

/**
 * Render a crisp compact 2-octave mini Piano chord keyboard SVG.
 * Highlights active chord keys in functional harmony color with a solid root dot.
 */
function renderMiniPianoChordSVG(chord) {
  const w = 116;
  const h = 68;
  const padX = 5;
  const padY = 8;
  const whiteCount = 14; // 2 octaves (C..B x 2)
  const keyW = (w - padX * 2) / whiteCount;
  const whiteH = h - padY * 2;
  const blackW = keyW * 0.66;
  const blackH = whiteH * 0.6;

  const rawMidis = Array.isArray(chord?.midis) && chord.midis.length
    ? chord.midis.map((m) => Math.round(Number(m))).filter((m) => Number.isFinite(m))
    : [];
  const rootPc = Number.isFinite(chord?.rootPc) ? ((Math.round(chord.rootPc) % 12) + 12) % 12 : 0;
  const chordPcs = chord?.chordPcs instanceof Set
    ? chord.chordPcs
    : new Set(Array.isArray(chord?.chordPcs) ? chord.chordPcs : [rootPc]);

  const minMidi = rawMidis.length ? Math.min(...rawMidis) : (48 + rootPc);
  const baseOctaveMidi = Math.floor(minMidi / 12) * 12;
  const activeMidis = new Set(
    rawMidis.length
      ? rawMidis.map((m) => {
        let shifted = m;
        while (shifted < baseOctaveMidi) shifted += 12;
        while (shifted >= baseOctaveMidi + 24) shifted -= 12;
        return shifted;
      })
      : [...chordPcs].map((pc) => {
        const diff = (pc - rootPc + 12) % 12;
        return baseOctaveMidi + rootPc + diff;
      })
  );

  const svg = svgEl('svg', {
    class: `mini-chord-svg mini-piano-svg func-${chord.func || 'tonic'} is-piano-chord`,
    viewBox: `0 0 ${w} ${h}`,
    'aria-hidden': 'true',
  });

  // Outer piano frame
  svg.appendChild(svgEl('rect', {
    x: padX - 1,
    y: padY - 1,
    width: w - padX * 2 + 2,
    height: whiteH + 2,
    rx: 3,
    class: 'mp-frame',
  }));

  // Draw 14 white keys first
  for (let oct = 0; oct < 2; oct += 1) {
    for (let wi = 0; wi < 7; wi += 1) {
      const idx = oct * 7 + wi;
      const pc = MINI_PIANO_WHITE_PCS[wi];
      const midi = baseOctaveMidi + oct * 12 + pc;
      const isPressed = activeMidis.has(midi);
      const isRoot = isPressed && pc === rootPc;
      const x = padX + idx * keyW;
      svg.appendChild(svgEl('rect', {
        x,
        y: padY,
        width: keyW,
        height: whiteH,
        rx: 1.2,
        class: `mp-white-key${isPressed ? ' is-pressed' : ''}${isRoot ? ' is-root-key' : ''}`,
      }));
      if (isPressed) {
        svg.appendChild(svgEl('circle', {
          cx: x + keyW / 2,
          cy: padY + whiteH - 8,
          r: isRoot ? 3.2 : 2.6,
          class: `mc-dot${isRoot ? ' is-piano-root' : ' is-piano-tone'}`,
        }));
      }
    }
  }

  // Draw 10 black keys on top
  for (let oct = 0; oct < 2; oct += 1) {
    for (const bk of MINI_PIANO_BLACK_OFFSETS) {
      const midi = baseOctaveMidi + oct * 12 + bk.pc;
      const isPressed = activeMidis.has(midi);
      const isRoot = isPressed && bk.pc === rootPc;
      const x = padX + (oct * 7 + bk.afterWhite + 1) * keyW - blackW / 2;
      svg.appendChild(svgEl('rect', {
        x,
        y: padY,
        width: blackW,
        height: blackH,
        rx: 1.1,
        class: `mp-black-key${isPressed ? ' is-pressed' : ''}${isRoot ? ' is-root-key' : ''}`,
      }));
      if (isPressed) {
        svg.appendChild(svgEl('circle', {
          cx: x + blackW / 2,
          cy: padY + blackH - 6.5,
          r: isRoot ? 2.7 : 2.2,
          class: `mc-dot${isRoot ? ' is-piano-root' : ' is-piano-tone'}`,
        }));
      }
    }
  }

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

function buildChordToneNames(chordPcs, ctx, useFlats = false, rootDisplay = null, quality = null) {
  if (rootDisplay && quality && CHORD_INTERVALS[quality]) {
    return spellChordTonesTertian(rootDisplay, quality, CHORD_INTERVALS[quality]);
  }
  const pcs = chordPcs instanceof Set ? [...chordPcs] : (Array.isArray(chordPcs) ? chordPcs : []);
  const names = [];
  const seen = new Set();
  for (const rawPc of pcs) {
    const n = Number(rawPc);
    if (!Number.isFinite(n)) continue;
    const pc = ((Math.round(n) % 12) + 12) % 12;
    if (seen.has(pc)) continue;
    seen.add(pc);
    if (ctx?.pcMap?.has(pc)) {
      names.push(spellPitch(60 + pc, ctx).display);
    } else if (ctx?.key?.sigType === 'flat' || useFlats) {
      names.push(FLAT_NAMES[pc]);
    } else if (ctx?.key?.sigType === 'sharp') {
      names.push(SHARP_NAMES[pc]);
    } else {
      names.push(spellPitch(60 + pc, ctx).display);
    }
  }
  return names;
}

/**
 * Attach a playable guitar/bass voicing (frets / baseFret / midis / degreeIndex) to a detected chord.
 * Never mutates the caller's `raw` object; preserves `rawQuality` / `rawSymbol` / `rawChordToneNames`
 * metadata cleanly and always recomputes `chordToneNames` from the active voicing's `chordPcs`.
 */
export function ensurePlayableChord(raw, ctx, options = {}) {
  if (!raw) return null;
  const { difficulty = 'beginner', voicingStyle = 'triads', capo = 0 } = options;
  const instrument = options.instrument || ctx?.instrument || 'guitar';
  const isBass = instrument === 'bass';
  const isMandolin = instrument === 'mandolin';
  const isBanjo = instrument === 'banjo';
  const isUkulele = instrument === 'ukulele';
  const isPiano = instrument === 'piano';
  const expectedStrings = isPiano ? 0 : ((isBass || isMandolin || isBanjo || isUkulele) ? 4 : 6);
  const safeCapo = isPiano ? 0 : Math.max(0, Math.min(7, Math.round(Number(capo) || 0)));
  const rawQuality = raw.rawQuality || raw.quality || 'maj';
  const quality = rawQuality;
  const soundingRootPc = Number.isFinite(raw.soundingRootPc)
    ? raw.soundingRootPc
    : (Number.isFinite(raw.rootPc) ? raw.rootPc : 0);
  const shapeRootPc = ((soundingRootPc - safeCapo) % 12 + 12) % 12;
  const rawSymbol = raw.rawSymbol || raw.soundingSymbol || raw.symbol || '';
  const useFlats = ctx?.key?.sigType === 'flat'
    || (ctx?.key?.sigType !== 'sharp' && /[b♭]/.test(String(rawSymbol)));
  const rawChordPcs = normalizeChordPcs(raw.rawChordPcs ?? raw.chordPcs, soundingRootPc, rawQuality);
  const soundingRootDisplay = extractRootFromSymbol(rawSymbol, soundingRootPc, useFlats);
  const rawChordToneNames = Array.isArray(raw.rawChordToneNames) && raw.rawChordToneNames.length
    ? [...raw.rawChordToneNames]
    : (Array.isArray(raw.chordToneNames) && raw.chordToneNames.length
      ? [...raw.chordToneNames]
      : buildChordToneNames(rawChordPcs, ctx, useFlats, soundingRootDisplay, rawQuality));
  const chordPcs = new Set(rawChordPcs);
  const shapeCtx = (safeCapo > 0 && ctx?.key?.id)
    ? getCapoKeyContext(ctx.key.id, ctx.focusMode, safeCapo, instrument)
    : ctx;
  const shapeUseFlats = shapeCtx?.key?.sigType === 'flat';
  const shapeRootDisplay = safeCapo > 0
    ? (shapeUseFlats ? FLAT_NAMES : SHARP_NAMES)[shapeRootPc]
    : soundingRootDisplay;
  const preservedMeta = {
    rawQuality,
    rawSymbol,
    rawChordPcs: [...rawChordPcs],
    rawChordToneNames: [...rawChordToneNames],
  };

  // Only reuse cached frets if they were already voiced for the CURRENT difficulty tier, capo fret, AND instrument
  if (
    raw.voicedForDifficulty === difficulty
    && (raw.voicedForCapo ?? 0) === safeCapo
    && (raw.voicedForInstrument || 'guitar') === instrument
    && (raw.voicedForStyle || voicingStyle) === voicingStyle
    && Array.isArray(raw.frets)
    && raw.frets.length === expectedStrings
    && Number.isFinite(raw.baseFret)
  ) {
    const activePcs = normalizeChordPcs(raw.chordPcs, soundingRootPc, raw.quality || quality);
    return {
      ...raw,
      ...preservedMeta,
      rootPc: soundingRootPc,
      soundingRootPc,
      shapeRootPc,
      capo: safeCapo,
      isBass,
      isMandolin,
      isBanjo,
      isUkulele,
      isPiano,
      stringCount: expectedStrings,
      quality: raw.quality || quality,
      chordPcs: new Set(activePcs),
      chordToneNames: buildChordToneNames(activePcs, ctx, useFlats, soundingRootDisplay, raw.quality || quality),
      frets: [...raw.frets],
      midis: Array.isArray(raw.midis) ? [...raw.midis] : raw.midis,
      baseFret: raw.baseFret,
    };
  }

  if (ctx) {
    const pool = [
      ...getDiatonicChords(ctx, voicingStyle, { difficulty, capo: safeCapo, instrument }),
      ...(voicingStyle === 'triads' ? getDiatonicChords(ctx, 'jazz7', { difficulty, capo: safeCapo, instrument }) : []),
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
      const activeChordPcs = new Set(match.chordPcs || chordPcs);
      const recomputedToneNames = buildChordToneNames(activeChordPcs, ctx, useFlats, soundingRootDisplay, match.quality);
      return {
        ...raw,
        ...preservedMeta,
        rootPc: soundingRootPc,
        soundingRootPc,
        shapeRootPc,
        capo: safeCapo,
        isBass,
        isMandolin,
        isBanjo,
        isUkulele,
        isPiano,
        stringCount: expectedStrings,
        quality: match.quality,
        chordPcs: activeChordPcs,
        frets: [...match.frets],
        baseFret: match.baseFret,
        midis: Array.isArray(match.midis) ? [...match.midis] : match.midis,
        degreeIndex: match.degreeIndex,
        positionLabel: match.positionLabel,
        voicingSuffix: suffix,
        voicedForDifficulty: difficulty,
        voicedForStyle: voicingStyle,
        voicedForCapo: safeCapo,
        voicedForInstrument: instrument,
        roman: raw.roman && raw.roman !== 'chr' ? raw.roman : match.roman,
        func: raw.func || match.func,
        symbol: displaySymbol,
        soundingSymbol: soundingSym,
        chordToneNames: recomputedToneNames.length ? recomputedToneNames : [...rawChordToneNames],
      };
    }
  }

  const voicings = isPiano
    ? buildPianoVoicings(shapeRootPc, quality)
    : (isBass
      ? buildBassVoicings(shapeRootPc, quality)
      : (isMandolin
        ? buildMandolinVoicings(shapeRootPc, quality)
        : (isBanjo
          ? buildBanjoVoicings(shapeRootPc, quality)
          : (isUkulele
            ? buildUkuleleVoicings(shapeRootPc, quality)
            : buildGuitarVoicings(shapeRootPc, quality, difficulty)))));
  const voicing = voicings[0];
  if (!voicing) {
    return {
      ...raw,
      ...preservedMeta,
      rootPc: soundingRootPc,
      soundingRootPc,
      shapeRootPc,
      capo: safeCapo,
      isBass,
      isMandolin,
      isBanjo,
      isUkulele,
      isPiano,
      stringCount: expectedStrings,
      quality,
      chordPcs: new Set(chordPcs),
      chordToneNames: buildChordToneNames(chordPcs, ctx, useFlats, soundingRootDisplay, quality),
    };
  }
  const suffix = typeof voicing.voicingSuffix === 'string'
    ? voicing.voicingSuffix
    : (QUALITY_SUFFIX[quality] ?? '');
  const soundingPcs = safeCapo > 0
    ? new Set([...(voicing.chordPcs || [])].map((pc) => (pc + safeCapo) % 12))
    : new Set(voicing.chordPcs || chordPcs);
  const soundingMidis = safeCapo > 0
    ? (voicing.midis || []).map((m) => m + safeCapo)
    : (Array.isArray(voicing.midis) ? [...voicing.midis] : voicing.midis);
  const recomputedToneNames = buildChordToneNames(soundingPcs, ctx, useFlats, soundingRootDisplay, quality);
  return {
    ...raw,
    ...preservedMeta,
    rootPc: soundingRootPc,
    soundingRootPc,
    shapeRootPc,
    capo: safeCapo,
    isBass,
    isMandolin,
    isBanjo,
    isUkulele,
    isPiano,
    stringCount: expectedStrings,
    quality,
    symbol: `${shapeRootDisplay}${suffix}`,
    soundingSymbol: `${soundingRootDisplay}${suffix}`,
    chordPcs: soundingPcs,
    chordToneNames: recomputedToneNames.length ? recomputedToneNames : [...rawChordToneNames],
    frets: [...voicing.frets],
    baseFret: voicing.baseFret,
    midis: soundingMidis,
    positionLabel: voicing.positionLabel,
    voicingSuffix: suffix,
    voicedForDifficulty: difficulty,
    voicedForStyle: voicingStyle,
    voicedForCapo: safeCapo,
    voicedForInstrument: instrument,
    centerFret: voicing.centerFret,
  };
}
