/**
 * Zero-dependency Web Audio / AudioBuffer Drum Transcriber & Rudiment Library (TODO #57 Beta).
 *
 * Uses short-frame STFT (N = 1024, hop = 256) 3-band half-wave spectral flux + adaptive
 * median/MAD peak picking to transcribe Kick, Snare, and Hi-Hat hits onto a quantized
 * 16th-note 4/4 measure grid for SVG drum sheet music rendering.
 */

import { estimateBeatGrid } from './chord-detector.js?v=83';
export {
  ALL_DRUM_PATTERNS as DRUM_RUDIMENTS,
  PAS_40_RUDIMENTS,
  COMMON_DRUM_BEATS,
  PAS_RUDIMENT_FAMILIES,
} from './drum-rudiments.js?v=83';

function fftRadix2(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const tr = re[i]; re[i] = re[j]; re[j] = tr;
      const ti = im[i]; im[i] = im[j]; im[j] = ti;
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = (-2 * Math.PI) / size;
    const wReStep = Math.cos(step);
    const wImStep = Math.sin(step);
    for (let start = 0; start < n; start += size) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k += 1) {
        const u = start + k;
        const v = u + half;
        const tRe = wRe * re[v] - wIm * im[v];
        const tIm = wRe * im[v] + wIm * re[v];
        re[v] = re[u] - tRe;
        im[v] = im[u] - tIm;
        re[u] += tRe;
        im[u] += tIm;
        const nextRe = wRe * wReStep - wIm * wImStep;
        wIm = wRe * wImStep + wIm * wReStep;
        wRe = nextRe;
      }
    }
  }
}

function median(values) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid]);
}

function computeAdaptiveThreshold(series, frameIdx, halfWin, madMult, absFloor) {
  const lo = Math.max(0, frameIdx - halfWin);
  const hi = Math.min(series.length - 1, frameIdx + halfWin);
  const win = [];
  for (let i = lo; i <= hi; i += 1) {
    if (series[i] > 0) win.push(series[i]);
  }
  if (win.length < 3) return absFloor;
  const med = median(win);
  const absDevs = win.map((v) => Math.abs(v - med));
  const mad = median(absDevs);
  return Math.max(absFloor, med + madMult * Math.max(mad, med * 0.35));
}

function pickOnsetPeaks(flux, frameTimes, {
  halfWin = 30,
  madMult = 2.8,
  absFloor = 0.05,
  refractorySec = 0.11,
  filterFn = null,
} = {}) {
  const peaks = [];
  const maxVal = flux.reduce((m, v) => (v > m ? v : m), 0);
  if (maxVal <= absFloor) return peaks;

  const globalFloor = Math.max(absFloor, maxVal * 0.16);
  let lastAcceptedTime = -Infinity;

  for (let i = 2; i < flux.length - 2; i += 1) {
    const val = flux[i];
    if (val < globalFloor) continue;
    // Strict local maximum within ±2 frames (~11.6 ms)
    if (val < flux[i - 1] || val < flux[i - 2] || val <= flux[i + 1] || val <= flux[i + 2]) continue;

    const thresh = computeAdaptiveThreshold(flux, i, halfWin, madMult, globalFloor);
    if (val < thresh) continue;
    if (filterFn && !filterFn(i, val)) continue;

    const t = frameTimes[i];
    if (t - lastAcceptedTime < refractorySec) {
      // Keep the stronger hit if two peaks land inside the refractory window
      if (peaks.length && val > peaks[peaks.length - 1].strength) {
        peaks[peaks.length - 1] = { time: t, strength: val, frameIdx: i };
        lastAcceptedTime = t;
      }
      continue;
    }

    peaks.push({ time: t, strength: val, frameIdx: i });
    lastAcceptedTime = t;
  }

  return peaks;
}

/**
 * Supported drum transcription meters (16th-note grid per bar).
 */
export const DRUM_TIME_SIGNATURES = {
  '4/4': { timeSig: '4/4', stepsPerBar: 16, beatGroups: [4, 4, 4, 4] },
  '3/4': { timeSig: '3/4', stepsPerBar: 12, beatGroups: [4, 4, 4] },
  '5/4': { timeSig: '5/4', stepsPerBar: 20, beatGroups: [4, 4, 4, 4, 4] },
  '6/8': { timeSig: '6/8', stepsPerBar: 12, beatGroups: [6, 6] },
  '7/8': { timeSig: '7/8', stepsPerBar: 14, beatGroups: [4, 4, 6] },
  '5/8': { timeSig: '5/8', stepsPerBar: 10, beatGroups: [6, 4] },
  '12/8': { timeSig: '12/8', stepsPerBar: 24, beatGroups: [6, 6, 6, 6] },
};

function localMaxEnergy(series, idx, radius = 2) {
  let maxVal = 0;
  const lo = Math.max(0, idx - radius);
  const hi = Math.min(series.length - 1, idx + radius);
  for (let i = lo; i <= hi; i += 1) {
    if (series[i] > maxVal) maxVal = series[i];
  }
  return maxVal;
}

/**
 * Estimate the most likely meter from raw detected drum hits using weighted
 * 16th-note onset autocorrelation. Strongly favors 4/4 unless an odd meter
 * beats 4/4 cleanly by >= 1.12x across at least 2 full bars.
 */
export function detectMeterFromHits(rawHits, bpm = 120, firstBeatSec = 0) {
  if (!Array.isArray(rawHits) || rawHits.length < 8) return '4/4';
  const stepSec = 60 / (Number(bpm) || 120) / 4;
  let maxSlot = 0;
  const kickMap = new Map();
  const snareMap = new Map();
  for (const h of rawHits) {
    // Use voice-separated Kick & Snare only — steady hi-hats correlate falsely with odd lags (10, 14),
    // and summing kick+snare causes kick-on-1 to falsely match snare-on-2/3 in 3/4.
    if (h.v !== 'kick' && h.v !== 'snare') continue;
    const slot = Math.round((h.time - firstBeatSec) / stepSec);
    if (slot < 0) continue;
    if (slot > maxSlot) maxSlot = slot;
    const w = (h.accent ? 1.5 : 1.0) * (0.4 + 0.6 * (h.g ?? 0.7));
    if (h.v === 'kick') kickMap.set(slot, (kickMap.get(slot) || 0) + w);
    else snareMap.set(slot, (snareMap.get(slot) || 0) + w);
  }
  const len = maxSlot + 1;
  // Require at least 4 full bars of 4/4 before ever overriding common time
  if (len < 64) return '4/4';
  const kickEnv = new Float32Array(len);
  const snareEnv = new Float32Array(len);
  let kickEnergy = 0;
  let snareEnergy = 0;
  for (const [slot, w] of kickMap.entries()) {
    kickEnv[slot] = w;
    kickEnergy += w * w;
  }
  for (const [slot, w] of snareMap.entries()) {
    snareEnv[slot] = w;
    snareEnergy += w * w;
  }
  if (kickEnergy <= 1e-6 && snareEnergy <= 1e-6) return '4/4';

  const cosineVec = (vec, lag) => {
    if (len < lag * 2) return 0;
    let dot = 0;
    let eA = 0;
    let eB = 0;
    for (let i = 0; i + lag < len; i += 1) {
      const a = vec[i];
      const b = vec[i + lag];
      dot += a * b;
      eA += a * a;
      eB += b * b;
    }
    const denom = Math.sqrt(eA * eB);
    return denom > 1e-6 ? dot / denom : 0;
  };

  const scoreLag = (lag) => {
    const k1 = kickEnergy > 1e-6 ? cosineVec(kickEnv, lag) : 0;
    const s1 = snareEnergy > 1e-6 ? cosineVec(snareEnv, lag) : 0;
    const k = (len >= lag * 3 && kickEnergy > 1e-6) ? (0.65 * k1 + 0.35 * cosineVec(kickEnv, lag * 2)) : k1;
    const s = (len >= lag * 3 && snareEnergy > 1e-6) ? (0.65 * s1 + 0.35 * cosineVec(snareEnv, lag * 2)) : s1;
    if (kickEnergy > 1e-6 && snareEnergy > 1e-6) return 0.60 * k + 0.40 * s;
    return kickEnergy > 1e-6 ? k : s;
  };

  const fourFourScore = scoreLag(16);
  const candidates = [
    { timeSig: '3/4', lag: 12, minScore: 0.42, minRatio: 1.28, minCycles: 2 },
    { timeSig: '5/4', lag: 20, minScore: 0.48, minRatio: 1.45, minCycles: 3 },
    { timeSig: '7/8', lag: 14, minScore: 0.48, minRatio: 1.45, minCycles: 3 },
    { timeSig: '5/8', lag: 10, minScore: 0.48, minRatio: 1.45, minCycles: 3 },
  ];

  // Strong common-time groove with no clearly superior odd meter — keep 4/4
  let best = { timeSig: '4/4', score: fourFourScore };
  const base = Math.max(1e-4, fourFourScore);
  for (const c of candidates) {
    if (len < c.lag * c.minCycles) continue;
    const sc = scoreLag(c.lag);
    if (fourFourScore >= 0.55 && sc < 0.85) continue;
    if (sc >= c.minScore && sc >= base * c.minRatio && sc > best.score) {
      best = { timeSig: c.timeSig, score: sc };
    }
  }
  return best.timeSig;
}

/**
 * Align Beat 1 across candidate beat phases using RMS decibel loudness around each beat
 * combined with Kick-on-1 and Snare-on-2/4 weighting.
 */
export function alignFirstBeatByDecibels(mono, sr, rawHits, bpm = 120, initialFirstBeatSec = 0, timeSig = '4/4') {
  const beatSec = 60 / Math.max(45, Math.min(220, Number(bpm) || 120));
  const beatsPerBar = timeSig === '3/4' ? 3 : (timeSig === '5/4' ? 5 : (timeSig === '6/8' ? 2 : 4));
  const totalDur = mono && sr ? mono.length / sr : 0;
  const phaseScores = [];

  const measureDb = (tSec) => {
    if (!mono || !sr || tSec < 0 || tSec >= totalDur) return 0;
    const i0 = Math.max(0, Math.floor((tSec - 0.035) * sr));
    const i1 = Math.min(mono.length, Math.ceil((tSec + 0.075) * sr));
    if (i1 <= i0) return 0;
    let sumSq = 0;
    for (let i = i0; i < i1; i += 1) {
      const s = mono[i];
      sumSq += s * s;
    }
    const rms = Math.sqrt(sumSq / (i1 - i0));
    const db = 20 * Math.log10(Math.max(rms, 1e-5));
    return Math.max(0, db + 50); // positive loudness above -50 dBFS
  };

  for (let p = 0; p < beatsPerBar; p += 1) {
    const candStart = initialFirstBeatSec + p * beatSec;
    const barDur = beatsPerBar * beatSec;
    const numBars = Math.floor((totalDur - candStart) / barDur);

    let b0Sum = 0;
    let otherSum = 0;
    let b0Cnt = 0;
    let otherCnt = 0;
    for (let bar = 0; bar < numBars; bar += 1) {
      for (let b = 0; b < beatsPerBar; b += 1) {
        const val = measureDb(candStart + bar * barDur + b * beatSec);
        if (b === 0) {
          b0Sum += val;
          b0Cnt += 1;
        } else {
          otherSum += val;
          otherCnt += 1;
        }
      }
    }
    const dbProm = (b0Cnt ? b0Sum / b0Cnt : 0) - (otherCnt ? otherSum / otherCnt : 0);

    let kickOn1 = 0;
    let kickOn3 = 0;
    let snareBackbeat = 0;
    let snareOn1 = 0;
    if (Array.isArray(rawHits)) {
      for (const h of rawHits) {
        const rel = (h.time - candStart) / beatSec;
        if (rel < -0.2) continue;
        const nearest = Math.round(rel);
        if (Math.abs(rel - nearest) > 0.22) continue;
        const beatInBar = ((nearest % beatsPerBar) + beatsPerBar) % beatsPerBar;
        const w = (h.g ?? 0.7) * (h.accent ? 1.5 : 1.0);
        if (h.v === 'kick') {
          if (beatInBar === 0) kickOn1 += w;
          else if (beatsPerBar === 4 && beatInBar === 2) kickOn3 += w;
        } else if (h.v === 'snare') {
          if (beatInBar === 0) snareOn1 += w;
          else if (beatsPerBar === 4 && (beatInBar === 1 || beatInBar === 3)) snareBackbeat += w;
          else if (beatsPerBar === 3 && (beatInBar === 1 || beatInBar === 2)) snareBackbeat += w * 0.7;
          else if (beatsPerBar === 5 && (beatInBar === 1 || beatInBar === 3)) snareBackbeat += w;
        }
      }
    }

    const hitScore = (kickOn1 * 2.4 + kickOn3 * 0.6 + snareBackbeat * 1.4 - snareOn1 * 2.0) / Math.max(1, numBars);
    const total = dbProm * 1.6 + hitScore;
    phaseScores.push({ phase: p, firstBeatSec: candStart, score: Number(total.toFixed(3)), dbProm: Number(dbProm.toFixed(2)), hitScore: Number(hitScore.toFixed(2)) });
  }

  let best = phaseScores[0] || { phase: 0, firstBeatSec: initialFirstBeatSec, score: 0 };
  for (let i = 1; i < phaseScores.length; i += 1) {
    if (phaseScores[i].score > best.score + 0.15) {
      best = phaseScores[i];
    }
  }
  return {
    firstBeatSec: best.firstBeatSec,
    bestPhase: best.phase,
    phaseScores,
  };
}

/**
 * Re-bar raw detected drum hits into any supported time signature without re-scanning audio.
 */
export function rebarDrumHits(rawHits, {
  bpm = 120,
  firstBeatSec = 0,
  duration = 0,
  timeSig = '4/4',
  maxBars = 32,
} = {}) {
  const meter = DRUM_TIME_SIGNATURES[timeSig] || DRUM_TIME_SIGNATURES['4/4'];
  const stepsPerBar = meter.stepsPerBar;
  const stepSec = 60 / (Number(bpm) || 120) / 4;
  const limitBars = Number.isFinite(maxBars) && maxBars > 0 ? maxBars : 32;
  const barMap = new Map();

  const hits = Array.isArray(rawHits) ? rawHits : [];
  for (const h of hits) {
    const relSec = h.time - firstBeatSec;
    const slot = Math.round(relSec / stepSec);
    if (slot < 0) continue;
    const barNum = Math.floor(slot / stepsPerBar) + 1;
    if (barNum > limitBars) continue;
    const s = slot % stepsPerBar;
    if (!barMap.has(barNum)) barMap.set(barNum, new Map());
    const voiceKey = `${s}:${h.v}`;
    const existing = barMap.get(barNum).get(voiceKey);
    if (!existing || (h.g ?? 0) > (existing.g ?? 0)) {
      const entry = { s, v: h.v, g: h.g };
      if (Number.isFinite(h.db)) entry.db = h.db;
      if (h.accent) entry.accent = true;
      if (h.ghost) entry.ghost = true;
      barMap.get(barNum).set(voiceKey, entry);
    }
  }

  const naturalBars = Math.max(
    1,
    Math.min(limitBars, Math.ceil(Math.max(0.1, duration - firstBeatSec) / (stepSec * stepsPerBar)))
  );
  const maxBarSeen = barMap.size ? Math.max(...barMap.keys()) : 0;
  const totalBars = Math.max(naturalBars, maxBarSeen);

  const bars = [];
  let kickCount = 0;
  let snareCount = 0;
  let hhCount = 0;
  let accentCount = 0;
  let ghostCount = 0;
  for (let b = 1; b <= totalBars; b += 1) {
    const entries = barMap.has(b) ? [...barMap.get(b).values()] : [];
    entries.sort((a, b2) => (a.s !== b2.s ? a.s - b2.s : a.v.localeCompare(b2.v)));
    for (const e of entries) {
      if (e.v === 'kick') kickCount += 1;
      else if (e.v === 'snare') snareCount += 1;
      else if (e.v === 'hh') hhCount += 1;
      if (e.accent) accentCount += 1;
      if (e.ghost) ghostCount += 1;
    }
    bars.push({ bar: b, steps: entries });
  }

  return {
    bpm: Math.round(Number(bpm) || 120),
    firstBeatSec: Number(Number(firstBeatSec || 0).toFixed(3)),
    duration: Number(Number(duration || 0).toFixed(3)),
    timeSig: meter.timeSig,
    stepsPerBar: meter.stepsPerBar,
    beatGroups: meter.beatGroups.slice(),
    bars,
    stats: {
      kickCount,
      snareCount,
      hhCount,
      accentCount,
      ghostCount,
      totalHits: kickCount + snareCount + hhCount,
      barCount: bars.length,
    },
  };
}

/**
 * Transcribe Kick, Snare, and Hi-Hat onsets from a decoded AudioBuffer onto a 16th-note grid.
 *
 * @param {AudioBuffer} audioBuffer
 * @param {{ bpm?: number, firstBeatSec?: number, maxBars?: number, timeSig?: string }} [options]
 */
export function transcribeDrumsFromAudioBuffer(audioBuffer, options = {}) {
  if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function' || !audioBuffer.length) {
    return {
      bpm: 120,
      firstBeatSec: 0,
      duration: 0,
      timeSig: '4/4',
      stepsPerBar: 16,
      beatGroups: [4, 4, 4, 4],
      detectedTimeSig: '4/4',
      bars: [],
      rawHits: [],
      stats: { kickCount: 0, snareCount: 0, hhCount: 0, accentCount: 0, ghostCount: 0, totalHits: 0, barCount: 0 },
    };
  }

  const sr = audioBuffer.sampleRate || 44100;
  const len = audioBuffer.length;
  const chCount = audioBuffer.numberOfChannels || 1;
  const mono = new Float32Array(len);
  const scale = 1 / chCount;
  for (let c = 0; c < chCount; c += 1) {
    const data = audioBuffer.getChannelData(c);
    for (let i = 0; i < len; i += 1) mono[i] += data[i] * scale;
  }

  const beatGrid = estimateBeatGrid(mono, sr);
  const bpm = (Number.isFinite(options.bpm) && options.bpm >= 45 && options.bpm <= 220)
    ? Math.round(options.bpm)
    : (Number.isFinite(beatGrid?.bpm) && beatGrid.bpm >= 45 && beatGrid.bpm <= 220 ? Math.round(beatGrid.bpm) : 120);
  const firstBeatSec = Number.isFinite(options.firstBeatSec)
    ? Math.max(0, options.firstBeatSec)
    : (Number.isFinite(beatGrid?.firstBeatSec) ? Math.max(0, beatGrid.firstBeatSec) : 0);

  const N = 1024;
  const hop = 256;
  const halfN = N >> 1;
  const binHz = sr / N;
  const hann = new Float32Array(N);
  for (let i = 0; i < N; i += 1) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (N - 1)));
  }

  const toBin = (hz) => Math.max(1, Math.min(halfN - 1, Math.round(hz / binHz)));
  const kickLo = toBin(40);
  const kickHi = toBin(130);
  const snareBodyLo = toBin(150);
  const snareBodyHi = toBin(350);
  const snareWireLo = toBin(2000);
  const snareWireHi = toBin(7500);
  const hhLo = toBin(6000);
  const hhHi = toBin(14000);

  const frameCount = Math.max(0, Math.floor((len - N) / hop) + 1);
  if (frameCount < 6) {
    return {
      bpm,
      firstBeatSec,
      duration: audioBuffer.duration || len / sr,
      bars: [],
      stats: { kickCount: 0, snareCount: 0, hhCount: 0, totalHits: 0, barCount: 0 },
    };
  }

  const frameTimes = new Float32Array(frameCount);
  const kickFlux = new Float32Array(frameCount);
  const kickEnergy = new Float32Array(frameCount);
  const snareFlux = new Float32Array(frameCount);
  const snareEnergy = new Float32Array(frameCount);
  const snareWireEnergy = new Float32Array(frameCount);
  const snareWireFlatness = new Float32Array(frameCount);
  const hhFlux = new Float32Array(frameCount);
  const hhEnergy = new Float32Array(frameCount);

  const prevMag = new Float32Array(halfN);
  const re = new Float32Array(N);
  const im = new Float32Array(N);

  for (let f = 0; f < frameCount; f += 1) {
    const pos = f * hop;
    frameTimes[f] = pos / sr;
    for (let i = 0; i < N; i += 1) {
      re[i] = mono[pos + i] * hann[i];
      im[i] = 0;
    }
    fftRadix2(re, im);

    let kFlux = 0;
    let kPow = 0;
    let sBodyFlux = 0;
    let sBodyPow = 0;
    let sWireFlux = 0;
    let sWirePow = 0;
    let sWireLogSum = 0;
    let sWireMagSum = 0;
    let hFlux = 0;
    let hPow = 0;

    for (let b = 1; b < halfN; b += 1) {
      const mag = Math.hypot(re[b], im[b]) / (N * 0.25);
      const diff = mag - prevMag[b];
      prevMag[b] = mag;

      if (b >= kickLo && b <= kickHi) {
        kPow += mag * mag;
        if (diff > 0) kFlux += diff;
      }
      if (b >= snareBodyLo && b <= snareBodyHi) {
        sBodyPow += mag * mag;
        if (diff > 0) sBodyFlux += diff;
      }
      if (b >= snareWireLo && b <= snareWireHi) {
        sWirePow += mag * mag;
        const safe = mag + 1e-6;
        sWireLogSum += Math.log(safe);
        sWireMagSum += safe;
        if (diff > 0) sWireFlux += diff;
      }
      if (b >= hhLo && b <= hhHi) {
        hPow += mag * mag;
        if (diff > 0) hFlux += diff;
      }
    }

    kickFlux[f] = kFlux;
    kickEnergy[f] = Math.sqrt(kPow / Math.max(1, kickHi - kickLo + 1));

    const wireBins = Math.max(1, snareWireHi - snareWireLo + 1);
    const bodyBins = Math.max(1, snareBodyHi - snareBodyLo + 1);
    const hhBins = Math.max(1, hhHi - hhLo + 1);
    const wireMean = sWireMagSum / wireBins;
    const wireFlat = Math.exp(sWireLogSum / wireBins) / Math.max(1e-6, wireMean);
    snareWireEnergy[f] = wireMean;
    snareWireFlatness[f] = wireFlat;
    snareEnergy[f] = Math.sqrt((sBodyPow / bodyBins) + (sWirePow / wireBins));
    // Snare-wire broadband transient in 2–7.5 kHz weighted by spectral flatness:
    // cleanly rejects both low kick sweeps (160->52 Hz) and tonal guitar/vocal notes.
    const flatWeight = Math.min(1.0, Math.max(0.08, wireFlat * 2.2));
    snareFlux[f] = (0.15 * sBodyFlux + 0.85 * sWireFlux) * flatWeight;
    hhFlux[f] = hFlux;
    hhEnergy[f] = Math.sqrt(hPow / hhBins);
  }

  const stepSec = 60 / bpm / 4;
  const kickRefractory = Math.max(0.075, Math.min(0.115, stepSec * 0.72));
  const snareRefractory = Math.max(0.065, Math.min(0.105, stepSec * 0.68));
  const hhRefractory = Math.max(0.050, Math.min(0.075, stepSec * 0.55));

  // Impulse check for kick: reject sustained low bass notes by requiring a sharp rise
  // followed by decay (or clearly impulsive flux) rather than a flat held note plateau.
  const kickPeaks = pickOnsetPeaks(kickFlux, frameTimes, {
    halfWin: 45,
    madMult: 2.2,
    absFloor: 0.04,
    refractorySec: kickRefractory,
    filterFn: (idx) => {
      const peakE = kickEnergy[idx];
      const lookBack = Math.max(0, idx - 3);
      const lookAhead = Math.min(frameCount - 1, idx + 22); // ~127 ms later
      const preE = kickEnergy[lookBack];
      const postE = kickEnergy[lookAhead];
      const sharpAttack = peakE > preE * 1.45;
      const decaysFast = postE < peakE * 0.85;
      return sharpAttack || decaysFast;
    },
  });

  const snarePeaks = pickOnsetPeaks(snareFlux, frameTimes, {
    halfWin: 45,
    madMult: 2.6,
    absFloor: 0.02,
    refractorySec: snareRefractory,
    filterFn: (idx) => {
      // Real snares carry strong broadband snare-wire energy in 2–7.5 kHz; kicks do not.
      // Keep the kick ratio gentle (0.015) so snares layered simultaneously with Kick+Bass pass cleanly.
      return snareWireFlatness[idx] >= 0.22 && snareWireEnergy[idx] >= kickEnergy[idx] * 0.015;
    },
  });

  const hhPeaks = pickOnsetPeaks(hhFlux, frameTimes, {
    halfWin: 35,
    madMult: 2.4,
    absFloor: 0.015,
    refractorySec: hhRefractory,
  });

  const maxBars = Number.isFinite(options.maxBars) && options.maxBars > 0 ? options.maxBars : 32;
  const rawHits = [];

  const annotateVoiceHits = (peaks, voice, energySeries) => {
    if (!peaks.length) return;
    const maxS = Math.max(...peaks.map((p) => p.strength), 1e-6);
    const rmsVals = peaks.map((p) => localMaxEnergy(energySeries, p.frameIdx, 2));
    const medRms = peaks.length >= 3 ? median(rmsVals) : 0;
    const maxRms = Math.max(...rmsVals, 1e-7);

    for (let i = 0; i < peaks.length; i += 1) {
      const p = peaks[i];
      const rms = rmsVals[i];
      const g = Number(Math.max(0.25, Math.min(1.0, 0.30 + 0.70 * (p.strength / maxS))).toFixed(2));
      const hit = { time: p.time, v: voice, g, rms: Number(rms.toFixed(5)) };

      if (medRms > 1e-6 && peaks.length >= 3) {
        const db = Number((20 * Math.log10((rms + 1e-7) / (medRms + 1e-7))).toFixed(1));
        hit.db = db;
        if (db >= 4.0 && g >= 0.75) {
          hit.accent = true;
        } else if (
          voice === 'snare'
          && db <= -7.5
          && g <= 0.48
          && (maxRms / Math.max(rms, 1e-7)) >= 2.35
        ) {
          hit.ghost = true;
        }
      }
      rawHits.push(hit);
    }
  };

  annotateVoiceHits(kickPeaks, 'kick', kickEnergy);
  annotateVoiceHits(snarePeaks, 'snare', snareEnergy);
  annotateVoiceHits(hhPeaks, 'hh', hhEnergy);

  const duration = audioBuffer.duration || len / sr;
  const detectedTimeSig = detectMeterFromHits(rawHits, bpm, firstBeatSec);
  const requestedTimeSig = options.timeSig === 'auto'
    ? detectedTimeSig
    : (DRUM_TIME_SIGNATURES[options.timeSig] ? options.timeSig : '4/4');

  const alignedFirstBeatSec = Number.isFinite(options.firstBeatSec)
    ? firstBeatSec
    : alignFirstBeatByDecibels(mono, sr, rawHits, bpm, firstBeatSec, requestedTimeSig).firstBeatSec;

  const barred = rebarDrumHits(rawHits, {
    bpm,
    firstBeatSec: alignedFirstBeatSec,
    duration,
    timeSig: requestedTimeSig,
    maxBars,
  });

  return {
    ...barred,
    detectedTimeSig,
    rawHits,
  };
}

/**
 * Concatenate mono Float32Array PCM chunks (e.g. from a live YouTube Tab capture)
 * into an AudioBuffer-compatible object for `transcribeDrumsFromAudioBuffer()`.
 */
export function buildAudioBufferFromChunks(chunks, sampleRate = 44100) {
  if (!Array.isArray(chunks) || chunks.length === 0) return null;
  let totalLen = 0;
  for (const ch of chunks) {
    if (ch && ch.length) totalLen += ch.length;
  }
  if (totalLen === 0) return null;
  const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
  const mono = new Float32Array(totalLen);
  let offset = 0;
  for (const ch of chunks) {
    if (!ch || !ch.length) continue;
    mono.set(ch, offset);
    offset += ch.length;
  }
  return {
    sampleRate: sr,
    numberOfChannels: 1,
    length: totalLen,
    duration: totalLen / sr,
    getChannelData: () => mono,
  };
}
