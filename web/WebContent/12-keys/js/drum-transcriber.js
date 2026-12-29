/**
 * Zero-dependency Web Audio / AudioBuffer Drum Transcriber & Rudiment Library (TODO #57 Beta).
 *
 * Uses short-frame STFT (N = 1024, hop = 256) 3-band half-wave spectral flux + adaptive
 * median/MAD peak picking to transcribe Kick, Snare, and Hi-Hat hits onto a quantized
 * 16th-note 4/4 measure grid for SVG drum sheet music rendering.
 */

import { estimateBeatGrid } from './chord-detector.js?v=67';
export {
  ALL_DRUM_PATTERNS as DRUM_RUDIMENTS,
  PAS_40_RUDIMENTS,
  COMMON_DRUM_BEATS,
  PAS_RUDIMENT_FAMILIES,
} from './drum-rudiments.js?v=67';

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
 * Transcribe Kick, Snare, and Hi-Hat onsets from a decoded AudioBuffer onto a 16th-note 4/4 grid.
 *
 * @param {AudioBuffer} audioBuffer
 * @param {{ bpm?: number, firstBeatSec?: number, maxBars?: number }} [options]
 */
export function transcribeDrumsFromAudioBuffer(audioBuffer, options = {}) {
  if (!audioBuffer || typeof audioBuffer.getChannelData !== 'function' || !audioBuffer.length) {
    return {
      bpm: 120,
      firstBeatSec: 0,
      duration: 0,
      bars: [],
      stats: { kickCount: 0, snareCount: 0, hhCount: 0, totalHits: 0, barCount: 0 },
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
  const snareWireEnergy = new Float32Array(frameCount);
  const snareWireFlatness = new Float32Array(frameCount);
  const hhFlux = new Float32Array(frameCount);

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
    let sWireFlux = 0;
    let sWireLogSum = 0;
    let sWireMagSum = 0;
    let hFlux = 0;

    for (let b = 1; b < halfN; b += 1) {
      const mag = Math.hypot(re[b], im[b]) / (N * 0.25);
      const diff = mag - prevMag[b];
      prevMag[b] = mag;

      if (b >= kickLo && b <= kickHi) {
        kPow += mag * mag;
        if (diff > 0) kFlux += diff;
      }
      if (b >= snareBodyLo && b <= snareBodyHi && diff > 0) {
        sBodyFlux += diff;
      }
      if (b >= snareWireLo && b <= snareWireHi) {
        const safe = mag + 1e-6;
        sWireLogSum += Math.log(safe);
        sWireMagSum += safe;
        if (diff > 0) sWireFlux += diff;
      }
      if (b >= hhLo && b <= hhHi && diff > 0) {
        hFlux += diff;
      }
    }

    kickFlux[f] = kFlux;
    kickEnergy[f] = Math.sqrt(kPow / Math.max(1, kickHi - kickLo + 1));

    const wireBins = Math.max(1, snareWireHi - snareWireLo + 1);
    const wireMean = sWireMagSum / wireBins;
    const wireFlat = Math.exp(sWireLogSum / wireBins) / Math.max(1e-6, wireMean);
    snareWireEnergy[f] = wireMean;
    snareWireFlatness[f] = wireFlat;
    // Snare-wire broadband transient in 2–7.5 kHz weighted by spectral flatness:
    // cleanly rejects both low kick sweeps (160->52 Hz) and tonal guitar/vocal notes.
    const flatWeight = Math.min(1.0, Math.max(0.08, wireFlat * 2.2));
    snareFlux[f] = (0.15 * sBodyFlux + 0.85 * sWireFlux) * flatWeight;
    hhFlux[f] = hFlux;
  }

  // Impulse check for kick: reject sustained low bass notes by requiring a sharp rise
  // followed by decay (or clearly impulsive flux) rather than a flat held note plateau.
  const kickPeaks = pickOnsetPeaks(kickFlux, frameTimes, {
    halfWin: 45,
    madMult: 2.2,
    absFloor: 0.04,
    refractorySec: 0.14,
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
    refractorySec: 0.12,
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
    refractorySec: 0.06,
  });

  const stepSec = 60 / bpm / 4;
  const maxBars = Number.isFinite(options.maxBars) && options.maxBars > 0 ? options.maxBars : 32;
  const barMap = new Map();

  const addHitsToGrid = (peaks, voice) => {
    if (!peaks.length) return 0;
    const maxS = Math.max(...peaks.map((p) => p.strength), 1e-6);
    let count = 0;
    for (const p of peaks) {
      const relSec = p.time - firstBeatSec;
      const slot = Math.round(relSec / stepSec);
      if (slot < 0) continue;
      const barNum = Math.floor(slot / 16) + 1;
      if (barNum > maxBars) continue;
      const s = slot % 16;
      const g = Number(Math.max(0.35, Math.min(1.0, 0.35 + 0.65 * (p.strength / maxS))).toFixed(2));
      if (!barMap.has(barNum)) barMap.set(barNum, new Map());
      const voiceKey = `${s}:${voice}`;
      const existing = barMap.get(barNum).get(voiceKey);
      if (!existing || g > existing.g) {
        barMap.get(barNum).set(voiceKey, { s, v: voice, g });
        if (!existing) count += 1;
      }
    }
    return count;
  };

  const kickCount = addHitsToGrid(kickPeaks, 'kick');
  const snareCount = addHitsToGrid(snarePeaks, 'snare');
  const hhCount = addHitsToGrid(hhPeaks, 'hh');

  const duration = audioBuffer.duration || len / sr;
  const naturalBars = Math.max(1, Math.min(maxBars, Math.ceil(Math.max(0.1, duration - firstBeatSec) / (stepSec * 16))));
  const maxBarSeen = barMap.size ? Math.max(...barMap.keys()) : 0;
  const totalBars = Math.max(naturalBars, maxBarSeen);

  const bars = [];
  for (let b = 1; b <= totalBars; b += 1) {
    const entries = barMap.has(b) ? [...barMap.get(b).values()] : [];
    entries.sort((a, b2) => (a.s !== b2.s ? a.s - b2.s : a.v.localeCompare(b2.v)));
    bars.push({ bar: b, steps: entries });
  }

  return {
    bpm,
    firstBeatSec: Number(firstBeatSec.toFixed(3)),
    duration: Number(duration.toFixed(3)),
    bars,
    stats: {
      kickCount,
      snareCount,
      hhCount,
      totalHits: kickCount + snareCount + hhCount,
      barCount: bars.length,
    },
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
