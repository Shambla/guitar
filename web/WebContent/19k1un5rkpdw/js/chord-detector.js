/**
 * Pure-JS Real Audio Chromagram, Key & Chord Detector.
 * Uses Radix-2 Cooley-Tukey FFT (N = 8192), log-compressed 12-bin chromagram (75 Hz - 2400 Hz),
 * Krumhansl-Schmuckler key detection, and 84-chord template matching with diatonic prior & temporal smoothing.
 */

import {
  MODE_META,
  SHARP_NAMES,
  FLAT_NAMES,
  getKeyContext,
  noteNameToPitchClass,
  formatDisplayNote,
} from './music-theory.js?v=38';
import { getDiatonicChords, CHORD_INTERVALS, QUALITY_SUFFIX } from './chord-engine.js?v=38';

/**
 * Backtested ITU-R BS.1770 momentary loudness (LUFS) & harmonic tonalness thresholds (TODO #16).
 * - Mastered tracks (~-14..-16 LUFS) hard-gate ambient sound below -30.5 LUFS.
 * - Quieter / unmastered recordings adapt down to max(-38.0, trackP85 - 16.5 LU).
 * - In the -30.5..-21.5 LUFS "twilight zone" (where louder wind gusts & spoken dialogue overlap
 *   with soft fingerpicked/piano intros), frames must also pass spectral flatness & chroma contrast,
 *   while loud (> -21.5 LUFS) distorted rock choruses with crash cymbals pass unhindered.
 */
export const DETECTOR_GATES = {
  masteredFloorLufs: -30.5,
  minAdaptiveFloorLufs: -38.0,
  relativeDropLu: 16.5,
  twilightCeilLufs: -21.5,
  twilightRelativeLu: 6.0,
  twilightMaxFlatness: 0.36,
  twilightMinContrast: 0.35,
  loudMaxFlatness: 0.62,
  loudMinContrast: 0.18,
  minTemplateCosine: 0.56,
};

/**
 * Precompute ITU-R BS.1770-4 K-weighting power response |H_shelf(f)|^2 * |H_rlb(f)|^2
 * across FFT bins 0..halfBins for exact Parseval momentary LUFS at any sample rate.
 */
export function buildKWeightTable(fftSize, sampleRate) {
  const half = Math.floor(fftSize / 2);
  const table = new Float32Array(half + 1);

  // Stage 1: ITU-R BS.1770-4 acoustic head-diffraction high-shelf (+4 dB above ~1.68 kHz)
  const f0s = 1681.974450955533;
  const G = 3.999843853973347;
  const Qs = 0.7071752369554196;
  const Ks = Math.tan((Math.PI * f0s) / sampleRate);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  const a0s = 1 + Ks / Qs + Ks * Ks;
  const b10 = (Vh + (Vb * Ks) / Qs + Ks * Ks) / a0s;
  const b11 = (2 * (Ks * Ks - Vh)) / a0s;
  const b12 = (Vh - (Vb * Ks) / Qs + Ks * Ks) / a0s;
  const a11 = (2 * (Ks * Ks - 1)) / a0s;
  const a12 = (1 - Ks / Qs + Ks * Ks) / a0s;

  // Stage 2: ITU-R BS.1770-4 RLB high-pass (~38 Hz, attenuates low-end wind buffeting & rumble)
  const f0h = 38.13547087602444;
  const Qh = 0.5003270373238773;
  const Kh = Math.tan((Math.PI * f0h) / sampleRate);
  const a0h = 1 + Kh / Qh + Kh * Kh;
  const b20 = 1 / a0h;
  const b21 = -2 / a0h;
  const b22 = 1 / a0h;
  const a21 = (2 * (Kh * Kh - 1)) / a0h;
  const a22 = (1 - Kh / Qh + Kh * Kh) / a0h;

  for (let k = 0; k <= half; k += 1) {
    const w = (2 * Math.PI * k) / fftSize;
    const c1 = Math.cos(w);
    const s1 = Math.sin(w);
    const c2 = Math.cos(2 * w);
    const s2 = Math.sin(2 * w);

    const nr1 = b10 + b11 * c1 + b12 * c2;
    const ni1 = -(b11 * s1 + b12 * s2);
    const dr1 = 1 + a11 * c1 + a12 * c2;
    const di1 = -(a11 * s1 + a12 * s2);
    const g1 = (nr1 * nr1 + ni1 * ni1) / Math.max(1e-12, dr1 * dr1 + di1 * di1);

    const nr2 = b20 + b21 * c1 + b22 * c2;
    const ni2 = -(b21 * s1 + b22 * s2);
    const dr2 = 1 + a21 * c1 + a22 * c2;
    const di2 = -(a21 * s1 + a22 * s2);
    const g2 = (nr2 * nr2 + ni2 * ni2) / Math.max(1e-12, dr2 * dr2 + di2 * di2);

    table[k] = g1 * g2;
  }
  return table;
}

/**
 * Compute chroma contrast: (mean of top-4 pitch classes - mean of bottom-6 floor) / mean(top-4).
 * Flat broadband wind/noise scores ~0.18..0.25; spoken dialogue ~0.24..0.33; real chords ~0.46..0.85.
 */
export function computeChromaContrast(chroma) {
  const sorted = Array.from(chroma).sort((a, b) => a - b);
  const bot6 = (sorted[0] + sorted[1] + sorted[2] + sorted[3] + sorted[4] + sorted[5]) / 6;
  const top4 = (sorted[8] + sorted[9] + sorted[10] + sorted[11]) / 4;
  if (top4 <= 1e-6) return 0;
  return Math.max(0, Math.min(1, (top4 - bot6) / top4));
}

/**
 * Two-zone loudness + tonalness musicality check (TODO #16):
 *  1. Hard floor: blocks anything quieter than floorLufs (-30.5 LUFS on mastered songs).
 *  2. Twilight zone (floorLufs .. twilightCeilLufs): blocks wind gusts & spoken dialogue while
 *     keeping soft harmonic guitar/piano passages.
 *  3. Full loudness (> twilightCeilLufs): allows noisy crash-cymbal rock choruses; blocks only pure static.
 */
export function passesMusicalFrameGate(
  { lufs, flatness, contrast },
  floorLufs = DETECTOR_GATES.masteredFloorLufs,
  twilightCeilLufs = DETECTOR_GATES.twilightCeilLufs,
) {
  if (!Number.isFinite(lufs) || lufs < floorLufs) return false;
  if (lufs < twilightCeilLufs) {
    return flatness <= DETECTOR_GATES.twilightMaxFlatness
      && contrast >= DETECTOR_GATES.twilightMinContrast;
  }
  if (flatness > DETECTOR_GATES.loudMaxFlatness && contrast < DETECTOR_GATES.loudMinContrast) {
    return false;
  }
  return true;
}

// Krumhansl-Schmuckler key profiles (C = index 0)
const KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
// Modal profiles derived from characteristic tendency tones (used to vet ±1 accidental / modal neighbors)
const KS_DORIAN = [6.10, 2.35, 3.65, 5.15, 2.25, 3.85, 2.35, 4.85, 2.40, 4.10, 3.50, 2.45];
const KS_MIXOLYDIAN = [6.20, 2.25, 3.50, 2.30, 4.45, 3.95, 2.30, 5.10, 2.30, 3.65, 4.15, 2.35];
const KS_LYDIAN = [6.20, 2.25, 3.55, 2.30, 4.40, 2.40, 4.20, 5.15, 2.35, 3.65, 2.25, 3.45];

// Circle of Fifths order of major key IDs (each step = ±1 accidental)
const COF_MAJOR_IDS = ['C', 'G', 'D', 'A', 'E', 'B', 'Fs', 'Db', 'Ab', 'Eb', 'Bb', 'F'];

function computeScaleDiffNote(fromKeyId, fromMode, toKeyId, toMode) {
  const fromCtx = getKeyContext(fromKeyId, fromMode);
  const toCtx = getKeyContext(toKeyId, toMode);
  const fromPcs = new Set(fromCtx.activeScale.map(noteNameToPitchClass));
  const changed = [];
  for (const spelling of toCtx.activeScale) {
    const pc = noteNameToPitchClass(spelling);
    if (!fromPcs.has(pc)) {
      const disp = formatDisplayNote(spelling);
      changed.push(/[♯♭𝄪𝄫]/.test(disp) ? disp : `${disp}♮`);
    }
  }
  return changed.join(' / ');
}

export const COF_DIFF_NOTES = {
  // pitch-class change moving +1 sharp / -1 flat from a major key
  toSharp: (keyId) => {
    const idx = COF_MAJOR_IDS.indexOf(keyId);
    if (idx === -1) return '+1♯';
    const nextId = COF_MAJOR_IDS[(idx + 1) % 12];
    return computeScaleDiffNote(keyId, 'major', nextId, 'major') || '+1♯';
  },
  toFlat: (keyId) => {
    const idx = COF_MAJOR_IDS.indexOf(keyId);
    if (idx === -1) return '+1♭';
    const prevId = COF_MAJOR_IDS[(idx + 11) % 12];
    return computeScaleDiffNote(keyId, 'major', prevId, 'major') || '+1♭';
  },
};

// Map pitch class (0..11) to our 12 studio KEYS ids (Major root PC -> key.id)
const PC_TO_KEY_ID = {
  0: 'C',
  7: 'G',
  2: 'D',
  9: 'A',
  4: 'E',
  11: 'B',
  6: 'Fs',
  1: 'Db',
  8: 'Ab',
  3: 'Eb',
  10: 'Bb',
  5: 'F',
};

// Build 84 weighted chord templates derived from shared CHORD_INTERVALS / QUALITY_SUFFIX
const TEMPLATE_SPECS = [
  { quality: 'maj', weights: [1.0, 0.82, 0.88], isTriad: true },
  { quality: 'min', weights: [1.0, 0.82, 0.88], isTriad: true },
  { quality: 'dim', weights: [1.0, 0.84, 0.84], isTriad: true },
  { quality: 'maj7', weights: [1.0, 0.78, 0.82, 0.76], isTriad: false },
  { quality: 'm7', weights: [1.0, 0.78, 0.82, 0.76], isTriad: false },
  { quality: '7', weights: [1.0, 0.78, 0.82, 0.78], isTriad: false },
  { quality: 'm7b5', weights: [1.0, 0.78, 0.80, 0.76], isTriad: false },
].map((spec) => ({
  ...spec,
  suffix: QUALITY_SUFFIX[spec.quality],
  intervals: CHORD_INTERVALS[spec.quality],
}));

const CHORD_TEMPLATES = [];
for (let root = 0; root < 12; root += 1) {
  for (const spec of TEMPLATE_SPECS) {
    const vec = new Float32Array(12);
    spec.intervals.forEach((iv, idx) => {
      vec[(root + iv) % 12] = spec.weights[idx];
    });
    const norm = Math.hypot(...vec);
    for (let i = 0; i < 12; i += 1) vec[i] /= norm;
    CHORD_TEMPLATES.push({
      id: `${root}:${spec.quality}`,
      rootPc: root,
      quality: spec.quality,
      suffix: spec.suffix,
      intervals: spec.intervals,
      isTriad: spec.isTriad,
      vec,
    });
  }
}

// Fast in-place Radix-2 Cooley-Tukey FFT
function fftRadix2(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j += 1) {
        const uRe = re[i + j];
        const uIm = im[i + j];
        const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
        const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
        re[i + j] = uRe + vRe;
        im[i + j] = uIm + vIm;
        re[i + j + half] = uRe - vRe;
        im[i + j + half] = uIm - vIm;
        const nextRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextRe;
      }
    }
  }
}

function pearsonCorrelation(a, b) {
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < 12; i += 1) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= 12;
  meanB /= 12;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < 12; i += 1) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  return denA > 0 && denB > 0 ? num / Math.sqrt(denA * denB) : 0;
}

function scoreProfile(chromaSum, rootPc, profile) {
  const rot = new Float32Array(12);
  for (let i = 0; i < 12; i += 1) {
    rot[(rootPc + i) % 12] = profile[i];
  }
  return pearsonCorrelation(chromaSum, rot);
}

function formatSigBadge(key) {
  if (!key || key.sigType === 'none' || key.sigCount === 0) return '0♯/0♭';
  return key.sigLabel;
}

function shortKeyPairLabel(key) {
  const maj = key.majorName.replace(' Major', ' Maj');
  const min = key.minorName.replace(' minor', 'm');
  return `${maj} / ${min}`;
}

/**
 * Build a fixed, bounded 3-step Circle-of-Fifths / Modal Brightness neighborhood (-1, +0, +1)
 * anchored to the song's detected home key (TODO #17 & #31):
 *   -1 (Darker, +1♭ / -1♯): Mixolydian / Phrygian  (e.g. F Maj/Dm -> B♭ Major / G minor · F Mixolydian / D Phrygian · 2♭)
 *   +0 (Detected Home):     Major / Minor          (e.g. F Maj/Dm -> F Major / D minor · 1♭)
 *   +1 (Brighter, +1♯ / -1♭): Lydian / Dorian      (e.g. F Maj/Dm -> C Major / A minor · F Lydian / D Dorian · 0♯/0♭)
 *
 * Clicking -1 or +1 stays anchored to this 3-choice bar so it never walks endlessly around the Circle of Fifths.
 */
export function buildKeyNeighborhood(baseKeyId, baseFocusMode = 'major') {
  const baseCtx = getKeyContext(baseKeyId, baseFocusMode);
  const tonicPc = noteNameToPitchClass(baseCtx.activeScale[0]);
  const isMinorHome = baseFocusMode === 'minor'
    || baseFocusMode === 'harmonicMinor'
    || baseFocusMode === 'dorian'
    || baseFocusMode === 'phrygian'
    || baseFocusMode === 'locrian';

  let homeKeyId = baseCtx.key.id;
  let initialOffset = 0;
  if (baseFocusMode === 'lydian' || baseFocusMode === 'dorian') {
    homeKeyId = PC_TO_KEY_ID[isMinorHome ? (tonicPc + 3) % 12 : tonicPc] || baseCtx.key.id;
    initialOffset = 1;
  } else if (baseFocusMode === 'mixolydian' || baseFocusMode === 'phrygian') {
    homeKeyId = PC_TO_KEY_ID[isMinorHome ? (tonicPc + 3) % 12 : tonicPc] || baseCtx.key.id;
    initialOffset = -1;
  }

  const idx = COF_MAJOR_IDS.indexOf(homeKeyId);
  if (idx === -1) return { homeKeyId: baseCtx.key.id, initialOffset: 0, steps: [] };

  const flatKeyId = COF_MAJOR_IDS[(idx + 11) % 12]; // -1: 1 step flatter / darker
  const sharpKeyId = COF_MAJOR_IDS[(idx + 1) % 12]; // +1: 1 step sharper / brighter

  const homeMajCtx = getKeyContext(homeKeyId, 'major');
  const flatMajCtx = getKeyContext(flatKeyId, 'major');
  const sharpMajCtx = getKeyContext(sharpKeyId, 'major');

  const mixoCtx = getKeyContext(flatKeyId, 'mixolydian');
  const phrygCtx = getKeyContext(flatKeyId, 'phrygian');
  const lydCtx = getKeyContext(sharpKeyId, 'lydian');
  const dorCtx = getKeyContext(sharpKeyId, 'dorian');

  const flatSig = formatSigBadge(flatMajCtx.key);
  const homeSig = formatSigBadge(homeMajCtx.key);
  const sharpSig = formatSigBadge(sharpMajCtx.key);

  const flatDiff = COF_DIFF_NOTES.toFlat(homeKeyId);
  const sharpDiff = COF_DIFF_NOTES.toSharp(homeKeyId);

  const homeFocusMode = isMinorHome
    ? (baseFocusMode === 'harmonicMinor' ? 'harmonicMinor' : 'minor')
    : 'major';

  const steps = [
    {
      offset: -1,
      stepBadge: '-1',
      keyId: flatKeyId,
      focusMode: isMinorHome ? 'phrygian' : 'mixolydian',
      keyPair: `${flatMajCtx.key.majorName} / ${flatMajCtx.key.minorName}`,
      shortKeyPair: shortKeyPairLabel(flatMajCtx.key),
      modePair: `${mixoCtx.modalRootDisplay} Mixolydian / ${phrygCtx.modalRootDisplay} Phrygian`,
      shortModePair: 'Mixolydian / Phrygian',
      sigLabel: flatSig,
      sigDescription: flatMajCtx.key.sigDescription,
      diffNote: flatDiff,
      label: `-1 · ${shortKeyPairLabel(flatMajCtx.key)} · Mixolydian / Phrygian (${flatSig})`,
      tooltip: `Darker (-1): ${mixoCtx.modalRootDisplay} Mixolydian / ${phrygCtx.modalRootDisplay} Phrygian — ${flatMajCtx.key.majorName} / ${flatMajCtx.key.minorName} (${flatMajCtx.key.sigDescription}, ${flatDiff})`,
    },
    {
      offset: 0,
      stepBadge: '+0',
      keyId: homeKeyId,
      focusMode: homeFocusMode,
      keyPair: `${homeMajCtx.key.majorName} / ${homeMajCtx.key.minorName}`,
      shortKeyPair: shortKeyPairLabel(homeMajCtx.key),
      modePair: `${homeMajCtx.key.majorName} / ${homeMajCtx.key.minorName}`,
      shortModePair: 'Major / Minor',
      sigLabel: homeSig,
      sigDescription: homeMajCtx.key.sigDescription,
      diffNote: 'home',
      label: `+0 · ${shortKeyPairLabel(homeMajCtx.key)} · Major / Minor (${homeSig})`,
      tooltip: `Detected Home (+0): ${homeMajCtx.key.majorName} / ${homeMajCtx.key.minorName} (${homeMajCtx.key.sigDescription})`,
    },
    {
      offset: 1,
      stepBadge: '+1',
      keyId: sharpKeyId,
      focusMode: isMinorHome ? 'dorian' : 'lydian',
      keyPair: `${sharpMajCtx.key.majorName} / ${sharpMajCtx.key.minorName}`,
      shortKeyPair: shortKeyPairLabel(sharpMajCtx.key),
      modePair: `${lydCtx.modalRootDisplay} Lydian / ${dorCtx.modalRootDisplay} Dorian`,
      shortModePair: 'Lydian / Dorian',
      sigLabel: sharpSig,
      sigDescription: sharpMajCtx.key.sigDescription,
      diffNote: sharpDiff,
      label: `+1 · ${shortKeyPairLabel(sharpMajCtx.key)} · Lydian / Dorian (${sharpSig})`,
      tooltip: `Brighter (+1): ${lydCtx.modalRootDisplay} Lydian / ${dorCtx.modalRootDisplay} Dorian — ${sharpMajCtx.key.majorName} / ${sharpMajCtx.key.minorName} (${sharpMajCtx.key.sigDescription}, ${sharpDiff})`,
    },
  ];

  return { homeKeyId, initialOffset, steps };
}

/**
 * Return the bounded 3-step (-1 / +0 / +1) Circle-of-Fifths & modal neighborhood
 * for quick brighter/darker experimentation without unbounded drift.
 */
export function getCircleOfFifthsAlternates(keyId, focusMode = 'major') {
  return buildKeyNeighborhood(keyId, focusMode).steps;
}

/**
 * Mode-aware key detector combining Krumhansl-Schmuckler chromagram correlation
 * (Major, Minor, Dorian, Mixolydian, Lydian) with chord-duration harmonic gravity.
 * Returns Circle-of-Fifths ±1 accidental and modal alternates for quick human vetting.
 */
export function detectKeyAndMode(chromaSum, segments = []) {
  // Accumulate chord-duration weighted pitch-class evidence when segments are available
  const chordGravity = new Float64Array(12);
  const rootBonus = new Float64Array(12);
  let hasSegments = false;
  if (Array.isArray(segments) && segments.length > 0) {
    for (const seg of segments) {
      const dur = Math.max(0, Number(seg.end) - Number(seg.start));
      if (!Number.isFinite(dur) || dur <= 0) continue;
      if (Number.isInteger(seg.rootPc) && seg.rootPc >= 0 && seg.rootPc < 12) {
        hasSegments = true;
        rootBonus[seg.rootPc] += dur;
        const spec = TEMPLATE_SPECS.find((sp) => sp.quality === seg.quality) || TEMPLATE_SPECS[0];
        for (const iv of spec.intervals) {
          chordGravity[(seg.rootPc + iv) % 12] += dur * 0.5;
        }
      }
    }
  }

  const totalDur = hasSegments ? rootBonus.reduce((a, b) => a + b, 0) : 0;
  const maxChroma = Math.max(1e-5, ...(chromaSum || [0]));
  const combined = new Float64Array(12);
  for (let i = 0; i < 12; i += 1) {
    const cNorm = (Number(chromaSum?.[i]) || 0) / maxChroma;
    const gNorm = totalDur > 0 ? (chordGravity[i] / Math.max(1e-5, Math.max(...chordGravity))) : 0;
    combined[i] = totalDur > 0 ? (0.55 * cNorm + 0.45 * gNorm) : cNorm;
  }

  const candidates = [];
  for (let pc = 0; pc < 12; pc += 1) {
    const relMajPc = (pc + 3) % 12;
    const rBoost = totalDur > 0 ? 0.04 * (rootBonus[pc] / totalDur) : 0;
    candidates.push({
      keyId: PC_TO_KEY_ID[pc],
      focusMode: 'major',
      rootPc: pc,
      score: scoreProfile(combined, pc, KS_MAJOR) + rBoost,
    });
    candidates.push({
      keyId: PC_TO_KEY_ID[relMajPc],
      focusMode: 'minor',
      rootPc: pc,
      score: scoreProfile(combined, pc, KS_MINOR) + rBoost * 0.9,
    });
    // Modal candidates require a small extra margin (-0.035) so pure Major/Minor stay clean unless mode truly fits
    candidates.push({
      keyId: PC_TO_KEY_ID[(pc + 10) % 12],
      focusMode: 'dorian',
      rootPc: pc,
      score: scoreProfile(combined, pc, KS_DORIAN) + rBoost * 0.8 - 0.035,
    });
    candidates.push({
      keyId: PC_TO_KEY_ID[(pc + 5) % 12],
      focusMode: 'mixolydian',
      rootPc: pc,
      score: scoreProfile(combined, pc, KS_MIXOLYDIAN) + rBoost * 0.8 - 0.035,
    });
    candidates.push({
      keyId: PC_TO_KEY_ID[(pc + 7) % 12],
      focusMode: 'lydian',
      rootPc: pc,
      score: scoreProfile(combined, pc, KS_LYDIAN) + rBoost * 0.8 - 0.045,
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0] || { keyId: 'C', focusMode: 'major', rootPc: 0, score: 0 };
  const alternates = getCircleOfFifthsAlternates(best.keyId, best.focusMode);

  return {
    keyId: best.keyId,
    focusMode: best.focusMode,
    rootPc: best.rootPc,
    score: best.score,
    keyLabel: formatKeyLabel(best.keyId, best.focusMode),
    alternates,
  };
}

export function detectKeyFromChroma(chromaSum) {
  let best = { keyId: 'C', focusMode: 'major', score: -Infinity, rootPc: 0 };

  for (let pc = 0; pc < 12; pc += 1) {
    const majScore = scoreProfile(chromaSum, pc, KS_MAJOR);
    if (majScore > best.score) {
      best = { keyId: PC_TO_KEY_ID[pc], focusMode: 'major', score: majScore, rootPc: pc };
    }
    const minScore = scoreProfile(chromaSum, pc, KS_MINOR);
    if (minScore > best.score) {
      // Relative major root is +3 semitones above minor root
      const relMajPc = (pc + 3) % 12;
      best = { keyId: PC_TO_KEY_ID[relMajPc], focusMode: 'minor', score: minScore, rootPc: pc };
    }
  }
  return best;
}

function scoreKeyFromChroma(chromaSum, rootPc, focusMode) {
  const profile = focusMode === 'minor' ? KS_MINOR : KS_MAJOR;
  const rot = new Float32Array(12);
  for (let i = 0; i < 12; i += 1) {
    rot[(rootPc + i) % 12] = profile[i];
  }
  return pearsonCorrelation(chromaSum, rot);
}

function formatKeyLabel(keyId, focusMode) {
  const ctx = getKeyContext(keyId, focusMode);
  if (focusMode === 'minor') return `${ctx.key.minorName} / ${ctx.key.majorName}`;
  if (focusMode === 'major') return `${ctx.key.majorName} / ${ctx.key.minorName}`;
  const modeLabel = focusMode === 'harmonicMinor'
    ? 'Harmonic Minor'
    : (MODE_META[focusMode]?.shortLabel || (focusMode.charAt(0).toUpperCase() + focusMode.slice(1)));
  return `${ctx.scaleSequence?.[0]?.display || keyId} ${modeLabel}`;
}

function clamp01(value) {
  return Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0));
}

function sameSegmentChord(a, b) {
  if (!a || !b) return false;
  if (a.id && b.id) return a.id === b.id;
  if (a.symbol && b.symbol) return a.symbol === b.symbol;
  return false;
}

function mergeConsecutiveSegments(list, maxGap = 0.35) {
  const merged = [];
  for (const seg of list) {
    const prev = merged[merged.length - 1];
    if (prev && sameSegmentChord(prev, seg) && seg.start - prev.end <= maxGap) {
      prev.end = Math.max(prev.end, seg.end);
    } else {
      merged.push({ ...seg });
    }
  }
  return merged;
}

/**
 * Clean a chord timeline by resolving overlaps, merging consecutive identical chord IDs/symbols
 * within `0.35s`, and absorbing transient `< minDuration` flicker segments into neighbors.
 *
 * @param {Array<object>} segments
 * @param {{ minDuration?: number }} [options]
 * @returns {Array<object>}
 */
export function cleanTimelineSegments(segments, { minDuration = 0.6 } = {}) {
  if (!Array.isArray(segments) || segments.length === 0) return [];
  const maxGap = 0.35;
  const minDur = Number.isFinite(minDuration) && minDuration > 0 ? minDuration : 0.6;

  // Normalize, clone, and sort chronologically
  const normalized = [];
  for (const seg of segments) {
    if (!seg || typeof seg !== 'object') continue;
    const start = Number(seg.start);
    const end = Number(seg.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) continue;
    normalized.push({ ...seg, start, end });
  }
  if (normalized.length === 0) return [];
  normalized.sort((a, b) => (a.start !== b.start ? a.start - b.start : b.end - a.end));

  // Resolve overlaps from live capture jitter without dropping the dominant span
  let cleaned = [];
  for (const seg of normalized) {
    const prev = cleaned[cleaned.length - 1];
    if (prev && seg.start < prev.end) {
      const nextStart = prev.end;
      if (seg.end <= nextStart) continue;
      seg.start = nextStart;
    }
    cleaned.push(seg);
  }

  cleaned = mergeConsecutiveSegments(cleaned, maxGap);

  // Iteratively absorb the shortest `< minDuration` flicker segment into its best neighbor
  const maxIterations = cleaned.length * 4 + 16;
  for (let iter = 0; iter < maxIterations && cleaned.length > 1; iter += 1) {
    let shortestIdx = -1;
    let shortestDur = Infinity;
    for (let i = 0; i < cleaned.length; i += 1) {
      const dur = cleaned[i].end - cleaned[i].start;
      if (dur < minDur - 1e-6 && dur < shortestDur) {
        shortestDur = dur;
        shortestIdx = i;
      }
    }
    if (shortestIdx === -1) break;

    const cur = cleaned[shortestIdx];
    const prev = shortestIdx > 0 ? cleaned[shortestIdx - 1] : null;
    const next = shortestIdx < cleaned.length - 1 ? cleaned[shortestIdx + 1] : null;
    const gapPrev = prev ? cur.start - prev.end : Infinity;
    const gapNext = next ? next.start - cur.end : Infinity;

    let target = null;
    if (prev && next && gapPrev <= maxGap && gapNext <= maxGap) {
      if (sameSegmentChord(prev, next)) {
        // Sandwich flicker between identical chords: absorb into prev so merge collapses all 3
        target = 'prev';
      } else {
        const prevDur = prev.end - prev.start;
        const nextDur = next.end - next.start;
        target = prevDur >= nextDur ? 'prev' : 'next';
      }
    } else if (prev && gapPrev <= maxGap) {
      target = 'prev';
    } else if (next && gapNext <= maxGap) {
      target = 'next';
    } else if (prev && next) {
      if (Math.min(gapPrev, gapNext) <= 1.0) {
        target = gapPrev <= gapNext ? 'prev' : 'next';
      }
    } else if (prev && gapPrev <= 1.0) {
      target = 'prev';
    } else if (next && gapNext <= 1.0) {
      target = 'next';
    }

    if (target === 'prev') {
      prev.end = Math.max(prev.end, cur.end);
      cleaned.splice(shortestIdx, 1);
    } else if (target === 'next') {
      next.start = Math.min(next.start, cur.start);
      cleaned.splice(shortestIdx, 1);
    } else {
      // Isolated orphan blip far from any neighbor (> 1.0s gap on both sides)
      cleaned.splice(shortestIdx, 1);
    }

    cleaned = mergeConsecutiveSegments(cleaned, maxGap);
  }

  return cleaned.map((seg) => ({
    ...seg,
    start: Number(seg.start.toFixed(3)),
    end: Number(seg.end.toFixed(3)),
  }));
}

function snapModulationTime(segments, targetTime, minTime, maxTime, prevDiatonicMap, nextDiatonicMap) {
  let bestBoth = null;
  let bestNonDiatonic = null;
  for (const seg of segments) {
    if (seg.start < minTime || seg.start > maxTime) continue;
    if (prevDiatonicMap.has(seg.id)) continue;
    const dist = Math.abs(seg.start - targetTime);
    if (!bestNonDiatonic || dist < bestNonDiatonic.dist) {
      bestNonDiatonic = { time: seg.start, dist };
    }
    if (nextDiatonicMap.has(seg.id) && (!bestBoth || dist < bestBoth.dist)) {
      bestBoth = { time: seg.start, dist };
    }
  }
  if (bestBoth) return Number(bestBoth.time.toFixed(3));
  if (bestNonDiatonic) return Number(bestNonDiatonic.time.toFixed(3));
  return Number(Math.max(minTime, targetTime).toFixed(3));
}

function detectKeyChanges(frames, segments, hopSec, overallKeyResult) {
  const winSec = 14;
  const kcHopSec = 2;
  const minMargin = 0.12;
  const minHoldSec = 6;
  const winFrames = Math.max(1, Math.round(winSec / hopSec));
  const kcHopFrames = Math.max(1, Math.round(kcHopSec / hopSec));

  const sumWindow = (startIdx) => {
    const winChroma = new Float64Array(12);
    let active = 0;
    const endIdx = Math.min(frames.length, startIdx + winFrames);
    for (let j = startIdx; j < endIdx; j += 1) {
      const f = frames[j];
      if (!f.isMusical) continue;
      active += 1;
      for (let p = 0; p < 12; p += 1) winChroma[p] += f.chroma[p];
    }
    return { winChroma, active };
  };

  // Fallback when track is shorter than one 14s analysis window
  if (frames.length < winFrames) {
    return [{
      time: 0,
      keyId: overallKeyResult.keyId,
      focusMode: overallKeyResult.focusMode,
      keyLabel: formatKeyLabel(overallKeyResult.keyId, overallKeyResult.focusMode),
      confidence: Number(clamp01(overallKeyResult.score).toFixed(2)),
    }];
  }

  let currentKey = {
    keyId: overallKeyResult.keyId,
    focusMode: overallKeyResult.focusMode,
    rootPc: overallKeyResult.rootPc,
    score: overallKeyResult.score,
  };
  let initialSet = false;
  const keyChanges = [];
  let pending = null;

  for (let i = 0; i + winFrames <= frames.length; i += kcHopFrames) {
    const { winChroma, active } = sumWindow(i);
    if (active < Math.max(2, Math.floor(winFrames * 0.25))) continue;

    const winStartTime = frames[i].time;
    const cand = detectKeyFromChroma(winChroma);

    if (!initialSet) {
      currentKey = {
        keyId: cand.keyId,
        focusMode: cand.focusMode,
        rootPc: cand.rootPc,
        score: cand.score,
      };
      keyChanges.push({
        time: 0,
        keyId: currentKey.keyId,
        focusMode: currentKey.focusMode,
        keyLabel: formatKeyLabel(currentKey.keyId, currentKey.focusMode),
        confidence: Number(clamp01(currentKey.score).toFixed(2)),
      });
      initialSet = true;
      continue;
    }

    const isDifferent = cand.keyId !== currentKey.keyId || cand.focusMode !== currentKey.focusMode;
    const curScore = scoreKeyFromChroma(winChroma, currentKey.rootPc, currentKey.focusMode);

    if (isDifferent && cand.score - curScore > minMargin) {
      if (pending && pending.keyId === cand.keyId && pending.focusMode === cand.focusMode) {
        pending.lastTime = winStartTime;
        pending.scoreSum += cand.score;
        pending.count += 1;
      } else {
        pending = {
          keyId: cand.keyId,
          focusMode: cand.focusMode,
          rootPc: cand.rootPc,
          firstSeenTime: winStartTime,
          lastTime: winStartTime,
          scoreSum: cand.score,
          count: 1,
        };
      }

      if (pending.lastTime - pending.firstSeenTime >= minHoldSec) {
        const lastChangeTime = keyChanges[keyChanges.length - 1].time;
        const { map: prevMap } = buildDiatonicLookup(currentKey.keyId, currentKey.focusMode);
        const { map: nextMap } = buildDiatonicLookup(pending.keyId, pending.focusMode);
        const targetTime = pending.firstSeenTime + winSec * 0.5;
        const minSnapTime = Math.max(lastChangeTime + 0.01, pending.firstSeenTime - 2);
        const maxSnapTime = pending.firstSeenTime + winSec;
        const snappedTime = snapModulationTime(
          segments,
          targetTime,
          minSnapTime,
          maxSnapTime,
          prevMap,
          nextMap,
        );

        const avgConfidence = pending.scoreSum / Math.max(1, pending.count);
        currentKey = {
          keyId: pending.keyId,
          focusMode: pending.focusMode,
          rootPc: pending.rootPc,
          score: avgConfidence,
        };
        keyChanges.push({
          time: snappedTime,
          keyId: currentKey.keyId,
          focusMode: currentKey.focusMode,
          keyLabel: formatKeyLabel(currentKey.keyId, currentKey.focusMode),
          confidence: Number(clamp01(avgConfidence).toFixed(2)),
        });
        pending = null;
      }
    } else {
      pending = null;
    }
  }

  if (!initialSet) {
    keyChanges.push({
      time: 0,
      keyId: overallKeyResult.keyId,
      focusMode: overallKeyResult.focusMode,
      keyLabel: formatKeyLabel(overallKeyResult.keyId, overallKeyResult.focusMode),
      confidence: Number(clamp01(overallKeyResult.score).toFixed(2)),
    });
  }

  return keyChanges;
}

function matchChordFrame(chroma, diatonicMap, priorWeight = 0.08) {
  // Subtract broadband noise floor (bottom-half chroma average) so flat wind/hiss doesn't get a
  // free 0.574 cosine match against 4-note 7th/m7b5 chord templates (e.g. Bmaj7 / Dbm7b5).
  const sorted = Array.from(chroma).sort((a, b) => a - b);
  const noiseFloor = ((sorted[0] + sorted[1] + sorted[2] + sorted[3] + sorted[4] + sorted[5]) / 6) * 0.85;
  const centered = new Float32Array(12);
  let norm = 0;
  for (let i = 0; i < 12; i += 1) {
    const v = Math.max(0, chroma[i] - noiseFloor);
    centered[i] = v;
    norm += v * v;
  }
  norm = Math.sqrt(norm);
  if (norm < 1e-4) return null;

  let bestTpl = null;
  let bestScore = -Infinity;
  let bestDot = -1;

  for (const tpl of CHORD_TEMPLATES) {
    let dot = 0;
    for (let i = 0; i < 12; i += 1) dot += (centered[i] / norm) * tpl.vec[i];
    // Gentle diatonic prior suppresses passing-tone chromatic jitter; tiny triad tie-breaker keeps pure triads clean
    const prior = diatonicMap && diatonicMap.has(tpl.id) ? priorWeight : 0;
    const simplicity = tpl.isTriad ? 0.012 : 0;
    const score = dot + prior + simplicity;
    if (score > bestScore) {
      bestScore = score;
      bestDot = dot;
      bestTpl = tpl;
    }
  }

  if (!bestTpl || bestDot < DETECTOR_GATES.minTemplateCosine) return null;
  return { tpl: bestTpl, confidence: Math.max(0, Math.min(1, bestScore)), rawCosine: bestDot };
}

function buildDiatonicLookup(keyId, focusMode) {
  const ctx = getKeyContext(keyId, focusMode);
  const map = new Map();
  // Index BOTH diatonic triads AND diatonic jazz 7ths directly by exact quality (zero dim->min mismatch!)
  for (const style of ['triads', 'jazz7']) {
    const chords = getDiatonicChords(ctx, style);
    chords.forEach((ch) => {
      map.set(`${ch.rootPc}:${ch.quality}`, ch);
    });
  }
  return { ctx, map };
}

function formatChordResult(tpl, confidence, keyCtx, diatonicMap) {
  const diatonic = diatonicMap.get(tpl.id);
  const useFlats = keyCtx.key.sigType === 'flat';
  const rootName = diatonic
    ? diatonic.rootDisplay
    : (useFlats ? FLAT_NAMES[tpl.rootPc] : SHARP_NAMES[tpl.rootPc]);
  const symbol = diatonic ? diatonic.symbol : `${rootName}${tpl.suffix}`;
  // Always compute chordPcs and chordToneNames strictly from tpl.intervals (guarantees exact dim/m7b5/7th notes!)
  const chordPcs = new Set(tpl.intervals.map((iv) => (tpl.rootPc + iv) % 12));
  const chordToneNames = tpl.intervals.map((iv) => {
    const pc = (tpl.rootPc + iv) % 12;
    const scaleInfo = keyCtx.pcMap.get(pc);
    return scaleInfo ? scaleInfo.display : (useFlats ? FLAT_NAMES[pc] : SHARP_NAMES[pc]);
  });

  return {
    id: tpl.id,
    symbol,
    roman: diatonic ? diatonic.roman : 'chr',
    func: diatonic ? diatonic.func : 'predominant',
    rootPc: tpl.rootPc,
    quality: tpl.quality,
    chordPcs,
    chordToneNames,
    confidence: Number(confidence.toFixed(2)),
  };
}

/**
 * Estimate BPM & beat phase from any uniform-rate RMS energy envelope (shared by Local Audio & Live Tab Audio).
 *
 * @param {Float32Array|number[]} rmsEnv
 * @param {number} frameRate - Samples per second (e.g. 100 Hz for Local Audio, 50 Hz for Live Tab)
 * @param {number} [startOffsetSec=0] - Timestamp of rmsEnv[0] in media seconds
 */
export function estimateBeatGridFromEnvelope(rmsEnv, frameRate, startOffsetSec = 0) {
  const empty = { bpm: null, firstBeatSec: null, beatsPerBar: 4, beatConfidence: 0 };
  if (!rmsEnv || !rmsEnv.length || !Number.isFinite(frameRate) || frameRate < 10) return empty;
  const frameCount = rmsEnv.length;
  if (frameCount / frameRate < 4.0) return empty;

  const onset = new Float32Array(frameCount);
  let meanOnset = 0;
  for (let f = 1; f < frameCount; f += 1) {
    const diff = Number(rmsEnv[f]) - Number(rmsEnv[f - 1]);
    onset[f] = diff > 0 ? diff : 0;
    meanOnset += onset[f];
  }
  meanOnset /= frameCount;
  if (meanOnset < 1e-5) return empty;

  let energyVar = 0;
  for (let f = 0; f < frameCount; f += 1) {
    const d = onset[f] - meanOnset;
    onset[f] = d;
    energyVar += d * d;
  }
  if (energyVar < 1e-9) return empty;

  // Autocorrelation across musical tempo band (60..180 BPM)
  const minLag = Math.max(1, Math.round((60 / 180) * frameRate));
  const maxLag = Math.min(Math.floor(frameCount / 3), Math.round((60 / 60) * frameRate));
  if (maxLag <= minLag) return empty;

  let bestLag = -1;
  let bestCorr = -Infinity;
  const acf = new Float32Array(maxLag + 1);

  for (let lag = minLag; lag <= maxLag; lag += 1) {
    let sum = 0;
    const limit = frameCount - lag;
    for (let i = 0; i < limit; i += 1) {
      sum += onset[i] * onset[i + lag];
    }
    // Gentle Gaussian prior favoring common guitar tempos (~100-120 BPM) without locking out slow/fast
    const bpmCand = (60 * frameRate) / lag;
    const prior = 0.92 + 0.08 * Math.exp(-Math.pow((bpmCand - 108) / 48, 2));
    const normCorr = (sum / energyVar) * prior;
    acf[lag] = normCorr;
    if (normCorr > bestCorr) {
      bestCorr = normCorr;
      bestLag = lag;
    }
  }

  if (bestLag < 0 || bestCorr < 0.06) {
    return empty;
  }

  // Parabolic peak interpolation removes integer-frame BPM quantization (especially at 50 Hz Live Tab)
  let refinedLag = bestLag;
  if (bestLag > minLag && bestLag < maxLag) {
    const y0 = acf[bestLag - 1];
    const y1 = acf[bestLag];
    const y2 = acf[bestLag + 1];
    const denom = y0 - 2 * y1 + y2;
    if (Math.abs(denom) > 1e-9) {
      const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / denom));
      refinedLag = bestLag + delta;
    }
  }

  const bpm = Math.round(Math.max(40, Math.min(240, (60 * frameRate) / refinedLag)));
  const beatPeriodFrames = (60 / bpm) * frameRate;

  // Phase-align firstBeatSec by folding onset peaks modulo beatPeriodFrames
  const bins = Math.max(8, Math.round(beatPeriodFrames));
  const phaseHist = new Float64Array(bins);
  for (let f = 1; f < frameCount; f += 1) {
    const val = Number(rmsEnv[f]) - Number(rmsEnv[f - 1]);
    if (val <= 0) continue;
    const idx = Math.floor((f % beatPeriodFrames) * (bins / beatPeriodFrames)) % bins;
    phaseHist[idx] += val;
  }
  let bestPhaseBin = 0;
  for (let b = 1; b < bins; b += 1) {
    if (phaseHist[b] > phaseHist[bestPhaseBin]) bestPhaseBin = b;
  }
  const offset = Number.isFinite(startOffsetSec) && startOffsetSec >= 0 ? startOffsetSec : 0;
  const firstBeatSec = Number((offset + (bestPhaseBin / bins) * (60 / bpm)).toFixed(3));
  const beatConfidence = Number(Math.max(0, Math.min(1, bestCorr * 2.5)).toFixed(2));

  return {
    bpm,
    firstBeatSec,
    beatsPerBar: 4,
    beatConfidence,
  };
}

/**
 * Resample irregular { t, rms } samples captured during Live Tab Audio onto a uniform
 * 50 Hz envelope and estimate BPM + firstBeatSec (TODO #20).
 *
 * @param {Array<{ t: number, rms: number }>} samples
 * @param {number} [targetHz=50]
 */
export function estimateLiveBeatGrid(samples, targetHz = 50) {
  const empty = { bpm: null, firstBeatSec: null, beatsPerBar: 4, beatConfidence: 0 };
  if (!Array.isArray(samples) || samples.length < 120) return empty;
  const tStart = Number(samples[0].t);
  const tEnd = Number(samples[samples.length - 1].t);
  if (!Number.isFinite(tStart) || !Number.isFinite(tEnd) || tEnd - tStart < 4.5) return empty;

  const span = Math.min(180, tEnd - tStart);
  const origin = tEnd - span;
  const count = Math.floor(span * targetHz);
  if (count < 200) return empty;

  const env = new Float32Array(count);
  let cursor = 0;
  while (cursor < samples.length - 1 && samples[cursor + 1].t < origin) cursor += 1;

  for (let i = 0; i < count; i += 1) {
    const t = origin + i / targetHz;
    while (cursor < samples.length - 2 && samples[cursor + 1].t <= t) cursor += 1;
    const a = samples[cursor];
    const b = samples[cursor + 1] || a;
    const dt = b.t - a.t;
    if (dt > 1e-6 && dt < 0.5) {
      const frac = Math.max(0, Math.min(1, (t - a.t) / dt));
      env[i] = a.rms + frac * (b.rms - a.rms);
    } else {
      env[i] = a.rms;
    }
  }
  return estimateBeatGridFromEnvelope(env, targetHz, origin);
}

/**
 * Lightweight pure-JS beat-grid estimator (onset-energy envelope + autocorrelation).
 * Returns { bpm, firstBeatSec, beatsPerBar, beatConfidence } or nulls when rhythm is unclear.
 *
 * @param {Float32Array} mono
 * @param {number} sampleRate
 */
export function estimateBeatGrid(mono, sampleRate) {
  const empty = { bpm: null, firstBeatSec: null, beatsPerBar: 4, beatConfidence: 0 };
  if (!mono || !mono.length || !Number.isFinite(sampleRate) || sampleRate <= 0) return empty;
  if (mono.length / sampleRate < 4.0) return empty;

  const hopSamples = Math.max(128, Math.round(sampleRate * 0.01)); // 10ms envelope frames
  const frameRate = sampleRate / hopSamples;
  const frameCount = Math.floor(mono.length / hopSamples);
  if (frameCount < 200) return empty;

  const rmsEnv = new Float32Array(frameCount);
  for (let f = 0; f < frameCount; f += 1) {
    const base = f * hopSamples;
    let sumSq = 0;
    for (let i = 0; i < hopSamples; i += 1) {
      const v = mono[base + i];
      sumSq += v * v;
    }
    rmsEnv[f] = Math.sqrt(sumSq / hopSamples);
  }
  return estimateBeatGridFromEnvelope(rmsEnv, frameRate, 0);
}

/**
 * Analyze a full decoded Web Audio AudioBuffer into a detected Key + Chordify-style chord timeline.
 */
export function analyzeAudioBuffer(audioBuffer) {
  const sr = audioBuffer.sampleRate;
  const len = audioBuffer.length;
  const chCount = audioBuffer.numberOfChannels;

  // Mix down to mono Float32Array
  const mono = new Float32Array(len);
  for (let c = 0; c < chCount; c += 1) {
    const data = audioBuffer.getChannelData(c);
    const scale = 1 / chCount;
    for (let i = 0; i < len; i += 1) mono[i] += data[i] * scale;
  }

  const N = 8192;
  const hopSec = 0.5;
  const hopSamples = Math.max(1024, Math.floor(sr * hopSec));
  const hann = new Float32Array(N);
  for (let i = 0; i < N; i += 1) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
  }

  // Precompute FFT bin -> continuous pitch class weights (75 Hz .. 2400 Hz)
  const minBin = Math.max(1, Math.floor((75 * N) / sr));
  const maxBin = Math.min(N / 2 - 1, Math.ceil((2400 * N) / sr));
  const binPc = new Int8Array(maxBin + 1);
  const binWeight = new Float32Array(maxBin + 1);
  for (let b = minBin; b <= maxBin; b += 1) {
    const freq = (b * sr) / N;
    const midiFloat = 69 + 12 * Math.log2(freq / 440);
    const nearest = Math.round(midiFloat);
    const dist = Math.abs(midiFloat - nearest);
    binPc[b] = ((nearest % 12) + 12) % 12;
    // Emphasize guitar/band body fundamentals (110 Hz .. 1100 Hz)
    const octWeight = freq < 130 ? 0.85 : freq < 1100 ? 1.0 : 0.72;
    binWeight[b] = Math.exp(-dist * dist * 8.0) * octWeight;
  }

  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const frames = [];
  const chromaSum = new Float64Array(12);
  const kTable = buildKWeightTable(N, sr);
  const halfN = N >> 1;
  // Hann window coherent power factor (mean of hann^2 = 3/8 = 0.375) for Parseval momentary LUFS
  const hannPowerDenom = 0.375 * N * N;
  const bandBins = Math.max(1, maxBin - minBin + 1);

  for (let pos = 0; pos + N <= len; pos += hopSamples) {
    let energy = 0;
    for (let i = 0; i < N; i += 1) {
      const s = mono[pos + i];
      energy += s * s;
      re[i] = s * hann[i];
      im[i] = 0;
    }
    const rms = Math.sqrt(energy / N);
    const chroma = new Float32Array(12);
    let lufs = -100;
    let flatness = 1;
    let contrast = 0;

    // Skip FFT only for true digital near-silence (< -54 dBFS)
    if (rms >= 0.002) {
      fftRadix2(re, im);

      // Exact Parseval K-weighted momentary loudness (ITU-R BS.1770-4)
      let kWeightedSum = (re[0] * re[0] + im[0] * im[0]) * kTable[0]
        + (re[halfN] * re[halfN] + im[halfN] * im[halfN]) * kTable[halfN];
      for (let b = 1; b < halfN; b += 1) {
        kWeightedSum += 2 * (re[b] * re[b] + im[b] * im[b]) * kTable[b];
      }
      const kMeanSq = kWeightedSum / hannPowerDenom;
      lufs = kMeanSq > 1e-12 ? -0.691 + 10 * Math.log10(kMeanSq) : -100;

      let logMagSum = 0;
      let magSum = 0;
      for (let b = minBin; b <= maxBin; b += 1) {
        const mag = Math.hypot(re[b], im[b]);
        const safeMag = mag + 1e-12;
        logMagSum += Math.log(safeMag);
        magSum += safeMag;
        // Log compression prevents kick drum/bass from overpowering guitar chords
        const compressed = Math.log1p(10 * mag) * binWeight[b];
        chroma[binPc[b]] += compressed;
      }
      const geoMean = Math.exp(logMagSum / bandBins);
      const arithMean = magSum / bandBins;
      flatness = arithMean > 1e-12 ? geoMean / arithMean : 1;
      contrast = computeChromaContrast(chroma);
    }

    frames.push({ time: pos / sr, rms, lufs, flatness, contrast, chroma, isMusical: false });
  }

  // Compute adaptive track loudness reference (P85 of active frames > -44 LUFS):
  // - Mastered tracks (~-14..-16 LUFS) land right at the -30.5 LUFS floor.
  // - Quieter recordings (e.g. -26 LUFS) adapt down to max(-38.0, P85 - 16.5 LU).
  const activeLufs = frames
    .map((f) => f.lufs)
    .filter((v) => v > -44)
    .sort((a, b) => a - b);
  let floorLufs = DETECTOR_GATES.masteredFloorLufs;
  let twilightCeilLufs = DETECTOR_GATES.twilightCeilLufs;
  if (activeLufs.length >= 6) {
    const p85 = activeLufs[Math.floor(0.85 * (activeLufs.length - 1))];
    floorLufs = Math.max(
      DETECTOR_GATES.minAdaptiveFloorLufs,
      Math.min(DETECTOR_GATES.masteredFloorLufs, p85 - DETECTOR_GATES.relativeDropLu),
    );
    twilightCeilLufs = Math.min(
      DETECTOR_GATES.twilightCeilLufs,
      Math.max(floorLufs + 3.0, p85 - DETECTOR_GATES.twilightRelativeLu),
    );
  }

  for (const f of frames) {
    f.isMusical = passesMusicalFrameGate(f, floorLufs, twilightCeilLufs);
    if (f.isMusical) {
      for (let p = 0; p < 12; p += 1) chromaSum[p] += f.chroma[p];
    }
  }

  // 1. Detect overall musical key (exclusively from musical frames — zero intro wind/talk pollution)
  const keyResult = detectKeyFromChroma(chromaSum);
  const { ctx: keyCtx, map: diatonicMap } = buildDiatonicLookup(keyResult.keyId, keyResult.focusMode);

  // 2. Match chords per 0.5s frame (non-musical / below-LUFS frames produce null = No Chord)
  const rawIds = frames.map((f) => {
    if (!f.isMusical) return null;
    return matchChordFrame(f.chroma, diatonicMap);
  });

  // 3. 5-frame temporal majority smoothing (eliminates transient snare/passing-note flicker)
  const smoothed = rawIds.map((item, idx) => {
    if (!item) return null;
    const counts = new Map();
    const lo = Math.max(0, idx - 2);
    const hi = Math.min(rawIds.length - 1, idx + 2);
    for (let j = lo; j <= hi; j += 1) {
      const r = rawIds[j];
      if (!r) continue;
      const cur = counts.get(r.tpl.id) || { count: 0, tpl: r.tpl, conf: 0 };
      cur.count += 1;
      cur.conf += r.confidence;
      counts.set(r.tpl.id, cur);
    }
    let winner = { count: -1, tpl: item.tpl, conf: item.confidence };
    for (const entry of counts.values()) {
      if (entry.count > winner.count || (entry.count === winner.count && entry.conf > winner.conf)) {
        winner = entry;
      }
    }
    return { tpl: winner.tpl, confidence: winner.conf / Math.max(1, winner.count) };
  });

  // 4. Merge consecutive identical chords into clean Chordify timeline segments
  const segments = [];
  for (let i = 0; i < smoothed.length; i += 1) {
    const s = smoothed[i];
    if (!s) continue;
    const t0 = frames[i].time;
    const t1 = i + 1 < frames.length ? frames[i + 1].time : audioBuffer.duration;
    const last = segments[segments.length - 1];
    if (last && last.id === s.tpl.id && t0 - last.end <= 0.6) {
      last.end = t1;
    } else {
      segments.push({
        start: t0,
        end: t1,
        ...formatChordResult(s.tpl, s.confidence, keyCtx, diatonicMap),
      });
    }
  }

  // 5. Detect modulations using a 14s sliding Krumhansl-Schmuckler window (2s hop, hysteresis)
  const keyChanges = detectKeyChanges(frames, segments, hopSec, keyResult);
  // 6. Compute Circle-of-Fifths ±1 accidental / modal vetting alternates
  const modeAware = detectKeyAndMode(chromaSum, segments);
  const alternates = modeAware.alternates || getCircleOfFifthsAlternates(keyResult.keyId, keyResult.focusMode);

  // Normalize summary chroma for UI visualizer
  const maxC = Math.max(1e-5, ...chromaSum);
  const chromaSummary = Array.from(chromaSum, (v) => v / maxC);
  const beatGrid = estimateBeatGrid(mono, sr);

  return {
    keyId: keyResult.keyId,
    focusMode: keyResult.focusMode,
    keyConfidence: Math.max(0, Math.min(1, keyResult.score)),
    keyLabel: formatKeyLabel(keyResult.keyId, keyResult.focusMode),
    keyChanges,
    alternates,
    duration: audioBuffer.duration,
    segments,
    chromaSummary,
    ...(beatGrid.bpm ? {
      bpm: beatGrid.bpm,
      firstBeatSec: beatGrid.firstBeatSec,
      beatsPerBar: beatGrid.beatsPerBar,
    } : {}),
  };
}

/**
 * Count pitch classes that are strong vs the peak. Melody lines light up ~1–2;
 * real block chords / pads usually light up 3+.
 */
function countStrongPitchClasses(chroma, maxV, ratio = 0.38) {
  if (maxV <= 0) return 0;
  const floor = maxV * ratio;
  let n = 0;
  for (let i = 0; i < 12; i += 1) {
    if (chroma[i] >= floor) n += 1;
  }
  return n;
}

/**
 * Harmony-band weight: bass + mid chord body counts more than thin high melody.
 * Vocals / leads above ~1.2 kHz get a lesser weight so a single sung note
 * is less likely to yank the chord label.
 */
function harmonyBandWeight(freqHz) {
  if (freqHz < 90) return 0.55; // rumble / kick — light
  if (freqHz < 450) return 1.25; // bass + chord fundamentals
  if (freqHz < 900) return 1.0; // chord body
  if (freqHz < 1400) return 0.45; // upper mids / melody
  return 0.22; // thin high lead / air
}

/**
 * Octave-specific vocal / lead-guitar melody hint detector (Beta Pro feature).
 * Uses harmonic summation across MIDI 55 (G3, 196 Hz) .. MIDI 84 (C6, 1047 Hz)
 * so kick/bass stay ignored and octave-up/down harmonic errors are suppressed.
 * Returns an ephemeral live hint { midi, pc, octave, noteName, confidence } or null.
 */
export function detectMelodyHintFromSpectrum(freqData, sampleRate, fftSize, keyCtx = null) {
  if (!freqData || !freqData.length || !sampleRate || !fftSize) return null;
  const binHz = sampleRate / fftSize;
  const maxBin = freqData.length - 1;

  const sampleMag = (hz) => {
    const center = Math.round(hz / binHz);
    if (center < 1 || center >= maxBin) return 0;
    let peakDb = -120;
    for (let d = -1; d <= 1; d += 1) {
      const db = freqData[center + d];
      if (Number.isFinite(db) && db > peakDb) peakDb = db;
    }
    if (peakDb <= -76) return 0;
    return Math.pow(10, (peakDb + 80) / 20);
  };

  const scalePcs = new Set();
  if (keyCtx?.pcMap && typeof keyCtx.pcMap.forEach === 'function') {
    keyCtx.pcMap.forEach((_, pc) => scalePcs.add(pc));
  }
  const prefersFlats = keyCtx?.key?.sigType === 'flat';
  const pcTable = prefersFlats ? FLAT_NAMES : SHARP_NAMES;

  const scores = [];
  let bestMidi = -1;
  let bestScore = 0;

  for (let midi = 55; midi <= 84; midi += 1) {
    const f0 = 440 * Math.pow(2, (midi - 69) / 12);
    const m1 = sampleMag(f0);
    if (m1 <= 0) {
      scores.push(0);
      continue;
    }
    const m2 = sampleMag(f0 * 2);
    const m3 = sampleMag(f0 * 3);
    const m4 = sampleMag(f0 * 4);

    // Suppress octave-down subharmonic ghosts: require fundamental energy vs 2nd harmonic
    if (m2 > 0 && m1 < m2 * 0.22) {
      scores.push(0);
      continue;
    }

    let score = m1 + 0.65 * m2 + 0.40 * m3 + 0.25 * m4;
    const pc = ((midi % 12) + 12) % 12;
    if (scalePcs.size > 0 && scalePcs.has(pc)) {
      score *= 1.08;
    }
    scores.push(score);
    if (score > bestScore) {
      bestScore = score;
      bestMidi = midi;
    }
  }

  if (bestMidi < 0 || bestScore <= 0) return null;

  const sorted = scores.slice().sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length * 0.5)] || 0;
  const mean = scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length);
  const baseline = Math.max(median, mean * 0.85, 1e-6);
  const prominence = bestScore / baseline;
  if (prominence < 1.65) return null;

  const pc = ((bestMidi % 12) + 12) % 12;
  const octave = Math.floor(bestMidi / 12) - 1;
  const noteName = `${pcTable[pc]}${octave}`;
  const confidence = Math.max(0, Math.min(1, (prominence - 1.4) / 3.2));
  return { midi: bestMidi, pc, octave, noteName, confidence };
}

/**
 * @param {AnalyserNode} analyserNode
 * @param {number} sampleRate
 * @param {object} keyCtx
 * @param {{ prevChroma?: number[]|Float32Array|null, smooth?: number, detectMelody?: boolean }} [options]
 */
export function analyzeLiveAnalyser(analyserNode, sampleRate, keyCtx, options = {}) {
  const prevChroma = options.prevChroma || null;
  const smooth = Number.isFinite(options.smooth) ? options.smooth : 0.72;
  // Compensate if the studio's playback volume slider is below 100% so -30.5 LUFS reflects source track loudness
  const volumeGain = Number.isFinite(options.volumeGain) && options.volumeGain > 0
    ? Math.max(0.15, Math.min(1, options.volumeGain))
    : 1;
  const volumeDbComp = -20 * Math.log10(volumeGain);
  const floorLufs = Number.isFinite(options.floorLufs)
    ? options.floorLufs
    : DETECTOR_GATES.masteredFloorLufs;
  const twilightCeilLufs = Number.isFinite(options.twilightCeilLufs)
    ? options.twilightCeilLufs
    : Math.min(DETECTOR_GATES.twilightCeilLufs, floorLufs + 10.0);

  const fftSize = analyserNode.fftSize;
  const freqData = new Float32Array(analyserNode.frequencyBinCount);
  analyserNode.getFloatFrequencyData(freqData);

  const kTable = buildKWeightTable(fftSize, sampleRate);
  // Web Audio AnalyserNode applies a Blackman window (mean(w^2) = 0.30456) and scales FFT by 1/N.
  // By Parseval's theorem, summing |X[k]/N|^2 across positive bins 1..N/2 yields 0.5 * mean(w^2) * RMS^2.
  const blackmanOneSidedPowerScale = 0.15228;
  let kPowerSum = 0;
  for (let b = 1; b < freqData.length; b += 1) {
    const db = freqData[b];
    if (db <= -100 || !Number.isFinite(db)) continue;
    kPowerSum += Math.pow(10, db / 10) * (kTable[b] || 1);
  }
  const rawLufs = kPowerSum > 1e-12
    ? -0.691 + 10 * Math.log10(kPowerSum / blackmanOneSidedPowerScale)
    : -100;
  const lufs = rawLufs > -99 ? rawLufs + volumeDbComp : -100;

  const minBin = Math.max(1, Math.floor((75 * fftSize) / sampleRate));
  const maxBin = Math.min(freqData.length - 1, Math.ceil((2200 * fftSize) / sampleRate));
  const bandBins = Math.max(1, maxBin - minBin + 1);
  const rawChroma = new Float32Array(12);
  let logMagSum = 0;
  let magSum = 0;

  for (let b = minBin; b <= maxBin; b += 1) {
    const db = freqData[b];
    const linAmp = db > -100 && Number.isFinite(db) ? Math.pow(10, db / 20) : 1e-6;
    logMagSum += Math.log(linAmp + 1e-9);
    magSum += linAmp + 1e-9;
    if (db < -88) continue;
    const lin = Math.pow(10, (db + 90) / 20);
    const freq = (b * sampleRate) / fftSize;
    const midiFloat = 69 + 12 * Math.log2(freq / 440);
    const nearest = Math.round(midiFloat);
    const dist = Math.abs(midiFloat - nearest);
    const pc = ((nearest % 12) + 12) % 12;
    // Gaussian pitch-center weighting rejects vocal scooping/microtones between Bb and B♮;
    // 1/freq density compensation prevents higher octaves from packing extra FFT bins per semitone.
    const centerWeight = Math.exp(-dist * dist * 8.0);
    const binDensityNorm = Math.min(1.5, 220 / Math.max(75, freq));
    rawChroma[pc] += Math.log1p(lin) * harmonyBandWeight(freq) * centerWeight * binDensityNorm;
  }

  const flatness = magSum > 1e-12 ? Math.exp(logMagSum / bandBins) / (magSum / bandBins) : 1;
  const rawContrast = computeChromaContrast(rawChroma);
  const emptyChroma = new Array(12).fill(0);

  // Gate ambient silence, wind gusts, and spoken dialogue BEFORE EMA smoothing
  if (!passesMusicalFrameGate({ lufs, flatness, contrast: rawContrast }, floorLufs, twilightCeilLufs)) {
    const decayed = prevChroma && prevChroma.length === 12
      ? Array.from(prevChroma, (v) => Number(v || 0) * 0.5)
      : emptyChroma;
    return {
      chord: null,
      chroma: emptyChroma,
      richness: 0,
      smoothedChroma: decayed,
      silent: true,
      lufs,
      flatness,
      contrast: rawContrast,
      melodyHint: null,
    };
  }

  const melodyHint = options.detectMelody
    ? detectMelodyHintFromSpectrum(freqData, sampleRate, fftSize, keyCtx)
    : null;

  const chroma = new Float32Array(rawChroma);
  // Temporal EMA — single-note spikes fade instead of flipping the label every frame
  if (prevChroma && prevChroma.length === 12) {
    for (let i = 0; i < 12; i += 1) {
      chroma[i] = smooth * Number(prevChroma[i] || 0) + (1 - smooth) * chroma[i];
    }
  }

  const maxV = Math.max(...chroma);
  if (maxV < 0.08) {
    return { chord: null, chroma: emptyChroma, richness: 0, smoothedChroma: Array.from(chroma), silent: true, lufs, melodyHint: null };
  }

  const richness = countStrongPitchClasses(chroma, maxV);
  const normChroma = Array.from(chroma, (v) => v / maxV);
  const smoothedChroma = Array.from(chroma);
  const smoothedContrast = computeChromaContrast(chroma);

  // Melody-only / sparse frames or flat broadband wash: keep UI calm (still emit octave melodyHint!)
  if (richness < 3 || smoothedContrast < 0.18) {
    return { chord: null, chroma: normChroma, richness, smoothedChroma, silent: false, lufs, melodyHint };
  }

  const { map } = buildDiatonicLookup(keyCtx.key.id, keyCtx.focusMode);
  // Use a light prior (0.025) in Live Tab so an initial C Major studio default doesn't drown out Bb/F chords
  const matched = matchChordFrame(chroma, map, 0.025);
  if (!matched) return { chord: null, chroma: normChroma, richness, smoothedChroma, silent: false, lufs, melodyHint };

  // Sparse-but-passed (exactly 3) needs a slightly higher match score to stick
  const minConf = richness >= 4 ? 0.54 : 0.59;
  if (matched.confidence < minConf) {
    return { chord: null, chroma: normChroma, richness, smoothedChroma, silent: false, lufs, melodyHint };
  }

  const chord = formatChordResult(matched.tpl, matched.confidence, keyCtx, map);
  chord.richness = richness;
  return { chord, chroma: normChroma, richness, smoothedChroma, silent: false, lufs, melodyHint };
}
