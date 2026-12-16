/**
 * Pure-JS Real Audio Chromagram, Key & Chord Detector.
 * Uses Radix-2 Cooley-Tukey FFT (N = 8192), log-compressed 12-bin chromagram (75 Hz - 2400 Hz),
 * Krumhansl-Schmuckler key detection, and 24-chord template matching with diatonic prior & temporal smoothing.
 */

import { KEYS, getKeyContext, noteNameToPitchClass, formatDisplayNote } from './music-theory.js';
import { getDiatonicChords } from './chord-engine.js';

const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

// Krumhansl-Schmuckler key profiles (C = index 0)
const KS_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const KS_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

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

// Build 84 weighted chord templates (12 roots x 7 qualities: maj, min, dim, maj7, m7, 7, m7b5)
const TEMPLATE_SPECS = [
  { quality: 'maj', suffix: '', intervals: [0, 4, 7], weights: [1.0, 0.82, 0.88], isTriad: true },
  { quality: 'min', suffix: 'm', intervals: [0, 3, 7], weights: [1.0, 0.82, 0.88], isTriad: true },
  { quality: 'dim', suffix: '°', intervals: [0, 3, 6], weights: [1.0, 0.84, 0.84], isTriad: true },
  { quality: 'maj7', suffix: 'maj7', intervals: [0, 4, 7, 11], weights: [1.0, 0.78, 0.82, 0.76], isTriad: false },
  { quality: 'm7', suffix: 'm7', intervals: [0, 3, 7, 10], weights: [1.0, 0.78, 0.82, 0.76], isTriad: false },
  { quality: '7', suffix: '7', intervals: [0, 4, 7, 10], weights: [1.0, 0.78, 0.82, 0.78], isTriad: false },
  { quality: 'm7b5', suffix: 'm7(♭5)', intervals: [0, 3, 6, 10], weights: [1.0, 0.78, 0.80, 0.76], isTriad: false },
];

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

function detectKeyFromChroma(chromaSum) {
  let best = { keyId: 'C', focusMode: 'major', score: -Infinity, rootPc: 0 };

  for (let pc = 0; pc < 12; pc += 1) {
    const rotMaj = new Float32Array(12);
    const rotMin = new Float32Array(12);
    for (let i = 0; i < 12; i += 1) {
      rotMaj[(pc + i) % 12] = KS_MAJOR[i];
      rotMin[(pc + i) % 12] = KS_MINOR[i];
    }
    const majScore = pearsonCorrelation(chromaSum, rotMaj);
    if (majScore > best.score) {
      best = { keyId: PC_TO_KEY_ID[pc], focusMode: 'major', score: majScore, rootPc: pc };
    }
    const minScore = pearsonCorrelation(chromaSum, rotMin);
    if (minScore > best.score) {
      // Relative major root is +3 semitones above minor root
      const relMajPc = (pc + 3) % 12;
      best = { keyId: PC_TO_KEY_ID[relMajPc], focusMode: 'minor', score: minScore, rootPc: pc };
    }
  }
  return best;
}

function matchChordFrame(chroma, diatonicMap) {
  let norm = 0;
  for (let i = 0; i < 12; i += 1) norm += chroma[i] * chroma[i];
  norm = Math.sqrt(norm);
  if (norm < 1e-4) return null;

  let bestTpl = null;
  let bestScore = -Infinity;

  for (const tpl of CHORD_TEMPLATES) {
    let dot = 0;
    for (let i = 0; i < 12; i += 1) dot += (chroma[i] / norm) * tpl.vec[i];
    // Gentle diatonic prior suppresses passing-tone chromatic jitter; tiny triad tie-breaker keeps pure triads clean
    const prior = diatonicMap && diatonicMap.has(tpl.id) ? 0.08 : 0;
    const simplicity = tpl.isTriad ? 0.012 : 0;
    const score = dot + prior + simplicity;
    if (score > bestScore) {
      bestScore = score;
      bestTpl = tpl;
    }
  }

  return bestTpl ? { tpl: bestTpl, confidence: Math.max(0, Math.min(1, bestScore)) } : null;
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

    if (rms >= 0.008) {
      fftRadix2(re, im);
      for (let b = minBin; b <= maxBin; b += 1) {
        const mag = Math.hypot(re[b], im[b]);
        // Log compression prevents kick drum/bass from overpowering guitar chords
        const compressed = Math.log1p(10 * mag) * binWeight[b];
        chroma[binPc[b]] += compressed;
      }
      for (let p = 0; p < 12; p += 1) chromaSum[p] += chroma[p];
    }

    frames.push({ time: pos / sr, rms, chroma });
  }

  // 1. Detect overall musical key
  const keyResult = detectKeyFromChroma(chromaSum);
  const { ctx: keyCtx, map: diatonicMap } = buildDiatonicLookup(keyResult.keyId, keyResult.focusMode);

  // 2. Match chords per 0.5s frame
  const rawIds = frames.map((f) => {
    if (f.rms < 0.008) return null;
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

  // Normalize summary chroma for UI visualizer
  const maxC = Math.max(1e-5, ...chromaSum);
  const chromaSummary = Array.from(chromaSum, (v) => v / maxC);

  return {
    keyId: keyResult.keyId,
    focusMode: keyResult.focusMode,
    keyConfidence: Math.max(0, Math.min(1, keyResult.score)),
    keyLabel: keyResult.focusMode === 'minor'
      ? `${keyCtx.key.minorName} / ${keyCtx.key.majorName}`
      : `${keyCtx.key.majorName} / ${keyCtx.key.minorName}`,
    duration: audioBuffer.duration,
    segments,
    chromaSummary,
  };
}

/**
 * Real-time single-frame chromagram + chord matcher for Live Tab Audio Capture (getDisplayMedia).
 */
export function analyzeLiveAnalyser(analyserNode, sampleRate, keyCtx) {
  const fftSize = analyserNode.fftSize;
  const freqData = new Float32Array(analyserNode.frequencyBinCount);
  analyserNode.getFloatFrequencyData(freqData);

  const minBin = Math.max(1, Math.floor((75 * fftSize) / sampleRate));
  const maxBin = Math.min(freqData.length - 1, Math.ceil((2200 * fftSize) / sampleRate));
  const chroma = new Float32Array(12);

  for (let b = minBin; b <= maxBin; b += 1) {
    const db = freqData[b];
    if (db < -75) continue;
    const lin = Math.pow(10, (db + 80) / 20);
    const freq = (b * sampleRate) / fftSize;
    const pc = ((Math.round(69 + 12 * Math.log2(freq / 440)) % 12) + 12) % 12;
    chroma[pc] += Math.log1p(lin);
  }

  const maxV = Math.max(...chroma);
  if (maxV < 0.05) return { chord: null, chroma: new Array(12).fill(0) };

  const normChroma = Array.from(chroma, (v) => v / maxV);
  const { map } = buildDiatonicLookup(keyCtx.key.id, keyCtx.focusMode);
  const matched = matchChordFrame(chroma, map);
  if (!matched) return { chord: null, chroma: normChroma };

  return {
    chord: formatChordResult(matched.tpl, matched.confidence, keyCtx, map),
    chroma: normChroma,
  };
}
