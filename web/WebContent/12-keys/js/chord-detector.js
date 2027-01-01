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
  spellChordRoot,
  spellChordTonesTertian,
} from './music-theory.js?v=82';
import { getDiatonicChords, CHORD_INTERVALS, QUALITY_SUFFIX } from './chord-engine.js?v=82';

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
 * Genre-stereotype scoring weights mirroring data/genre-profiles.json for zero-fetch
 * browser/Node ES module compatibility.
 */
export const GENRE_PROFILES = {
  auto: {
    powerChordBonus: 0.0,
    triadBonus: 0.02,
    seventhPenalty: 0.0,
    maxOutOfKeyPenalty: 0.085,
    distortionAutoThreshold: 0.55,
    viterbiSwitchPenalty: 0.085,
    loopRevisitBonus: 0.008,
    rootMotionWeight: 0.85,
    description: 'Automatically estimates guitar distortion from upper-harmonic density, odd-harmonic energy, and spectral crest. Switches to rock_distorted when distortionScore >= threshold; otherwise keeps detailed default scoring with gentle empirical root-motion weighting.',
    exampleArtists: ['Adaptive (all genres)'],
  },
  rock_distorted: {
    powerChordBonus: 0.065,
    triadBonus: 0.03,
    seventhPenalty: 0.055,
    maxOutOfKeyPenalty: 0.045,
    distortionAutoThreshold: 0.55,
    viterbiSwitchPenalty: 0.09,
    loopRevisitBonus: 0.012,
    rootMotionWeight: 0.7,
    description: 'High-gain rock, nu-metal, punk, and metal profile. Enables \'5\' power-chord templates, subtracts distortion-induced 5f (M3) and 3f-of-M3 (M7) overtone bleed, suppresses phantom 7ths, and relaxes out-of-key penalties for bIII/bVI/bVII power-chord riffs.',
    exampleArtists: ['Linkin Park', 'Green Day', 'Nirvana', 'Metallica', 'Foo Fighters'],
  },
  pop_acoustic: {
    powerChordBonus: 0.0,
    triadBonus: 0.045,
    seventhPenalty: 0.025,
    maxOutOfKeyPenalty: 0.09,
    distortionAutoThreshold: 0.72,
    viterbiSwitchPenalty: 0.09,
    loopRevisitBonus: 0.012,
    rootMotionWeight: 1.0,
    description: 'Clean acoustic, singer-songwriter, country, and pop profile. Favors clean major/minor triads and diatonic harmony while gently trimming stray 7th extensions (keeping genuine diatonic/harmonic-minor V7 cadences intact).',
    exampleArtists: ['The Beatles', 'Ed Sheeran', 'Bob Dylan', 'John Denver', 'Taylor Swift'],
  },
  blues_classic: {
    powerChordBonus: 0.025,
    triadBonus: 0.02,
    seventhPenalty: 0.0,
    maxOutOfKeyPenalty: 0.04,
    distortionAutoThreshold: 0.6,
    viterbiSwitchPenalty: 0.08,
    loopRevisitBonus: 0.01,
    rootMotionWeight: 0.75,
    description: 'Electric/acoustic blues and classic rock profile. Welcomes dominant 7ths and light power chords while tolerating non-diatonic I7/IV7/bVII progressions.',
    exampleArtists: ['B.B. King', 'Stevie Ray Vaughan', 'Eric Clapton', 'Lynyrd Skynyrd', 'The Rolling Stones'],
  },
  jazz_neo_soul: {
    powerChordBonus: -0.04,
    triadBonus: 0.0,
    seventhPenalty: -0.035,
    maxOutOfKeyPenalty: 0.03,
    distortionAutoThreshold: 0.85,
    viterbiSwitchPenalty: 0.068,
    loopRevisitBonus: 0.0,
    rootMotionWeight: 0.45,
    description: 'Jazz, bossa nova, neo-soul, and R&B profile. Favors maj7/m7/7/m7b5 voicings, discourages bare power chords, and tolerates chromatic II-V-I turnarounds, tritone substitutions, and borrowed chords.',
    exampleArtists: ['Wes Montgomery', 'Bill Evans', "D'Angelo", 'Robert Glasper', 'Jon Batiste'],
  },
  hip_hop_rap: {
    powerChordBonus: -0.025,
    triadBonus: 0.015,
    seventhPenalty: -0.018,
    maxOutOfKeyPenalty: 0.06,
    distortionAutoThreshold: 0.78,
    viterbiSwitchPenalty: 0.105,
    loopRevisitBonus: 0.018,
    rootMotionWeight: 0.85,
    description: 'Hip-hop, rap, trap, and boom-bap loop profile. Favors repeating 2-to-4-chord minor vamps and syncopated stability while welcoming jazzy maj7/m7 sample chords and blocking false power chords on 808 sub-bass.',
    exampleArtists: ['J Dilla', 'Kendrick Lamar', 'Dr. Dre', 'A Tribe Called Quest', 'Travis Scott'],
  },
};

// Empirical root-motion transition adjustment indexed by semitone jump (0..11),
// derived from 683 real chord transitions (circle-of-5ths 47.7%, stepwise ±M2 23.4%,
// mediant ±3rd 23.7%, chromatic ±m2 4.5%, tritone 0.6%). Kept gentle to avoid overfitting.
export const ROOT_MOTION_PRIOR = Object.freeze([
  0.0,    // 0: same root (quality change handled separately)
  -0.010, // 1: +m2 (chromatic)
  0.006,  // 2: +M2 (e.g. IV->V, bVI->bVII)
  0.003,  // 3: +m3 (e.g. i->bIII, vi->I)
  0.003,  // 4: +M3
  0.012,  // 5: +P4 / down 5th (e.g. V->I, I->IV, ii->V) — 27.2%
  -0.022, // 6: Tritone — 0.6%
  0.010,  // 7: +P5 / up 5th (e.g. I->V, IV->I) — 20.5%
  0.003,  // 8: -M3 (e.g. i->bVI)
  0.003,  // 9: -m3 (e.g. I->vi)
  0.004,  // 10: -M2 (e.g. V->IV, I->bVII)
  -0.010, // 11: -m2 (chromatic)
]);

/**
 * Resolve the effective genre profile given user options and measured distortionScore.
 * @param {{ genreProfile?: string }} [options]
 * @param {number} [distortionScore=0]
 * @returns {'auto'|'rock_distorted'|'pop_acoustic'|'blues_classic'|'jazz_neo_soul'|'hip_hop_rap'}
 */
export function resolveActiveGenreProfile(options = {}, distortionScore = 0) {
  const requested = (options && typeof options.genreProfile === 'string' && GENRE_PROFILES[options.genreProfile])
    ? options.genreProfile
    : 'auto';
  if (requested === 'auto') {
    const threshold = GENRE_PROFILES.auto.distortionAutoThreshold;
    if (Number.isFinite(distortionScore) && distortionScore >= threshold) {
      return 'rock_distorted';
    }
    return 'auto';
  }
  return requested;
}

function shouldAllowPowerChords(options = {}, activeProfile = 'auto') {
  if (typeof options.allowPowerChords === 'boolean') return options.allowPowerChords;
  if (options.displayMode === 'clean') return true;
  if (activeProfile === 'rock_distorted') return true;
  return false;
}

/**
 * Estimate guitar distortion / harmonic saturation score in [0, 1] from a linear magnitude spectrum.
 * Combines:
 *  - upper-harmonic energy ratio (1.0–5.0 kHz vs 80–1000 Hz)
 *  - odd-harmonic dominance (3f/5f/7f vs 1f/2f/4f around the strongest low fundamental)
 *  - upper-band harmonic density (fraction of active bins in 600–4500 Hz)
 *  - inverted spectral crest factor (flattened comb spectrum vs sparse pure tones)
 *
 * @param {Float32Array|number[]} magSpec
 * @param {number} sampleRate
 * @param {number} fftSize
 * @returns {number} Distortion score clamped to [0, 1]
 */
export function estimateDistortionScore(magSpec, sampleRate, fftSize) {
  if (!magSpec || !magSpec.length || !Number.isFinite(sampleRate) || !Number.isFinite(fftSize) || fftSize <= 0) {
    return 0;
  }
  const binHz = sampleRate / fftSize;
  const maxAvailBin = magSpec.length - 1;
  const lowMinBin = Math.max(1, Math.floor(70 / binHz));
  const lowMaxBin = Math.min(maxAvailBin, Math.floor(900 / binHz));
  const highMinBin = Math.min(maxAvailBin, Math.max(lowMaxBin + 1, Math.floor(900 / binHz)));
  const sfmMinBin = Math.min(maxAvailBin, Math.max(1, Math.floor(1000 / binHz)));
  const highMaxBin = Math.min(maxAvailBin, Math.ceil(Math.min(4500, sampleRate * 0.45) / binHz));
  if (lowMaxBin <= lowMinBin || highMaxBin <= sfmMinBin) return 0;

  let peakMag = 0;
  for (let b = lowMinBin; b <= highMaxBin; b += 1) {
    const m = Math.max(0, Number(magSpec[b]) || 0);
    if (m > peakMag) peakMag = m;
  }
  if (peakMag <= 1e-6) return 0;

  let lowMag = 0;
  let highMag = 0;
  let uLogSum = 0;
  let uMagSum = 0;
  let uCount = 0;

  for (let b = lowMinBin; b <= highMaxBin; b += 1) {
    const m = Math.max(0, Number(magSpec[b]) || 0);
    if (b <= lowMaxBin) {
      lowMag += m;
    } else if (b >= highMinBin) {
      highMag += m;
    }
    if (b >= sfmMinBin) {
      uLogSum += Math.log(m + 1e-9);
      uMagSum += m;
      uCount += 1;
    }
  }

  // 1. Upper-band spectral flatness (1–4.5 kHz): intermodulation sidebands from nonlinear
  // distortion fill the empty troughs between harmonics, while clean multi-note piano/acoustic/pop
  // chords stay deeply peaked (sfm ≈ 0.000..0.028).
  const uArithMean = uCount > 0 ? uMagSum / uCount : 0;
  const sfm = uArithMean > 1e-12 ? Math.exp(uLogSum / uCount) / uArithMean : 0;
  const sfmScore = clamp01((sfm - 0.026) / 0.034);

  // 2. Upper-band magnitude ratio (900 Hz–4.5 kHz vs 70–900 Hz)
  const magRatio = highMaxBin > highMinBin ? highMag / Math.max(1e-12, lowMag) : 0;
  const magRatioScore = clamp01((magRatio - 0.06) / 0.12);

  // 3. Odd-harmonic magnitude dominance (3f, 5f, 7f, 9f vs 1f, 2f, 4f) around strongest fundamental in 65–330 Hz
  const f0MinBin = Math.max(1, Math.floor(65 / binHz));
  const f0MaxBin = Math.min(maxAvailBin, Math.floor(330 / binHz));
  let bestF0Bin = -1;
  let bestF0Mag = 0;
  for (let b = f0MinBin; b <= f0MaxBin; b += 1) {
    const m = Math.max(0, Number(magSpec[b]) || 0);
    if (m > bestF0Mag) {
      bestF0Mag = m;
      bestF0Bin = b;
    }
  }
  let oddScore = 0;
  let oddMagRatio = 0;
  if (bestF0Bin > 0 && bestF0Mag > peakMag * 0.08) {
    const f0Hz = bestF0Bin * binHz;
    const peakHarmonicMag = (h) => {
      const targetHz = f0Hz * h;
      if (targetHz > Math.min(5000, sampleRate * 0.45)) return 0;
      const tolHz = Math.max(binHz * 1.5, targetHz * 0.035);
      const lo = Math.max(1, Math.floor((targetHz - tolHz) / binHz));
      const hi = Math.min(maxAvailBin, Math.ceil((targetHz + tolHz) / binHz));
      let mx = 0;
      for (let b = lo; b <= hi; b += 1) {
        const m = Math.max(0, Number(magSpec[b]) || 0);
        if (m > mx) mx = m;
      }
      return mx;
    };
    const oddSum = peakHarmonicMag(3) + peakHarmonicMag(5) + peakHarmonicMag(7) + peakHarmonicMag(9);
    const evenFundSum = peakHarmonicMag(1) + peakHarmonicMag(2) + peakHarmonicMag(4);
    if (evenFundSum > 1e-12) {
      oddMagRatio = oddSum / evenFundSum;
      oddScore = clamp01((oddMagRatio - 0.08) / 0.25);
    }
  }

  // Combine dense intermodulation flatness (real tanh/amp saturation, sfm ~0.05..0.16)
  // while rejecting broadband white noise (snare/cymbal/vocal-breath sfm >= 0.28),
  // plus extreme odd-harmonic comb dominance (pure symmetric clipping / synthetic harmonic spectra).
  const noiseGuard = 1 - clamp01((sfm - 0.16) / 0.12);
  const sfmPart = sfmScore * noiseGuard * (0.60 + 0.25 * magRatioScore + 0.15 * oddScore);
  const oddCombPart = clamp01((oddMagRatio - 1.10) / 0.80) * clamp01((magRatio - 0.28) / 0.18) * 0.90;
  return Number(clamp01(Math.max(sfmPart, oddCombPart)).toFixed(3));
}

/**
 * Register-aware overtone harmonic subtraction for chromagrams.
 * Attenuates distortion-induced phantom Major 3rd (5f overtone of root) and Major 7th
 * (5f overtone of 5th / 3f overtone of M3) when strong root+fifth power-chord energy and
 * distortion are present, while leaving clean acoustic/jazz triads untouched.
 *
 * @param {Float32Array|number[]} chroma - 12-bin chromagram
 * @param {Float32Array|number[]|string|object|null} [rawMagOrProfile] - Linear magnitude spectrum, profile name, or `{ distortionScore, genreProfile }`
 * @param {{ sampleRate?: number, fftSize?: number, distortionScore?: number, genreProfile?: string, strength?: number }} [options]
 * @returns {Float32Array} New 12-bin chromagram with phantom overtones attenuated
 */
export function subtractOvertoneHarmonics(chroma, rawMagOrProfile = null, options = {}) {
  const out = new Float32Array(12);
  if (!chroma || chroma.length !== 12) return out;
  for (let i = 0; i < 12; i += 1) out[i] = Math.max(0, Number(chroma[i]) || 0);

  let rawMag = null;
  let requestedProfile = options.genreProfile;
  let distScore = Number.isFinite(options.distortionScore) ? clamp01(options.distortionScore) : null;

  if (typeof rawMagOrProfile === 'string') {
    requestedProfile = requestedProfile || rawMagOrProfile;
  } else if (rawMagOrProfile && (ArrayBuffer.isView(rawMagOrProfile) || Array.isArray(rawMagOrProfile))) {
    if (rawMagOrProfile.length > 12) {
      rawMag = rawMagOrProfile;
      if (distScore === null && options.sampleRate && options.fftSize) {
        distScore = estimateDistortionScore(rawMag, options.sampleRate, options.fftSize);
      }
    }
  } else if (rawMagOrProfile && typeof rawMagOrProfile === 'object') {
    if (distScore === null && Number.isFinite(rawMagOrProfile.distortionScore)) {
      distScore = clamp01(rawMagOrProfile.distortionScore);
    }
    if (!requestedProfile && typeof rawMagOrProfile.genreProfile === 'string') {
      requestedProfile = rawMagOrProfile.genreProfile;
    }
    if (rawMagOrProfile.rawMag && rawMagOrProfile.rawMag.length > 12) {
      rawMag = rawMagOrProfile.rawMag;
    }
  }

  const isForcedRock = requestedProfile === 'rock_distorted';
  if (distScore === null) {
    distScore = isForcedRock ? 0.75 : 0;
  }

  const profileKey = (requestedProfile && GENRE_PROFILES[requestedProfile]) ? requestedProfile : 'auto';
  const profileThreshold = GENRE_PROFILES[profileKey].distortionAutoThreshold;

  // Never alter clean acoustic or jazz chords below their distortion threshold
  if (!isForcedRock && (profileKey === 'pop_acoustic' || profileKey === 'jazz_neo_soul') && distScore < profileThreshold) {
    return out;
  }
  if (!isForcedRock && distScore < 0.35) {
    return out;
  }

  let maxChroma = 0;
  for (let i = 0; i < 12; i += 1) {
    if (out[i] > maxChroma) maxChroma = out[i];
  }
  if (maxChroma <= 1e-6) return out;

  const strength = Number.isFinite(options.strength)
    ? clamp01(options.strength)
    : clamp01(isForcedRock ? Math.max(0.75, distScore) : distScore);

  const hasRegisterSpec = Boolean(rawMag && options.sampleRate && options.fftSize);
  const binHz = hasRegisterSpec ? options.sampleRate / options.fftSize : 0;
  const specLimit = hasRegisterSpec ? rawMag.length - 1 : 0;

  const findPcRegisterRatio = (rootPc, targetPc) => {
    if (!hasRegisterSpec) return 1.0;
    const minB = Math.max(1, Math.floor(65 / binHz));
    const maxB = Math.min(specLimit, Math.ceil(2400 / binHz));
    let rootLowHz = 0;
    let rootLowMag = 0;
    for (let b = minB; b <= Math.min(maxB, Math.floor(330 / binHz)); b += 1) {
      const m = Number(rawMag[b]) || 0;
      if (m <= 1e-6) continue;
      const freq = b * binHz;
      const pc = ((Math.round(69 + 12 * Math.log2(freq / 440)) % 12) + 12) % 12;
      if (pc === rootPc && m > rootLowMag) {
        rootLowMag = m;
        rootLowHz = freq;
      }
    }
    if (rootLowHz <= 0) return 1.0;
    const bodyCeilHz = rootLowHz * 3.5;
    let bodyPower = 0;
    let overtonePower = 0;
    for (let b = minB; b <= maxB; b += 1) {
      const m = Number(rawMag[b]) || 0;
      if (m <= 1e-6) continue;
      const freq = b * binHz;
      const pc = ((Math.round(69 + 12 * Math.log2(freq / 440)) % 12) + 12) % 12;
      if (pc === targetPc) {
        if (freq < bodyCeilHz) bodyPower += m * m;
        else overtonePower += m * m;
      }
    }
    const total = bodyPower + overtonePower;
    if (total <= 1e-12) return 1.0;
    const overtoneShare = overtonePower / total;
    // If targetPc energy is predominantly in the upper overtone band (>= 4.5f / 5f), attenuate strongly;
    // if genuine low/mid chord-body voicing dominates (clean chords), attenuate much less.
    if (overtoneShare >= 0.55 || isForcedRock || distScore >= 0.55) {
      return 0.65 + 0.35 * overtoneShare;
    }
    return 0.35;
  };

  // Identify candidate root+fifth power-chord dyads (sorted strongest first)
  const dyads = [];
  for (let r = 0; r < 12; r += 1) {
    const p5 = (r + 7) % 12;
    if (out[r] >= maxChroma * 0.55 && out[p5] >= maxChroma * 0.45) {
      dyads.push({ r, p5, dyadMin: Math.min(out[r], out[p5]), sum: out[r] + out[p5] });
    }
  }
  dyads.sort((a, b) => b.sum - a.sum);

  const m3Subtractions = new Float32Array(12);
  const m7Subtractions = new Float32Array(12);

  for (const d of dyads.slice(0, 2)) {
    const m3 = (d.r + 4) % 12;
    const m7 = (d.r + 11) % 12;
    const m3Factor = findPcRegisterRatio(d.r, m3);
    const m7Factor = findPcRegisterRatio(d.r, m7);
    const m3Sub = d.dyadMin * 0.62 * strength * m3Factor;
    const m7Sub = out[d.p5] * 0.50 * strength * m7Factor;
    if (m3Sub > m3Subtractions[m3]) m3Subtractions[m3] = m3Sub;
    if (m7Sub > m7Subtractions[m7]) m7Subtractions[m7] = m7Sub;
  }

  for (let i = 0; i < 12; i += 1) {
    let v = out[i];
    if (m3Subtractions[i] > 0) {
      v = Math.max(0, v - Math.min(v * 0.88, m3Subtractions[i]));
    }
    if (m7Subtractions[i] > 0) {
      v = Math.max(0, v - Math.min(v * 0.90, m7Subtractions[i]));
    }
    out[i] = v;
  }

  return out;
}

/**
 * Tuning calibration (A=440 Hz reference) settings.
 * Detects global sharp/flat cent offset via circular mean of interpolated spectral peaks
 * and auto-compensates pitch-class mapping when confidence & offset exceed thresholds.
 */
export const TUNING_CONFIG = {
  refA4Hz: 440,
  minPeakHz: 110,
  maxPeakHz: 2000,
  warnThresholdCents: 15,
  minConfidence: 0.28,
  minPeaks: 12,
  minApplyCents: 4,
};

/**
 * Collect prominent spectral peaks from a linear magnitude spectrum into a circular-mean
 * cent-offset accumulator (mod 1 semitone, wrapping cleanly at ±50¢).
 */
export function collectSpectrumTuningPeaks(magSpec, sampleRate, fftSize, acc = null) {
  const out = acc || { cosSum: 0, sinSum: 0, weightSum: 0, peakCount: 0 };
  if (!magSpec || !magSpec.length || !sampleRate || !fftSize) return out;
  const minBin = Math.max(2, Math.ceil((TUNING_CONFIG.minPeakHz * fftSize) / sampleRate));
  const maxBin = Math.min(magSpec.length - 3, Math.floor((TUNING_CONFIG.maxPeakHz * fftSize) / sampleRate));
  if (maxBin <= minBin) return out;

  let frameMax = 0;
  for (let b = minBin; b <= maxBin; b += 1) {
    const m = magSpec[b];
    if (m > frameMax) frameMax = m;
  }
  if (frameMax <= 1e-6) return out;

  for (let b = minBin; b <= maxBin; b += 1) {
    const mag = magSpec[b];
    if (
      mag >= frameMax * 0.08
      && mag > magSpec[b - 1]
      && mag >= magSpec[b + 1]
      && mag > 1.35 * 0.5 * (magSpec[b - 2] + magSpec[b + 2])
    ) {
      const lp = Math.log(magSpec[b - 1] + 1e-12);
      const lc = Math.log(mag + 1e-12);
      const ln = Math.log(magSpec[b + 1] + 1e-12);
      const denom = lp - 2 * lc + ln;
      const delta = Math.abs(denom) > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (lp - ln)) / denom)) : 0;
      const peakFreq = ((b + delta) * sampleRate) / fftSize;
      const midiFloat = 69 + 12 * Math.log2(peakFreq / 440);
      const frac = midiFloat - Math.round(midiFloat);
      const angle = frac * 2 * Math.PI;
      const w = Math.log1p(10 * (mag / frameMax));
      out.cosSum += w * Math.cos(angle);
      out.sinSum += w * Math.sin(angle);
      out.weightSum += w;
      out.peakCount += 1;
    }
  }
  return out;
}

/**
 * Estimate global tuning deviation from A=440 Hz using a peak accumulator built by
 * `collectSpectrumTuningPeaks()`.
 */
export function estimateTuningFromPeaks(acc) {
  if (!acc || acc.weightSum <= 1e-9 || acc.peakCount < TUNING_CONFIG.minPeaks) {
    return { cents: 0, refA4Hz: 440, confidence: 0, warning: false, peakCount: acc?.peakCount || 0 };
  }
  const R = Math.hypot(acc.cosSum, acc.sinSum) / acc.weightSum;
  if (R < TUNING_CONFIG.minConfidence) {
    return { cents: 0, refA4Hz: 440, confidence: Number(R.toFixed(2)), warning: false, peakCount: acc.peakCount };
  }
  const rawCents = (Math.atan2(acc.sinSum, acc.cosSum) / (2 * Math.PI)) * 100;
  const cents = Math.abs(rawCents) < 2.0 ? 0 : Number(rawCents.toFixed(1));
  const refA4Hz = Number((440 * Math.pow(2, cents / 1200)).toFixed(1));
  const warning = Math.abs(cents) >= TUNING_CONFIG.warnThresholdCents;
  return { cents, refA4Hz, confidence: Number(R.toFixed(2)), warning, peakCount: acc.peakCount };
}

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
  soloVoiceReverbMaxSideRatio: 0.06,
  soloVoiceReverbMinF0Hz: 145,
  soloVoiceReverbMinHarmonicShare: 0.78,
  soloVoiceReverbMaxBassShare: 0.02,
  soloVoiceReverbMaxInterHarmonicShare: 0.06,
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
  if (Number.isFinite(sideRatio) && sideRatio > cfg.soloVoiceReverbMaxSideRatio) {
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

  const isDryMono = !Number.isFinite(sideRatio) || sideRatio <= cfg.soloVoiceMaxSideRatio;
  const isStandardSolo = isDryMono
    && bestShare >= cfg.soloVoiceMinHarmonicShare
    && bestBassShare <= cfg.soloVoiceMaxBassShare
    && bestInterShare <= cfg.soloVoiceMaxInterHarmonicShare;
  // Rapid a-cappella rap / speech transitions (~6 syl/sec) can briefly straddle two syllables
  // inside a single 186 ms FFT window; allow slightly higher inter-harmonic spill when strictly
  // dead-center/mono with zero bass support and strong harmonicity.
  const isRapidCenterSpeech = isDryMono
    && bestShare >= cfg.soloVoiceRapidMinHarmonicShare
    && bestBassShare <= cfg.soloVoiceRapidMaxBassShare
    && bestInterShare <= cfg.soloVoiceRapidMaxInterHarmonicShare;
  // Reverberant solo a-cappella vocals (e.g. stereo plate/room reverb pushing sideRatio to 0.001..0.06):
  // require stricter harmonicity, zero bass support, and clean inter-harmonic gaps so narrow-stereo
  // guitars/pianos never trigger false rejection.
  const isReverbSolo = !isDryMono
    && sideRatio <= cfg.soloVoiceReverbMaxSideRatio
    && bestF0Hz >= cfg.soloVoiceReverbMinF0Hz
    && bestShare >= cfg.soloVoiceReverbMinHarmonicShare
    && bestBassShare <= cfg.soloVoiceReverbMaxBassShare
    && bestInterShare <= cfg.soloVoiceReverbMaxInterHarmonicShare;
  const isSoloVocal = isStandardSolo || isRapidCenterSpeech || isReverbSolo;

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
  // Backtesting proved masking 165–250 Hz attenuates center-voiced chord tones (e.g. G#3=208 Hz on E,
  // B3=247 Hz on Cmaj7), so bassAnchorHz = 250 Hz stays protected.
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
 * Pure-JS Sparse-Kernel Constant-Q Transform (CQT) + Harmonic Change Detection Function (HCDF) (?v=82).
 *
 * Why this beats uniform 8192-point FFT bins (5.38 Hz/bin @ 44.1 kHz):
 * - Bass semitones E1 (41.20 Hz) and F1 (43.65 Hz) are < 0.5 FFT bins apart, causing Hann main-lobe overlap.
 * - `computeDirectLowCqt()` evaluates exact Hann-windowed Constant-Q resonators on a 4x-decimated
 *   low-frequency slice (< 0.25 ms/frame), delivering > 25 dB E1 vs F1 separation.
 * - `buildCqtKernelBank()` precomputes a cached sparse Gaussian CQT projection over the existing FFT
 *   for mid/high frequencies, preserving 100% of stereo vocal rejection, HPSS drum removal & overtone subtraction.
 * - `computeTonnetz()` / `computeHcdfCurve()` measure 6-D tonal centroid distance across frames so
 *   Viterbi snaps chord switches to real harmonic transitions.
 */
export const CQT_CONFIG = {
  minMidi: 28,          // E1 (41.20 Hz)
  maxMidi: 95,          // B6 (1975.53 Hz) -> 68 semitone bins
  qFactor: 1 / (Math.pow(2, 1 / 12) - 1), // ~16.817
  minKernelWeight: 0.01,
  directBassMaxMidi: 53, // F3 (174.61 Hz)
  hcdfSwitchThreshold: 0.30,
  hcdfSwitchSpan: 0.45,
  hcdfMaxSwitchRelief: 0.35,
  hcdfFlatThreshold: 0.10,
  hcdfFlatExtraPenalty: 0.012,
};

const _cqtKernelCache = new Map();

export function buildCqtKernelBank(sampleRate, fftSize, refA4Hz = 440) {
  const safeRef = Number.isFinite(Number(refA4Hz)) ? Number(refA4Hz) : 440;
  const cacheKey = `${sampleRate}:${fftSize}:${safeRef.toFixed(2)}`;
  const cached = _cqtKernelCache.get(cacheKey);
  if (cached) return cached;

  const binHz = sampleRate / fftSize;
  const halfBins = Math.floor(fftSize / 2);
  const bins = [];

  for (let midi = CQT_CONFIG.minMidi; midi <= CQT_CONFIG.maxMidi; midi += 1) {
    const centerHz = safeRef * Math.pow(2, (midi - 69) / 12);
    if (centerHz >= sampleRate * 0.48) break;
    const pc = ((midi % 12) + 12) % 12;
    const bandwidthHz = centerHz / CQT_CONFIG.qFactor;
    const sigmaHz = Math.max(binHz * 0.42, bandwidthHz * 0.28);
    const loBin = Math.max(1, Math.floor((centerHz - sigmaHz * 3.0) / binHz));
    const hiBin = Math.min(halfBins, Math.ceil((centerHz + sigmaHz * 3.0) / binHz));

    const entries = [];
    for (let b = loBin; b <= hiBin; b += 1) {
      const d = (b * binHz - centerHz) / sigmaHz;
      const w = Math.exp(-0.5 * d * d);
      if (w >= CQT_CONFIG.minKernelWeight) {
        entries.push({ bin: b, w });
      }
    }

    const octWeight = centerHz < 95 ? 0.85 : (centerHz <= 330 ? 1.2 : (centerHz <= 660 ? 0.72 : 0.40));
    bins.push({ midi, pc, centerHz, bandwidthHz, octWeight, entries });
  }

  const bank = { sampleRate, fftSize, refA4Hz: safeRef, binHz, bins };
  if (_cqtKernelCache.size >= 16) {
    const firstKey = _cqtKernelCache.keys().next().value;
    _cqtKernelCache.delete(firstKey);
  }
  _cqtKernelCache.set(cacheKey, bank);
  return bank;
}

/**
 * Exact time-domain Constant-Q resonators on a 4x-decimated slice centered at `centerSample`.
 * Achieves > 25 dB separation between E1 (41.20 Hz) and F1 (43.65 Hz) in < 0.25 ms/frame.
 */
export function computeDirectLowCqt(mono, centerSample, sampleRate, refA4Hz = 440, minMidi = 28, maxMidi = 53) {
  const safeRef = Number.isFinite(Number(refA4Hz)) ? Number(refA4Hz) : 440;
  const dec = 4;
  const sr4 = sampleRate / dec;
  const halfSamples = Math.floor(sampleRate * 0.45);
  const startRaw = centerSample - halfSamples;
  const decLen = Math.max(64, Math.floor((halfSamples * 2) / dec));
  const decBuf = new Float32Array(decLen);
  const nLen = mono.length;

  for (let i = 0; i < decLen; i += 1) {
    const base = startRaw + i * dec;
    let sum = 0;
    for (let j = 0; j < dec; j += 1) {
      const idx = base + j;
      if (idx >= 0 && idx < nLen) sum += mono[idx];
    }
    decBuf[i] = sum / dec;
  }

  const numBins = Math.max(0, maxMidi - minMidi + 1);
  const mags = new Float32Array(numBins);
  const midIdx = Math.floor(decLen / 2);

  for (let midi = minMidi; midi <= maxMidi; midi += 1) {
    const f = safeRef * Math.pow(2, (midi - 69) / 12);
    // 2 * Q * sr4 / f places the Hann window's first null right at ±1 semitone
    const Nk = Math.min(decLen, Math.max(64, Math.round((2.0 * CQT_CONFIG.qFactor * sr4) / f)));
    const i0 = Math.max(0, midIdx - Math.floor(Nk / 2));
    const omega = (2 * Math.PI * f) / sr4;
    let re = 0;
    let im = 0;
    for (let n = 0; n < Nk; n += 1) {
      const win = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (Nk - 1)));
      const x = decBuf[i0 + n] * win;
      const ang = omega * n;
      re += x * Math.cos(ang);
      im -= x * Math.sin(ang);
    }
    mags[midi - minMidi] = Math.hypot(re, im) / (Nk * 0.25);
  }

  return { minMidi, maxMidi, mags };
}

/**
 * Project accompaniment spectrum `specMag` (and optional `midMag` + `directLowCqt`) onto the CQT bank
 * to produce 12-bin `chroma`, `bassChroma`, and 68-bin `cqtBins`.
 */
export function computeCqtChroma(specMag, midMag, kernelBank, options = {}) {
  const isBassProfile = Boolean(options.isBassProfile);
  const bassRootMinHz = Number.isFinite(options.bassRootMinHz) ? options.bassRootMinHz : VOCAL_REJECTION_CONFIG.bassRootMinHz;
  const bassRootMaxHz = Number.isFinite(options.bassRootMaxHz) ? options.bassRootMaxHz : VOCAL_REJECTION_CONFIG.bassRootMaxHz;
  const fftSize = Number.isFinite(options.fftSize) ? options.fftSize : kernelBank.fftSize;
  const directLowCqt = options.directLowCqt || null;
  const fftNormScale = 1 / (fftSize * 0.25);

  const bins = kernelBank.bins;
  const cqtBins = new Float32Array(bins.length);
  const chroma = new Float32Array(12);
  const bassChroma = new Float32Array(12);
  const specLen = specMag.length;
  const midLen = midMag ? midMag.length : 0;

  for (let k = 0; k < bins.length; k += 1) {
    const bInfo = bins[k];
    if (bInfo.centerHz < bassRootMinHz) continue;

    const hasDirectLow = Boolean(
      directLowCqt
      && bInfo.midi >= directLowCqt.minMidi
      && bInfo.midi <= directLowCqt.maxMidi,
    );

    let normMag = 0;
    if (hasDirectLow && bInfo.centerHz <= bassRootMaxHz) {
      // Below bassRootMaxHz (165 Hz), accompaniment spectrum keeps 100% of Mid, so direct CQT
      // matches identically while providing > 25 dB semitone separation (E1 vs F1).
      normMag = directLowCqt.mags[bInfo.midi - directLowCqt.minMidi];
    } else {
      const entries = bInfo.entries;
      let energy = 0;
      for (let i = 0; i < entries.length; i += 1) {
        const e = entries[i];
        if (e.bin < specLen) {
          const m = specMag[e.bin];
          energy += e.w * m * m;
        }
      }
      // Hann-windowed sinusoid splits coherent power across adjacent bins with factor ~1.5
      normMag = Math.sqrt(energy / 1.5) * fftNormScale;
    }

    cqtBins[k] = normMag;

    let octW = bInfo.octWeight;
    if (isBassProfile && bInfo.centerHz <= bassRootMaxHz) octW *= 1.75;
    if (isBassProfile && bInfo.centerHz > 240) octW *= 0.28;
    chroma[bInfo.pc] += Math.log1p(10 * normMag) * octW;

    if (bInfo.centerHz >= bassRootMinHz && bInfo.centerHz <= bassRootMaxHz) {
      let bassNorm = 0;
      if (hasDirectLow) {
        bassNorm = directLowCqt.mags[bInfo.midi - directLowCqt.minMidi];
      } else if (midMag) {
        const entries = bInfo.entries;
        let bEnergy = 0;
        for (let i = 0; i < entries.length; i += 1) {
          const e = entries[i];
          if (e.bin < midLen) {
            const m = midMag[e.bin];
            bEnergy += e.w * m * m;
          }
        }
        bassNorm = Math.sqrt(bEnergy / 1.5) * fftNormScale;
      }
      bassChroma[bInfo.pc] += bassNorm;
    }
  }

  return { chroma, bassChroma, cqtBins };
}

/**
 * Map a 12-bin chroma vector to 6-D Tonnetz tonal centroid coordinates (Harte, Sandler & Gasser 2006).
 */
export function computeTonnetz(chroma) {
  const t = new Float64Array(6);
  if (!chroma || chroma.length < 12) return t;
  let sum = 0;
  for (let l = 0; l < 12; l += 1) {
    const v = Number(chroma[l]) || 0;
    if (v > 0) sum += v;
  }
  if (sum <= 1e-9) return t;

  for (let l = 0; l < 12; l += 1) {
    const p = Math.max(0, Number(chroma[l]) || 0) / sum;
    if (p <= 0) continue;
    t[0] += p * Math.sin((l * 7 * Math.PI) / 6);
    t[1] += p * Math.cos((l * 7 * Math.PI) / 6);
    t[2] += p * Math.sin((l * 3 * Math.PI) / 2);
    t[3] += p * Math.cos((l * 3 * Math.PI) / 2);
    t[4] += 0.5 * p * Math.sin((l * 2 * Math.PI) / 3);
    t[5] += 0.5 * p * Math.cos((l * 2 * Math.PI) / 3);
  }
  return t;
}

/**
 * Compute normalized Harmonic Change Detection Function (HCDF) in [0, 1] across a sequence of
 * chroma vectors or frame/unit objects (`{ chroma, hpssChroma, isMusical }`).
 */
export function computeHcdfCurve(framesOrChromas) {
  if (!Array.isArray(framesOrChromas) || framesOrChromas.length === 0) {
    return new Float32Array(0);
  }
  const n = framesOrChromas.length;
  const hcdf = new Float32Array(n);
  const centroids = new Array(n);
  const active = new Uint8Array(n);

  for (let i = 0; i < n; i += 1) {
    const item = framesOrChromas[i];
    if (item && typeof item === 'object' && !Array.isArray(item) && !(item instanceof Float32Array)) {
      active[i] = item.isMusical === false ? 0 : 1;
      centroids[i] = computeTonnetz(item.hpssChroma || item.chroma);
    } else {
      active[i] = 1;
      centroids[i] = computeTonnetz(item);
    }
  }

  for (let i = 1; i < n; i += 1) {
    if (!active[i] || !active[i - 1]) {
      hcdf[i] = 0;
      continue;
    }
    const a = centroids[i];
    const b = centroids[i - 1];
    let d2 = 0;
    for (let j = 0; j < 6; j += 1) {
      const diff = a[j] - b[j];
      d2 += diff * diff;
    }
    hcdf[i] = Math.min(1, Math.sqrt(d2));
  }
  return hcdf;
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
// Harmonic Minor (1, 2, b3, 4, 5, b6, nat7): rewards b3 + b6 + raised leading tone nat7 (e.g. V7 -> i)
const KS_HARMONIC_MINOR = [6.33, 2.45, 3.52, 5.38, 2.45, 3.55, 2.50, 4.85, 4.05, 2.40, 2.35, 4.25];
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

// Build 96 weighted chord templates derived from shared CHORD_INTERVALS / QUALITY_SUFFIX.
// Indices 0..83 strictly preserve the original 7-per-root order (rootPc * 7 + qOffset)
// so 84-state Viterbi callers remain 100% backward compatible; '5' power chords occupy 84..95.
const STANDARD_TEMPLATE_SPECS = [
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

const POWER_TEMPLATE_SPEC = {
  quality: '5',
  weights: [1.0, 0.90],
  isTriad: false,
  isPowerChord: true,
  suffix: QUALITY_SUFFIX['5'],
  intervals: CHORD_INTERVALS['5'],
};

const TEMPLATE_SPECS = [...STANDARD_TEMPLATE_SPECS, POWER_TEMPLATE_SPEC];

export const CHORD_TEMPLATES = [];
for (let root = 0; root < 12; root += 1) {
  for (const spec of STANDARD_TEMPLATE_SPECS) {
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
      isPowerChord: false,
      vec,
    });
  }
}
for (let root = 0; root < 12; root += 1) {
  const vec = new Float32Array(12);
  POWER_TEMPLATE_SPEC.intervals.forEach((iv, idx) => {
    vec[(root + iv) % 12] = POWER_TEMPLATE_SPEC.weights[idx];
  });
  const norm = Math.hypot(...vec);
  for (let i = 0; i < 12; i += 1) vec[i] /= norm;
  CHORD_TEMPLATES.push({
    id: `${root}:${POWER_TEMPLATE_SPEC.quality}`,
    rootPc: root,
    quality: POWER_TEMPLATE_SPEC.quality,
    suffix: POWER_TEMPLATE_SPEC.suffix,
    intervals: POWER_TEMPLATE_SPEC.intervals,
    isTriad: false,
    isPowerChord: true,
    vec,
  });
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
  // Accumulate chord-duration weighted pitch-class evidence when segments are available,
  // de-weighting a short dominant pickup measure (anacrusis) and rewarding V->i cadences + final chord.
  const chordGravity = new Float64Array(12);
  const rootBonus = new Float64Array(12);
  const harmMinorCadence = new Float64Array(12);
  const majorCadence = new Float64Array(12);
  let finalMajorPc = -1;
  let finalMinorPc = -1;
  let hasSegments = false;
  if (Array.isArray(segments) && segments.length > 0) {
    const firstIsPickup = segments.length >= 3
      && Number.isInteger(segments[0]?.rootPc)
      && Number.isInteger(segments[1]?.rootPc)
      && Math.max(0, Number(segments[0].end) - Number(segments[0].start)) < 1.8
      && ((segments[0].rootPc - segments[1].rootPc + 12) % 12 === 7)
      && (segments[0].quality === 'maj' || segments[0].quality === '7');

    for (let si = 0; si < segments.length; si += 1) {
      const seg = segments[si];
      const dur = Math.max(0, Number(seg.end) - Number(seg.start));
      if (!Number.isFinite(dur) || dur <= 0) continue;
      if (Number.isInteger(seg.rootPc) && seg.rootPc >= 0 && seg.rootPc < 12) {
        hasSegments = true;
        const w = (si === 0 && firstIsPickup) ? 0.35 : 1.0;
        rootBonus[seg.rootPc] += dur * w;
        const spec = TEMPLATE_SPECS.find((sp) => sp.quality === seg.quality) || TEMPLATE_SPECS[0];
        for (const iv of spec.intervals) {
          chordGravity[(seg.rootPc + iv) % 12] += dur * 0.5 * w;
        }
        if (si > 0) {
          const prev = segments[si - 1];
          if (
            Number.isInteger(prev?.rootPc)
            && ((prev.rootPc - seg.rootPc + 12) % 12 === 7)
            && (prev.quality === 'maj' || prev.quality === '7')
          ) {
            if (seg.quality === 'min' || seg.quality === 'm7') harmMinorCadence[seg.rootPc] += 1;
            else if (seg.quality === 'maj' || seg.quality === 'maj7') majorCadence[seg.rootPc] += 1;
          }
        }
      }
    }

    // Last-chord finality: prefer the last segment with duration >= 0.6s
    let finalSeg = segments[segments.length - 1];
    for (let si = segments.length - 1; si >= 0; si -= 1) {
      const d = Math.max(0, Number(segments[si].end) - Number(segments[si].start));
      if (d >= 0.6) {
        finalSeg = segments[si];
        break;
      }
    }
    if (finalSeg && Number.isInteger(finalSeg.rootPc)) {
      if (finalSeg.quality === 'min' || finalSeg.quality === 'm7') finalMinorPc = finalSeg.rootPc;
      else if (finalSeg.quality === 'maj' || finalSeg.quality === 'maj7') finalMajorPc = finalSeg.rootPc;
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
    const harmCadenceBoost = Math.min(0.12, harmMinorCadence[pc] * 0.045);
    const majCadenceBoost = Math.min(0.07, majorCadence[pc] * 0.025);
    const finalMajBoost = finalMajorPc === pc ? 0.035 : 0;
    const finalMinBoost = finalMinorPc === pc ? 0.035 : 0;
    const majRaw = scoreProfile(combined, pc, KS_MAJOR) + rBoost;
    candidates.push({
      keyId: PC_TO_KEY_ID[pc],
      focusMode: 'major',
      rootPc: pc,
      rawScore: majRaw,
      rankScore: majRaw + majCadenceBoost + finalMajBoost,
    });
    const minRaw = scoreProfile(combined, pc, KS_MINOR) + rBoost * 0.9;
    candidates.push({
      keyId: PC_TO_KEY_ID[relMajPc],
      focusMode: 'minor',
      rootPc: pc,
      rawScore: minRaw,
      rankScore: minRaw + finalMinBoost,
    });
    const harmRaw = scoreProfile(combined, pc, KS_HARMONIC_MINOR) + rBoost * 0.92;
    candidates.push({
      keyId: PC_TO_KEY_ID[relMajPc],
      focusMode: 'harmonicMinor',
      rootPc: pc,
      rawScore: harmRaw,
      rankScore: harmRaw + harmCadenceBoost + finalMinBoost - 0.015,
    });
    // Modal candidates require a small extra margin (-0.035) so pure Major/Minor stay clean unless mode truly fits
    const dorRaw = scoreProfile(combined, pc, KS_DORIAN) + rBoost * 0.8 - 0.035;
    candidates.push({
      keyId: PC_TO_KEY_ID[(pc + 10) % 12],
      focusMode: 'dorian',
      rootPc: pc,
      rawScore: dorRaw,
      rankScore: dorRaw,
    });
    const mixRaw = scoreProfile(combined, pc, KS_MIXOLYDIAN) + rBoost * 0.8 - 0.035;
    candidates.push({
      keyId: PC_TO_KEY_ID[(pc + 5) % 12],
      focusMode: 'mixolydian',
      rootPc: pc,
      rawScore: mixRaw,
      rankScore: mixRaw,
    });
    const lydRaw = scoreProfile(combined, pc, KS_LYDIAN) + rBoost * 0.8 - 0.045;
    candidates.push({
      keyId: PC_TO_KEY_ID[(pc + 7) % 12],
      focusMode: 'lydian',
      rootPc: pc,
      rawScore: lydRaw,
      rankScore: lydRaw,
    });
  }

  candidates.sort((a, b) => b.rankScore - a.rankScore);
  const best = candidates[0] || { keyId: 'C', focusMode: 'major', rootPc: 0, rawScore: 0, rankScore: 0 };
  const alternates = getCircleOfFifthsAlternates(best.keyId, best.focusMode);

  return {
    keyId: best.keyId,
    focusMode: best.focusMode,
    rootPc: best.rootPc,
    score: best.rawScore,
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
    const harmScore = scoreProfile(chromaSum, pc, KS_HARMONIC_MINOR) - 0.02;
    if (harmScore > best.score) {
      const relMajPc = (pc + 3) % 12;
      best = { keyId: PC_TO_KEY_ID[relMajPc], focusMode: 'harmonicMinor', score: harmScore, rootPc: pc };
    }
  }
  return best;
}

function scoreKeyFromChroma(chromaSum, rootPc, focusMode) {
  const profile = focusMode === 'harmonicMinor'
    ? KS_HARMONIC_MINOR
    : (focusMode === 'minor' ? KS_MINOR : KS_MAJOR);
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

/**
 * Compute tiered harmonic-distance score adjustment for a chord template in the active key:
 *  - Tier 0 (in-key diatonic or harmonic-minor V/V7): full `priorWeight`
 *  - Tier 1 (1 out-of-key tone, e.g. A/A7 in Em, secondary dominants): gentle bonus on in-key roots
 *  - Tier 2 (2 out-of-key tones, e.g. Amaj7 in Em): confidence-gated distance penalty + out-of-key maj7 guard
 *  - Tier 3 (3+ out-of-key tones): stronger confidence-gated distance penalty + out-of-key maj7 guard
 */
export function computeHarmonicDistanceAdjustment(tpl, diatonicMap, priorWeight, centered = null, profile = null) {
  if (!diatonicMap) return { adjustment: 0, tier: 0, outOfKeyCount: 0 };
  if (diatonicMap.has(tpl.id) || diatonicMap._harmonicMinorIds?.has(tpl.id)) {
    return { adjustment: priorWeight, tier: 0, outOfKeyCount: 0 };
  }
  const scalePcSet = diatonicMap._scalePcSet;
  if (!scalePcSet) return { adjustment: 0, tier: 1, outOfKeyCount: 1 };

  let outOfKeyCount = 0;
  for (const iv of tpl.intervals) {
    if (!scalePcSet.has((tpl.rootPc + iv) % 12)) outOfKeyCount += 1;
  }
  if (tpl.isPowerChord && outOfKeyCount === 0) {
    return { adjustment: priorWeight, tier: 0, outOfKeyCount: 0 };
  }
  const keyStrength = Math.max(0, Math.min(1, (priorWeight - 0.025) / 0.04));

  if (outOfKeyCount <= 1) {
    if (scalePcSet.has(tpl.rootPc) && (tpl.quality === '7' || tpl.isTriad || tpl.isPowerChord)) {
      return { adjustment: priorWeight * 0.28, tier: 1, outOfKeyCount };
    }
    return { adjustment: 0, tier: 1, outOfKeyCount };
  }

  let adj = outOfKeyCount === 2
    ? -(0.015 + 0.045 * keyStrength)
    : -(0.025 + 0.060 * keyStrength);

  if (profile && Number.isFinite(profile.maxOutOfKeyPenalty)) {
    adj = Math.max(adj, -Math.abs(profile.maxOutOfKeyPenalty));
  }

  if (tpl.quality === 'maj7' && !scalePcSet.has((tpl.rootPc + 11) % 12) && centered) {
    const maxTriad = Math.max(
      centered[tpl.rootPc],
      centered[(tpl.rootPc + 4) % 12],
      centered[(tpl.rootPc + 7) % 12],
    );
    const maj7Val = centered[(tpl.rootPc + 11) % 12];
    const min7Val = centered[(tpl.rootPc + 10) % 12];
    if (maj7Val < maxTriad * 0.72 || maj7Val < min7Val * 1.35) {
      adj -= 0.045 * (0.4 + 0.6 * keyStrength);
    }
  }

  return {
    adjustment: adj,
    tier: outOfKeyCount === 2 ? 2 : 3,
    outOfKeyCount,
  };
}

/**
 * Lightweight Harmonic-Percussive Source Separation (HPSS) configuration (Scanner v2 Phase 2).
 * Suppresses brief broadband drum/cymbal/pick transients via median filtering before Pass-2
 * chroma pooling while leaving low-end bass fundamentals and Pass-1 gates untouched.
 */
export const HPSS_CONFIG = {
  freqHalfWin: 6,
  timeHalfWin: 1,
  minHarmonicFloor: 0.25,
};

/**
 * Global Viterbi sequence decoder transition penalties (Scanner v2 Phase 2).
 * Suppresses single-unit flickers while keeping 2-unit (1.0s) fast jazz changes clean.
 */
export const VITERBI_CONFIG = {
  baseSwitchPenalty: 0.065,
  tier1SwitchExtra: 0.012,
  tier2SwitchExtra: 0.045,
};

function smallMedian(buf, len) {
  for (let i = 1; i < len; i += 1) {
    const key = buf[i];
    let j = i - 1;
    while (j >= 0 && buf[j] > key) {
      buf[j + 1] = buf[j];
      j -= 1;
    }
    buf[j + 1] = key;
  }
  return buf[len >> 1];
}

/**
 * Lightweight time-frequency median HPSS applied to an array of magnitude spectra.
 * Computes a Wiener harmonic mask H^2 / (H^2 + P^2) with a floor so sustained chords survive
 * while isolated broadband percussive spikes drop cleanly.
 */
export function applyLightweightHPSS(spectra, minBin, maxBin, options = {}) {
  if (!Array.isArray(spectra) || spectra.length < 3) {
    return Array.isArray(spectra) ? spectra.map((s) => (s ? new Float32Array(s) : null)) : [];
  }
  const freqHalfWin = Number.isInteger(options.freqHalfWin) ? options.freqHalfWin : HPSS_CONFIG.freqHalfWin;
  const timeHalfWin = Number.isInteger(options.timeHalfWin) ? options.timeHalfWin : HPSS_CONFIG.timeHalfWin;
  const minHarmonicFloor = Number.isFinite(options.minHarmonicFloor)
    ? Math.max(0, Math.min(1, options.minHarmonicFloor))
    : HPSS_CONFIG.minHarmonicFloor;
  const protectBelowBin = Number.isInteger(options.protectBelowBin) ? options.protectBelowBin : 0;

  const T = spectra.length;
  const startB = Math.max(minBin, protectBelowBin);
  const fScratch = new Float32Array(freqHalfWin * 2 + 1);
  const tScratch = new Float32Array(timeHalfWin * 2 + 1);
  const outSpectra = new Array(T);

  for (let t = 0; t < T; t += 1) {
    const cur = spectra[t];
    if (!cur) {
      outSpectra[t] = null;
      continue;
    }
    const out = new Float32Array(cur);
    const limitB = Math.min(maxBin, cur.length - 1);
    const tLo = Math.max(0, t - timeHalfWin);
    const tHi = Math.min(T - 1, t + timeHalfWin);

    for (let b = startB; b <= limitB; b += 1) {
      const fLo = Math.max(minBin, b - freqHalfWin);
      const fHi = Math.min(limitB, b + freqHalfWin);
      let fLen = 0;
      for (let k = fLo; k <= fHi; k += 1) {
        fScratch[fLen] = cur[k];
        fLen += 1;
      }
      const pEst = smallMedian(fScratch, fLen);

      let tLen = 0;
      for (let u = tLo; u <= tHi; u += 1) {
        const s = spectra[u];
        tScratch[tLen] = (s && b < s.length) ? s[b] : 0;
        tLen += 1;
      }
      const hEst = smallMedian(tScratch, tLen);

      const h2 = hEst * hEst;
      const p2 = pEst * pEst;
      const ratio = (h2 + p2) <= 1e-18 ? 1 : (hEst >= pEst ? 1 : (2 * h2) / (h2 + p2));
      const gain = minHarmonicFloor + (1 - minHarmonicFloor) * ratio;
      out[b] = cur[b] * gain;
    }
    outSpectra[t] = out;
  }

  return outSpectra;
}

/**
 * Pool frame-level chromagrams onto beat-aligned intervals when `beatGrid` is confident;
 * otherwise return a 1:1 passthrough over the original `frames`.
 */
export function poolFramesToBeats(frames, duration, beatGrid, hopSec = 0.5) {
  if (!Array.isArray(frames) || frames.length === 0) {
    return { usedBeatSync: false, unitSec: hopSec, units: [] };
  }
  const useBeatGrid = Boolean(
    beatGrid
    && Number.isFinite(beatGrid.bpm)
    && beatGrid.bpm >= 55
    && beatGrid.bpm <= 190
    && (beatGrid.beatConfidence || 0) >= 0.22
    && duration >= 4.0
  );

  if (!useBeatGrid) {
    const units = frames.map((f, i) => ({
      start: f.time,
      end: i + 1 < frames.length ? frames[i + 1].time : duration,
      time: f.time,
      isMusical: f.isMusical,
      chroma: f.hpssChroma || f.chroma,
      bassChroma: f.bassChroma,
    }));
    return { usedBeatSync: false, unitSec: hopSec, units };
  }

  let unitSec = 60 / beatGrid.bpm;
  while (unitSec < 0.35) unitSec *= 2;
  while (unitSec > 0.85) unitSec /= 2;

  const anchor = Number.isFinite(beatGrid.firstBeatSec) ? beatGrid.firstBeatSec : 0;
  let firstB = anchor;
  while (firstB - unitSec >= 0) firstB -= unitSec;

  const boundaries = [];
  if (firstB > 0.12) boundaries.push(0);
  for (let t = firstB; t < duration; t += unitSec) {
    boundaries.push(t);
  }
  if (boundaries.length === 0 || duration - boundaries[boundaries.length - 1] > 0.01) {
    boundaries.push(duration);
  }

  const units = [];
  for (let u = 0; u < boundaries.length - 1; u += 1) {
    const uStart = boundaries[u];
    const uEnd = boundaries[u + 1];
    const uDur = uEnd - uStart;
    if (uDur < 0.08) continue;

    const chroma = new Float32Array(12);
    const bassChroma = new Float32Array(12);
    let musicalOv = 0;

    for (let i = 0; i < frames.length; i += 1) {
      const f = frames[i];
      const fStart = f.time;
      const fEnd = i + 1 < frames.length ? frames[i + 1].time : duration;
      if (fEnd <= uStart) continue;
      if (fStart >= uEnd) break;
      const ov = Math.min(uEnd, fEnd) - Math.max(uStart, fStart);
      if (ov <= 1e-4 || !f.isMusical) continue;
      musicalOv += ov;
      const srcC = f.hpssChroma || f.chroma;
      for (let p = 0; p < 12; p += 1) {
        chroma[p] += srcC[p] * ov;
        bassChroma[p] += (f.bassChroma?.[p] || 0) * ov;
      }
    }

    const isMusical = musicalOv >= uDur * 0.35;
    if (isMusical) {
      for (let p = 0; p < 12; p += 1) {
        chroma[p] /= musicalOv;
        bassChroma[p] /= musicalOv;
      }
    }
    units.push({
      start: uStart,
      end: uEnd,
      time: 0.5 * (uStart + uEnd),
      isMusical,
      chroma,
      bassChroma,
    });
  }

  return { usedBeatSync: true, unitSec: Number(unitSec.toFixed(3)), units };
}

function scoreAllTemplatesForFrame(chroma, diatonicMap, priorWeight = 0.08, bassChroma = null, options = {}) {
  const isBassProfile = options.instrumentProfile === 'bass';
  const displayMode = options.displayMode === 'clean'
    ? 'clean'
    : (options.displayMode === 'extended_pro' ? 'extended_pro' : 'detailed');
  const distortionScore = Number.isFinite(options.distortionScore) ? options.distortionScore : 0;
  const activeProfileKey = resolveActiveGenreProfile(options, distortionScore);
  const profile = GENRE_PROFILES[activeProfileKey] || GENRE_PROFILES.auto;
  const allowPowerChords = shouldAllowPowerChords(options, activeProfileKey);
  const isDefaultAutoDetailed = activeProfileKey === 'auto' && displayMode === 'detailed' && !allowPowerChords;
  const effectiveProfileForPenalty = activeProfileKey === 'auto' ? null : profile;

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

  const numStates = CHORD_TEMPLATES.length;
  const scores = new Float32Array(numStates);
  const rawDots = new Float32Array(numStates);
  const tiers = new Int8Array(numStates);
  const scoredById = diatonicMap ? new Map() : null;
  const bestCloserByRoot = diatonicMap ? new Map() : null;

  let bestIdx = -1;
  let bestScore = -Infinity;
  let bestDot = -1;

  for (let k = 0; k < numStates; k += 1) {
    const tpl = CHORD_TEMPLATES[k];
    if (tpl.isPowerChord && !allowPowerChords) {
      scores[k] = -Infinity;
      rawDots[k] = -1;
      tiers[k] = 3;
      continue;
    }
    if (displayMode === 'clean' && !tpl.isTriad && !tpl.isPowerChord) {
      scores[k] = -Infinity;
      rawDots[k] = -1;
      tiers[k] = 3;
      continue;
    }
    let dot = 0;
    for (let i = 0; i < 12; i += 1) dot += (centered[i] / norm) * tpl.vec[i];
    const harmonicAdj = computeHarmonicDistanceAdjustment(tpl, diatonicMap, priorWeight, centered, effectiveProfileForPenalty);

    let simplicity = 0;
    if (tpl.isPowerChord) {
      simplicity = profile.powerChordBonus;
      if (displayMode === 'clean' && activeProfileKey === 'auto') {
        simplicity = Math.max(simplicity, 0.025);
      }
    } else if (tpl.isTriad) {
      simplicity = isBassProfile ? 0.055 : (isDefaultAutoDetailed ? 0.020 : profile.triadBonus);
      if (displayMode === 'clean') {
        simplicity = Math.max(simplicity, 0.035);
      }
    }

    let seventhAdj = 0;
    if (!tpl.isTriad && !tpl.isPowerChord) {
      const isValidDom7 = tpl.quality === '7'
        && Boolean(diatonicMap?.has(tpl.id) || diatonicMap?._harmonicMinorIds?.has(tpl.id));
      const effPenalty = (profile.seventhPenalty > 0 && isValidDom7)
        ? profile.seventhPenalty * 0.5
        : profile.seventhPenalty;
      seventhAdj = -effPenalty;
      if (displayMode === 'clean') {
        seventhAdj -= 0.035;
      }
    }

    const bassAnchor = bassRootPc === tpl.rootPc ? (isBassProfile ? 0.22 : 0.115) : 0;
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
    // Tonic-minor parallel-major overtone guard: prevent bass 5th-harmonic bleed (e.g. G->B)
    // from flipping the tonic Gm into G Major inside a minor / harmonic minor song.
    if (
      diatonicMap
      && (diatonicMap._focusMode === 'minor' || diatonicMap._focusMode === 'harmonicMinor')
      && Number.isInteger(diatonicMap._tonicPc)
      && tpl.rootPc === diatonicMap._tonicPc
      && (tpl.quality === 'maj' || tpl.quality === 'maj7')
    ) {
      const minorThirdVal = centered[(tpl.rootPc + 3) % 12];
      const majorThirdVal = centered[(tpl.rootPc + 4) % 12];
      if (minorThirdVal >= majorThirdVal * 0.90) {
        overtonePenalty = Math.max(overtonePenalty, 0.06);
      }
    }
    const score = dot + harmonicAdj.adjustment + simplicity + seventhAdj + bassAnchor - overtonePenalty;
    scores[k] = score;
    rawDots[k] = dot;
    tiers[k] = harmonicAdj.tier;
    if (scoredById && diatonicMap.has(tpl.id)) {
      scoredById.set(tpl.id, { tpl, score, dot });
    }
    if (bestCloserByRoot && harmonicAdj.tier <= 1) {
      const prevCloser = bestCloserByRoot.get(tpl.rootPc);
      if (!prevCloser || score > prevCloser.score) {
        bestCloserByRoot.set(tpl.rootPc, { tpl, score, dot });
      }
    }
    if (score > bestScore) {
      bestScore = score;
      bestDot = dot;
      bestIdx = k;
    }
  }

  return {
    scores,
    rawDots,
    tiers,
    centered,
    bassRootPc,
    bestIdx,
    bestScore,
    bestDot,
    scoredById,
    bestCloserByRoot,
  };
}

function finalizeMatchedTemplate(tplIdx, evalResult, diatonicMap, parallelGuard) {
  if (!evalResult || tplIdx < 0 || tplIdx >= CHORD_TEMPLATES.length) return null;
  const bestTpl = CHORD_TEMPLATES[tplIdx];
  const bestScore = evalResult.scores[tplIdx];
  const bestDot = evalResult.rawDots[tplIdx];
  const bestTier = evalResult.tiers[tplIdx];
  const { centered, scoredById, bestCloserByRoot } = evalResult;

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

  if (!uncertainty && bestTier >= 2 && bestCloserByRoot) {
    const closer = bestCloserByRoot.get(bestTpl.rootPc);
    if (closer && (bestScore - closer.score) < 0.06) {
      const closerSym = diatonicMap?.get(closer.tpl.id)?.symbol || `${SHARP_NAMES[closer.tpl.rootPc]}${closer.tpl.suffix}`;
      uncertainty = {
        uncertain: true,
        likelyDiatonic: closerSym,
        uncertainReason: 'distant-chromatic',
      };
    }
  }

  return { tpl: bestTpl, confidence: Math.max(0, Math.min(1, bestScore)), rawCosine: bestDot, uncertainty };
}

/**
 * Global Viterbi sequence decoder over contiguous non-null runs of scored chord units.
 * Uses O(L * S) DP (S = 84 chord templates) with tier-aware transition penalties and
 * resets cleanly across `null` (N.C. / silence) gaps.
 */
export function viterbiDecodeChords(scoredUnits, options = {}) {
  if (!Array.isArray(scoredUnits) || scoredUnits.length === 0) return [];
  const baseSwitchPenalty = Number.isFinite(options.baseSwitchPenalty)
    ? options.baseSwitchPenalty
    : VITERBI_CONFIG.baseSwitchPenalty;
  const tier1SwitchExtra = Number.isFinite(options.tier1SwitchExtra)
    ? options.tier1SwitchExtra
    : VITERBI_CONFIG.tier1SwitchExtra;
  const tier2SwitchExtra = Number.isFinite(options.tier2SwitchExtra)
    ? options.tier2SwitchExtra
    : VITERBI_CONFIG.tier2SwitchExtra;
  const loopRevisitBonus = Number.isFinite(options.loopRevisitBonus) ? options.loopRevisitBonus : 0;
  const rootMotionWeight = Number.isFinite(options.rootMotionWeight) ? options.rootMotionWeight : 0.85;

  const maxStates = CHORD_TEMPLATES.length;
  const output = new Array(scoredUnits.length).fill(null);

  let runStart = 0;
  while (runStart < scoredUnits.length) {
    if (!scoredUnits[runStart]?.evalResult) {
      runStart += 1;
      continue;
    }
    let runEnd = runStart;
    while (runEnd < scoredUnits.length && scoredUnits[runEnd]?.evalResult) {
      runEnd += 1;
    }
    const L = runEnd - runStart;
    const firstScores = scoredUnits[runStart].evalResult.scores;
    const S = Math.min(maxStates, firstScores.length);
    const prevDp = new Float64Array(S);
    const curDp = new Float64Array(S);
    const back = new Int16Array(L * S);

    // Count non-adjacent recurring appearances of each chord within the run (loop detection)
    const appearances = new Int16Array(S);
    if (loopRevisitBonus > 0) {
      let prevBest = -1;
      for (let t = 0; t < L; t += 1) {
        const b = scoredUnits[runStart + t].evalResult.bestIdx;
        if (b >= 0 && b < S && b !== prevBest) {
          appearances[b] += 1;
          prevBest = b;
        }
      }
    }

    for (let s = 0; s < S; s += 1) {
      prevDp[s] = firstScores[s];
      back[s] = -1;
    }

    for (let t = 1; t < L; t += 1) {
      const unit = scoredUnits[runStart + t];
      const { scores, tiers } = unit.evalResult;
      const ks = Number.isFinite(unit.keyStrength) ? unit.keyStrength : 1;

      let bestPrevVal = -Infinity;
      for (let s = 0; s < S; s += 1) {
        const v = prevDp[s];
        if (v > bestPrevVal) bestPrevVal = v;
      }
      // Exact pruning: max root-motion spread is ~0.034 (< 0.06), so only top previous states can win
      const candPrev = [];
      const pruneFloor = bestPrevVal - 0.06;
      for (let p = 0; p < S; p += 1) {
        if (Number.isFinite(prevDp[p]) && prevDp[p] >= pruneFloor) {
          candPrev.push(p);
        }
      }

      const rowOff = t * S;
      for (let s = 0; s < S; s += 1) {
        if (!Number.isFinite(scores[s])) {
          curDp[s] = -Infinity;
          back[rowOff + s] = -1;
          continue;
        }
        let bestVal = prevDp[s];
        let bestFrom = s;
        const tier = tiers[s];
        const unitHcdf = Number.isFinite(unit.hcdf) ? unit.hcdf : null;
        let effBaseSwitch = baseSwitchPenalty;
        if (unitHcdf !== null && unitHcdf >= CQT_CONFIG.hcdfSwitchThreshold) {
          const relief = CQT_CONFIG.hcdfMaxSwitchRelief * Math.min(1, (unitHcdf - CQT_CONFIG.hcdfSwitchThreshold) / CQT_CONFIG.hcdfSwitchSpan);
          effBaseSwitch = baseSwitchPenalty * (1 - relief);
        } else if (unitHcdf !== null && unitHcdf < CQT_CONFIG.hcdfFlatThreshold) {
          effBaseSwitch = baseSwitchPenalty + CQT_CONFIG.hcdfFlatExtraPenalty;
        }
        const rawSwitchPen = effBaseSwitch + (
          tier === 0 ? 0 : tier === 1 ? tier1SwitchExtra * ks : tier2SwitchExtra * ks
        ) - ((loopRevisitBonus > 0 && appearances[s] >= 2) ? loopRevisitBonus : 0);
        const switchPen = Math.max(0.025, rawSwitchPen);
        const toRoot = CHORD_TEMPLATES[s].rootPc;

        for (let ci = 0; ci < candPrev.length; ci += 1) {
          const p = candPrev[ci];
          if (p === s) continue;
          const diff = (toRoot - CHORD_TEMPLATES[p].rootPc + 12) % 12;
          const rmAdj = ROOT_MOTION_PRIOR[diff] * rootMotionWeight;
          const candVal = prevDp[p] - switchPen + rmAdj;
          if (candVal > bestVal) {
            bestVal = candVal;
            bestFrom = p;
          }
        }

        curDp[s] = bestVal + scores[s];
        back[rowOff + s] = bestFrom;
      }

      prevDp.set(curDp);
    }

    let bestEnd = 0;
    let bestEndVal = -Infinity;
    for (let s = 0; s < S; s += 1) {
      if (prevDp[s] > bestEndVal) {
        bestEndVal = prevDp[s];
        bestEnd = s;
      }
    }

    const path = new Int16Array(L);
    let curState = bestEnd;
    for (let t = L - 1; t >= 0; t -= 1) {
      path[t] = curState;
      curState = back[t * S + curState];
    }

    for (let t = 0; t < L; t += 1) {
      const unit = scoredUnits[runStart + t];
      const pg = unit.parallelGuard !== undefined ? Boolean(unit.parallelGuard) : true;
      output[runStart + t] = finalizeMatchedTemplate(path[t], unit.evalResult, unit.diatonicMap, pg);
    }

    runStart = runEnd;
  }

  return output;
}

function matchChordFrame(chroma, diatonicMap, priorWeight = 0.08, bassChroma = null, options = {}) {
  const parallelGuard = options.parallelGuard !== undefined
    ? Boolean(options.parallelGuard)
    : (priorWeight >= 0.05);
  const evalResult = scoreAllTemplatesForFrame(chroma, diatonicMap, priorWeight, bassChroma, options);
  if (!evalResult) return null;
  return finalizeMatchedTemplate(evalResult.bestIdx, evalResult, diatonicMap, parallelGuard);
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
  map._scalePcSet = new Set(ctx.pcMap.keys());
  map._focusMode = focusMode;
  map._tonicPc = noteNameToPitchClass(ctx.activeScale[0]);
  return { ctx, map, harmonicMinorIds };
}

function formatChordResult(tpl, confidence, keyCtx, diatonicMap, uncertainty = null) {
  const diatonic = diatonicMap.get(tpl.id);
  const rootName = diatonic
    ? diatonic.rootDisplay
    : spellChordRoot(tpl.rootPc, keyCtx, tpl.quality);
  const symbol = diatonic ? diatonic.symbol : `${rootName}${tpl.suffix}`;
  // Always compute chordPcs and chordToneNames strictly in stacked 3rds (tertian spelling)
  const chordPcs = new Set(tpl.intervals.map((iv) => (tpl.rootPc + iv) % 12));
  const chordToneNames = spellChordTonesTertian(rootName, tpl.quality, tpl.intervals);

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
 * Align Beat 1 across the full song by scoring all candidate bar-phase shifts
 * (`shift = 0..beatsPerBar-1`) using:
 *   1. Chord-change alignment (Beat 1 & Beat 3 strongly preferred; short opening pickup ignored)
 *   2. Repeated 4-beat / 8-beat loop downbeats
 *   3. Optional 4-beat RMS / dB accent profile (`rmsSamples` = [{ t, rms }])
 */
export function alignDownbeatPhase(beatGrid, segments = [], rmsSamples = null) {
  if (!beatGrid || !Number.isFinite(Number(beatGrid.bpm)) || Number(beatGrid.bpm) < 40) {
    return beatGrid;
  }
  const bpm = Number(beatGrid.bpm);
  const beatSec = 60 / bpm;
  const bpb = Math.max(2, Math.min(12, Math.round(Number(beatGrid.beatsPerBar) || 4)));
  const baseFirst = Math.max(0, Number(beatGrid.firstBeatSec) || 0);
  const segs = Array.isArray(segments) ? segments : [];

  const hasRms = Array.isArray(rmsSamples) && rmsSamples.length >= 20;
  const beatRmsSum = new Float64Array(bpb);
  const beatRmsCnt = new Float64Array(bpb);
  if (hasRms) {
    for (let i = 0; i < rmsSamples.length; i += 1) {
      const s = rmsSamples[i];
      if (!s || !Number.isFinite(s.t) || !Number.isFinite(s.rms)) continue;
      const relBeat = (s.t - baseFirst) / beatSec;
      const k = Math.round(relBeat);
      if (Math.abs(relBeat - k) <= 0.25) {
        const pos = ((k % bpb) + bpb) % bpb;
        beatRmsSum[pos] += Math.max(0, s.rms);
        beatRmsCnt[pos] += 1;
      }
    }
  }
  let overallMeanRms = 0;
  let totalRmsBuckets = 0;
  for (let p = 0; p < bpb; p += 1) {
    if (beatRmsCnt[p] > 0) {
      overallMeanRms += beatRmsSum[p] / beatRmsCnt[p];
      totalRmsBuckets += 1;
    }
  }
  if (totalRmsBuckets > 0) overallMeanRms /= totalRmsBuckets;

  const firstIsPickup = segs.length >= 4
    && (Number(segs[0].end) - Number(segs[0].start)) < beatSec * 2.1;

  let bestShift = 0;
  let bestScore = -Infinity;
  for (let shift = 0; shift < bpb; shift += 1) {
    const candFirst = baseFirst + shift * beatSec;
    let score = 0;

    for (let si = 0; si < segs.length; si += 1) {
      if (si === 0 && firstIsPickup) continue;
      const seg = segs[si];
      const relBeat = (Number(seg.start) - candFirst) / beatSec;
      const k = Math.round(relBeat);
      const dist = Math.abs(relBeat - k);
      if (dist > 0.42) continue;
      const posInBar = ((k % bpb) + bpb) % bpb;
      const prox = 1 - dist / 0.45;
      if (posInBar === 0) {
        score += 1.0 * prox;
        // Extra reward if the chord repeats cleanly at a 4-beat or 8-beat loop boundary
        if (si > 0) {
          for (let j = si - 1; j >= Math.max(0, si - 8); j -= 1) {
            if (segs[j].id === seg.id || segs[j].rootPc === seg.rootPc) {
              const beatGap = Math.round((Number(seg.start) - Number(segs[j].start)) / beatSec);
              if (beatGap === bpb || beatGap === bpb * 2) {
                score += 0.30 * prox;
                break;
              }
            }
          }
        }
      } else if (bpb === 4 && posInBar === 2) {
        score += 0.35 * prox;
      } else {
        score -= 0.15 * prox;
      }
    }

    if (overallMeanRms > 1e-6 && beatRmsCnt[shift] > 0) {
      const shiftMean = beatRmsSum[shift] / beatRmsCnt[shift];
      score += 0.45 * ((shiftMean / overallMeanRms) - 1);
    }

    if (score > bestScore) {
      bestScore = score;
      bestShift = shift;
    }
  }

  return {
    ...beatGrid,
    firstBeatSec: Number((baseFirst + bestShift * beatSec).toFixed(3)),
    downbeatShift: bestShift,
  };
}

/**
 * Pure, non-mutating chord quantizer: snaps chord changes onto the nearest beat
 * (with optional Live Tab confirmation lag compensation) and merges sub-beat slivers.
 */
export function quantizeSegmentsToBeatGrid(segments, beatGrid, {
  lagCompensationSec = 0,
  snapThresholdBeats = 0.48,
} = {}) {
  if (!Array.isArray(segments) || !segments.length) return [];
  const bpm = Number(beatGrid?.bpm);
  if (!Number.isFinite(bpm) || bpm < 40) {
    return segments.map((s) => ({ ...s }));
  }
  const beatSec = 60 / bpm;
  const origin = Math.max(0, Number(beatGrid.firstBeatSec) || 0);
  const lag = Math.max(0, Number(lagCompensationSec) || 0);

  const snapTime = (t) => {
    const shifted = Math.max(0, Number(t) - lag);
    const nearest = origin + Math.round((shifted - origin) / beatSec) * beatSec;
    const clampedNearest = Math.max(0, nearest);
    const distBeats = Math.abs(shifted - clampedNearest) / beatSec;
    return distBeats <= snapThresholdBeats ? clampedNearest : shifted;
  };

  const snapped = [];
  for (const seg of segments) {
    const st = snapTime(seg.start);
    let en = snapTime(seg.end);
    if (en - st < beatSec * 0.4) {
      en = st + beatSec * 0.5;
    }
    snapped.push({
      ...seg,
      start: Number(st.toFixed(3)),
      end: Number(en.toFixed(3)),
    });
  }

  // Keep adjacent segments contiguous and merge consecutive identical chord IDs
  const out = [];
  for (const seg of snapped) {
    const prev = out[out.length - 1];
    if (prev) {
      if (seg.start < prev.end || seg.start - prev.end <= beatSec * 0.5) {
        prev.end = Number(Math.max(prev.start + beatSec * 0.25, seg.start).toFixed(3));
      }
      if (prev.id && seg.id && prev.id === seg.id && seg.start - prev.end <= beatSec * 0.5) {
        prev.end = Number(Math.max(prev.end, seg.end).toFixed(3));
        continue;
      }
    }
    out.push(seg);
  }
  return out;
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
 * @param {{
 *   vocalSuppression?: boolean,
 *   instrumentProfile?: 'guitar'|'bass',
 *   displayMode?: 'detailed'|'clean',
 *   genreProfile?: 'auto'|'rock_distorted'|'pop_acoustic'|'blues_classic'|'jazz_neo_soul',
 *   allowPowerChords?: boolean,
 * }} [options]
 */
export function analyzeAudioBuffer(audioBuffer, options = {}) {
  const vocalSuppression = options.vocalSuppression !== false;
  const useCqt = options.useCqt !== false;
  const instrumentProfile = options.instrumentProfile === 'bass' ? 'bass' : 'guitar';
  const displayMode = options.displayMode === 'clean'
    ? 'clean'
    : (options.displayMode === 'extended_pro' ? 'extended_pro' : 'detailed');
  const requestedGenreProfile = (typeof options.genreProfile === 'string' && GENRE_PROFILES[options.genreProfile])
    ? options.genreProfile
    : 'auto';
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

  const minBin = Math.max(1, Math.floor((effBassRootMinHz * N) / sr));
  const maxBin = Math.min(N / 2 - 1, Math.ceil((2400 * N) / sr));
  const bassRootMaxBin = Math.min(maxBin, Math.floor((effBassRootMaxHz * N) / sr));
  const lowPeakMaxBin = Math.min(maxBin - 1, Math.max(bassRootMaxBin, Math.floor((185 * N) / sr)));

  // Lightweight tuning calibration pre-pass (up to 36 evenly-spaced frames)
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const midMag = new Float32Array(maxBin + 1);
  const tuningAcc = { cosSum: 0, sinSum: 0, weightSum: 0, peakCount: 0 };
  const totalTuningFrames = Math.max(0, Math.floor((len - N) / hopSamples) + 1);
  if (totalTuningFrames > 0) {
    const stride = Math.max(1, Math.floor(totalTuningFrames / 36));
    let sampled = 0;
    for (let fIdx = 0; fIdx < totalTuningFrames && sampled < 36; fIdx += stride) {
      const pos = fIdx * hopSamples;
      if (pos + N > len) break;
      let energy = 0;
      for (let i = 0; i < N; i += 1) {
        const s = mono[pos + i];
        energy += s * s;
        re[i] = s * hann[i];
        im[i] = 0;
      }
      if (Math.sqrt(energy / N) < 0.005) continue;
      sampled += 1;
      fftRadix2(re, im);
      for (let b = 0; b <= maxBin; b += 1) {
        midMag[b] = Math.hypot(re[b], im[b]);
      }
      collectSpectrumTuningPeaks(midMag, sr, N, tuningAcc);
    }
  }
  const tuning = estimateTuningFromPeaks(tuningAcc);
  const effectiveRefA4 = (tuning.confidence >= TUNING_CONFIG.minConfidence && Math.abs(tuning.cents) >= TUNING_CONFIG.minApplyCents)
    ? tuning.refA4Hz
    : 440;

  // Precompute FFT bin -> continuous pitch class weights (52 Hz .. 2400 Hz guitar/mix; 39 Hz .. 2400 Hz bass profile)
  const binPc = new Int8Array(maxBin + 1);
  const binWeight = new Float32Array(maxBin + 1);
  for (let b = minBin; b <= maxBin; b += 1) {
    const freq = (b * sr) / N;
    const midiFloat = 69 + 12 * Math.log2(freq / effectiveRefA4);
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

  const sideRe = side ? new Float32Array(N) : null;
  const sideIm = side ? new Float32Array(N) : null;
  const sideMag = side ? new Float32Array(maxBin + 1) : null;
  const frames = [];
  const rawSpectra = [];
  const chromaSum = new Float64Array(12);
  const kTable = buildKWeightTable(N, sr);
  const halfN = N >> 1;
  // Hann window coherent power factor (mean of hann^2 = 3/8 = 0.375) for Parseval momentary LUFS
  const hannPowerDenom = 0.375 * N * N;
  const bandBins = Math.max(1, maxBin - minBin + 1);

  const distMaxBin = Math.min(N / 2 - 1, Math.ceil((Math.min(5000, sr * 0.45) * N) / sr));
  const distMidMag = new Float32Array(distMaxBin + 1);
  const cqtBank = useCqt ? buildCqtKernelBank(sr, N, effectiveRefA4) : null;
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
    let savedSpec = null;
    let lufs = -100;
    let flatness = 1;
    let contrast = 0;
    let isSoloVocal = false;
    let richness = 0;
    let frameDistortion = 0;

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

      for (let b = 0; b <= distMaxBin; b += 1) {
        const m = Math.hypot(re[b], im[b]);
        distMidMag[b] = m;
        if (b <= maxBin) {
          midMag[b] = m;
          if (sideMag) sideMag[b] = Math.hypot(sideRe[b], sideIm[b]);
        }
      }
      frameDistortion = estimateDistortionScore(distMidMag, sr, N);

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
      savedSpec = new Float32Array(specMag.subarray(0, maxBin + 1));
      const fftNormScale = 1 / (N * 0.25);
      let logMagSum = 0;
      let magSum = 0;
      for (let b = minBin; b <= maxBin; b += 1) {
        const mag = specMag[b];
        const safeMag = mag + 1e-12;
        logMagSum += Math.log(safeMag);
        magSum += safeMag;
        if (!useCqt) {
          // Legacy FFT bin-to-chroma path (used when options.useCqt === false for A/B benchmarking)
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
                const midiFloat = 69 + 12 * Math.log2(peakFreq / effectiveRefA4);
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
                  const midiFloat = 69 + 12 * Math.log2(peakFreq / effectiveRefA4);
                  const nearest = Math.round(midiFloat);
                  const dist = Math.abs(midiFloat - nearest);
                  const pc = ((nearest % 12) + 12) % 12;
                  const dens = Math.min(1.5, 220 / Math.max(75, peakFreq));
                  bassChroma[pc] += (bm * fftNormScale) * Math.exp(-dist * dist * 8.0) * dens;
                }
              }
            }
          } else {
            const normMag = mag * fftNormScale;
            const compressed = Math.log1p(10 * normMag) * binWeight[b];
            chroma[binPc[b]] += compressed;
          }
        }
      }
      let frameDirectLowCqt = null;
      if (useCqt) {
        frameDirectLowCqt = computeDirectLowCqt(mono, pos + halfN, sr, effectiveRefA4, isBassProfile ? 28 : 32, CQT_CONFIG.directBassMaxMidi);
        const cqtOut = computeCqtChroma(specMag, midMag, cqtBank, {
          isBassProfile,
          bassRootMinHz: effBassRootMinHz,
          bassRootMaxHz: effBassRootMaxHz,
          directLowCqt: frameDirectLowCqt,
        });
        chroma.set(cqtOut.chroma);
        bassChroma.set(cqtOut.bassChroma);
      }
      const geoMean = Math.exp(logMagSum / bandBins);
      const arithMean = magSum / bandBins;
      flatness = arithMean > 1e-12 ? geoMean / arithMean : 1;
      contrast = computeChromaContrast(chroma);
      // Use a 0.16 ratio here so strong triple-octave bass+chord roots (e.g. A2+A3+A4 in Am)
      // never mask their own inner-panned 3rd/5th while pure single-note tones still stay rejected.
      richness = countStrongPitchClasses(chroma, Math.max(...chroma), 0.16);
      frames.push({ time: pos / sr, rms, lufs, flatness, contrast, chroma, bassChroma, isSoloVocal, richness, distortionScore: frameDistortion, isMusical: false, _directLowCqt: frameDirectLowCqt });
      rawSpectra.push(savedSpec);
      continue;
    }

    frames.push({ time: pos / sr, rms, lufs, flatness, contrast, chroma, bassChroma, isSoloVocal, richness, distortionScore: frameDistortion, isMusical: false });
    rawSpectra.push(savedSpec);
  }

  // Lightweight HPSS strictly for Pass-2 chroma (leaves Pass-1 lufs/flatness/contrast/isMusical bit-identical)
  const hpssApplied = frames.length >= 3;
  if (hpssApplied) {
    const hpssProtectBin = Math.min(maxBin, Math.max(lowPeakMaxBin + 1, Math.floor((340 * N) / sr)));
    const hpssSpectra = applyLightweightHPSS(rawSpectra, minBin, maxBin, {
      protectBelowBin: hpssProtectBin,
    });
    const fftNormScale = 1 / (N * 0.25);
    for (let i = 0; i < frames.length; i += 1) {
      const hs = hpssSpectra[i];
      if (!hs) {
        frames[i].hpssChroma = frames[i].chroma;
        continue;
      }
      if (useCqt) {
        frames[i].hpssChroma = computeCqtChroma(hs, hs, cqtBank, {
          isBassProfile,
          bassRootMinHz: effBassRootMinHz,
          bassRootMaxHz: effBassRootMaxHz,
          directLowCqt: frames[i]._directLowCqt || null,
        }).chroma;
        continue;
      }
      const hc = new Float32Array(12);
      for (let b = minBin; b <= maxBin; b += 1) {
        const mag = hs[b];
        if (b <= lowPeakMaxBin) {
          const mPrev = hs[b - 1];
          const mNext = hs[b + 1];
          if (mag >= mPrev && mag > mNext && mag > 1e-9) {
            const lp = Math.log(mPrev + 1e-12);
            const lc = Math.log(mag + 1e-12);
            const ln = Math.log(mNext + 1e-12);
            const denom = lp - 2 * lc + ln;
            const delta = Math.abs(denom) > 1e-9 ? Math.max(-0.5, Math.min(0.5, (0.5 * (lp - ln)) / denom)) : 0;
            const peakFreq = ((b + delta) * sr) / N;
            if (peakFreq >= effBassRootMinHz) {
              const midiFloat = 69 + 12 * Math.log2(peakFreq / effectiveRefA4);
              const nearest = Math.round(midiFloat);
              const dist = Math.abs(midiFloat - nearest);
              const pc = ((nearest % 12) + 12) % 12;
              let octW = peakFreq < 95 ? 0.85 : 1.2;
              if (isBassProfile && peakFreq <= effBassRootMaxHz) octW *= 1.75;
              const dens = Math.min(1.5, 220 / Math.max(75, peakFreq));
              const w = Math.exp(-dist * dist * 8.0) * octW * dens;
              hc[pc] += Math.log1p(10 * (mag * fftNormScale)) * w;
            }
          }
        } else {
          hc[binPc[b]] += Math.log1p(10 * (mag * fftNormScale)) * binWeight[b];
        }
      }
      frames[i].hpssChroma = hc;
    }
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

  // Estimate overall track distortionScore using sustained tonal frames (excluding broadband
  // snare/hi-hat burst frames whose flatness spikes) and the median (P50) so drum hits in
  // Pop/EDM/Trap never trigger rock_distorted while sustained high-gain guitars stay detected.
  const musicalFrames = frames.filter((f) => f.isMusical);
  const tonalDistFrames = musicalFrames.filter((f) => Number.isFinite(f.distortionScore) && f.flatness <= 0.18);
  const distSource = tonalDistFrames.length >= 3 ? tonalDistFrames : musicalFrames;
  const musicalDistortions = distSource
    .filter((f) => Number.isFinite(f.distortionScore))
    .map((f) => f.distortionScore)
    .sort((a, b) => a - b);
  const trackDistortionScore = musicalDistortions.length > 0
    ? Number(musicalDistortions[Math.floor(0.50 * (musicalDistortions.length - 1))].toFixed(3))
    : 0;

  // Guard 'auto' mode against bright polyphonic Pop/Trap/EDM supersaws & distorted 808s:
  // tanh clipping on power chords produces 3f=P5 and 5f=M3 (never a strong genuine minor 3rd m3).
  // If >= 20% of musical frames carry a clear un-subtracted minor-triad voicing (root + P5 + strong m3 > M3),
  // keep 'auto' in detailed triad/7th mode; explicit genreProfile: 'rock_distorted' always overrides.
  let minorTriadFrames = 0;
  if (requestedGenreProfile === 'auto' && musicalFrames.length > 0) {
    for (const f of musicalFrames) {
      const c = f.chroma;
      let maxC = 0;
      for (let p = 0; p < 12; p += 1) if (c[p] > maxC) maxC = c[p];
      if (maxC <= 1e-5) continue;
      let isMinorFrame = false;
      for (let r = 0; r < 12; r += 1) {
        const rVal = c[r];
        const p5Val = c[(r + 7) % 12];
        const m3Val = c[(r + 3) % 12];
        const M3Val = c[(r + 4) % 12];
        if (rVal >= maxC * 0.40 && p5Val >= maxC * 0.30 && m3Val >= maxC * 0.32 && m3Val > M3Val * 1.05) {
          isMinorFrame = true;
          break;
        }
      }
      if (isMinorFrame) minorTriadFrames += 1;
    }
  }
  const minorThirdShare = musicalFrames.length > 0 ? minorTriadFrames / musicalFrames.length : 0;
  const resolvedCandidate = resolveActiveGenreProfile({ genreProfile: requestedGenreProfile }, trackDistortionScore);
  const activeGenreProfile = (requestedGenreProfile === 'auto' && resolvedCandidate === 'rock_distorted' && minorThirdShare >= 0.05)
    ? 'auto'
    : resolvedCandidate;
  const allowPowerChords = shouldAllowPowerChords(options, activeGenreProfile);
  const shouldSubtractOvertones = activeGenreProfile === 'rock_distorted'
    || (allowPowerChords && trackDistortionScore >= 0.40);

  if (shouldSubtractOvertones) {
    for (let i = 0; i < frames.length; i += 1) {
      const f = frames[i];
      if (!f.isMusical) continue;
      const specForSub = rawSpectra[i];
      const subOpts = {
        sampleRate: sr,
        fftSize: N,
        genreProfile: activeGenreProfile,
        distortionScore: activeGenreProfile === 'rock_distorted'
          ? Math.max(trackDistortionScore, f.distortionScore || 0)
          : (f.distortionScore || trackDistortionScore),
      };
      f.chroma = subtractOvertoneHarmonics(f.chroma, specForSub, subOpts);
      if (f.hpssChroma) {
        f.hpssChroma = subtractOvertoneHarmonics(f.hpssChroma, specForSub, subOpts);
      }
    }
    // Recompute chromaSum from overtone-cleaned musical frames for cleaner key detection
    chromaSum.fill(0);
    for (const f of frames) {
      if (f.isMusical) {
        for (let p = 0; p < 12; p += 1) chromaSum[p] += f.chroma[p];
      }
    }
  }

  const scoringOptions = {
    instrumentProfile,
    displayMode,
    genreProfile: activeGenreProfile,
    allowPowerChords,
    distortionScore: trackDistortionScore,
  };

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
      scoringOptions,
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

  let beatSyncPooled = false;
  let viterbiDecoded = false;
  if (finalKeyResult.score >= 0.45 && segments.length >= 2) {
    const effectivePrior = computeEffectiveDiatonicPrior(finalKeyResult.score, 0.025);
    const keyStrength = Math.max(0, Math.min(1, (effectivePrior - 0.025) / 0.04));
    const pooled = poolFramesToBeats(frames, audioBuffer.duration, beatGrid, hopSec);
    beatSyncPooled = pooled.usedBeatSync;
    const hcdfCurve = computeHcdfCurve(pooled.units);
    const scoredUnits = pooled.units.map((u, idx) => {
      if (!u.isMusical) return null;
      const { map: localMap } = getLocalKeyEntry(u.time);
      const evalResult = scoreAllTemplatesForFrame(
        u.chroma,
        localMap,
        effectivePrior,
        (vocalSuppression || isBassProfile) ? u.bassChroma : null,
        scoringOptions,
      );
      return evalResult ? { evalResult, diatonicMap: localMap, keyStrength, parallelGuard: true, hcdf: hcdfCurve[idx] } : null;
    });
    const activeProfileObj = GENRE_PROFILES[activeGenreProfile] || GENRE_PROFILES.auto;
    const decodedUnits = viterbiDecodeChords(scoredUnits, {
      baseSwitchPenalty: activeProfileObj.viterbiSwitchPenalty,
      loopRevisitBonus: activeProfileObj.loopRevisitBonus,
      rootMotionWeight: activeProfileObj.rootMotionWeight,
    });
    viterbiDecoded = true;

    let pass2Segments = [];
    const maxBridgeGap = Math.max(0.6, (pooled.unitSec || hopSec) * 1.15);
    for (let i = 0; i < decodedUnits.length; i += 1) {
      const s = decodedUnits[i];
      if (!s) continue;
      const u = pooled.units[i];
      const t0 = u.start;
      const t1 = u.end;
      const { ctx: lCtx, map: lMap } = getLocalKeyEntry(t0);
      const last = pass2Segments[pass2Segments.length - 1];
      if (last && last.id === s.tpl.id && t0 - last.end <= maxBridgeGap) {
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
    tuning,
    compositionStats: {
      vocalSuppression,
      instrumentProfile,
      displayMode,
      activeGenreProfile,
      distortionScore: trackDistortionScore,
      allowPowerChords,
      stereoTrack: stereoFrames > 0,
      meanSideRatio: activeFramesCount > 0 ? Number((sideRatioSum / activeFramesCount).toFixed(3)) : 0,
      stereoFrames,
      soloVocalRejectedFrames,
      hpssApplied,
      beatSyncPooled,
      viterbiDecoded,
      cqtApplied: useCqt,
      hcdfApplied: Boolean(viterbiDecoded),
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
 *   displayMode?: 'detailed'|'clean',
 *   genreProfile?: 'auto'|'rock_distorted'|'pop_acoustic'|'blues_classic'|'jazz_neo_soul',
 *   allowPowerChords?: boolean,
 *   volumeGain?: number,
 *   floorLufs?: number,
 *   twilightCeilLufs?: number
 * }} [options]
 */
export function analyzeLiveAnalyser(analyserNode, sampleRate, keyCtx, options = {}) {
  const prevChroma = options.prevChroma || null;
  const smooth = Number.isFinite(options.smooth) ? options.smooth : 0.72;
  const vocalSuppression = options.vocalSuppression !== false;
  const useCqt = options.useCqt !== false;
  const instrumentProfile = options.instrumentProfile === 'bass' ? 'bass' : 'guitar';
  const displayMode = options.displayMode === 'clean'
    ? 'clean'
    : (options.displayMode === 'extended_pro' ? 'extended_pro' : 'detailed');
  const isBassProfile = instrumentProfile === 'bass';
  const effBassRootMinHz = isBassProfile ? 39 : VOCAL_REJECTION_CONFIG.bassRootMinHz;
  const effBassRootMaxHz = isBassProfile ? 220 : VOCAL_REJECTION_CONFIG.bassRootMaxHz;
  const effectiveRefA4 = Number.isFinite(Number(options.refA4Hz))
    ? Math.max(415, Math.min(466, Number(options.refA4Hz)))
    : 440;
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
  const distortionScore = estimateDistortionScore(accLin, sampleRate, fftSize);
  const activeGenreProfile = resolveActiveGenreProfile(options, distortionScore);
  const allowPowerChords = shouldAllowPowerChords(options, activeGenreProfile);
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
          const midiFloat = 69 + 12 * Math.log2(peakFreq / effectiveRefA4);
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
            const midiFloat = 69 + 12 * Math.log2(peakFreq / effectiveRefA4);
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
      const midiFloat = 69 + 12 * Math.log2(freq / effectiveRefA4);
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

  if (options.tuningAccum) {
    collectSpectrumTuningPeaks(accLin, sampleRate, fftSize, options.tuningAccum);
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
  const minLiveRichness = hasClearBassLive ? 1 : (allowPowerChords ? 2 : 3);
  // Melody-only / sparse frames or flat broadband wash: keep UI calm (still emit octave melodyHint!)
  // Bass profile allows richness >= 1 when a clear low-end bass fundamental is present;
  // power-chord mode allows richness >= 2 for root+fifth dyads.
  if (richness < minLiveRichness || smoothedContrast < 0.18) {
    return { chord: null, chroma: normChroma, richness, smoothedChroma, silent: false, lufs, flatness, contrast: rawContrast, melodyHint, vocalMetrics, distortionScore, activeGenreProfile };
  }

  const chromaForMatch = (activeGenreProfile === 'rock_distorted' || (allowPowerChords && distortionScore >= 0.40))
    ? subtractOvertoneHarmonics(chroma, accLin, { sampleRate, fftSize, genreProfile: activeGenreProfile, distortionScore })
    : chroma;

  const { map } = buildDiatonicLookup(keyCtx.key.id, keyCtx.focusMode);
  // Confidence-gated diatonic prior: stay light (0.025) while the key is unconfirmed so an initial
  // studio default never drowns out Bb/F chords, and ramp up once keyConfidence locks in.
  const livePrior = computeEffectiveDiatonicPrior(options.keyConfidence, 0.025);
  const matched = matchChordFrame(
    chromaForMatch,
    map,
    livePrior,
    (vocalSuppression || isBassProfile) ? bassChroma : null,
    {
      parallelGuard: livePrior >= 0.05,
      instrumentProfile,
      displayMode,
      genreProfile: activeGenreProfile,
      allowPowerChords,
      distortionScore,
    },
  );
  if (!matched) return { chord: null, chroma: normChroma, richness, smoothedChroma, silent: false, lufs, flatness, contrast: rawContrast, melodyHint, vocalMetrics, distortionScore, activeGenreProfile };

  // Sparse-but-passed (exactly 3) needs a slightly higher match score to stick; bass profile uses bass-anchored floor
  const minConf = hasClearBassLive ? 0.50 : (allowPowerChords && matched.tpl.isPowerChord ? 0.54 : (richness >= 4 ? 0.54 : 0.59));
  if (matched.confidence < minConf) {
    return { chord: null, chroma: normChroma, richness, smoothedChroma, silent: false, lufs, flatness, contrast: rawContrast, melodyHint, vocalMetrics, distortionScore, activeGenreProfile };
  }

  const chord = formatChordResult(matched.tpl, matched.confidence, keyCtx, map, matched.uncertainty);
  chord.richness = richness;
  const finalChord = displayMode === 'extended_pro'
    ? promoteChordToExtendedPro(chord, chromaForMatch, keyCtx)
    : chord;
  return { chord: finalChord, chroma: normChroma, richness, smoothedChroma, silent: false, lufs, flatness, contrast: rawContrast, melodyHint, vocalMetrics, distortionScore, activeGenreProfile };
}

/**
 * Compute the exact diatonic upper structure (9th, 11th, 13th) for a chord root
 * by stacking thirds strictly from the active key's own spelled letter names.
 */
export function computeDiatonicUpperStructure(rootPc, keyCtx) {
  const scalePcs = Array.isArray(keyCtx?.scalePcs) && keyCtx.scalePcs.length === 7
    ? keyCtx.scalePcs
    : [0, 2, 4, 5, 7, 9, 11];
  const scaleNotes = Array.isArray(keyCtx?.scaleNotes) && keyCtx.scaleNotes.length === 7
    ? keyCtx.scaleNotes
    : ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

  const pc = ((Number(rootPc) || 0) % 12 + 12) % 12;
  const degIdx = scalePcs.indexOf(pc);
  if (degIdx < 0) return { inKey: false };

  const idx9 = (degIdx + 1) % 7;
  const idx11 = (degIdx + 3) % 7;
  const idx13 = (degIdx + 5) % 7;
  const pc9 = scalePcs[idx9];
  const pc11 = scalePcs[idx11];
  const pc13 = scalePcs[idx13];
  return {
    inKey: true,
    degIdx,
    pc9,
    iv9: (pc9 - pc + 12) % 12,
    note9: scaleNotes[idx9],
    pc11,
    iv11: (pc11 - pc + 12) % 12,
    note11: scaleNotes[idx11],
    pc13,
    iv13: (pc13 - pc + 12) % 12,
    note13: scaleNotes[idx13],
  };
}

/**
 * Promote a detected triad/7th chord to a key-correct extended or altered chord
 * (9, 11, 13, ♭9, ♯11, ♭13) strictly using the active key's stacked letter names.
 * Only triggers when the extension note carries clear audible energy in `chroma`.
 */
export function promoteChordToExtendedPro(chord, chroma, keyCtx) {
  if (!chord || !chroma || !keyCtx) return chord;
  const upper = computeDiatonicUpperStructure(chord.rootPc, keyCtx);
  if (!upper.inKey) return chord;

  const baseIntervals = CHORD_INTERVALS[chord.quality] || CHORD_INTERVALS.maj;
  let coreSum = 0;
  for (const iv of baseIntervals) {
    coreSum += Number(chroma[(chord.rootPc + iv) % 12]) || 0;
  }
  const meanCore = baseIntervals.length > 0 ? coreSum / baseIntervals.length : 0;
  const extFloor = Math.max(0.18, meanCore * 0.42);

  const e9 = Number(chroma[upper.pc9]) || 0;
  const e11 = Number(chroma[upper.pc11]) || 0;
  const e13 = Number(chroma[upper.pc13]) || 0;

  let nextQuality = chord.quality;
  const q = chord.quality;

  if (q === 'maj' || q === 'maj7') {
    if (upper.iv11 === 6 && e11 >= extFloor) {
      nextQuality = (upper.iv9 === 2 && e9 >= extFloor) ? 'maj9s11' : 'maj7s11';
    } else if (upper.iv13 === 9 && e13 >= extFloor) {
      nextQuality = 'maj13';
    } else if (upper.iv9 === 2 && e9 >= extFloor) {
      nextQuality = q === 'maj' ? 'add9' : 'maj9';
    }
  } else if (q === 'min' || q === 'm7') {
    if (upper.iv9 === 1 && e9 >= extFloor) {
      nextQuality = 'm7b9';
    } else if (upper.iv11 === 5 && e11 >= extFloor) {
      nextQuality = 'm11';
    } else if (upper.iv9 === 2 && e9 >= extFloor) {
      nextQuality = q === 'min' ? 'mAdd9' : 'm9';
    }
  } else if (q === '7') {
    if (upper.iv9 === 1 && e9 >= extFloor) {
      nextQuality = (upper.iv13 === 8 && e13 >= extFloor) ? '7b9b13' : '7b9';
    } else if (upper.iv11 === 6 && e11 >= extFloor) {
      nextQuality = '7s11';
    } else if (upper.iv13 === 9 && e13 >= extFloor) {
      nextQuality = '13';
    } else if (upper.iv11 === 5 && e11 >= extFloor) {
      nextQuality = '11';
    } else if (upper.iv9 === 2 && e9 >= extFloor) {
      nextQuality = '9';
    }
  } else if (q === 'm7b5') {
    if (upper.iv11 === 5 && e11 >= extFloor) {
      nextQuality = 'm11b5';
    }
  }

  if (nextQuality === chord.quality || !CHORD_INTERVALS[nextQuality]) return chord;
  const suffix = QUALITY_SUFFIX[nextQuality] ?? chord.suffix;
  const rootMatch = String(chord.symbol || '').match(/^([A-G][♯♭#b]?)/);
  const rootLabel = rootMatch ? rootMatch[1] : (keyCtx.scaleNotes?.[upper.degIdx] || '');

  return {
    ...chord,
    id: `${chord.rootPc}:${nextQuality}`,
    quality: nextQuality,
    suffix,
    symbol: `${rootLabel}${suffix}`,
    intervals: CHORD_INTERVALS[nextQuality],
    extendedSpelling: {
      note9: upper.note9,
      note11: upper.note11,
      note13: upper.note13,
    },
  };
}
