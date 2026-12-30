/**
 * Interactive Chord & Scale Library + Reverse Fretboard Identifier
 * Zero-dependency ES module for 12 Keys Guitar Studio.
 *
 * Reuses single source of truth from music-theory.js & chord-engine.js:
 *   - spellPitch, SHARP_NAMES, FLAT_NAMES, KEYS, MODE_META, getKeyContext,
 *     findParentKeyForModalTonic, getCapoKeyContext, getInstrumentStrings
 *   - CHORD_INTERVALS, QUALITY_SUFFIX, buildGuitarVoicings, buildBassVoicings,
 *     renderMiniChordSVG
 */

import {
  KEYS,
  MODE_META,
  SHARP_NAMES,
  FLAT_NAMES,
  getInstrumentStrings,
  getKeyContext,
  getCapoKeyContext,
  findParentKeyForModalTonic,
  noteNameToPitchClass,
  formatDisplayNote,
  spellPitch,
} from './music-theory.js?v=71';

import {
  CHORD_INTERVALS,
  QUALITY_SUFFIX,
  buildGuitarVoicings,
  buildBassVoicings,
  buildMandolinVoicings,
  buildBanjoVoicings,
  buildUkuleleVoicings,
  buildPianoVoicings,
  renderMiniChordSVG,
} from './chord-engine.js?v=71';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Canonical flat-preferred roots for friendly standalone chord naming (e.g. B♭, E♭, A♭, D♭, F♯)
const PREFERRED_FLAT_PCS = new Set([1, 3, 5, 8, 10]);

export const CHORD_FAMILIES = [
  { id: 'all', label: 'All (32)' },
  { id: 'triads', label: 'Triads' },
  { id: 'sevenths', label: '7ths' },
  { id: 'extended', label: 'Extended' },
  { id: 'sus6', label: 'Sus / 6th' },
  { id: 'altered', label: 'Altered / Dim / Aug' },
];

export const CHORD_LIBRARY_META = {
  maj:     { name: 'Major Triad',           families: ['triads'],            formula: '1 · 3 · 5',               mood: 'Bright, stable & resolved',       func: 'tonic',       priority: 1 },
  min:     { name: 'Minor Triad',           families: ['triads'],            formula: '1 · ♭3 · 5',              mood: 'Warm, melancholic & expressive',  func: 'predominant', priority: 1 },
  '5':     { name: 'Power Chord (5th)',     families: ['triads'],            formula: '1 · 5',                   mood: 'Punchy rock/metal root-5th',      func: 'tonic',       priority: 2 },
  dim:     { name: 'Diminished Triad',      families: ['triads', 'altered'], formula: '1 · ♭3 · ♭5',             mood: 'Tense, dramatic leading pull',    func: 'dominant',    priority: 3 },
  aug:     { name: 'Augmented Triad',       families: ['triads', 'altered'], formula: '1 · 3 · ♯5',              mood: 'Dreamy, symmetrical upward lift', func: 'dominant',    priority: 3 },

  maj7:    { name: 'Major 7th',             families: ['sevenths'],          formula: '1 · 3 · 5 · 7',           mood: 'Lush, jazzy & bittersweet',       func: 'tonic',       priority: 2 },
  m7:      { name: 'Minor 7th',             families: ['sevenths'],          formula: '1 · ♭3 · 5 · ♭7',         mood: 'Smooth soul, R&B & jazz groove',  func: 'predominant', priority: 2 },
  '7':     { name: 'Dominant 7th',          families: ['sevenths'],          formula: '1 · 3 · 5 · ♭7',          mood: 'Bluesy tritone pull home',        func: 'dominant',    priority: 2 },
  m7b5:    { name: 'Half-Diminished (ø7)',  families: ['sevenths', 'altered'], formula: '1 · ♭3 · ♭5 · ♭7',      mood: 'Noir minor ii–V–i tension',       func: 'dominant',    priority: 4 },
  dim7:    { name: 'Diminished 7th',        families: ['sevenths', 'altered'], formula: '1 · ♭3 · ♭5 · 𝄫7',      mood: 'Symmetrical cinematic passing',   func: 'dominant',    priority: 4 },
  mMaj7:   { name: 'Minor Major 7th',       families: ['sevenths'],          formula: '1 · ♭3 · 5 · 7',          mood: 'Spy-film / harmonic minor noir',  func: 'predominant', priority: 5 },
  augMaj7: { name: 'Augmented Major 7th',   families: ['sevenths', 'altered'], formula: '1 · 3 · ♯5 · 7',        mood: 'Floating Lydian-augmented color', func: 'dominant',    priority: 6 },

  sus2:    { name: 'Suspended 2nd',         families: ['sus6'],              formula: '1 · 2 · 5',               mood: 'Open, airy modern pop shimmer',   func: 'tonic',       priority: 3 },
  sus4:    { name: 'Suspended 4th',         families: ['sus6'],              formula: '1 · 4 · 5',               mood: 'Anticipatory lift resolving → 3', func: 'predominant', priority: 3 },
  '6':     { name: 'Major 6th',             families: ['sus6'],              formula: '1 · 3 · 5 · 6',           mood: 'Vintage swing & warm tonic',      func: 'tonic',       priority: 4 },
  m6:      { name: 'Minor 6th',             families: ['sus6'],              formula: '1 · ♭3 · 5 · 6',          mood: 'Gypsy jazz & Dorian minor color', func: 'predominant', priority: 4 },

  add9:    { name: 'Major Add9',            families: ['extended'],          formula: '1 · 3 · 5 · 9',           mood: 'Sparkling acoustic & pop bloom',  func: 'tonic',       priority: 4 },
  mAdd9:   { name: 'Minor Add9',            families: ['extended'],          formula: '1 · ♭3 · 5 · 9',          mood: 'Haunting cinematic minor ring',   func: 'predominant', priority: 5 },
  maj9:    { name: 'Major 9th',             families: ['extended'],          formula: '1 · 3 · 5 · 7 · 9',       mood: 'Neo-soul & modern jazz warmth',   func: 'tonic',       priority: 5 },
  m9:      { name: 'Minor 9th',             families: ['extended'],          formula: '1 · ♭3 · 5 · ♭7 · 9',     mood: 'Velvet R&B, lo-fi & fusion',      func: 'predominant', priority: 5 },
  '9':     { name: 'Dominant 9th',          families: ['extended'],          formula: '1 · 3 · 5 · ♭7 · 9',      mood: 'Funky James Brown & blues swagger', func: 'dominant',  priority: 5 },
  mMaj9:   { name: 'Minor Major 9th',       families: ['extended'],          formula: '1 · ♭3 · 5 · 7 · 9',      mood: 'Lush film-score mystery',         func: 'predominant', priority: 7 },
  '11':    { name: 'Dominant 11th',         families: ['extended'],          formula: '1 · 3 · 5 · ♭7 · 9 · 11', mood: 'Gospel / soul suspended dominant', func: 'dominant',   priority: 6 },
  m11:     { name: 'Minor 11th',            families: ['extended'],          formula: '1 · ♭3 · 5 · ♭7 · 11',    mood: 'Modal jazz & ambient quartal',    func: 'predominant', priority: 6 },
  '13':    { name: 'Dominant 13th',         families: ['extended'],          formula: '1 · 3 · 5 · ♭7 · 13',     mood: 'Big-band jazz & bright turnaround', func: 'dominant',  priority: 6 },
  maj13:   { name: 'Major 13th',            families: ['extended'],          formula: '1 · 3 · 5 · 7 · 13',      mood: 'Radiant jazz-fusion tonic color', func: 'tonic',       priority: 6 },

  '7s9':   { name: '7(♯9) Hendrix Chord',   families: ['altered'],           formula: '1 · 3 · 5 · ♭7 · ♯9',     mood: 'Gritty blues-rock & funk bite',   func: 'dominant',    priority: 6 },
  '7b9':   { name: '7(♭9) Diminished Dom',  families: ['altered'],           formula: '1 · 3 · 5 · ♭7 · ♭9',     mood: 'Dramatic minor-key V7 pull',      func: 'dominant',    priority: 6 },
  '7s5':   { name: '7(♯5) Augmented Dom',   families: ['altered'],           formula: '1 · 3 · ♯5 · ♭7',         mood: 'Whole-tone tension resolving up', func: 'dominant',    priority: 6 },
  '7b5':   { name: '7(♭5) Flat-Five Dom',   families: ['altered'],           formula: '1 · 3 · ♭5 · ♭7',         mood: 'Tritone-sub jazz dominant',       func: 'dominant',    priority: 6 },
  '7s11':  { name: '7(♯11) Lydian Dom',     families: ['altered'],           formula: '1 · 3 · 5 · ♭7 · ♯11',    mood: 'Modern fusion & Simpsons lift',   func: 'dominant',    priority: 6 },
  '7alt':  { name: '7alt Altered Dominant', families: ['altered'],           formula: '1 · 3 · ♯5 · ♭7 · ♯9',    mood: 'Maximum outside jazz resolution', func: 'dominant',    priority: 7 },
};

export const ALL_CHORD_QUALITIES = Object.keys(CHORD_INTERVALS);

const FREE_SCALE_IDS = new Set(['major', 'minor']);
const EXOTIC_SCALE_IDS = new Set([
  'doubleHarmonicMajor', 'pelog', 'hirajoshi', 'sakura', 'insen', 'iwato', 'yo', 'ragaZeelaf',
]);

export const SCALE_LIBRARY_CATALOG = [
  { id: 'major',               category: 'core',   isPro: false, steps: 'W-W-H-W-W-W-H',   feel: 'Bright, joyful, balanced home sound — foundation of Western pop, rock & folk.',    tags: ['ionian', 'pop', 'rock', 'happy', 'bright', 'diatonic'] },
  { id: 'minor',               category: 'core',   isPro: false, steps: 'W-H-W-W-H-W-W',   feel: 'Emotional, expressive & introspective — core scale of rock ballads & indie.',      tags: ['aeolian', 'natural minor', 'sad', 'rock', 'ballad', 'diatonic'] },
  { id: 'dorian',              category: 'core',   isPro: true,  steps: 'W-H-W-W-W-H-W',   feel: 'Groovy minor with a bright ♮6 lift — Santana, Pink Floyd, jazz & funk vamps.',     tags: ['minor', 'funk', 'jazz', 'fusion', 'santana', 'groovy', 'church'] },
  { id: 'phrygian',            category: 'core',   isPro: true,  steps: 'H-W-W-W-H-W-W',   feel: 'Dark Spanish / flamenco tension driven by the signature ♭2 → 1 half-step pull.',   tags: ['flamenco', 'spanish', 'metal', 'dark', 'church'] },
  { id: 'lydian',              category: 'core',   isPro: true,  steps: 'W-W-W-H-W-W-H',   feel: 'Weightless, dreamy & cinematic — ♯4 lifts upward toward 5 (film scores, Vai).',    tags: ['bright', 'cinematic', 'dreamy', 'fusion', 'film', 'church'] },
  { id: 'mixolydian',          category: 'core',   isPro: true,  steps: 'W-W-H-W-W-H-W',   feel: 'Open blues-rock major with a relaxed ♭7 groove — classic rock & jam bands.',       tags: ['blues', 'rock', 'dominant', 'jam', 'classic', 'church'] },
  { id: 'locrian',             category: 'core',   isPro: true,  steps: 'H-W-W-H-W-W-W',   feel: 'Ominous & unstable half-diminished color with both ♭2 and ♭5 tritone pull.',       tags: ['diminished', 'metal', 'dark', 'tense', 'church'] },
  { id: 'harmonicMinor',       category: 'core',   isPro: true,  steps: 'W-H-W-W-H-1½-H',  feel: 'Dramatic neoclassical minor — raised 7th creates a blazing ♭6–7 exotic leap.',     tags: ['neoclassical', 'classical', 'yngwie', 'dramatic', 'minor'] },
  { id: 'doubleHarmonicMajor', category: 'exotic', isPro: true,  steps: 'H-1½-H-W-H-1½-H', feel: 'Byzantine / Arabic major ("Misirlou") with twin ♭2→1 and ♭6→5 half-step pulls.',   tags: ['byzantine', 'arabic', 'misirlou', 'surf', 'middle eastern', 'exotic'] },
  { id: 'pelog',               category: 'exotic', isPro: true,  steps: 'H-W-M3-H-M3',     feel: 'Haunting Javanese gamelan 5-note pentatonic with hypnotic ♭2 and ♭6 pulls.',       tags: ['gamelan', 'javanese', 'indonesian', 'pentatonic', 'exotic'] },
  { id: 'hirajoshi',           category: 'exotic', isPro: true,  steps: 'W-H-M3-H-M3',     feel: 'Evocative Japanese koto pentatonic — lyrical minor 3rd + shimmering ♭6→5 drop.',   tags: ['japanese', 'koto', 'pentatonic', 'metal', 'ambient', 'exotic'] },
  { id: 'sakura',              category: 'exotic', isPro: true,  steps: 'H-M3-W-H-M3',     feel: 'Traditional Miyako-bushi cherry-blossom scale — delicate ♭2 and ♭6 resolutions.',  tags: ['japanese', 'miyako', 'cherry blossom', 'pentatonic', 'exotic'] },
  { id: 'insen',               category: 'exotic', isPro: true,  steps: 'H-M3-W-m3-W',     feel: 'Zen shakuhachi flute pentatonic — wide open 4th/5th framed by dark ♭2 & ♭7.',      tags: ['japanese', 'zen', 'shakuhachi', 'pentatonic', 'exotic'] },
  { id: 'iwato',               category: 'exotic', isPro: true,  steps: 'H-M3-H-M3-W',     feel: 'Shadowy dark Japanese pentatonic combining ♭2 with a biting ♭5 tritone center.',   tags: ['japanese', 'dark', 'tritone', 'pentatonic', 'exotic'] },
  { id: 'yo',                  category: 'exotic', isPro: true,  steps: 'W-m3-W-W-m3',     feel: 'Pure, bright Japanese folk pentatonic with zero semitones — floating open drift.', tags: ['japanese', 'folk', 'bright', 'pentatonic', 'exotic'] },
  { id: 'ragaZeelaf',          category: 'exotic', isPro: true,  steps: 'M3-H-W-H-M3',     feel: 'Hindustani raga pentatonic pairing a warm major 3rd with expressive 4→3 & ♭6→5.',  tags: ['indian', 'raga', 'hindustani', 'sitar', 'pentatonic', 'exotic'] },
];

// Qualities where omitting the Perfect 5th (interval 7) is standard idiomatic guitar/bass practice
const ALLOW_OMIT_5_QUALITIES = new Set([
  'maj7', 'm7', '7', '6', 'm6', 'add9', 'mAdd9', 'maj9', 'm9', '9', 'mMaj9',
  '11', 'm11', '13', 'maj13', '7s9', '7b9', '7s11', 'mMaj7',
]);

// Guitar & Bass 1-click quick examples for the Reverse Identifier
const REVERSE_PRESETS_GUITAR = [
  { label: 'C',      frets: { 5: 3, 4: 2, 3: 0, 2: 1, 1: 0 } },
  { label: 'Dm7',    frets: { 4: 0, 3: 2, 2: 1, 1: 1 } },
  { label: 'G7',     frets: { 6: 3, 5: 2, 4: 0, 3: 0, 2: 0, 1: 1 } },
  { label: 'Fmaj7',  frets: { 4: 3, 3: 2, 2: 1, 1: 0 } },
  { label: 'C/E',    frets: { 6: 0, 5: 3, 4: 2, 3: 0, 2: 1, 1: 0 } },
  { label: 'Csus4',  frets: { 5: 3, 4: 3, 3: 0, 2: 1, 1: 1 } },
  { label: 'E7(♯9)', frets: { 6: 0, 5: 7, 4: 6, 3: 7, 2: 8 } },
];

const REVERSE_PRESETS_BASS = [
  { label: 'C',     frets: { 3: 3, 2: 2, 1: 0 } },
  { label: 'Dm7',   frets: { 3: 5, 2: 3, 1: 5 } },
  { label: 'G7',    frets: { 4: 3, 3: 5, 2: 3, 1: 4 } },
  { label: 'Fmaj7', frets: { 4: 1, 3: 0, 2: 2, 1: 2 } },
  { label: 'C/E',   frets: { 4: 0, 3: 3, 2: 5, 1: 0 } },
];

const ROOT_FILTER_CHIPS = [
  { pc: 0,  label: 'C' },
  { pc: 1,  label: 'C♯/D♭' },
  { pc: 2,  label: 'D' },
  { pc: 3,  label: 'E♭' },
  { pc: 4,  label: 'E' },
  { pc: 5,  label: 'F' },
  { pc: 6,  label: 'F♯/G♭' },
  { pc: 7,  label: 'G' },
  { pc: 8,  label: 'A♭' },
  { pc: 9,  label: 'A' },
  { pc: 10, label: 'B♭' },
  { pc: 11, label: 'B' },
];

function svgEl(tag, attrs = {}, text = null) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) n.setAttribute(k, String(v));
  }
  if (text !== null) n.textContent = text;
  return n;
}

/**
 * Spell a pitch class cleanly using studio key context or canonical sharp/flat preference.
 */
export function spellPitchClass(pc, options = {}) {
  const normPc = ((Math.round(Number(pc) || 0) % 12) + 12) % 12;
  const { keyCtx = null, useFlats = null } = options;
  if (keyCtx?.pcMap?.has(normPc)) {
    return keyCtx.pcMap.get(normPc).display;
  }
  if (typeof useFlats === 'boolean') {
    return (useFlats ? FLAT_NAMES : SHARP_NAMES)[normPc];
  }
  if (keyCtx?.key?.sigType === 'flat') return FLAT_NAMES[normPc];
  if (keyCtx?.key?.sigType === 'sharp') return SHARP_NAMES[normPc];
  return (PREFERRED_FLAT_PCS.has(normPc) ? FLAT_NAMES : SHARP_NAMES)[normPc];
}

const FLAT_DEGREE_INTERVALS = new Set([1, 3, 6, 8, 10]);
const SHARP_ALTERED_INTERVALS = {
  3: new Set(['7s9', '7alt']),
  6: new Set(['7s11']),
  8: new Set(['aug', 'augMaj7', '7s5', '7alt']),
};

/**
 * Spell all chord tone names for (rootPc, quality) using `spellPitch` and
 * interval-aware accidental rules (e.g. C7 -> B♭, C7(♯9) -> B♭ + D♯, Caug -> G♯).
 */
export function getChordToneNames(rootPc, quality, options = {}) {
  const normRoot = ((Math.round(Number(rootPc) || 0) % 12) + 12) % 12;
  const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.maj;
  const { keyCtx = null } = options;
  const useFlats = typeof options.useFlats === 'boolean'
    ? options.useFlats
    : (keyCtx?.key?.sigType === 'flat' ? true : (keyCtx?.key?.sigType === 'sharp' ? false : PREFERRED_FLAT_PCS.has(normRoot)));

  // Use a base MIDI in octave 4 (60 + pc) through spellPitch so accidental spelling stays unified
  const seen = new Set();
  const names = [];
  for (const iv of intervals) {
    const pc = (normRoot + iv) % 12;
    if (seen.has(pc)) continue;
    seen.add(pc);
    let spelled;
    if (SHARP_ALTERED_INTERVALS[iv]?.has(quality)) {
      spelled = SHARP_NAMES[pc];
    } else if (FLAT_DEGREE_INTERVALS.has(iv)) {
      spelled = FLAT_NAMES[pc];
    } else if (keyCtx?.pcMap?.has(pc)) {
      spelled = spellPitch(60 + pc, keyCtx).display;
    } else {
      spelled = useFlats ? FLAT_NAMES[pc] : SHARP_NAMES[pc];
    }
    names.push(spelled);
  }
  return names;
}

/**
 * Build a full playable Chord Library entry for any (rootPc 0..11, quality in CHORD_INTERVALS)
 * honoring instrument ('guitar' | 'bass'), capo (0..7), and difficulty tier.
 */
export function buildChordLibraryEntry(rootPc, quality, options = {}) {
  const normRoot = ((Math.round(Number(rootPc) || 0) % 12) + 12) % 12;
  const safeQuality = CHORD_INTERVALS[quality] ? quality : 'maj';
  const {
    instrument = 'guitar',
    capo = 0,
    difficulty = 'intermediate',
    keyCtx = null,
    posIndex = 0,
  } = options;

  const isBass = instrument === 'bass';
  const isMandolin = instrument === 'mandolin';
  const isBanjo = instrument === 'banjo';
  const isUkulele = instrument === 'ukulele';
  const isPiano = instrument === 'piano';
  const isFourCourse = isBass || isMandolin || isBanjo || isUkulele;
  const safeCapo = (isBass || isPiano) ? 0 : Math.max(0, Math.min(7, Math.round(Number(capo) || 0)));
  const shapeRootPc = ((normRoot - safeCapo) % 12 + 12) % 12;

  const useFlats = typeof options.useFlats === 'boolean'
    ? options.useFlats
    : (keyCtx?.key?.sigType === 'flat'
      ? true
      : (keyCtx?.key?.sigType === 'sharp' ? false : PREFERRED_FLAT_PCS.has(normRoot)));

  const soundingRootDisplay = spellPitchClass(normRoot, { keyCtx, useFlats });
  const shapeCtx = (safeCapo > 0 && keyCtx?.key?.id)
    ? getCapoKeyContext(keyCtx.key.id, keyCtx.focusMode, safeCapo, instrument)
    : null;
  const shapeRootDisplay = safeCapo > 0
    ? spellPitchClass(shapeRootPc, { keyCtx: shapeCtx, useFlats: shapeCtx ? shapeCtx.key.sigType === 'flat' : PREFERRED_FLAT_PCS.has(shapeRootPc) })
    : soundingRootDisplay;

  const suffix = QUALITY_SUFFIX[safeQuality] ?? '';
  const meta = CHORD_LIBRARY_META[safeQuality] || {
    name: safeQuality,
    families: ['triads'],
    formula: '1 · 3 · 5',
    mood: '',
    func: 'tonic',
    priority: 5,
  };

  // For Library lookup of an explicit quality, always keep exact voicingSuffix matching requested quality
  // (don't let Fusion tier mutate 'maj' into 'add9' or '7' into '13' inside the chord dictionary!)
  const voicingDiff = ['add9', 'mAdd9', 'maj9', 'm9', '9', 'mMaj9', '11', 'm11', '13', 'maj13', '7s9', '7b9', '7s5', '7b5', '7s11', '7alt'].includes(safeQuality)
    ? 'fusion'
    : (difficulty === 'fusion' || difficulty === 'poly_pro' ? 'intermediate' : difficulty);

  const rawVoicings = isPiano
    ? buildPianoVoicings(shapeRootPc, safeQuality)
    : (isBass
      ? buildBassVoicings(shapeRootPc, safeQuality)
      : (isMandolin
        ? buildMandolinVoicings(shapeRootPc, safeQuality)
        : (isBanjo
          ? buildBanjoVoicings(shapeRootPc, safeQuality)
          : (isUkulele
            ? buildUkuleleVoicings(shapeRootPc, safeQuality)
            : buildGuitarVoicings(shapeRootPc, safeQuality, voicingDiff)))));

  const intervals = CHORD_INTERVALS[safeQuality];
  const exactChordPcs = new Set(intervals.map((iv) => (normRoot + iv) % 12));

  const voicings = rawVoicings.map((v) => ({
    ...v,
    midis: safeCapo > 0 ? (v.midis || []).map((m) => m + safeCapo) : (v.midis || []),
    chordPcs: exactChordPcs,
    rootPc: normRoot,
    shapeRootPc,
    capo: safeCapo,
    isBass,
    isMandolin,
    isBanjo,
    isUkulele,
    isPiano,
    stringCount: isPiano ? 0 : (isFourCourse ? 4 : 6),
    voicingSuffix: suffix,
  }));

  const safeIdx = voicings.length
    ? ((posIndex % voicings.length) + voicings.length) % voicings.length
    : 0;
  const activeVoicing = voicings[safeIdx] || {
    frets: isFourCourse ? [0, -1, -1, -1] : [0, 2, 2, 1, 0, 0],
    baseFret: 1,
    centerFret: 1,
    midis: isBass ? [28 + normRoot] : (isMandolin ? [55 + normRoot] : (isBanjo ? [50 + normRoot] : (isUkulele ? [60 + normRoot] : [48 + normRoot, 52 + normRoot, 55 + normRoot]))),
    chordPcs: exactChordPcs,
    rootPc: normRoot,
    shapeRootPc,
    capo: safeCapo,
    isBass,
    isMandolin,
    isBanjo,
    isUkulele,
    stringCount: isFourCourse ? 4 : 6,
    positionLabel: 'Standard',
    voicingSuffix: suffix,
  };

  const diatonicInfo = keyCtx?.pcMap?.get(normRoot);
  const func = diatonicInfo ? diatonicInfo.func : meta.func;
  const chordToneNames = getChordToneNames(normRoot, safeQuality, { keyCtx, useFlats });

  const soundingSymbol = `${soundingRootDisplay}${suffix}`;
  const shapeSymbol = `${shapeRootDisplay}${suffix}`;

  return {
    id: `${normRoot}:${safeQuality}`,
    rootPc: normRoot,
    shapeRootPc,
    quality: safeQuality,
    name: meta.name,
    families: meta.families,
    formula: meta.formula,
    mood: meta.mood,
    intervals,
    symbol: safeCapo > 0 ? shapeSymbol : soundingSymbol,
    soundingSymbol,
    roman: diatonicInfo ? diatonicInfo.degreeLabel : 'Lib',
    func,
    capo: safeCapo,
    isBass,
    stringCount: isBass ? 4 : 6,
    chordToneNames,
    chordPcs: exactChordPcs,
    voicings,
    activePosIdx: safeIdx,
    ...activeVoicing,
  };
}

function normalizeChordQuery(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b')
    .replace(/Δ/g, 'maj7')
    .replace(/ø/g, 'm7b5')
    .replace(/°/g, 'dim')
    .replace(/\+/g, 'aug')
    .replace(/[()]/g, '')
    .replace(/\s+/g, ' ');
}

function parseRootFromQueryPrefix(normQuery) {
  const m = normQuery.match(/^([a-g])(#|b)?(.*)$/);
  if (!m) return null;
  const letter = m[1].toUpperCase();
  const acc = m[2] || '';
  const rest = m[3].trim();
  const baseMap = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  let pc = baseMap[letter];
  if (acc === '#') pc = (pc + 1) % 12;
  else if (acc === 'b') pc = (pc + 11) % 12;
  return { pc, rest, hasExplicitAcc: Boolean(acc), useFlats: acc === 'b' ? true : (acc === '#' ? false : null) };
}

/**
 * Search/filter the 32 × 12 = 384 Chord Library entries.
 */
export function searchChordLibrary({
  query = '',
  rootFilter = 0, // 0..11 or 'all'
  family = 'all',
  options = {},
} = {}) {
  const normQ = normalizeChordQuery(query);
  const parsedPrefix = normQ ? parseRootFromQueryPrefix(normQ) : null;

  // Determine which roots to iterate:
  // If user typed an explicit chord query starting with a note name (e.g. "dm7", "bbmaj7", "f#7"),
  // search that root directly regardless of rootFilter! If they typed a quality/mood ("hendrix", "sus4"),
  // honor rootFilter (or search current root).
  let rootsToScan;
  let qualityQuery = normQ;
  let explicitUseFlats = null;

  if (parsedPrefix && (parsedPrefix.rest === '' || /^(m|maj|min|dim|aug|sus|add|5|6|7|9|11|13|alt)/.test(parsedPrefix.rest))) {
    rootsToScan = [parsedPrefix.pc];
    qualityQuery = parsedPrefix.rest;
    explicitUseFlats = parsedPrefix.useFlats;
  } else if (rootFilter === 'all') {
    rootsToScan = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  } else {
    const r = ((Number(rootFilter) || 0) % 12 + 12) % 12;
    rootsToScan = [r];
  }

  const results = [];
  for (const rPc of rootsToScan) {
    for (const quality of ALL_CHORD_QUALITIES) {
      const meta = CHORD_LIBRARY_META[quality];
      if (!meta) continue;
      if (family !== 'all' && !meta.families.includes(family)) continue;

      const suffix = QUALITY_SUFFIX[quality] ?? '';
      const normSuffix = normalizeChordQuery(suffix);
      const normQual = quality.toLowerCase();
      const normName = normalizeChordQuery(meta.name);
      const normMood = normalizeChordQuery(meta.mood);

      if (qualityQuery) {
        const qNoSpace = qualityQuery.replace(/\s+/g, '');
        const matchesSuffix = normSuffix.includes(qNoSpace)
          || normQual.includes(qNoSpace)
          || (qNoSpace === 'major' && quality === 'maj')
          || (qNoSpace === 'minor' && quality === 'min')
          || (qNoSpace === 'min' && (quality === 'min' || quality.startsWith('m')))
          || (qNoSpace === 'm' && (quality === 'min' || quality.startsWith('m')));
        const matchesText = normName.includes(qualityQuery) || normMood.includes(qualityQuery);
        if (!matchesSuffix && !matchesText) continue;
      }

      const entryOpts = explicitUseFlats !== null
        ? { ...options, useFlats: explicitUseFlats }
        : options;
      results.push(buildChordLibraryEntry(rPc, quality, entryOpts));
    }
  }

  // Sort exact suffix match first when user typed a specific chord like "Dm7" or "Csus4"
  if (qualityQuery) {
    const qCompact = qualityQuery.replace(/\s+/g, '');
    results.sort((a, b) => {
      const aExact = normalizeChordQuery(QUALITY_SUFFIX[a.quality] || '') === qCompact || a.quality.toLowerCase() === qCompact ? 1 : 0;
      const bExact = normalizeChordQuery(QUALITY_SUFFIX[b.quality] || '') === qCompact || b.quality.toLowerCase() === qCompact ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return (CHORD_LIBRARY_META[a.quality]?.priority || 9) - (CHORD_LIBRARY_META[b.quality]?.priority || 9);
    });
  }

  return results;
}

/**
 * Build a Scale Library entry for any root pitch class (0..11) and scaleId (16 scales).
 */
export function buildScaleLibraryEntry(rootPc, scaleId, options = {}) {
  const normRoot = ((Math.round(Number(rootPc) || 0) % 12) + 12) % 12;
  const meta = MODE_META[scaleId] || MODE_META.major;
  const cat = SCALE_LIBRARY_CATALOG.find((s) => s.id === meta.id) || SCALE_LIBRARY_CATALOG[0];
  const instrument = options.instrument || 'guitar';

  const parentKey = findParentKeyForModalTonic(normRoot, meta.id);
  const ctx = getKeyContext(parentKey.id, meta.id, instrument);
  const notes = ctx.activeScale.map((sp, idx) => {
    const pc = noteNameToPitchClass(sp);
    const info = ctx.pcMap.get(pc);
    return {
      pc,
      spelling: sp,
      display: formatDisplayNote(sp),
      degreeLabel: meta.degreeLabels[idx] || String(idx + 1),
      func: info?.func || 'predominant',
    };
  });

  const previewMidis = ctx.scaleSequence.map((n) => n.midi);

  return {
    id: `${normRoot}:${meta.id}`,
    rootPc: normRoot,
    parentKeyId: parentKey.id,
    scaleId: meta.id,
    rootDisplay: ctx.modalRootDisplay,
    title: `${ctx.modalRootDisplay} ${meta.shortLabel}`,
    fullLabel: meta.label,
    category: cat.category,
    isPro: !FREE_SCALE_IDS.has(meta.id),
    isExotic: EXOTIC_SCALE_IDS.has(meta.id),
    degreeLabels: meta.degreeLabels,
    formula: meta.degreeLabels.join(' · '),
    steps: cat.steps,
    feel: cat.feel,
    tags: cat.tags,
    notes,
    pcs: new Set(notes.map((n) => n.pc)),
    previewMidis,
    sigDescription: parentKey.sigDescription,
  };
}

/**
 * Search/filter the 16 × 12 = 192 Scale Library entries.
 */
export function searchScaleLibrary({
  query = '',
  rootFilter = 0, // 0..11 or 'all'
  category = 'all', // 'all' | 'core' | 'exotic'
  instrument = 'guitar',
} = {}) {
  const normQ = normalizeChordQuery(query);
  const parsedPrefix = normQ ? parseRootFromQueryPrefix(normQ) : null;

  let rootsToScan;
  let textQuery = normQ;

  // Support queries like "D Dorian", "F Lydian", "E Hirajoshi", "Bb Major"
  if (parsedPrefix && parsedPrefix.rest.length >= 2 && normQ.includes(' ')) {
    rootsToScan = [parsedPrefix.pc];
    textQuery = parsedPrefix.rest;
  } else if (rootFilter === 'all') {
    rootsToScan = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
  } else {
    rootsToScan = [((Number(rootFilter) || 0) % 12 + 12) % 12];
  }

  const results = [];
  for (const rPc of rootsToScan) {
    for (const item of SCALE_LIBRARY_CATALOG) {
      if (category !== 'all' && item.category !== category) continue;
      const entry = buildScaleLibraryEntry(rPc, item.id, { instrument });
      if (textQuery) {
        const hay = normalizeChordQuery(
          `${entry.title} ${entry.fullLabel} ${entry.feel} ${entry.tags.join(' ')} ${entry.formula}`
        );
        if (!hay.includes(textQuery)) continue;
      }
      results.push(entry);
    }
  }
  return results;
}

/**
 * Normalize raw note inputs (objects with {midi, pc} or raw MIDI numbers) into sorted MIDI + unique PCs.
 */
function normalizeInputNotes(notes) {
  const midiList = [];
  const pcSet = new Set();

  for (const item of (notes || [])) {
    if (typeof item === 'number' && Number.isFinite(item)) {
      const m = Math.round(item);
      midiList.push(m);
      pcSet.add(((m % 12) + 12) % 12);
    } else if (item && typeof item === 'object') {
      if (Number.isFinite(item.midi)) {
        const m = Math.round(item.midi);
        midiList.push(m);
        pcSet.add(((m % 12) + 12) % 12);
      } else if (Number.isFinite(item.pc)) {
        const pc = ((Math.round(item.pc) % 12) + 12) % 12;
        pcSet.add(pc);
      }
    }
  }

  midiList.sort((a, b) => a - b);
  const bassMidi = midiList.length ? midiList[0] : null;
  const bassPc = bassMidi !== null ? ((bassMidi % 12) + 12) % 12 : (pcSet.size ? [...pcSet][0] : null);

  return { midiList, pcSet, bassMidi, bassPc };
}

function getInversionLabel(rootPc, bassPc, intervals) {
  if (bassPc === null || bassPc === rootPc) return 'Root Position';
  const diff = (bassPc - rootPc + 12) % 12;
  if (diff === 3 || diff === 4) return '1st Inversion (3rd in bass)';
  if (diff === 6 || diff === 7 || diff === 8) return '2nd Inversion (5th in bass)';
  if (diff === 9 || diff === 10 || diff === 11) return '3rd Inversion (7th/6th in bass)';
  if (intervals.includes(diff)) return 'Slash Inversion';
  return 'Slash Bass';
}

/**
 * Reverse Fretboard Chord Identifier:
 * Given tapped guitar or bass notes (array of { stringNumber, fret, midi, pc } or MIDI numbers),
 * ranks the best matching chords across all 12 roots × all 32 CHORD_INTERVALS qualities,
 * including slash chords / inversions (e.g. C/E) and guitar/bass no-5th shell voicings.
 */
export function identifyChordsFromNotes(notes, options = {}) {
  const { keyCtx = null, limit = 8 } = options;
  const { midiList, pcSet, bassPc } = normalizeInputNotes(notes);
  if (pcSet.size < 2) return [];

  const candidates = [];

  for (let rootPc = 0; rootPc < 12; rootPc += 1) {
    // Root must be present in the played pitch classes for clear identification
    if (!pcSet.has(rootPc)) continue;

    for (const quality of ALL_CHORD_QUALITIES) {
      const intervals = CHORD_INTERVALS[quality];
      const templatePcs = [...new Set(intervals.map((iv) => (rootPc + iv) % 12))];
      const templateSet = new Set(templatePcs);

      // 2-note input only matches 2-note power chord ('5') cleanly
      if (pcSet.size === 2 && quality !== '5') continue;
      // Power chord '5' should only match exactly 2 pitch classes (R + 5)
      if (quality === '5' && pcSet.size !== 2) continue;

      const matchedPcs = templatePcs.filter((pc) => pcSet.has(pc));
      const missingPcs = templatePcs.filter((pc) => !pcSet.has(pc));
      const extraPcs = [...pcSet].filter((pc) => !templateSet.has(pc));

      // Check if the only missing tone is the Perfect 5th (valid guitar/bass shell omission)
      const fifthPc = (rootPc + 7) % 12;
      const omitted5th = missingPcs.length === 1
        && missingPcs[0] === fifthPc
        && ALLOW_OMIT_5_QUALITIES.has(quality);

      // Reject poor fits:
      // - Never allow extra unexplained notes when we have exact/omit5 candidates, except for large chords
      if (extraPcs.length > 1) continue;
      if (missingPcs.length > 1 && !(quality === '11' && missingPcs.length <= 2 && missingPcs.every((p) => p === (rootPc + 4) % 12 || p === fifthPc))) {
        continue;
      }
      if (missingPcs.length === 1 && !omitted5th && templatePcs.length <= 4) {
        continue;
      }
      // For extended chords (5+ notes), require the characteristic extension tone(s) to actually be played!
      if (templatePcs.length >= 5) {
        const lastIv = intervals[intervals.length - 1];
        if (!pcSet.has((rootPc + lastIv) % 12)) continue;
      }

      const exact = missingPcs.length === 0 && extraPcs.length === 0;
      const isRootInBass = bassPc === rootPc;
      const isSlash = bassPc !== null && bassPc !== rootPc;
      const meta = CHORD_LIBRARY_META[quality] || { priority: 8, formula: '', name: quality, func: 'tonic' };

      // Scoring heuristic:
      //   1. Exact pitch-class match dominates (100 pts)
      //   2. Omitted-5th shell match (82 pts)
      //   3. Root in bass beats inversions on ties (+14 pts)
      //   4. Simpler/canonical quality beats complex alias on exact ties (e.g. C6 vs Am7/C, Csus4 vs Gsus2/C)
      //   5. Penalty for missing/extra notes
      let score = 0;
      if (exact) score += 100;
      else if (omitted5th && extraPcs.length === 0) score += 84;
      else score += 62;

      score += matchedPcs.length * 4;
      score -= missingPcs.length * 16;
      score -= extraPcs.length * 22;

      if (isRootInBass) score += 14;
      else if (isSlash && templateSet.has(bassPc)) score += 4;
      else if (isSlash) score -= 12;

      // Tie-breaker favoring canonical chord types
      score -= (meta.priority || 5) * 1.4;

      // Mild bonus for triads / core 7ths / sus when exact
      if (exact && ['maj', 'min', '7', 'm7', 'maj7', 'sus4', 'sus2', 'dim', 'aug', '5'].includes(quality)) {
        score += 3;
      }

      const useFlats = typeof options.useFlats === 'boolean'
        ? options.useFlats
        : (keyCtx?.key?.sigType === 'flat' ? true : (keyCtx?.key?.sigType === 'sharp' ? false : PREFERRED_FLAT_PCS.has(rootPc)));

      const rootName = spellPitchClass(rootPc, { keyCtx, useFlats });
      const suffix = QUALITY_SUFFIX[quality] ?? '';
      const baseSymbol = `${rootName}${suffix}`;
      const slashBassName = isSlash ? spellPitchClass(bassPc, { keyCtx, useFlats }) : null;
      const symbol = isSlash ? `${baseSymbol}/${slashBassName}` : baseSymbol;

      const matchBadge = exact
        ? (isSlash ? 'Exact Inversion' : 'Exact Match')
        : (omitted5th && extraPcs.length === 0 ? 'No-5th Shell' : 'Close Match');

      const chordToneNames = getChordToneNames(rootPc, quality, { keyCtx, useFlats });
      const diatonicInfo = keyCtx?.pcMap?.get(rootPc);

      candidates.push({
        rootPc,
        quality,
        rootName,
        baseSymbol,
        symbol,
        name: meta.name,
        formula: meta.formula,
        intervals,
        slashBassPc: isSlash ? bassPc : null,
        slashBassName,
        inversionLabel: getInversionLabel(rootPc, bassPc, intervals),
        matchBadge,
        exact,
        omitted5th,
        score: Number(score.toFixed(2)),
        matchedPcs,
        missingPcs,
        extraPcs,
        chordPcs: new Set(templatePcs),
        chordToneNames,
        midis: midiList,
        func: diatonicInfo ? diatonicInfo.func : meta.func,
      });
    }
  }

  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.symbol.localeCompare(b.symbol);
  });

  // Deduplicate identical symbols
  const seenSymbols = new Set();
  const unique = [];
  for (const c of candidates) {
    if (seenSymbols.has(c.symbol)) continue;
    seenSymbols.add(c.symbol);
    unique.push(c);
    if (unique.length >= limit) break;
  }
  return unique;
}

/**
 * Reverse Fretboard Scale Identifier:
 * Finds all scales/modes (across 16 scales × 12 keys) that contain 100% of the played pitch classes.
 */
export function identifyScalesFromNotes(notes, options = {}) {
  const { limit = 10, instrument = 'guitar', preferredTonicPc = null } = options;
  const { pcSet, bassPc } = normalizeInputNotes(notes);
  if (pcSet.size < 2) return [];

  const playedPcs = [...pcSet];
  const anchorPc = preferredTonicPc !== null && preferredTonicPc !== undefined ? preferredTonicPc : bassPc;
  const matches = [];

  for (let tonicPc = 0; tonicPc < 12; tonicPc += 1) {
    for (const item of SCALE_LIBRARY_CATALOG) {
      const entry = buildScaleLibraryEntry(tonicPc, item.id, { instrument });
      const allContained = playedPcs.every((pc) => entry.pcs.has(pc));
      if (!allContained) continue;

      let score = 100;
      // Prefer scales rooted on the lowest/bass note (or top chord's root)
      if (anchorPc !== null && tonicPc === anchorPc) score += 28;
      // Tighter fit (e.g. 5-note pentatonic vs 7-note scale containing all played notes)
      const coverageRatio = playedPcs.length / entry.pcs.size;
      score += coverageRatio * 18;
      // Gently prioritize familiar core modes (Major/Minor/Dorian/Mixolydian/Lydian) over exotic when tied
      if (item.category === 'core') score += 8;
      if (item.id === 'major' || item.id === 'minor') score += 5;
      else if (item.id === 'dorian' || item.id === 'mixolydian' || item.id === 'lydian') score += 2;

      matches.push({
        ...entry,
        coveragePct: Math.round(coverageRatio * 100),
        matchesBassRoot: anchorPc !== null && tonicPc === anchorPc,
        score: Number(score.toFixed(2)),
      });
    }
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.title.localeCompare(b.title);
  });

  return matches.slice(0, limit);
}

/**
 * Interactive LibraryStudio UI Controller
 * Mounts inside #library-studio-mount and syncs cleanly with 12 Keys Guitar Studio state.
 */
export class LibraryStudio {
  constructor(mountEl, callbacks = {}) {
    this.mountEl = mountEl;
    this.callbacks = callbacks;

    this.activeTab = 'chords'; // 'chords' | 'scales' | 'reverse'
    this.chordSearch = '';
    this.chordRootFilter = 0; // 0..11 or 'all' (syncs to active studio key initially)
    this.chordRootLockedByUser = false;
    this.chordFamily = 'all';
    this.chordPosMap = new Map(); // entryId -> voicing posIdx

    this.scaleSearch = '';
    this.scaleRootFilter = 0;
    this.scaleRootLockedByUser = false;
    this.scaleCategory = 'all'; // 'all' | 'core' | 'exotic'

    // Reverse identifier tapped frets: Map<stringNumber, fretNumber> (0..12)
    this.reverseFrets = new Map();
    this.lastInstrument = null;
    this.lastRendered = false;
    this.scalePreviewTimers = [];

    this._syncRootFromStudio(true);
    this.render();
  }

  _getStudioState() {
    return this.callbacks.getState
      ? this.callbacks.getState()
      : { keyId: 'C', focusMode: 'major', instrument: 'guitar', capo: 0, difficulty: 'beginner', tone: 'electric' };
  }

  _getKeyCtx() {
    return this.callbacks.getCurrentContext
      ? this.callbacks.getCurrentContext()
      : getKeyContext('C', 'major', 'guitar');
  }

  _syncRootFromStudio(force = false) {
    const ctx = this._getKeyCtx();
    const tonicPc = ctx?.activeScale?.[0] ? noteNameToPitchClass(ctx.activeScale[0]) : 0;
    if (force || !this.chordRootLockedByUser) {
      this.chordRootFilter = tonicPc;
    }
    if (force || !this.scaleRootLockedByUser) {
      this.scaleRootFilter = tonicPc;
    }
  }

  /**
   * Called by app.js whenever key, mode, instrument (Guitar <-> Bass), Capo, or difficulty changes.
   */
  syncFromStudio() {
    const st = this._getStudioState();
    // If switching Guitar <-> Bass, prune any reverse-neck notes on strings > 4
    if (this.lastInstrument && this.lastInstrument !== st.instrument) {
      const validStrings = new Set(getInstrumentStrings(st.instrument).map((s) => s.number));
      for (const sNum of [...this.reverseFrets.keys()]) {
        if (!validStrings.has(sNum)) this.reverseFrets.delete(sNum);
      }
      this.chordPosMap.clear();
    }
    this.lastInstrument = st.instrument;
    this._syncRootFromStudio(false);
    this.render();
  }

  stopScalePreview() {
    for (const id of this.scalePreviewTimers) clearTimeout(id);
    this.scalePreviewTimers = [];
  }

  playScalePreview(midis) {
    this.stopScalePreview();
    if (!Array.isArray(midis) || !midis.length) return;
    if (typeof this.callbacks.playScaleNotes === 'function') {
      this.callbacks.playScaleNotes(midis);
      return;
    }
    midis.forEach((midi, idx) => {
      const id = setTimeout(() => {
        this.callbacks.playNote?.(midi);
      }, idx * 210);
      this.scalePreviewTimers.push(id);
    });
  }

  _getReverseNotesList() {
    const st = this._getStudioState();
    const strings = getInstrumentStrings(st.instrument);
    const safeCapo = st.instrument === 'bass' ? 0 : Math.max(0, Math.min(7, Number(st.capo) || 0));
    const notes = [];
    for (const s of strings) {
      if (!this.reverseFrets.has(s.number)) continue;
      const fret = this.reverseFrets.get(s.number);
      const effectiveFret = Math.max(safeCapo, fret);
      const midi = s.openMidi + effectiveFret;
      const pc = ((midi % 12) + 12) % 12;
      notes.push({
        stringNumber: s.number,
        stringName: s.name,
        fret: effectiveFret,
        midi,
        pc,
      });
    }
    // Sort low-to-high pitch for strumming & bass note detection
    notes.sort((a, b) => a.midi - b.midi);
    return notes;
  }

  render() {
    if (!this.mountEl) return;
    const st = this._getStudioState();
    const ctx = this._getKeyCtx();
    this.lastInstrument = st.instrument;
    this.lastRendered = true;

    // Preserve focus inside search input across re-renders if needed
    const activeEl = document.activeElement;
    const restoreId = (activeEl && this.mountEl.contains(activeEl) && activeEl.id) ? activeEl.id : null;
    const selStart = restoreId && typeof activeEl.selectionStart === 'number' ? activeEl.selectionStart : null;

    this.mountEl.textContent = '';

    const shell = document.createElement('div');
    shell.className = 'library-shell';

    // Top Header + 3-Tab Sub-Navigation
    const head = document.createElement('div');
    head.className = 'lib-header';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'lib-title-wrap';
    const eyebrow = document.createElement('span');
    eyebrow.className = 'section-eyebrow';
    eyebrow.textContent = 'Interactive Reference Library';
    const metaBadge = document.createElement('span');
    metaBadge.className = 'lib-mode-pill';
    const instLabel = st.instrument === 'bass'
      ? 'Bass (4-Str)'
      : (st.instrument === 'ukulele'
        ? 'Ukulele (4-Str)'
        : (st.instrument === 'mandolin'
          ? 'Mandolin (4-Course)'
          : (st.instrument === 'banjo' ? 'Banjo (5-Str)' : 'Guitar (6-Str)')));
    const capoTag = (st.instrument !== 'bass' && st.capo > 0) ? ` · Capo ${st.capo}` : '';
    metaBadge.textContent = `${instLabel}${capoTag}`;
    titleWrap.append(eyebrow, metaBadge);

    const tabs = document.createElement('div');
    tabs.className = 'segmented lib-tabs';
    tabs.setAttribute('role', 'tablist');
    tabs.setAttribute('aria-label', 'Library Sections');

    const tabDefs = [
      { id: 'chords',  label: '🎸 Chords (32×12)' },
      { id: 'scales',  label: '🎼 Scales (16×12)' },
      { id: 'reverse', label: '🔍 Reverse Finder' },
    ];
    for (const t of tabDefs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `seg-btn${this.activeTab === t.id ? ' is-active' : ''}`;
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', String(this.activeTab === t.id));
      btn.dataset.libTab = t.id;
      btn.textContent = t.label;
      btn.addEventListener('click', () => {
        this.activeTab = t.id;
        this.render();
      });
      tabs.appendChild(btn);
    }

    head.append(titleWrap, tabs);
    shell.appendChild(head);

    // Body per active tab
    const body = document.createElement('div');
    body.className = 'lib-body';
    if (this.activeTab === 'chords') {
      body.appendChild(this._renderChordLibraryTab(st, ctx));
    } else if (this.activeTab === 'scales') {
      body.appendChild(this._renderScaleLibraryTab(st, ctx));
    } else {
      body.appendChild(this._renderReverseTab(st, ctx));
    }
    shell.appendChild(body);
    this.mountEl.appendChild(shell);

    if (restoreId) {
      const el = this.mountEl.querySelector(`#${restoreId}`);
      if (el && typeof el.focus === 'function') {
        el.focus();
        if (selStart !== null && typeof el.setSelectionRange === 'function') {
          el.setSelectionRange(selStart, selStart);
        }
      }
    }
  }

  _renderRootStrip(activeRoot, onSelect, currentKeyTonicPc) {
    const wrap = document.createElement('div');
    wrap.className = 'lib-pill-row lib-root-row';
    wrap.setAttribute('role', 'group');
    wrap.setAttribute('aria-label', 'Filter by Root Note');

    const keyBtn = document.createElement('button');
    keyBtn.type = 'button';
    keyBtn.className = `lib-pill lib-pill-key${activeRoot === currentKeyTonicPc ? ' is-key-sync' : ''}`;
    keyBtn.textContent = 'Studio Key';
    keyBtn.title = 'Jump to active Studio key root';
    keyBtn.addEventListener('click', () => onSelect(currentKeyTonicPc, false));
    wrap.appendChild(keyBtn);

    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = `lib-pill${activeRoot === 'all' ? ' is-active' : ''}`;
    allBtn.textContent = 'All 12';
    allBtn.setAttribute('aria-pressed', String(activeRoot === 'all'));
    allBtn.addEventListener('click', () => onSelect('all', true));
    wrap.appendChild(allBtn);

    for (const chip of ROOT_FILTER_CHIPS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isAct = activeRoot === chip.pc;
      btn.className = `lib-pill${isAct ? ' is-active' : ''}`;
      btn.textContent = chip.label;
      btn.setAttribute('aria-pressed', String(isAct));
      btn.addEventListener('click', () => onSelect(chip.pc, true));
      wrap.appendChild(btn);
    }
    return wrap;
  }

  _renderChordLibraryTab(st, ctx) {
    const frag = document.createDocumentFragment();
    const tonicPc = ctx?.activeScale?.[0] ? noteNameToPitchClass(ctx.activeScale[0]) : 0;

    // Toolbar: Search + Family pills + Root strip
    const toolbar = document.createElement('div');
    toolbar.className = 'lib-toolbar';

    const searchWrap = document.createElement('div');
    searchWrap.className = 'lib-search-row';

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.id = 'lib-chord-search';
    searchInput.className = 'lib-search-input';
    searchInput.placeholder = 'Search any chord (e.g. Dm7, B♭maj7, Csus4, Hendrix, jazz, power)…';
    searchInput.value = this.chordSearch;
    searchInput.autocomplete = 'off';
    searchInput.addEventListener('input', (ev) => {
      this.chordSearch = ev.target.value;
      this.render();
    });
    searchWrap.appendChild(searchInput);

    if (this.chordSearch) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'btn-mini';
      clearBtn.textContent = 'Clear';
      clearBtn.addEventListener('click', () => {
        this.chordSearch = '';
        this.render();
      });
      searchWrap.appendChild(clearBtn);
    }

    const familyRow = document.createElement('div');
    familyRow.className = 'lib-pill-row lib-family-row';
    familyRow.setAttribute('role', 'group');
    familyRow.setAttribute('aria-label', 'Chord Quality Family');
    for (const fam of CHORD_FAMILIES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isAct = this.chordFamily === fam.id;
      btn.className = `lib-pill${isAct ? ' is-active' : ''}`;
      btn.textContent = fam.label;
      btn.setAttribute('aria-pressed', String(isAct));
      btn.addEventListener('click', () => {
        this.chordFamily = fam.id;
        this.render();
      });
      familyRow.appendChild(btn);
    }

    const rootRow = this._renderRootStrip(
      this.chordRootFilter,
      (nextRoot, locked) => {
        this.chordRootFilter = nextRoot;
        this.chordRootLockedByUser = locked;
        this.render();
      },
      tonicPc
    );

    toolbar.append(searchWrap, familyRow, rootRow);
    frag.appendChild(toolbar);

    const entries = searchChordLibrary({
      query: this.chordSearch,
      rootFilter: this.chordRootFilter,
      family: this.chordFamily,
      options: {
        instrument: st.instrument,
        capo: st.capo,
        difficulty: st.difficulty,
        keyCtx: ctx,
      },
    });

    const countRow = document.createElement('div');
    countRow.className = 'lib-count-row';
    const countText = document.createElement('span');
    countText.textContent = `Showing ${entries.length} chord${entries.length === 1 ? '' : 's'}${st.capo > 0 && st.instrument !== 'bass' ? ` · Transposed for Capo ${st.capo}` : ''}`;
    countRow.appendChild(countText);
    frag.appendChild(countRow);

    if (!entries.length) {
      const empty = document.createElement('div');
      empty.className = 'lib-empty';
      empty.textContent = 'No chords match that search or filter. Try clearing the search box or switching to "All (32)".';
      frag.appendChild(empty);
      return frag;
    }

    // Render grid (cap display cleanly at 72 cards with "Show All" toggle when All 12 × All 32 is open)
    const maxInitial = this._showAllChords ? entries.length : 72;
    const visible = entries.slice(0, maxInitial);

    const grid = document.createElement('div');
    grid.className = 'lib-chord-grid';
    grid.setAttribute('role', 'list');

    for (const rawEntry of visible) {
      const savedPos = this.chordPosMap.get(rawEntry.id) || 0;
      const entry = savedPos > 0
        ? buildChordLibraryEntry(rawEntry.rootPc, rawEntry.quality, {
          instrument: st.instrument,
          capo: st.capo,
          difficulty: st.difficulty,
          keyCtx: ctx,
          posIndex: savedPos,
        })
        : rawEntry;

      const card = document.createElement('article');
      card.className = `lib-chord-card func-${entry.func}`;
      card.setAttribute('role', 'listitem');

      const cardTop = document.createElement('div');
      cardTop.className = 'lib-chord-head';

      const symGroup = document.createElement('div');
      symGroup.className = 'lib-chord-sym-group';
      const symEl = document.createElement('strong');
      symEl.className = 'lib-chord-symbol';
      symEl.textContent = entry.symbol;
      symGroup.appendChild(symEl);

      if (entry.capo > 0 && entry.soundingSymbol !== entry.symbol) {
        const capEl = document.createElement('span');
        capEl.className = 'lib-capo-sub';
        capEl.textContent = `sounds ${entry.soundingSymbol}`;
        symGroup.appendChild(capEl);
      }

      const nameEl = document.createElement('span');
      nameEl.className = 'lib-chord-name';
      nameEl.textContent = entry.name;

      cardTop.append(symGroup, nameEl);

      const diagramWrap = document.createElement('div');
      diagramWrap.className = 'lib-chord-diagram';
      diagramWrap.title = `Click to hear ${entry.soundingSymbol}`;
      diagramWrap.appendChild(renderMiniChordSVG(entry));
      diagramWrap.addEventListener('click', () => {
        this.callbacks.playChord?.(entry.midis);
      });

      const formulaEl = document.createElement('div');
      formulaEl.className = 'lib-chord-formula';
      formulaEl.textContent = entry.formula;

      const notesEl = document.createElement('div');
      notesEl.className = 'lib-chord-notes';
      notesEl.textContent = entry.chordToneNames.join(' · ');

      const actions = document.createElement('div');
      actions.className = 'lib-card-actions';

      const playBtn = document.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'btn-mini lib-play-btn';
      playBtn.textContent = '▶ Play';
      playBtn.title = `Audition ${entry.soundingSymbol}`;
      playBtn.addEventListener('click', () => {
        this.callbacks.playChord?.(entry.midis);
      });

      const neckBtn = document.createElement('button');
      neckBtn.type = 'button';
      neckBtn.className = 'btn-mini lib-neck-btn';
      neckBtn.textContent = '🎯 Neck';
      neckBtn.title = `Highlight ${entry.soundingSymbol} chord tones on the main fretboard`;
      neckBtn.addEventListener('click', () => {
        this.callbacks.playChord?.(entry.midis);
        this.callbacks.showChordOnNeck?.(entry);
      });

      actions.append(playBtn, neckBtn);

      const totalPos = entry.voicings?.length || 1;
      if (totalPos > 1) {
        const posBtn = document.createElement('button');
        posBtn.type = 'button';
        posBtn.className = 'btn-mini lib-pos-btn';
        const curPos = (entry.activePosIdx || 0) + 1;
        posBtn.textContent = `${entry.positionLabel || 'Pos'} ${curPos}/${totalPos} ▸`;
        posBtn.title = `Cycle ${totalPos} fretboard voicings for ${entry.symbol}`;
        posBtn.addEventListener('click', () => {
          const nextIdx = ((entry.activePosIdx || 0) + 1) % totalPos;
          this.chordPosMap.set(entry.id, nextIdx);
          const nextEntry = buildChordLibraryEntry(entry.rootPc, entry.quality, {
            instrument: st.instrument,
            capo: st.capo,
            difficulty: st.difficulty,
            keyCtx: ctx,
            posIndex: nextIdx,
          });
          this.callbacks.playChord?.(nextEntry.midis);
          this.render();
        });
        actions.appendChild(posBtn);
      }

      card.append(cardTop, diagramWrap, formulaEl, notesEl, actions);
      grid.appendChild(card);
    }

    frag.appendChild(grid);

    if (entries.length > visible.length) {
      const moreWrap = document.createElement('div');
      moreWrap.className = 'lib-more-wrap';
      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'tool-btn';
      moreBtn.textContent = `Show all ${entries.length} chords`;
      moreBtn.addEventListener('click', () => {
        this._showAllChords = true;
        this.render();
      });
      moreWrap.appendChild(moreBtn);
      frag.appendChild(moreWrap);
    }

    return frag;
  }

  _renderScaleLibraryTab(st, ctx) {
    const frag = document.createDocumentFragment();
    const tonicPc = ctx?.activeScale?.[0] ? noteNameToPitchClass(ctx.activeScale[0]) : 0;
    const isModesLocked = Boolean(this.callbacks.isProFeatureLocked?.('advancedModes'));

    const toolbar = document.createElement('div');
    toolbar.className = 'lib-toolbar';

    const searchWrap = document.createElement('div');
    searchWrap.className = 'lib-search-row';

    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.id = 'lib-scale-search';
    searchInput.className = 'lib-search-input';
    searchInput.placeholder = 'Search scales & modes (e.g. D Dorian, Lydian, Hirajoshi, Byzantine, Japanese)…';
    searchInput.value = this.scaleSearch;
    searchInput.autocomplete = 'off';
    searchInput.addEventListener('input', (ev) => {
      this.scaleSearch = ev.target.value;
      this.render();
    });
    searchWrap.appendChild(searchInput);

    if (this.scaleSearch) {
      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'btn-mini';
      clearBtn.textContent = 'Clear';
      clearBtn.addEventListener('click', () => {
        this.scaleSearch = '';
        this.render();
      });
      searchWrap.appendChild(clearBtn);
    }

    const catRow = document.createElement('div');
    catRow.className = 'lib-pill-row';
    catRow.setAttribute('role', 'group');
    catRow.setAttribute('aria-label', 'Scale Category');
    const cats = [
      { id: 'all', label: 'All Scales (16)' },
      { id: 'core', label: 'Core Modes (8)' },
      { id: 'exotic', label: 'Exotic World (8)' },
    ];
    for (const c of cats) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isAct = this.scaleCategory === c.id;
      btn.className = `lib-pill${isAct ? ' is-active' : ''}`;
      btn.textContent = c.label;
      btn.setAttribute('aria-pressed', String(isAct));
      btn.addEventListener('click', () => {
        this.scaleCategory = c.id;
        this.render();
      });
      catRow.appendChild(btn);
    }

    const rootRow = this._renderRootStrip(
      this.scaleRootFilter,
      (nextRoot, locked) => {
        this.scaleRootFilter = nextRoot;
        this.scaleRootLockedByUser = locked;
        this.render();
      },
      tonicPc
    );

    toolbar.append(searchWrap, catRow, rootRow);
    frag.appendChild(toolbar);

    const entries = searchScaleLibrary({
      query: this.scaleSearch,
      rootFilter: this.scaleRootFilter,
      category: this.scaleCategory,
      instrument: st.instrument,
    });

    const countRow = document.createElement('div');
    countRow.className = 'lib-count-row';
    const countSpan = document.createElement('span');
    countSpan.textContent = `Showing ${entries.length} scale${entries.length === 1 ? '' : 's'} (8 Core Modes + 8 Exotic World Scales across 12 keys)`;
    countRow.appendChild(countSpan);
    frag.appendChild(countRow);

    if (!entries.length) {
      const empty = document.createElement('div');
      empty.className = 'lib-empty';
      empty.textContent = 'No scales match that search. Try "Dorian", "Lydian", "Hirajoshi", or "Byzantine".';
      frag.appendChild(empty);
      return frag;
    }

    const grid = document.createElement('div');
    grid.className = 'lib-scale-grid';
    grid.setAttribute('role', 'list');

    for (const entry of entries) {
      const locked = entry.isPro && isModesLocked;
      const isActiveInStudio = entry.parentKeyId === st.keyId && entry.scaleId === st.focusMode;

      const card = document.createElement('article');
      card.className = `lib-scale-card${entry.isExotic ? ' is-exotic' : ''}${isActiveInStudio ? ' is-active-studio' : ''}`;
      card.setAttribute('role', 'listitem');

      const head = document.createElement('div');
      head.className = 'lib-scale-head';

      const title = document.createElement('strong');
      title.className = 'lib-scale-title';
      title.textContent = entry.title;

      const badges = document.createElement('div');
      badges.className = 'lib-scale-badges';

      const catBadge = document.createElement('span');
      catBadge.className = `lib-tag${entry.isExotic ? ' is-exotic' : ''}`;
      catBadge.textContent = entry.isExotic ? 'Exotic' : 'Core Mode';
      badges.appendChild(catBadge);

      if (locked) {
        const proBadge = document.createElement('span');
        proBadge.className = 'lib-tag is-pro';
        proBadge.textContent = '🔒 Pro';
        badges.appendChild(proBadge);
      } else if (isActiveInStudio) {
        const liveBadge = document.createElement('span');
        liveBadge.className = 'lib-tag is-live';
        liveBadge.textContent = 'Loaded';
        badges.appendChild(liveBadge);
      }

      head.append(title, badges);

      const formulaRow = document.createElement('div');
      formulaRow.className = 'lib-scale-formula';
      formulaRow.textContent = `${entry.formula}   ·   ${entry.steps}`;

      const noteChips = document.createElement('div');
      noteChips.className = 'lib-scale-notes';
      for (const n of entry.notes) {
        const chip = document.createElement('span');
        chip.className = `lib-note-chip func-${n.func}`;
        chip.textContent = n.display;
        chip.title = `${n.display} (Degree ${n.degreeLabel})`;
        noteChips.appendChild(chip);
      }

      const feel = document.createElement('p');
      feel.className = 'lib-scale-feel';
      feel.textContent = entry.feel;

      const actions = document.createElement('div');
      actions.className = 'lib-card-actions';

      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.className = 'btn-mini lib-play-btn';
      prevBtn.textContent = '▶ Preview';
      prevBtn.addEventListener('click', () => {
        this.playScalePreview(entry.previewMidis);
      });

      const loadBtn = document.createElement('button');
      loadBtn.type = 'button';
      loadBtn.className = `btn-mini lib-load-btn${locked ? ' is-pro-locked' : ''}`;
      loadBtn.textContent = locked ? '🔒 Load in Studio' : '⚡ Load in Studio';
      loadBtn.addEventListener('click', () => {
        if (locked) {
          this.callbacks.openProPaywallModal?.(`${entry.title} (${entry.isExotic ? 'Exotic World Scales' : 'Advanced Modes'})`);
          return;
        }
        this.callbacks.loadScaleInStudio?.(entry.parentKeyId, entry.scaleId);
      });

      actions.append(prevBtn, loadBtn);
      card.append(head, formulaRow, noteChips, feel, actions);
      grid.appendChild(card);
    }

    frag.appendChild(grid);
    return frag;
  }

  _renderReverseTab(st, ctx) {
    const frag = document.createDocumentFragment();
    const isBass = st.instrument === 'bass';
    const strings = getInstrumentStrings(st.instrument);
    const safeCapo = isBass ? 0 : Math.max(0, Math.min(7, Number(st.capo) || 0));
    const notes = this._getReverseNotesList();
    const isModesLocked = Boolean(this.callbacks.isProFeatureLocked?.('advancedModes'));

    const introBar = document.createElement('div');
    introBar.className = 'lib-reverse-bar';

    const promptWrap = document.createElement('div');
    promptWrap.className = 'lib-reverse-prompt';
    const promptStrong = document.createElement('strong');
    promptStrong.textContent = 'What chord or scale am I playing?';
    const promptSub = document.createElement('span');
    promptSub.textContent = `Tap any frets on the ${isBass ? '4-string bass' : '6-string guitar'} mini-neck below to add/remove notes and identify matching chords, inversions & scales live.`;
    promptWrap.append(promptStrong, promptSub);

    const ctrlWrap = document.createElement('div');
    ctrlWrap.className = 'lib-reverse-actions';

    const strumBtn = document.createElement('button');
    strumBtn.type = 'button';
    strumBtn.className = 'jam-btn';
    strumBtn.textContent = '▶ Strum';
    strumBtn.disabled = notes.length === 0;
    strumBtn.addEventListener('click', () => {
      if (notes.length === 1) this.callbacks.playNote?.(notes[0].midi);
      else if (notes.length > 1) this.callbacks.playChord?.(notes.map((n) => n.midi));
    });

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.className = 'btn-mini';
    clearBtn.textContent = '✕ Clear Neck';
    clearBtn.disabled = notes.length === 0;
    clearBtn.addEventListener('click', () => {
      this.reverseFrets.clear();
      this.render();
    });

    ctrlWrap.append(strumBtn, clearBtn);
    introBar.append(promptWrap, ctrlWrap);
    frag.appendChild(introBar);

    // Quick 1-click Example Shapes
    const presetRow = document.createElement('div');
    presetRow.className = 'lib-pill-row lib-preset-row';
    const presetLabel = document.createElement('span');
    presetLabel.className = 'lib-preset-label';
    presetLabel.textContent = 'Try shape:';
    presetRow.appendChild(presetLabel);

    const presets = isBass ? REVERSE_PRESETS_BASS : REVERSE_PRESETS_GUITAR;
    for (const p of presets) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'lib-pill';
      btn.textContent = p.label;
      btn.addEventListener('click', () => {
        this.reverseFrets.clear();
        for (const [sNum, fret] of Object.entries(p.frets)) {
          this.reverseFrets.set(Number(sNum), Math.max(safeCapo, Number(fret)));
        }
        const loaded = this._getReverseNotesList();
        if (loaded.length) this.callbacks.playChord?.(loaded.map((n) => n.midi));
        this.render();
      });
      presetRow.appendChild(btn);
    }
    frag.appendChild(presetRow);

    // Interactive Mini-Neck SVG
    const neckWrap = document.createElement('div');
    neckWrap.className = 'lib-mini-neck-wrap';
    neckWrap.appendChild(this._renderMiniNeckSVG(strings, safeCapo, ctx));
    frag.appendChild(neckWrap);

    // Selected Notes Readout Strip
    const selectedStrip = document.createElement('div');
    selectedStrip.className = 'lib-selected-notes';
    if (!notes.length) {
      const hint = document.createElement('span');
      hint.className = 'lib-selected-empty';
      hint.textContent = 'Tap 2 or more frets above (or click a "Try shape" button) to identify chords & scales.';
      selectedStrip.appendChild(hint);
    } else {
      const lbl = document.createElement('span');
      lbl.className = 'lib-selected-label';
      lbl.textContent = `Selected Notes (${notes.length}):`;
      selectedStrip.appendChild(lbl);

      notes.forEach((n, idx) => {
        const sp = spellPitch(n.midi, ctx);
        const chip = document.createElement('span');
        chip.className = `lib-tapped-chip${idx === 0 ? ' is-bass' : ''}`;
        chip.textContent = idx === 0 ? `${sp.full} (Bass)` : sp.full;
        chip.title = `String ${n.stringNumber} (${n.stringName}), Fret ${n.fret} — click to remove`;
        chip.addEventListener('click', () => {
          this.reverseFrets.delete(n.stringNumber);
          this.render();
        });
        selectedStrip.appendChild(chip);
      });
    }
    frag.appendChild(selectedStrip);

    // Identify Chords & Scales
    const chordMatches = identifyChordsFromNotes(notes, { keyCtx: ctx, limit: 8 });
    const topRootPc = chordMatches[0]?.rootPc ?? null;
    const scaleMatches = identifyScalesFromNotes(notes, {
      limit: 10,
      instrument: st.instrument,
      preferredTonicPc: topRootPc,
    });

    const resultsGrid = document.createElement('div');
    resultsGrid.className = 'lib-reverse-results';

    // Column 1: Matching Chords
    const chordCol = document.createElement('div');
    chordCol.className = 'lib-result-col';
    const chordHeading = document.createElement('h3');
    chordHeading.className = 'lib-result-heading';
    chordHeading.textContent = `Matching Chords (${chordMatches.length})`;
    chordCol.appendChild(chordHeading);

    if (!notes.length || notes.length < 2) {
      const p = document.createElement('p');
      p.className = 'lib-result-empty';
      p.textContent = 'Add at least 2 distinct notes on the mini-neck to detect chords & inversions.';
      chordCol.appendChild(p);
    } else if (!chordMatches.length) {
      const p = document.createElement('p');
      p.className = 'lib-result-empty';
      p.textContent = 'No standard chord matches this exact cluster — check Matching Scales on the right for modal/melodic fits.';
      chordCol.appendChild(p);
    } else {
      const list = document.createElement('div');
      list.className = 'lib-match-list';
      chordMatches.forEach((m, idx) => {
        const card = document.createElement('div');
        card.className = `lib-match-card func-${m.func}${idx === 0 ? ' is-top-match' : ''}`;

        const top = document.createElement('div');
        top.className = 'lib-match-top';
        const sym = document.createElement('strong');
        sym.className = 'lib-match-sym';
        sym.textContent = m.symbol;
        const badge = document.createElement('span');
        badge.className = `lib-tag${m.exact ? ' is-live' : ''}`;
        badge.textContent = m.matchBadge;
        top.append(sym, badge);

        const sub = document.createElement('div');
        sub.className = 'lib-match-sub';
        sub.textContent = `${m.name} · ${m.inversionLabel}`;

        const metaLine = document.createElement('div');
        metaLine.className = 'lib-match-meta';
        metaLine.textContent = `${m.formula}  (${m.chordToneNames.join(' · ')})`;

        const btns = document.createElement('div');
        btns.className = 'lib-card-actions';

        const hearBtn = document.createElement('button');
        hearBtn.type = 'button';
        hearBtn.className = 'btn-mini lib-play-btn';
        hearBtn.textContent = '▶ Hear';
        hearBtn.addEventListener('click', () => {
          this.callbacks.playChord?.(notes.map((n) => n.midi));
        });

        const neckBtn = document.createElement('button');
        neckBtn.type = 'button';
        neckBtn.className = 'btn-mini lib-neck-btn';
        neckBtn.textContent = '🎯 Show on Neck';
        neckBtn.addEventListener('click', () => {
          this.callbacks.playChord?.(notes.map((n) => n.midi));
          this.callbacks.showChordOnNeck?.({
            ...m,
            roman: idx === 0 ? 'ID' : 'Alt',
          });
        });

        btns.append(hearBtn, neckBtn);
        card.append(top, sub, metaLine, btns);
        list.appendChild(card);
      });
      chordCol.appendChild(list);
    }

    // Column 2: Matching Scales / Modes
    const scaleCol = document.createElement('div');
    scaleCol.className = 'lib-result-col';
    const scaleHeading = document.createElement('h3');
    scaleHeading.className = 'lib-result-heading';
    scaleHeading.textContent = `Matching Scales & Modes (${scaleMatches.length})`;
    scaleCol.appendChild(scaleHeading);

    if (!notes.length || notes.length < 2) {
      const p = document.createElement('p');
      p.className = 'lib-result-empty';
      p.textContent = 'Tap notes on the mini-neck to discover every Major, Minor, Church Mode, and Exotic scale containing them.';
      scaleCol.appendChild(p);
    } else if (!scaleMatches.length) {
      const p = document.createElement('p');
      p.className = 'lib-result-empty';
      p.textContent = 'These chromatic notes span outside a single diatonic or exotic scale.';
      scaleCol.appendChild(p);
    } else {
      const list = document.createElement('div');
      list.className = 'lib-match-list';
      scaleMatches.forEach((sc, idx) => {
        const locked = sc.isPro && isModesLocked;
        const card = document.createElement('div');
        card.className = `lib-match-card lib-scale-match${idx === 0 ? ' is-top-match' : ''}`;

        const top = document.createElement('div');
        top.className = 'lib-match-top';
        const title = document.createElement('strong');
        title.className = 'lib-match-sym';
        title.textContent = sc.title;

        const tagWrap = document.createElement('div');
        tagWrap.className = 'lib-scale-badges';
        const catTag = document.createElement('span');
        catTag.className = `lib-tag${sc.isExotic ? ' is-exotic' : ''}`;
        catTag.textContent = sc.isExotic ? 'Exotic' : 'Core';
        tagWrap.appendChild(catTag);
        if (locked) {
          const lockTag = document.createElement('span');
          lockTag.className = 'lib-tag is-pro';
          lockTag.textContent = '🔒 Pro';
          tagWrap.appendChild(lockTag);
        }
        top.append(title, tagWrap);

        const metaLine = document.createElement('div');
        metaLine.className = 'lib-match-meta';
        metaLine.textContent = `${sc.notes.map((n) => n.display).join(' · ')}  (${sc.formula})`;

        const btns = document.createElement('div');
        btns.className = 'lib-card-actions';

        const prevBtn = document.createElement('button');
        prevBtn.type = 'button';
        prevBtn.className = 'btn-mini lib-play-btn';
        prevBtn.textContent = '▶ Preview';
        prevBtn.addEventListener('click', () => {
          this.playScalePreview(sc.previewMidis);
        });

        const loadBtn = document.createElement('button');
        loadBtn.type = 'button';
        loadBtn.className = `btn-mini lib-load-btn${locked ? ' is-pro-locked' : ''}`;
        loadBtn.textContent = locked ? '🔒 Load in Studio' : '⚡ Load in Studio';
        loadBtn.addEventListener('click', () => {
          if (locked) {
            this.callbacks.openProPaywallModal?.(`${sc.title} (${sc.isExotic ? 'Exotic World Scales' : 'Advanced Modes'})`);
            return;
          }
          this.callbacks.loadScaleInStudio?.(sc.parentKeyId, sc.scaleId);
        });

        btns.append(prevBtn, loadBtn);
        card.append(top, metaLine, btns);
        list.appendChild(card);
      });
      scaleCol.appendChild(list);
    }

    resultsGrid.append(chordCol, scaleCol);
    frag.appendChild(resultsGrid);
    return frag;
  }

  _renderMiniNeckSVG(strings, capo, ctx) {
    const isBass = strings.length === 4;
    const fretCount = 12;
    const w = 920;
    const h = isBass ? 184 : 230;
    const leftPad = 68;
    const rightPad = 20;
    const topPad = 24;
    const botPad = 34;
    const neckW = w - leftPad - rightPad;
    const neckH = h - topPad - botPad;
    const fretW = neckW / fretCount;
    const stringGap = neckH / Math.max(1, strings.length - 1);

    const svg = svgEl('svg', {
      class: `lib-mini-neck-svg${isBass ? ' is-bass' : ''}`,
      viewBox: `0 0 ${w} ${h}`,
      role: 'group',
      'aria-label': `Interactive ${isBass ? '4-string bass' : '6-string guitar'} reverse chord finder fretboard`,
    });

    // Wood/slate neck background
    svg.appendChild(svgEl('rect', {
      x: leftPad,
      y: topPad - 10,
      width: neckW,
      height: neckH + 20,
      rx: 8,
      class: 'lib-neck-slab',
    }));

    // Inlay dots (3, 5, 7, 9, double-12)
    const midY = topPad + neckH / 2;
    for (const f of [3, 5, 7, 9, 12]) {
      const cx = leftPad + (f - 0.5) * fretW;
      if (f === 12) {
        svg.appendChild(svgEl('circle', { cx, cy: topPad + neckH * 0.28, r: 5, class: 'lib-neck-inlay' }));
        svg.appendChild(svgEl('circle', { cx, cy: topPad + neckH * 0.72, r: 5, class: 'lib-neck-inlay' }));
      } else {
        svg.appendChild(svgEl('circle', { cx, cy: midY, r: 5, class: 'lib-neck-inlay' }));
      }
    }

    // Capo shade if active
    if (capo > 0) {
      svg.appendChild(svgEl('rect', {
        x: leftPad,
        y: topPad - 10,
        width: capo * fretW,
        height: neckH + 20,
        rx: 6,
        class: 'lib-neck-capo-mask',
      }));
      const capoX = leftPad + capo * fretW;
      svg.appendChild(svgEl('line', {
        x1: capoX,
        y1: topPad - 12,
        x2: capoX,
        y2: topPad + neckH + 12,
        class: 'lib-neck-capo-bar',
      }));
    }

    // Nut & Fret wires + Fret numbers
    svg.appendChild(svgEl('line', {
      x1: leftPad,
      y1: topPad - 10,
      x2: leftPad,
      y2: topPad + neckH + 10,
      class: 'lib-neck-nut',
    }));

    for (let f = 1; f <= fretCount; f += 1) {
      const x = leftPad + f * fretW;
      svg.appendChild(svgEl('line', {
        x1: x,
        y1: topPad - 10,
        x2: x,
        y2: topPad + neckH + 10,
        class: f === 12 ? 'lib-neck-fret is-fret-12' : 'lib-neck-fret',
      }));
      svg.appendChild(svgEl('text', {
        x: leftPad + (f - 0.5) * fretW,
        y: h - 9,
        'text-anchor': 'middle',
        class: 'lib-neck-fret-num',
      }, String(f)));
    }

    // Open label
    svg.appendChild(svgEl('text', {
      x: leftPad - 24,
      y: h - 9,
      'text-anchor': 'middle',
      class: 'lib-neck-fret-num',
    }, 'Open'));

    // Strings (top = high string 1, bottom = low string 6 or 4)
    strings.forEach((s, idx) => {
      const y = topPad + idx * stringGap;
      svg.appendChild(svgEl('line', {
        x1: leftPad,
        y1: y,
        x2: leftPad + neckW,
        y2: y,
        'stroke-width': (isBass ? 1.8 + idx * 0.75 : 1.1 + idx * 0.42).toFixed(2),
        class: 'lib-neck-string',
      }));

      // String name label on far left (click mutes/clears this string)
      const isSelected = this.reverseFrets.has(s.number);
      const strLabel = svgEl('text', {
        x: 16,
        y: y + 4.5,
        'text-anchor': 'middle',
        class: `lib-neck-str-lbl${isSelected ? ' is-active' : ''}`,
      }, s.name);
      strLabel.style.cursor = 'pointer';
      strLabel.addEventListener('click', () => {
        if (this.reverseFrets.has(s.number)) {
          this.reverseFrets.delete(s.number);
          this.render();
        }
      });
      svg.appendChild(strLabel);

      // Interactive tap targets for Open (0) + Frets 1..12
      const selectedFret = this.reverseFrets.has(s.number) ? this.reverseFrets.get(s.number) : null;

      for (let f = 0; f <= fretCount; f += 1) {
        if (capo > 0 && f < capo) continue;
        const cx = f === 0 ? leftPad - 24 : leftPad + (f - 0.5) * fretW;
        const isOn = selectedFret === f;
        const midi = s.openMidi + f;
        const sp = spellPitch(midi, ctx);

        const g = svgEl('g', {
          class: `lib-neck-hit${isOn ? ' is-selected' : ''}`,
          role: 'button',
          tabindex: '0',
          'aria-label': `String ${s.number} ${s.name}, ${f === 0 ? 'open' : `fret ${f}`} (${sp.full})`,
          'aria-pressed': String(isOn),
        });

        // Invisible wide hit box for comfortable clicking/touching
        g.appendChild(svgEl('rect', {
          x: f === 0 ? cx - 18 : leftPad + (f - 1) * fretW + 2,
          y: y - stringGap * 0.46,
          width: f === 0 ? 36 : fretW - 4,
          height: stringGap * 0.92,
          rx: 6,
          class: 'lib-neck-hit-rect',
        }));

        if (isOn) {
          g.appendChild(svgEl('circle', {
            cx,
            cy: y,
            r: isBass ? 14 : 12.5,
            class: 'lib-neck-dot',
          }));
          g.appendChild(svgEl('text', {
            x: cx,
            y: y + 4,
            'text-anchor': 'middle',
            class: 'lib-neck-dot-text',
          }, sp.display));
        } else {
          // Subtle ghost hover dot
          g.appendChild(svgEl('circle', {
            cx,
            cy: y,
            r: 8.5,
            class: 'lib-neck-ghost',
          }));
        }

        const toggleFret = () => {
          if (this.reverseFrets.get(s.number) === f) {
            this.reverseFrets.delete(s.number);
          } else {
            this.reverseFrets.set(s.number, f);
            this.callbacks.playNote?.(midi);
          }
          this.render();
        };

        g.addEventListener('click', toggleFret);
        g.addEventListener('keydown', (ev) => {
          if (ev.key === 'Enter' || ev.key === ' ') {
            ev.preventDefault();
            toggleFret();
          }
        });

        svg.appendChild(g);
      }
    });

    return svg;
  }
}
