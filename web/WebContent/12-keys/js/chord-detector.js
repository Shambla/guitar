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
} from './music-theory.js?v=63';
import { getDiatonicChords, CHORD_INTERVALS, QUALITY_SUFFIX } from './chord-engine.js?v=63';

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
  ultraTonalFloorLufs: -36.5,
  ultraTonalMaxFlatness: 0.14,
  ultraTonalMinContrast: 0.62,
  loudMaxFlatness: 0.62,
  loudMinContrast: 0.18,
  minTemplateCosine: 0.56,
};

/**
 * Composition Focus / Vocal Rejection DSP tuning (TODO #22 — fully reversible).
 * - Preserves center-panned bass & chord fundamentals below 250 Hz (Mid channel).
 * - Attenuates dead-center vocal formants (250–2200 Hz) via stereo Center-Excess masking
 *   while automatically falling back to Mid on mono recordings (sideRatio <= 0.00008).
 * - Guards against a-cappella / spoken / baritone rap solo vocals whose harmonic overtones
 *   (1f, 2f, 3f, 5f) can otherwise mimic a major triad.
 */
export const VOCAL_REJECTION_CONFIG = {
  bassAnchorHz: 250,
  bassRootMinHz: 52,
  bassRootMaxHz: 165,
  sideMeasureMinHz: 120,
  vocalMaxHz: 2200,
  monoSideRatioFloor: 0.00008,
  fullStereoSideRatio: 0.0004,
  narrowStereoMaxSideRatio: 0.04,
  centerMaskStart: 0.68,
  centerMaskSpan: 0.24,
  maxCenterAttenuation: 0.995,
  sideBoost: 1.0,
  narrowSideBoostFloor: 1.25,
  maxAdaptiveSideBoost: 2.8,
  soloVoiceMinF0Hz: 82,
  soloVoiceMaxF0Hz: 720,
  soloVoiceHarmonicTolerance: 0.045,
  soloVoiceMinHarmonicShare: 0.68,
  soloVoiceMaxBassShare: 0.035,
  soloVoiceMaxInterHarmonicShare: 0.08,
  soloVoiceRapidMinHarmonicShare: 0.72,
  soloVoiceRapidMaxBassShare: 0.025,
  soloVoiceRapidMaxInterHarmonicShare: 0.13,
  soloVoiceMaxSideRatio: 0.00015,
};

/**
 * Detect whether a spectral frame is overwhelmingly a single monophonic voice (a-cappella singing
 * or pitched speech) rather than a polyphonic chord accompaniment.
 * Checks if one fundamental f0 (145–720 Hz) + its integer overtones (1f..6f) explain >= 72%
 * of spectral energy in 75–2200 Hz while lacking independent bass support and stereo width.
 */
export function detectSoloVocalFrame(midMag, sideRatio, sampleRate, fftSize) {
  if (!midMag || !midMag.length || !sampleRate || !fftSize) {
    return { isSoloVocal: false, harmonicShare: 0, bassShare: 0, peakF0Hz: 0 };
  }
  const cfg = VOCAL_REJECTION_CONFIG;
  if (Number.isFinite(sideRatio) && sideRatio > cfg.soloVoiceMaxSideRatio) {
    return { isSoloVocal: false, harmonicShare: 0, bassShare: 0, peakF0Hz: 0 };
  }
  const binHz = sampleRate / fftSize;
  const minBin = Math.max(1, Math.floor(75 / binHz));
  const maxBin = Math.min(midMag.length - 1, Math.ceil(cfg.vocalMaxHz / binHz));
  const f0MinBin = Math.max(minBin, Math.floor(cfg.soloVoiceMinF0Hz / binHz));
  const f0MaxBin = Math.min(maxBin, Math.ceil(cfg.soloVoiceMaxF0Hz / binHz));

  let totalPower = 0;
  for (let b = minBin; b <= maxBin; b += 1) {
    const m = midMag[b];
    if (m > 0) totalPower += m * m;
  }
  if (totalPower <= 1e-12) {
    return { isSoloVocal: false, harmonicShare: 0, bassShare: 0, peakF0Hz: 0 };
  }

  // Pick top local spectral peaks in vocal fundamental range (up to 4 candidates)
  const candidates = [];
  for (let b = f0MinBin + 1; b < f0MaxBin; b += 1) {
    const m = midMag[b];
    if (m > midMag[b - 1] && m >= midMag[b + 1] && m * m > totalPower * 0.04) {
      candidates.push({ b, p: m * m });
    }
  }
  if (!candidates.length) {
    return { isSoloVocal: false, harmonicShare: 0, bassShare: 0, peakF0Hz: 0 };
  }
  candidates.sort((a, b) => b.p - a.p);
  const topCandidates = candidates.slice(0, 4);

  let bestShare = 0;
  let bestF0Hz = 0;
  let bestBassShare = 1;
  let bestInterShare = 1;

  for (const cand of topCandidates) {
    const f0 = cand.b * binHz;
    // Also test f0/2 in case 2nd harmonic is stronger than fundamental (common on male vocals)
    const testF0s = [f0];
    if (f0 * 0.5 >= cfg.soloVoiceMinF0Hz) testF0s.push(f0 * 0.5);

    for (const fTest of testF0s) {
      let harmonicPower = 0;
      const counted = new Uint8Array(maxBin - minBin + 1);
      for (let h = 1; h <= 6; h += 1) {
        const hf = fTest * h;
        if (hf > cfg.vocalMaxHz) break;
        const tolHz = Math.max(binHz * 1.5, hf * cfg.soloVoiceHarmonicTolerance);
        const lo = Math.max(minBin, Math.floor((hf - tolHz) / binHz));
        const hi = Math.min(maxBin, Math.ceil((hf + tolHz) / binHz));
        for (let b = lo; b <= hi; b += 1) {
          if (!counted[b - minBin]) {
            counted[b - minBin] = 1;
            const m = midMag[b];
            harmonicPower += m * m;
          }
        }
      }

      // Independent low-end accompaniment energy strictly below the voice's fundamental
      // (a single harmonic voice NEVER produces overtones below f0, so any energy in 75 Hz..0.85*f0
      // proves a separate guitar/piano/bass instrument is playing underneath the singer).
      const bassCeilHz = fTest * 0.85;
      const bassMaxBin = Math.min(maxBin, Math.floor(bassCeilHz / binHz));
      let bassPower = 0;
      for (let b = minBin; b <= bassMaxBin; b += 1) {
        const m = midMag[b];
        bassPower += m * m;
      }

      // Inter-harmonic gap [1.12*f0 .. 1.88*f0]: a single harmonic voice has ZERO overtones here,
      // while a mono chord's 3rd and 5th sit right in this band.
      const gapLo = Math.max(minBin, Math.ceil((fTest * 1.12) / binHz));
      const gapHi = Math.min(maxBin, Math.floor((fTest * 1.88) / binHz));
      let interPower = 0;
      for (let b = gapLo; b <= gapHi; b += 1) {
        const m = midMag[b];
        interPower += m * m;
      }

      const share = harmonicPower / totalPower;
      const bassShare = bassPower / totalPower;
      const interShare = interPower / totalPower;
      if (share > bestShare) {
        bestShare = share;
        bestF0Hz = fTest;
        bestBassShare = bassShare;
        bestInterShare = interShare;
      }
    }
  }

  const isStandardSolo = bestShare >= cfg.soloVoiceMinHarmonicShare
    && bestBassShare <= cfg.soloVoiceMaxBassShare
    && bestInterShare <= cfg.soloVoiceMaxInterHarmonicShare;
  // Rapid a-cappella rap / speech transitions (~6 syl/sec) can briefly straddle two syllables
  // inside a single 186 ms FFT window; allow slightly higher inter-harmonic spill when strictly
  // dead-center/mono with zero bass support and strong harmonicity.
  const isRapidCenterSpeech = (!Number.isFinite(sideRatio) || sideRatio <= cfg.soloVoiceMaxSideRatio)
    && bestShare >= cfg.soloVoiceRapidMinHarmonicShare
    && bestBassShare <= cfg.soloVoiceRapidMaxBassShare
    && bestInterShare <= cfg.soloVoiceRapidMaxInterHarmonicShare;
  const isSoloVocal = isStandardSolo || isRapidCenterSpeech;

  return {
    isSoloVocal,
    harmonicShare: Number(bestShare.toFixed(3)),
    bassShare: Number(bestBassShare.toFixed(3)),
    interShare: Number(bestInterShare.toFixed(3)),
    peakF0Hz: Number(bestF0Hz.toFixed(1)),
  };
}

/**
 * Compute accompaniment-focused magnitude spectrum from Mid (L+R)/2 and Side (L-R)/2 spectra.
 * - Keeps bass/chord fundamentals (< 250 Hz) from Mid intact.
 * - In 250–2200 Hz, attenuates dead-center vocal peaks (where Mid² >> Side²) by up to -18 dB
 *   while preserving wide stereo guitars/keys/pads via max(Mid * keep, Side * 1.15).
 * - Automatically degrades smoothly to pure Mid on mono tracks (sideRatio <= 0.06).
 */
export function computeAccompanimentSpectrum(midMag, sideMag, sampleRate, fftSize, options = {}) {
  const vocalSuppression = options.vocalSuppression !== false;
  const cfg = VOCAL_REJECTION_CONFIG;
  const len = midMag.length;
  const out = new Float32Array(len);

  if (!vocalSuppression || !sideMag || sideMag.length !== len) {
    out.set(midMag);
    return {
      accompanimentMag: out,
      sideRatio: 0,
      alpha: 0,
      mode: vocalSuppression ? 'mono-fallback' : 'off',
    };
  }

  const binHz = sampleRate / fftSize;
  const bassMaxBin = Math.min(len - 1, Math.floor(cfg.bassAnchorHz / binHz));
  const sideMeasureMinBin = Math.max(1, Math.floor(cfg.sideMeasureMinHz / binHz));
  const vocalMinBin = Math.max(1, bassMaxBin + 1);
  const vocalMaxBin = Math.min(len - 1, Math.ceil(cfg.vocalMaxHz / binHz));

  let midBandPower = 0;
  let sideBandPower = 0;
  for (let b = sideMeasureMinBin; b <= vocalMaxBin; b += 1) {
    const m = midMag[b];
    const s = sideMag[b];
    midBandPower += m * m;
    sideBandPower += s * s;
  }

  const sideRatio = midBandPower > 1e-12 ? sideBandPower / midBandPower : 0;
  const alpha = sideRatio <= cfg.monoSideRatioFloor
    ? 0
    : Math.max(0, Math.min(1, (sideRatio - cfg.monoSideRatioFloor) / (cfg.fullStereoSideRatio - cfg.monoSideRatioFloor)));

  for (let b = 0; b <= bassMaxBin && b < len; b += 1) {
    out[b] = midMag[b];
  }

  if (alpha <= 0) {
    for (let b = vocalMinBin; b < len; b += 1) out[b] = midMag[b];
    return { accompanimentMag: out, sideRatio, alpha: 0, mode: 'mono-fallback' };
  }

  // Keep adaptive Side boost (up to 2.8x) for narrow-to-moderate stereo mixes (sideRatio < 0.04),
  // and hold Side gain at 1.0x on wide mixes (sideRatio >= 0.04) so hard-panned backing choirs
  // never overpower the < 250 Hz bass anchor.
  const adaptiveSideBoost = sideRatio >= cfg.narrowStereoMaxSideRatio
    ? cfg.sideBoost
    : Math.max(
      cfg.narrowSideBoostFloor,
      Math.min(cfg.maxAdaptiveSideBoost, 0.55 / Math.sqrt(Math.max(0.0025, sideRatio))),
    );

  // Preserve 100% of center bass (< 250 Hz), while ALSO keeping wide-panned low-mid chord tones
  // (165–250 Hz: F3–B3 guitar/Rhodes 3rds & 7ths) at matched adaptiveSideBoost parity with > 250 Hz.
  const chordLowMinBin = Math.max(1, Math.floor(cfg.bassRootMaxHz / binHz));
  for (let b = chordLowMinBin; b <= bassMaxBin && b < len; b += 1) {
    out[b] = Math.max(midMag[b], sideMag[b] * adaptiveSideBoost);
  }

  for (let b = vocalMinBin; b < len; b += 1) {
    const m = midMag[b];
    if (b <= vocalMaxBin) {
      const s = sideMag[b];
      const m2 = m * m;
      const s2 = s * s;
      const centerFrac = (m2 + s2) > 1e-12 ? m2 / (m2 + s2) : 0;
      const centerExcess = Math.max(0, Math.min(1, (centerFrac - cfg.centerMaskStart) / cfg.centerMaskSpan));
      const keep = 1 - alpha * centerExcess * cfg.maxCenterAttenuation;
      out[b] = Math.max(m * keep, s * adaptiveSideBoost);
    } else {
      out[b] = m;
    }
  }

  return {
    accompanimentMag: out,
    sideRatio,
    alpha,
    mode: 'stereo-composition',
  };
}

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
  if (!Number.isFinite(lufs)) return false;
  if (lufs < floorLufs) {
    // Ultra-tonal quiet intro rescue: decode quiet harmonic intros (e.g. -31 LUFS classical strings
    // or -33 LUFS fingerpicked acoustic intros) down to -36.5 LUFS while keeping wind/hiss blocked.
    if (
      lufs >= DETECTOR_GATES.ultraTonalFloorLufs
      && flatness <= DETECTOR_GATES.ultraTonalMaxFlatness
      && contrast >= DETECTOR_GATES.ultraTonalMinContrast
    ) {
      return true;
    }
    return false;
  }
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
  { quality: '7', weights: [1.0, 0.80, 0.58, 0.82], isTriad: false },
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
export function computeEffectiveDiatonicPrior(keyConfidence, basePrior = 0.025) {
  if (!Number.isFinite(keyConfidence) || keyConfidence < 0.45) return basePrior;
  return basePrior + Math.min(1, (keyConfidence - 0.45) / 0.33) * 0.04;
}

export function cleanTimelineSegments(
  segments,
  { minDuration = 0.6, bpm = null, keyId = null, focusMode = 'major' } = {},
) {
  if (!Array.isArray(segments) || segments.length === 0) return [];
  const maxGap = 0.35;
  const minDur = Number.isFinite(minDuration) && minDuration > 0 ? minDuration : 0.6;
  const beatSec = (Number.isFinite(bpm) && bpm >= 40 && bpm <= 240) ? 60 / bpm : null;
  const diatonicMap = keyId ? buildDiatonicLookup(keyId, focusMode).map : null;
  const nonDiatonicMinDur = beatSec ? Math.max(minDur, beatSec * 0.85) : Math.max(minDur, 0.85);
  const isDiatonicSeg = (seg) => Boolean(
    (seg?.roman && seg.roman !== 'chr')
    || (diatonicMap && (diatonicMap.has(seg?.id) || diatonicMap._harmonicMinorIds?.has(seg?.id)))
  );
  const segMinDuration = (seg) => (
    (diatonicMap || seg?.roman === 'chr') && !isDiatonicSeg(seg)
      ? nonDiatonicMinDur
      : minDur
  );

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

  // Iteratively absorb the shortest `< threshold` flicker segment into its best neighbor
  const maxIterations = cleaned.length * 4 + 16;
  for (let iter = 0; iter < maxIterations && cleaned.length > 1; iter += 1) {
    let shortestIdx = -1;
    let shortestDur = Infinity;
    for (let i = 0; i < cleaned.length; i += 1) {
      const dur = cleaned[i].end - cleaned[i].start;
      const threshold = segMinDuration(cleaned[i]);
      if (dur < threshold - 1e-6 && dur < shortestDur) {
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
      } else if (!isDiatonicSeg(cur) && isDiatonicSeg(prev) !== isDiatonicSeg(next)) {
        // Prefer absorbing a short non-diatonic blip into its diatonic neighbor
        target = isDiatonicSeg(prev) ? 'prev' : 'next';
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
  const winSec = 10;
  const kcHopSec = 2;
  const minMargin = 0.10;
  const minHoldSec = 4;
  const winFrames = Math.max(1, Math.round(winSec / hopSec));
  const kcHopFrames = Math.max(1, Math.round(kcHopSec / hopSec));

  // Precompute all 12 major scale pitch-class sets once (relative minor shares identical scale PCs)
  const keyPcSets = new Map();
  for (let pc = 0; pc < 12; pc += 1) {
    const kId = PC_TO_KEY_ID[pc];
    keyPcSets.set(kId, getKeyContext(kId, 'major').pcMap);
  }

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

  // Chord-aware key scorer for a [winStart, winEnd] window: blends chromagram + overlapping chord gravity
  // and adds diatonic chord-fit bonus so tonic-less progressions (e.g. Royal Road IV-V-iii-vi) stay locked.
  const evaluateWindowKeys = (winChroma, winStart, winEnd) => {
    const overlapSegs = [];
    const chordGravity = new Float64Array(12);
    let totalSegDur = 0;
    if (Array.isArray(segments) && segments.length > 0) {
      for (const seg of segments) {
        const ov = Math.min(winEnd, seg.end) - Math.max(winStart, seg.start);
        if (ov <= 0.05) continue;
        const ivs = CHORD_INTERVALS[seg.quality];
        if (!ivs || !Number.isInteger(seg.rootPc)) continue;
        overlapSegs.push({ rootPc: seg.rootPc, intervals: ivs, dur: ov });
        totalSegDur += ov;
        for (const iv of ivs) {
          chordGravity[(seg.rootPc + iv) % 12] += ov * (iv === 0 ? 1.25 : 0.75);
        }
      }
    }

    const blended = new Float64Array(12);
    const maxC = Math.max(1e-5, ...winChroma);
    if (totalSegDur > 0) {
      const maxG = Math.max(1e-5, ...chordGravity);
      for (let p = 0; p < 12; p += 1) {
        blended[p] = 0.50 * (winChroma[p] / maxC) + 0.50 * (chordGravity[p] / maxG);
      }
    } else {
      for (let p = 0; p < 12; p += 1) blended[p] = winChroma[p] / maxC;
    }

    const scoreCandidate = (keyId, rootPc, focusMode) => {
      const profile = focusMode === 'minor' ? KS_MINOR : KS_MAJOR;
      const ks = scoreProfile(blended, rootPc, profile);
      if (totalSegDur <= 0) return ks;
      const pcMap = keyPcSets.get(keyId);
      let diatonicDur = 0;
      for (const s of overlapSegs) {
        if (s.intervals.every((iv) => pcMap.has((s.rootPc + iv) % 12))) {
          diatonicDur += s.dur;
        }
      }
      return ks + 0.30 * (diatonicDur / totalSegDur);
    };

    let best = { keyId: 'C', focusMode: 'major', score: -Infinity, rootPc: 0 };
    for (let pc = 0; pc < 12; pc += 1) {
      const majKeyId = PC_TO_KEY_ID[pc];
      const majScore = scoreCandidate(majKeyId, pc, 'major');
      if (majScore > best.score) {
        best = { keyId: majKeyId, focusMode: 'major', score: majScore, rootPc: pc };
      }
      const minKeyId = PC_TO_KEY_ID[(pc + 3) % 12];
      const minScore = scoreCandidate(minKeyId, pc, 'minor');
      if (minScore > best.score) {
        best = { keyId: minKeyId, focusMode: 'minor', score: minScore, rootPc: pc };
      }
    }

    return { best, scoreCandidate };
  };

  // Fallback when track is shorter than one 10s analysis window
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
    const winEndTime = winStartTime + winSec;
    const { best: cand, scoreCandidate } = evaluateWindowKeys(winChroma, winStartTime, winEndTime);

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

    const isDifferent = cand.keyId !== currentKey.keyId;
    const curScore = scoreCandidate(currentKey.keyId, currentKey.rootPc, currentKey.focusMode);

    if (isDifferent && cand.score - curScore > minMargin) {
      if (pending && pending.keyId === cand.keyId) {
        pending.lastTime = winStartTime;
        pending.scoreSum += cand.score;
        pending.count += 1;
        pending.focusMode = cand.focusMode;
        pending.rootPc = cand.rootPc;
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

function matchChordFrame(chroma, diatonicMap, priorWeight = 0.08, bassChroma = null, options = {}) {
  const isBassProfile = options.instrumentProfile === 'bass';
  const parallelGuard = options.parallelGuard !== undefined
    ? Boolean(options.parallelGuard)
    : (priorWeight >= 0.05);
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

  // Identify dominant bass-register pitch class (52–165 Hz guitar/mix; 39–220 Hz bass profile) when clearly present
  let bassRootPc = -1;
  if (bassChroma && bassChroma.length === 12) {
    let bMax = 0;
    let bSecond = 0;
    let bSum = 0;
    let bIdx = -1;
    for (let i = 0; i < 12; i += 1) {
      const v = Number(bassChroma[i]) || 0;
      bSum += v;
      if (v > bMax) {
        bSecond = bMax;
        bMax = v;
        bIdx = i;
      } else if (v > bSecond) {
        bSecond = v;
      }
    }
    const minShare = isBassProfile ? 0.16 : 0.18;
    const minRatio = isBassProfile ? 1.08 : 1.10;
    if (bIdx >= 0 && bMax > 1e-4 && bSum > 1e-4 && (bMax / bSum) >= minShare && bMax >= bSecond * minRatio) {
      bassRootPc = bIdx;
    }
  }

  let bestTpl = null;
  let bestScore = -Infinity;
  let bestDot = -1;
  const scoredById = diatonicMap ? new Map() : null;

  for (const tpl of CHORD_TEMPLATES) {
    let dot = 0;
    for (let i = 0; i < 12; i += 1) dot += (centered[i] / norm) * tpl.vec[i];
    // Gentle diatonic prior suppresses passing-tone chromatic jitter;
    // triad simplicity + phantom M7 overtone guard keep pure major triads from flipping to maj7
    // on bright supersaw / acoustic steel-string 3rd harmonics (3 * M3 = M7).
    const isExpectedInKey = Boolean(
      diatonicMap && (diatonicMap.has(tpl.id) || diatonicMap._harmonicMinorIds?.has(tpl.id))
    );
    const prior = isExpectedInKey ? priorWeight : 0;
    const simplicity = tpl.isTriad ? (isBassProfile ? 0.055 : 0.020) : 0;
    const bassAnchor = bassRootPc === tpl.rootPc ? (isBassProfile ? 0.22 : 0.075) : 0;
    let overtonePenalty = 0;
    if (tpl.quality === 'maj7') {
      const rVal = centered[tpl.rootPc];
      const m3Val = centered[(tpl.rootPc + 4) % 12];
      const p5Val = centered[(tpl.rootPc + 7) % 12];
      const m7Val = centered[(tpl.rootPc + 11) % 12];
      const maxTriad = Math.max(rVal, m3Val, p5Val);
      if (m3Val > 1e-4 && m7Val < m3Val * 0.78 && m7Val < maxTriad * 0.62) {
        overtonePenalty = 0.055;
      }
    }
    const score = dot + prior + simplicity + bassAnchor - overtonePenalty;
    if (scoredById && diatonicMap.has(tpl.id)) {
      scoredById.set(tpl.id, { tpl, score, dot });
    }
    if (score > bestScore) {
      bestScore = score;
      bestDot = dot;
      bestTpl = tpl;
    }
  }

  if (!bestTpl || bestDot < DETECTOR_GATES.minTemplateCosine) return null;

  // Parallel-quality guard & uncertain metadata:
  // When a non-diatonic parallel major/minor chord (e.g. Em in E Major) beats its diatonic twin (E),
  // check whether the diatonic 3rd is still present in the chord body (e.g. bluesy vocal G-natural bleed).
  // Harmonic-minor V / V7 (e.g. G# / G#7 in E Major / C#m) is exempted as a first-class in-key chord.
  let uncertainty = null;
  const isBestHarmonicMinor = Boolean(diatonicMap?._harmonicMinorIds?.has(bestTpl.id));
  if (diatonicMap && !diatonicMap.has(bestTpl.id) && !isBestHarmonicMinor && scoredById) {
    const isMajFam = (q) => q === 'maj' || q === 'maj7';
    const isMinFam = (q) => q === 'min' || q === 'm7';
    const wantMinTwin = isMajFam(bestTpl.quality);
    const wantMajTwin = isMinFam(bestTpl.quality);

    if (wantMinTwin || wantMajTwin) {
      let twin = null;
      for (const entry of scoredById.values()) {
        if (entry.tpl.rootPc !== bestTpl.rootPc) continue;
        const matchesOpp = wantMajTwin ? isMajFam(entry.tpl.quality) : isMinFam(entry.tpl.quality);
        if (!matchesOpp) continue;
        if (!twin || entry.score > twin.score) twin = entry;
      }

      if (twin) {
        const maj3Val = centered[(bestTpl.rootPc + 4) % 12];
        const min3Val = centered[(bestTpl.rootPc + 3) % 12];
        const both3rdsPresent = wantMajTwin
          ? (maj3Val >= min3Val * 0.38)
          : (min3Val >= maj3Val * 0.38);
        const margin = bestScore - twin.score;

        if (parallelGuard && both3rdsPresent && margin < 0.095) {
          return {
            tpl: twin.tpl,
            confidence: Math.max(0, Math.min(1, twin.score)),
            rawCosine: twin.dot,
            uncertainty: null,
          };
        }
        if (margin < 0.065 || (both3rdsPresent && margin < 0.095)) {
          const twinSym = diatonicMap.get(twin.tpl.id)?.symbol || `${SHARP_NAMES[twin.tpl.rootPc]}${twin.tpl.suffix}`;
          uncertainty = {
            uncertain: true,
            likelyDiatonic: twinSym,
            uncertainReason: both3rdsPresent ? 'possible-vocal-bleed' : 'close-parallel',
          };
        }
      }
    }
  }

  return { tpl: bestTpl, confidence: Math.max(0, Math.min(1, bestScore)), rawCosine: bestDot, uncertainty };
}

/**
 * Return the harmonic-minor dominant chord IDs (`V` and `V7` of the relative minor,
 * i.e. `III` and `III7` in the relative major — e.g. `8:maj` / `8:7` = G# / G#7 in E Major / C# minor).
 * Both natural minor (`iii`) and harmonic minor (`III`/`III7`) carry equal in-key prior weight.
 */
export function getHarmonicMinorDominantIds(keyId, focusMode = 'major') {
  const ctx = getKeyContext(keyId, focusMode);
  const entry = Object.entries(PC_TO_KEY_ID).find(([, id]) => id === ctx.key.id);
  if (!entry) return new Set();
  const majorRootPc = Number(entry[0]);
  const relMinPc = (majorRootPc + 9) % 12;
  const hmDomPc = (relMinPc + 7) % 12; // (majorRootPc + 4) % 12
  return new Set([`${hmDomPc}:maj`, `${hmDomPc}:7`]);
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
  const harmonicMinorIds = getHarmonicMinorDominantIds(keyId, focusMode);
  map._harmonicMinorIds = harmonicMinorIds;
  return { ctx, map, harmonicMinorIds };
}

function formatChordResult(tpl, confidence, keyCtx, diatonicMap, uncertainty = null) {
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

  const result = {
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
  if (uncertainty?.uncertain) {
    result.uncertain = true;
    result.likelyDiatonic = uncertainty.likelyDiatonic;
    result.uncertainReason = uncertainty.uncertainReason;
  }
  return result;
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

  // Half-time BPM octave correction: if 2-beat snare/clap periodicity pulls bestLag below 84 BPM
  // (e.g. 62 BPM on 124 BPM House or 63 BPM on 120 BPM Pop / 126 BPM Reggaeton), prefer halfLag
  // when its autocorrelation peak is at least 65% as strong.
  const initialBpm = (60 * frameRate) / bestLag;
  if (initialBpm < 84) {
    const halfLag = Math.round(bestLag / 2);
    if (halfLag >= minLag && halfLag <= maxLag) {
      let bestHalfLag = halfLag;
      let bestHalfCorr = acf[halfLag];
      if (halfLag - 1 >= minLag && acf[halfLag - 1] > bestHalfCorr) {
        bestHalfCorr = acf[halfLag - 1];
        bestHalfLag = halfLag - 1;
      }
      if (halfLag + 1 <= maxLag && acf[halfLag + 1] > bestHalfCorr) {
        bestHalfCorr = acf[halfLag + 1];
        bestHalfLag = halfLag + 1;
      }
      if (bestHalfCorr >= 0.65 * acf[bestLag]) {
        bestLag = bestHalfLag;
        bestCorr = bestHalfCorr;
      }
    }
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
 * When `vocalSuppression` is true (default), extracts a stereo accompaniment spectrum
 * (preserving < 250 Hz bass Mid while masking dead-center vocal peaks in 250–2200 Hz)
 * and rejects a-cappella / spoken solo vocal frames so lyrics don't hijack chord labels.
 *
 * @param {AudioBuffer} audioBuffer
 * @param {{ vocalSuppression?: boolean, instrumentProfile?: 'guitar'|'bass' }} [options]
 */
export function analyzeAudioBuffer(audioBuffer, options = {}) {
  const vocalSuppression = options.vocalSuppression !== false;
  const instrumentProfile = options.instrumentProfile === 'bass' ? 'bass' : 'guitar';
  const isBassProfile = instrumentProfile === 'bass';
  const effBassRootMinHz = isBassProfile ? 39 : VOCAL_REJECTION_CONFIG.bassRootMinHz;
  const effBassRootMaxHz = isBassProfile ? 220 : VOCAL_REJECTION_CONFIG.bassRootMaxHz;
  const sr = audioBuffer.sampleRate;
  const len = audioBuffer.length;
  const chCount = audioBuffer.numberOfChannels;

  // Build Mid = (L+R)/2 (always) and Side = (L-R)/2 (when stereo)
  const mono = new Float32Array(len);
  const side = chCount >= 2 ? new Float32Array(len) : null;
  if (chCount >= 2) {
    const chL = audioBuffer.getChannelData(0);
    const chR = audioBuffer.getChannelData(1);
    for (let i = 0; i < len; i += 1) {
      mono[i] = 0.5 * (chL[i] + chR[i]);
      side[i] = 0.5 * (chL[i] - chR[i]);
    }
  } else {
    for (let c = 0; c < chCount; c += 1) {
      const data = audioBuffer.getChannelData(c);
      const scale = 1 / chCount;
      for (let i = 0; i < len; i += 1) mono[i] += data[i] * scale;
    }
  }

  const N = 8192;
  const hopSec = 0.5;
  const hopSamples = Math.max(1024, Math.floor(sr * hopSec));
  const hann = new Float32Array(N);
  for (let i = 0; i < N; i += 1) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
  }

  // Precompute FFT bin -> continuous pitch class weights (52 Hz .. 2400 Hz guitar/mix; 39 Hz .. 2400 Hz bass profile)
  const minBin = Math.max(1, Math.floor((effBassRootMinHz * N) / sr));
  const maxBin = Math.min(N / 2 - 1, Math.ceil((2400 * N) / sr));
  const bassRootMaxBin = Math.min(maxBin, Math.floor((effBassRootMaxHz * N) / sr));
  const lowPeakMaxBin = Math.min(maxBin - 1, Math.max(bassRootMaxBin, Math.floor((185 * N) / sr)));
  const binPc = new Int8Array(maxBin + 1);
  const binWeight = new Float32Array(maxBin + 1);
  for (let b = minBin; b <= maxBin; b += 1) {
    const freq = (b * sr) / N;
    const midiFloat = 69 + 12 * Math.log2(freq / 440);
    const nearest = Math.round(midiFloat);
    const dist = Math.abs(midiFloat - nearest);
    binPc[b] = ((nearest % 12) + 12) % 12;
    // Emphasize bass + guitar/keyboard body fundamentals while gently tempering upper vocal formants
    let octWeight = freq < 95 ? 0.85 : freq < 450 ? 1.2 : freq < 1000 ? 1.0 : freq < 1500 ? 0.65 : 0.42;
    if (isBassProfile) {
      if (freq <= effBassRootMaxHz) octWeight = 2.0;
      else if (freq > 320) octWeight *= 0.28;
    }
    const binDensityNorm = Math.min(1.5, 220 / Math.max(75, freq));
    binWeight[b] = Math.exp(-dist * dist * 8.0) * octWeight * binDensityNorm;
  }

  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const sideRe = side ? new Float32Array(N) : null;
  const sideIm = side ? new Float32Array(N) : null;
  const midMag = new Float32Array(maxBin + 1);
  const sideMag = side ? new Float32Array(maxBin + 1) : null;
  const frames = [];
  const chromaSum = new Float64Array(12);
  const kTable = buildKWeightTable(N, sr);
  const halfN = N >> 1;
  // Hann window coherent power factor (mean of hann^2 = 3/8 = 0.375) for Parseval momentary LUFS
  const hannPowerDenom = 0.375 * N * N;
  const bandBins = Math.max(1, maxBin - minBin + 1);

  let sideRatioSum = 0;
  let stereoFrames = 0;
  let soloVocalRejectedFrames = 0;
  let activeFramesCount = 0;

  for (let pos = 0; pos + N <= len; pos += hopSamples) {
    let energy = 0;
    for (let i = 0; i < N; i += 1) {
      const s = mono[pos + i];
      energy += s * s;
      re[i] = s * hann[i];
      im[i] = 0;
      if (side) {
        sideRe[i] = side[pos + i] * hann[i];
        sideIm[i] = 0;
      }
    }
    const rms = Math.sqrt(energy / N);
    const chroma = new Float32Array(12);
    const bassChroma = new Float32Array(12);
    let lufs = -100;
    let flatness = 1;
    let contrast = 0;
    let isSoloVocal = false;
    let richness = 0;

    // Skip FFT only for true digital near-silence (< -54 dBFS)
    if (rms >= 0.002) {
      fftRadix2(re, im);
      if (side) fftRadix2(sideRe, sideIm);

      // Exact Parseval K-weighted momentary loudness (ITU-R BS.1770-4) on Mid mix
      let kWeightedSum = (re[0] * re[0] + im[0] * im[0]) * kTable[0]
        + (re[halfN] * re[halfN] + im[halfN] * im[halfN]) * kTable[halfN];
      for (let b = 1; b < halfN; b += 1) {
        kWeightedSum += 2 * (re[b] * re[b] + im[b] * im[b]) * kTable[b];
      }
      const kMeanSq = kWeightedSum / hannPowerDenom;
      lufs = kMeanSq > 1e-12 ? -0.691 + 10 * Math.log10(kMeanSq) : -100;

      for (let b = 0; b <= maxBin; b += 1) {
        midMag[b] = Math.hypot(re[b], im[b]);
        if (sideMag) sideMag[b] = Math.hypot(sideRe[b], sideIm[b]);
      }

      const acc = computeAccompanimentSpectrum(midMag, sideMag, sr, N, { vocalSuppression });
      activeFramesCount += 1;
      sideRatioSum += acc.sideRatio;
      if (acc.mode === 'stereo-composition') stereoFrames += 1;

      if (vocalSuppression) {
        const vocalCheck = detectSoloVocalFrame(midMag, acc.sideRatio, sr, N);
        isSoloVocal = vocalCheck.isSoloVocal;
        if (isSoloVocal) soloVocalRejectedFrames += 1;
      }

      const specMag = acc.accompanimentMag;
      const fftNormScale = 1 / (N * 0.25);
      let logMagSum = 0;
      let magSum = 0;
      for (let b = minBin; b <= maxBin; b += 1) {
        const mag = specMag[b];
        const safeMag = mag + 1e-12;
        logMagSum += Math.log(safeMag);
        magSum += safeMag;
        // Below 320 Hz, 1 FFT bin (5.38 Hz) spans up to a full semitone, so Hann main-lobe skirts
        // leak bass roots (e.g. D2=73.4 Hz) into adjacent M7/b2 bins (C#2=70.0 Hz). Use log-magnitude
        // parabolic peak interpolation on local spectral peaks to assign exact pitch classes cleanly.
        if (b <= lowPeakMaxBin) {
          const mPrev = specMag[b - 1];
          const mNext = specMag[b + 1];
          if (mag >= mPrev && mag > mNext && mag > 1e-9) {
            const lp = Math.log(mPrev + 1e-12);
            const lc = Math.log(mag + 1e-12);
            const ln = Math.log(mNext + 1e-12);
            const denom = lp - 2 * lc + ln;
            const delta = Math.abs(denom) > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (lp - ln)) / denom)) : 0;
            const peakFreq = ((b + delta) * sr) / N;
            if (peakFreq >= effBassRootMinHz) {
              const midiFloat = 69 + 12 * Math.log2(peakFreq / 440);
              const nearest = Math.round(midiFloat);
              const dist = Math.abs(midiFloat - nearest);
              const pc = ((nearest % 12) + 12) % 12;
              let octW = peakFreq < 95 ? 0.85 : 1.2;
              if (isBassProfile && peakFreq <= effBassRootMaxHz) octW *= 1.75;
              const dens = Math.min(1.5, 220 / Math.max(75, peakFreq));
              const w = Math.exp(-dist * dist * 8.0) * octW * dens;
              const normMag = mag * fftNormScale;
              chroma[pc] += Math.log1p(10 * normMag) * w;
            }
          }
          if (b <= bassRootMaxBin) {
            const bm = midMag[b];
            const bPrev = midMag[b - 1];
            const bNext = midMag[b + 1];
            if (bm >= bPrev && bm > bNext && bm > 1e-9) {
              const lp = Math.log(bPrev + 1e-12);
              const lc = Math.log(bm + 1e-12);
              const ln = Math.log(bNext + 1e-12);
              const denom = lp - 2 * lc + ln;
              const delta = Math.abs(denom) > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (lp - ln)) / denom)) : 0;
              const peakFreq = ((b + delta) * sr) / N;
              if (peakFreq >= effBassRootMinHz && peakFreq <= effBassRootMaxHz) {
                const midiFloat = 69 + 12 * Math.log2(peakFreq / 440);
                const nearest = Math.round(midiFloat);
                const dist = Math.abs(midiFloat - nearest);
                const pc = ((nearest % 12) + 12) % 12;
                const dens = Math.min(1.5, 220 / Math.max(75, peakFreq));
                bassChroma[pc] += (bm * fftNormScale) * Math.exp(-dist * dist * 8.0) * dens;
              }
            }
          }
        } else {
          // Normalize FFT bin magnitude to 0..1 before log compression so -28 dB vocal masking
          // isn't undone by unnormalized FFT gain (N * 0.25 = 2048x).
          const normMag = mag * fftNormScale;
          const compressed = Math.log1p(10 * normMag) * binWeight[b];
          chroma[binPc[b]] += compressed;
        }
      }
      const geoMean = Math.exp(logMagSum / bandBins);
      const arithMean = magSum / bandBins;
      flatness = arithMean > 1e-12 ? geoMean / arithMean : 1;
      contrast = computeChromaContrast(chroma);
      // Use a 0.16 ratio here so strong triple-octave bass+chord roots (e.g. A2+A3+A4 in Am)
      // never mask their own inner-panned 3rd/5th while pure single-note tones still stay rejected.
      richness = countStrongPitchClasses(chroma, Math.max(...chroma), 0.16);
    }

    frames.push({ time: pos / sr, rms, lufs, flatness, contrast, chroma, bassChroma, isSoloVocal, richness, isMusical: false });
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
    const gatePass = passesMusicalFrameGate(f, floorLufs, twilightCeilLufs);
    const hasStrongBass = isBassProfile && Math.max(...f.bassChroma) > 1e-4;
    // Reject lone a-cappella / spoken vocal frames when vocalSuppression is active;
    // in Bass profile, preserve single-note bass fundamentals even when richness < 2.
    f.isMusical = gatePass && !(vocalSuppression && (f.isSoloVocal || (!hasStrongBass && f.richness < 2)));
    if (f.isMusical) {
      for (let p = 0; p < 12; p += 1) chromaSum[p] += f.chroma[p];
    }
  }

  // 1. Detect overall musical key (exclusively from musical frames — zero intro wind/talk pollution)
  const keyResult = detectKeyFromChroma(chromaSum);
  const { ctx: keyCtx, map: diatonicMap } = buildDiatonicLookup(keyResult.keyId, keyResult.focusMode);

  // 2. Match chords per 0.5s frame with a light initial prior (0.025) + bass-root anchor
  // (when Composition Focus or Bass profile is active) so an initial chroma key tie never
  // forces a real C7 into Cmaj7 and 5th-less jazz 13th shells / wide backing choirs stay anchored to bass.
  const rawIds = frames.map((f) => {
    if (!f.isMusical) return null;
    return matchChordFrame(
      f.chroma,
      diatonicMap,
      0.025,
      (vocalSuppression || isBassProfile) ? f.bassChroma : null,
      { instrumentProfile },
    );
  });

  // 3. 3-frame temporal majority smoothing (1.5s window: preserves fast 1.0s jazz chord changes
  // while still eliminating isolated single-frame 0.5s snare/passing-note blips)
  const smoothed = rawIds.map((item, idx) => {
    if (!item) return null;
    const counts = new Map();
    const lo = Math.max(0, idx - 1);
    const hi = Math.min(rawIds.length - 1, idx + 1);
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
  let segments = [];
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
        _tpl: s.tpl,
        ...formatChordResult(s.tpl, s.confidence, keyCtx, diatonicMap),
      });
    }
  }

  // 4b. Refine overall Major/Minor key using chroma + chord-duration gravity + diatonic chord fit
  // so B♭maj7->C7->Am7->Dm7 locks to F Major (4/4 diatonic, B♭) rather than C Major (3/4, A♯).
  let finalKeyResult = keyResult;
  if (segments.length >= 2) {
    const chordWeighted = new Float64Array(12);
    const maxC = Math.max(1e-5, ...chromaSum);
    const chordGravity = new Float64Array(12);
    let totalSegDur = 0;
    for (const seg of segments) {
      const dur = Math.max(0, seg.end - seg.start);
      if (seg._tpl && dur > 0) {
        totalSegDur += dur;
        for (const iv of seg._tpl.intervals) {
          chordGravity[(seg._tpl.rootPc + iv) % 12] += dur * (iv === 0 ? 1.25 : 0.75);
        }
      }
    }
    const maxG = Math.max(1e-5, ...chordGravity);
    for (let i = 0; i < 12; i += 1) {
      chordWeighted[i] = 0.45 * (chromaSum[i] / maxC) + 0.55 * (chordGravity[i] / maxG);
    }

    let bestRefined = { ...keyResult, score: -Infinity, _rank: -Infinity };
    for (let pc = 0; pc < 12; pc += 1) {
      const majKeyId = PC_TO_KEY_ID[pc];
      const minKeyId = PC_TO_KEY_ID[(pc + 3) % 12];
      for (const candSpec of [
        { keyId: majKeyId, focusMode: 'major', rootPc: pc, baseScore: scoreProfile(chordWeighted, pc, KS_MAJOR) },
        { keyId: minKeyId, focusMode: 'minor', rootPc: pc, baseScore: scoreProfile(chordWeighted, pc, KS_MINOR) },
      ]) {
        const { ctx: cCtx } = buildDiatonicLookup(candSpec.keyId, candSpec.focusMode);
        let diatonicDur = 0;
        if (totalSegDur > 0) {
          for (const seg of segments) {
            const dur = Math.max(0, seg.end - seg.start);
            if (!seg._tpl || dur <= 0) continue;
            const allInKey = seg._tpl.intervals.every((iv) => cCtx.pcMap.has((seg._tpl.rootPc + iv) % 12));
            if (allInKey) diatonicDur += dur;
          }
        }
        const fitBonus = totalSegDur > 0 ? 0.30 * (diatonicDur / totalSegDur) : 0;
        // Gentle opening-chord tonic tie-breaker: keeps progressions opening on I with secondary
        // dominants (e.g. Bossa Nova Fmaj7->G7->Gm7->C7) locked to tonic F Major instead of C Major.
        const firstSeg = segments[0];
        let openingBonus = 0;
        if (firstSeg && firstSeg._tpl && firstSeg._tpl.rootPc === candSpec.rootPc) {
          const isMajFirst = firstSeg._tpl.quality === 'maj' || firstSeg._tpl.quality === 'maj7';
          const isMinFirst = firstSeg._tpl.quality === 'min' || firstSeg._tpl.quality === 'm7';
          if ((candSpec.focusMode === 'major' && isMajFirst) || (candSpec.focusMode === 'minor' && isMinFirst)) {
            openingBonus = 0.06;
          }
        }
        const totalScore = candSpec.baseScore + fitBonus + openingBonus;
        if (totalScore > bestRefined._rank) {
          bestRefined = {
            keyId: candSpec.keyId,
            focusMode: candSpec.focusMode,
            rootPc: candSpec.rootPc,
            score: Math.min(1, candSpec.baseScore + fitBonus * 0.5),
            _rank: totalScore,
          };
        }
      }
    }

    if (bestRefined.keyId !== keyResult.keyId || bestRefined.focusMode !== keyResult.focusMode) {
      finalKeyResult = bestRefined;
      const { ctx: refCtx, map: refMap } = buildDiatonicLookup(bestRefined.keyId, bestRefined.focusMode);
      segments = segments.map((seg) => ({
        start: seg.start,
        end: seg.end,
        ...formatChordResult(seg._tpl, seg.confidence, refCtx, refMap),
      }));
    } else {
      segments = segments.map(({ _tpl, ...rest }) => rest);
    }
  } else {
    segments = segments.map(({ _tpl, ...rest }) => rest);
  }

  // 5. Detect modulations using a 10s sliding Krumhansl-Schmuckler window (2s hop, hysteresis)
  const keyChanges = detectKeyChanges(frames, segments, hopSec, finalKeyResult);
  const beatGrid = estimateBeatGrid(mono, sr);

  // 5b. Pass-2 key-locked re-evaluation & beat/key-aware cleanup (TODO #56):
  // Once the key is confidently established, re-score frames against the active local key
  // (respecting any detected modulation) with a confidence-gated diatonic prior + parallel-quality guard,
  // then clean out short out-of-key blips (e.g. 0.25-beat Em inside E Major).
  const keyCtxCache = new Map();
  const getLocalKeyEntry = (t) => {
    let active = finalKeyResult;
    if (Array.isArray(keyChanges) && keyChanges.length > 0) {
      for (const kc of keyChanges) {
        if (kc.time <= t) active = kc;
      }
    }
    const cacheKey = `${active.keyId}:${active.focusMode}`;
    let cached = keyCtxCache.get(cacheKey);
    if (!cached) {
      cached = buildDiatonicLookup(active.keyId, active.focusMode);
      keyCtxCache.set(cacheKey, cached);
    }
    return cached;
  };

  if (finalKeyResult.score >= 0.45 && segments.length >= 2) {
    const effectivePrior = computeEffectiveDiatonicPrior(finalKeyResult.score, 0.025);
    const pass2Raw = frames.map((f) => {
      if (!f.isMusical) return null;
      const { map: localMap } = getLocalKeyEntry(f.time);
      return matchChordFrame(
        f.chroma,
        localMap,
        effectivePrior,
        (vocalSuppression || isBassProfile) ? f.bassChroma : null,
        { parallelGuard: true, instrumentProfile },
      );
    });

    const pass2Smoothed = pass2Raw.map((item, idx) => {
      if (!item) return null;
      const counts = new Map();
      const lo = Math.max(0, idx - 1);
      const hi = Math.min(pass2Raw.length - 1, idx + 1);
      for (let j = lo; j <= hi; j += 1) {
        const r = pass2Raw[j];
        if (!r) continue;
        const cur = counts.get(r.tpl.id) || { count: 0, tpl: r.tpl, conf: 0, uncertainty: null };
        cur.count += 1;
        cur.conf += r.confidence;
        if (r.uncertainty?.uncertain) cur.uncertainty = r.uncertainty;
        counts.set(r.tpl.id, cur);
      }
      let winner = { count: -1, tpl: item.tpl, conf: item.confidence, uncertainty: item.uncertainty || null };
      for (const entry of counts.values()) {
        if (entry.count > winner.count || (entry.count === winner.count && entry.conf > winner.conf)) {
          winner = entry;
        }
      }
      return {
        tpl: winner.tpl,
        confidence: winner.conf / Math.max(1, winner.count),
        uncertainty: winner.uncertainty,
      };
    });

    let pass2Segments = [];
    for (let i = 0; i < pass2Smoothed.length; i += 1) {
      const s = pass2Smoothed[i];
      if (!s) continue;
      const t0 = frames[i].time;
      const t1 = i + 1 < frames.length ? frames[i + 1].time : audioBuffer.duration;
      const { ctx: lCtx, map: lMap } = getLocalKeyEntry(t0);
      const last = pass2Segments[pass2Segments.length - 1];
      if (last && last.id === s.tpl.id && t0 - last.end <= 0.6) {
        last.end = t1;
        if (s.uncertainty?.uncertain && !last.uncertain) {
          last.uncertain = true;
          last.likelyDiatonic = s.uncertainty.likelyDiatonic;
          last.uncertainReason = s.uncertainty.uncertainReason;
        }
      } else {
        pass2Segments.push({
          start: t0,
          end: t1,
          _tpl: s.tpl,
          ...formatChordResult(s.tpl, s.confidence, lCtx, lMap, s.uncertainty),
        });
      }
    }

    // Re-check overall key once Pass-2 restores diatonic chords (e.g. Santeria Em -> E lets E Major beat G#m)
    if (pass2Segments.length >= 2) {
      const maxC2 = Math.max(1e-5, ...chromaSum);
      const chordGravity2 = new Float64Array(12);
      let totalSegDur2 = 0;
      for (const seg of pass2Segments) {
        const dur = Math.max(0, seg.end - seg.start);
        if (seg._tpl && dur > 0) {
          totalSegDur2 += dur;
          for (const iv of seg._tpl.intervals) {
            chordGravity2[(seg._tpl.rootPc + iv) % 12] += dur * (iv === 0 ? 1.25 : 0.75);
          }
        }
      }
      const maxG2 = Math.max(1e-5, ...chordGravity2);
      const chordWeighted2 = new Float64Array(12);
      for (let i = 0; i < 12; i += 1) {
        chordWeighted2[i] = 0.45 * (chromaSum[i] / maxC2) + 0.55 * (chordGravity2[i] / maxG2);
      }
      let bestKey2 = { ...finalKeyResult, _rank: -Infinity };
      for (let pc = 0; pc < 12; pc += 1) {
        const majKeyId = PC_TO_KEY_ID[pc];
        const minKeyId = PC_TO_KEY_ID[(pc + 3) % 12];
        for (const candSpec of [
          { keyId: majKeyId, focusMode: 'major', rootPc: pc, baseScore: scoreProfile(chordWeighted2, pc, KS_MAJOR) },
          { keyId: minKeyId, focusMode: 'minor', rootPc: pc, baseScore: scoreProfile(chordWeighted2, pc, KS_MINOR) },
        ]) {
          const { ctx: cCtx } = buildDiatonicLookup(candSpec.keyId, candSpec.focusMode);
          let diatonicDur = 0;
          if (totalSegDur2 > 0) {
            for (const seg of pass2Segments) {
              const dur = Math.max(0, seg.end - seg.start);
              if (!seg._tpl || dur <= 0) continue;
              if (seg._tpl.intervals.every((iv) => cCtx.pcMap.has((seg._tpl.rootPc + iv) % 12))) {
                diatonicDur += dur;
              }
            }
          }
          const fitBonus = totalSegDur2 > 0 ? 0.30 * (diatonicDur / totalSegDur2) : 0;
          const firstSeg = pass2Segments[0];
          let openingBonus = 0;
          if (firstSeg && firstSeg._tpl && firstSeg._tpl.rootPc === candSpec.rootPc) {
            const isMajFirst = firstSeg._tpl.quality === 'maj' || firstSeg._tpl.quality === 'maj7';
            const isMinFirst = firstSeg._tpl.quality === 'min' || firstSeg._tpl.quality === 'm7';
            if ((candSpec.focusMode === 'major' && isMajFirst) || (candSpec.focusMode === 'minor' && isMinFirst)) {
              openingBonus = 0.06;
            }
          }
          const totalScore = candSpec.baseScore + fitBonus + openingBonus;
          if (totalScore > bestKey2._rank) {
            bestKey2 = {
              keyId: candSpec.keyId,
              focusMode: candSpec.focusMode,
              rootPc: candSpec.rootPc,
              score: Math.min(1, candSpec.baseScore + fitBonus * 0.5),
              _rank: totalScore,
            };
          }
        }
      }
      if (bestKey2.keyId !== finalKeyResult.keyId || bestKey2.focusMode !== finalKeyResult.focusMode) {
        finalKeyResult = bestKey2;
        const { ctx: refCtx2, map: refMap2 } = buildDiatonicLookup(bestKey2.keyId, bestKey2.focusMode);
        pass2Segments = pass2Segments.map((seg) => ({
          start: seg.start,
          end: seg.end,
          ...formatChordResult(
            seg._tpl,
            seg.confidence,
            refCtx2,
            refMap2,
            seg.uncertain
              ? { uncertain: true, likelyDiatonic: seg.likelyDiatonic, uncertainReason: seg.uncertainReason }
              : null,
          ),
        }));
      } else {
        pass2Segments = pass2Segments.map(({ _tpl, ...rest }) => rest);
      }
    } else {
      pass2Segments = pass2Segments.map(({ _tpl, ...rest }) => rest);
    }

    segments = cleanTimelineSegments(pass2Segments, {
      minDuration: 0.6,
      bpm: beatGrid.bpm,
      keyId: finalKeyResult.keyId,
      focusMode: finalKeyResult.focusMode,
    });
  }

  // 6. Compute Circle-of-Fifths ±1 accidental / modal vetting alternates
  const modeAware = detectKeyAndMode(chromaSum, segments);
  const alternates = modeAware.alternates || getCircleOfFifthsAlternates(finalKeyResult.keyId, finalKeyResult.focusMode);

  // Normalize summary chroma for UI visualizer
  const maxC = Math.max(1e-5, ...chromaSum);
  const chromaSummary = Array.from(chromaSum, (v) => v / maxC);

  return {
    keyId: finalKeyResult.keyId,
    focusMode: finalKeyResult.focusMode,
    keyConfidence: Math.max(0, Math.min(1, finalKeyResult.score)),
    keyLabel: formatKeyLabel(finalKeyResult.keyId, finalKeyResult.focusMode),
    keyChanges,
    alternates,
    duration: audioBuffer.duration,
    segments,
    chromaSummary,
    compositionStats: {
      vocalSuppression,
      instrumentProfile,
      stereoTrack: stereoFrames > 0,
      meanSideRatio: activeFramesCount > 0 ? Number((sideRatioSum / activeFramesCount).toFixed(3)) : 0,
      stereoFrames,
      soloVocalRejectedFrames,
    },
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
 * @param {AnalyserNode} analyserNode - Main Mid (L+R)/2 analyser (powers LUFS, mono fallback & Melody Hints)
 * @param {number} sampleRate
 * @param {object} keyCtx
 * @param {{
 *   prevChroma?: number[]|Float32Array|null,
 *   smooth?: number,
 *   detectMelody?: boolean,
 *   sideAnalyserNode?: AnalyserNode|null,
 *   vocalSuppression?: boolean,
 *   instrumentProfile?: 'guitar'|'bass',
 *   volumeGain?: number,
 *   floorLufs?: number,
 *   twilightCeilLufs?: number
 * }} [options]
 */
export function analyzeLiveAnalyser(analyserNode, sampleRate, keyCtx, options = {}) {
  const prevChroma = options.prevChroma || null;
  const smooth = Number.isFinite(options.smooth) ? options.smooth : 0.72;
  const vocalSuppression = options.vocalSuppression !== false;
  const instrumentProfile = options.instrumentProfile === 'bass' ? 'bass' : 'guitar';
  const isBassProfile = instrumentProfile === 'bass';
  const effBassRootMinHz = isBassProfile ? 39 : VOCAL_REJECTION_CONFIG.bassRootMinHz;
  const effBassRootMaxHz = isBassProfile ? 220 : VOCAL_REJECTION_CONFIG.bassRootMaxHz;
  const sideAnalyserNode = options.sideAnalyserNode || null;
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

  let sideFreqData = null;
  if (vocalSuppression && sideAnalyserNode && sideAnalyserNode.frequencyBinCount === freqData.length) {
    sideFreqData = new Float32Array(sideAnalyserNode.frequencyBinCount);
    sideAnalyserNode.getFloatFrequencyData(sideFreqData);
  }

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

  const minBin = Math.max(1, Math.floor((effBassRootMinHz * fftSize) / sampleRate));
  const maxBin = Math.min(freqData.length - 1, Math.ceil((2200 * fftSize) / sampleRate));
  const bassRootMaxBin = Math.min(maxBin, Math.floor((effBassRootMaxHz * fftSize) / sampleRate));
  const lowPeakMaxBin = Math.min(maxBin - 1, Math.max(bassRootMaxBin, Math.floor((185 * fftSize) / sampleRate)));
  const bandBins = Math.max(1, maxBin - minBin + 1);

  // Convert dBFS bins to linear amplitude arrays for stereo Center-Excess masking + solo vocal check
  const midLin = new Float32Array(maxBin + 1);
  const sideLin = sideFreqData ? new Float32Array(maxBin + 1) : null;
  for (let b = 0; b <= maxBin; b += 1) {
    const mDb = freqData[b];
    midLin[b] = (mDb > -100 && Number.isFinite(mDb)) ? Math.pow(10, mDb / 20) : 0;
    if (sideLin) {
      const sDb = sideFreqData[b];
      sideLin[b] = (sDb > -100 && Number.isFinite(sDb)) ? Math.pow(10, sDb / 20) : 0;
    }
  }

  const acc = computeAccompanimentSpectrum(midLin, sideLin, sampleRate, fftSize, { vocalSuppression });
  const vocalCheck = vocalSuppression
    ? detectSoloVocalFrame(midLin, acc.sideRatio, sampleRate, fftSize)
    : { isSoloVocal: false, harmonicShare: 0, bassShare: 0, peakF0Hz: 0 };
  const vocalMetrics = {
    mode: acc.mode,
    sideRatio: Number(acc.sideRatio.toFixed(3)),
    alpha: Number(acc.alpha.toFixed(2)),
    isSoloVocal: vocalCheck.isSoloVocal,
    harmonicShare: vocalCheck.harmonicShare,
  };

  const accLin = acc.accompanimentMag;
  const rawChroma = new Float32Array(12);
  const bassChroma = new Float32Array(12);
  let logMagSum = 0;
  let magSum = 0;

  for (let b = minBin; b <= maxBin; b += 1) {
    const linAmp = Math.max(accLin[b], 1e-6);
    logMagSum += Math.log(linAmp + 1e-9);
    magSum += linAmp + 1e-9;
    const db = accLin[b] > 1e-5 ? 20 * Math.log10(accLin[b]) : -100;
    if (db < -88) continue;
    const lin = Math.pow(10, (db + 90) / 20);
    if (b <= lowPeakMaxBin) {
      const mPrev = accLin[b - 1];
      const mNext = accLin[b + 1];
      if (accLin[b] >= mPrev && accLin[b] > mNext && accLin[b] > 1e-5) {
        const lp = Math.log(mPrev + 1e-9);
        const lc = Math.log(accLin[b] + 1e-9);
        const ln = Math.log(mNext + 1e-9);
        const denom = lp - 2 * lc + ln;
        const delta = Math.abs(denom) > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (lp - ln)) / denom)) : 0;
        const peakFreq = ((b + delta) * sampleRate) / fftSize;
        if (peakFreq >= effBassRootMinHz) {
          const midiFloat = 69 + 12 * Math.log2(peakFreq / 440);
          const nearest = Math.round(midiFloat);
          const dist = Math.abs(midiFloat - nearest);
          const pc = ((nearest % 12) + 12) % 12;
          const centerWeight = Math.exp(-dist * dist * 8.0);
          const binDensityNorm = Math.min(1.5, 220 / Math.max(75, peakFreq));
          let hWeight = harmonyBandWeight(peakFreq);
          if (isBassProfile) {
            if (peakFreq <= effBassRootMaxHz) hWeight = 2.0;
            else if (peakFreq > 320) hWeight *= 0.28;
          }
          rawChroma[pc] += Math.log1p(lin) * hWeight * centerWeight * binDensityNorm;
        }
      }
      if (b <= bassRootMaxBin) {
        const bm = midLin[b];
        const bPrev = midLin[b - 1];
        const bNext = midLin[b + 1];
        if (bm >= bPrev && bm > bNext && bm > 1e-5) {
          const lp = Math.log(bPrev + 1e-9);
          const lc = Math.log(bm + 1e-9);
          const ln = Math.log(bNext + 1e-9);
          const denom = lp - 2 * lc + ln;
          const delta = Math.abs(denom) > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (lp - ln)) / denom)) : 0;
          const peakFreq = ((b + delta) * sampleRate) / fftSize;
          if (peakFreq >= effBassRootMinHz && peakFreq <= effBassRootMaxHz) {
            const midiFloat = 69 + 12 * Math.log2(peakFreq / 440);
            const nearest = Math.round(midiFloat);
            const dist = Math.abs(midiFloat - nearest);
            const pc = ((nearest % 12) + 12) % 12;
            const binDensityNorm = Math.min(1.5, 220 / Math.max(75, peakFreq));
            bassChroma[pc] += bm * Math.exp(-dist * dist * 8.0) * binDensityNorm;
          }
        }
      }
    } else {
      const freq = (b * sampleRate) / fftSize;
      const midiFloat = 69 + 12 * Math.log2(freq / 440);
      const nearest = Math.round(midiFloat);
      const dist = Math.abs(midiFloat - nearest);
      const pc = ((nearest % 12) + 12) % 12;
      // Gaussian pitch-center weighting rejects vocal scooping/microtones between Bb and B♮;
      // 1/freq density compensation prevents higher octaves from packing extra FFT bins per semitone.
      const centerWeight = Math.exp(-dist * dist * 8.0);
      const binDensityNorm = Math.min(1.5, 220 / Math.max(75, freq));
      let hWeight = harmonyBandWeight(freq);
      if (isBassProfile) {
        if (freq <= effBassRootMaxHz) hWeight = 2.0;
        else if (freq > 320) hWeight *= 0.28;
      }
      rawChroma[pc] += Math.log1p(lin) * hWeight * centerWeight * binDensityNorm;
    }
  }

  const flatness = magSum > 1e-12 ? Math.exp(logMagSum / bandBins) / (magSum / bandBins) : 1;
  const rawContrast = computeChromaContrast(rawChroma);
  const emptyChroma = new Array(12).fill(0);

  // Melody Hints intentionally reads the FULL Mid spectrum so it still tracks lead vocals/melody!
  const melodyHint = options.detectMelody
    ? detectMelodyHintFromSpectrum(freqData, sampleRate, fftSize, keyCtx)
    : null;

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
      vocalMetrics,
    };
  }

  // Solo a-cappella vocal / spoken lyrics frame: do NOT let lone voice overtones flip chords (still emit melodyHint!)
  if (vocalCheck.isSoloVocal) {
    const decayed = prevChroma && prevChroma.length === 12
      ? Array.from(prevChroma, (v) => Number(v || 0) * 0.7)
      : emptyChroma;
    const maxRaw = Math.max(1e-5, ...rawChroma);
    return {
      chord: null,
      chroma: Array.from(rawChroma, (v) => v / maxRaw),
      richness: 1,
      smoothedChroma: decayed,
      silent: false,
      lufs,
      flatness,
      contrast: rawContrast,
      melodyHint,
      vocalMetrics,
    };
  }

  const chroma = new Float32Array(rawChroma);
  // Temporal EMA — single-note spikes fade instead of flipping the label every frame
  if (prevChroma && prevChroma.length === 12) {
    for (let i = 0; i < 12; i += 1) {
      chroma[i] = smooth * Number(prevChroma[i] || 0) + (1 - smooth) * chroma[i];
    }
  }

  const maxV = Math.max(...chroma);
  if (maxV < 0.08) {
    return { chord: null, chroma: emptyChroma, richness: 0, smoothedChroma: Array.from(chroma), silent: true, lufs, flatness, contrast: rawContrast, melodyHint: null, vocalMetrics };
  }

  const richness = countStrongPitchClasses(chroma, maxV);
  const normChroma = Array.from(chroma, (v) => v / maxV);
  const smoothedChroma = Array.from(chroma);
  const smoothedContrast = computeChromaContrast(chroma);

  const hasClearBassLive = isBassProfile && Math.max(...bassChroma) > 1e-4;
  // Melody-only / sparse frames or flat broadband wash: keep UI calm (still emit octave melodyHint!)
  // Bass profile allows richness >= 1 when a clear low-end bass fundamental is present.
  if ((!hasClearBassLive && richness < 3) || (hasClearBassLive && richness < 1) || smoothedContrast < 0.18) {
    return { chord: null, chroma: normChroma, richness, smoothedChroma, silent: false, lufs, flatness, contrast: rawContrast, melodyHint, vocalMetrics };
  }

  const { map } = buildDiatonicLookup(keyCtx.key.id, keyCtx.focusMode);
  // Confidence-gated diatonic prior: stay light (0.025) while the key is unconfirmed so an initial
  // studio default never drowns out Bb/F chords, and ramp up once keyConfidence locks in.
  const livePrior = computeEffectiveDiatonicPrior(options.keyConfidence, 0.025);
  const matched = matchChordFrame(
    chroma,
    map,
    livePrior,
    (vocalSuppression || isBassProfile) ? bassChroma : null,
    { parallelGuard: livePrior >= 0.05, instrumentProfile },
  );
  if (!matched) return { chord: null, chroma: normChroma, richness, smoothedChroma, silent: false, lufs, flatness, contrast: rawContrast, melodyHint, vocalMetrics };

  // Sparse-but-passed (exactly 3) needs a slightly higher match score to stick; bass profile uses bass-anchored floor
  const minConf = hasClearBassLive ? 0.50 : (richness >= 4 ? 0.54 : 0.59);
  if (matched.confidence < minConf) {
    return { chord: null, chroma: normChroma, richness, smoothedChroma, silent: false, lufs, flatness, contrast: rawContrast, melodyHint, vocalMetrics };
  }

  const chord = formatChordResult(matched.tpl, matched.confidence, keyCtx, map, matched.uncertainty);
  chord.richness = richness;
  return { chord, chroma: normChroma, richness, smoothedChroma, silent: false, lufs, flatness, contrast: rawContrast, melodyHint, vocalMetrics };
}
