/**
 * Live Guitar & Bass Microphone Pitch Detector (YIN / Normalized Autocorrelation).
 * 100% offline in-browser Web Audio DSP (Guitar: 72 Hz .. 1080 Hz; Bass: 38 Hz E1 .. 1080 Hz).
 */

import { spellPitch } from './music-theory.js?v=81';

const DEFAULT_GUITAR_MIN_FREQ = 72;
const DEFAULT_BASS_MIN_FREQ = 38;
const DEFAULT_MAX_FREQ = 1080;

function freqToPitchInfo(freq) {
  const exactMidi = 69 + 12 * Math.log2(freq / 440);
  const midi = Math.round(exactMidi);
  const cents = Math.round((exactMidi - midi) * 100);
  const spelled = spellPitch(midi);
  return {
    frequency: freq,
    midi,
    pc: spelled.pc,
    noteName: spelled.display,
    octave: spelled.octave,
    display: spelled.full,
    cents,
  };
}

/**
 * YIN-style pitch estimator tuned for monophonic guitar (72 Hz .. 1080 Hz) or bass (38 Hz .. 1080 Hz).
 */
export function detectPitchYIN(buffer, sampleRate, options = {}) {
  const minFreq = Number.isFinite(Number(options.minFreq))
    ? Math.max(28, Number(options.minFreq))
    : DEFAULT_GUITAR_MIN_FREQ;
  const maxFreq = Number.isFinite(Number(options.maxFreq))
    ? Math.max(minFreq + 50, Number(options.maxFreq))
    : DEFAULT_MAX_FREQ;

  const n = buffer.length;
  let rms = 0;
  for (let i = 0; i < n; i += 1) rms += buffer[i] * buffer[i];
  rms = Math.sqrt(rms / n);
  if (rms < 0.012) return null; // noise gate

  const minLag = Math.max(16, Math.floor(sampleRate / maxFreq));
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(sampleRate / minFreq));
  if (maxLag <= minLag) return null;
  const diff = new Float32Array(maxLag + 1);
  const cmnd = new Float32Array(maxLag + 1);

  for (let tau = minLag; tau <= maxLag; tau += 1) {
    let sum = 0;
    for (let i = 0; i < maxLag; i += 1) {
      const d = buffer[i] - buffer[i + tau];
      sum += d * d;
    }
    diff[tau] = sum;
  }

  let runningSum = 0;
  cmnd[0] = 1;
  for (let tau = 1; tau <= maxLag; tau += 1) {
    runningSum += diff[tau];
    cmnd[tau] = runningSum > 0 ? (diff[tau] * tau) / runningSum : 1;
  }

  const threshold = 0.16;
  let bestTau = -1;
  for (let tau = minLag; tau < maxLag; tau += 1) {
    if (cmnd[tau] < threshold) {
      while (tau + 1 < maxLag && cmnd[tau + 1] < cmnd[tau]) {
        tau += 1;
      }
      bestTau = tau;
      break;
    }
  }
  if (bestTau === -1) return null;

  // Parabolic interpolation around bestTau for sub-sample precision
  const s0 = cmnd[bestTau - 1] ?? cmnd[bestTau];
  const s1 = cmnd[bestTau];
  const s2 = cmnd[bestTau + 1] ?? cmnd[bestTau];
  const denom = 2 * s1 - s2 - s0;
  const refinedTau = Math.abs(denom) > 1e-6 ? bestTau + (s2 - s0) / (2 * denom) : bestTau;
  const freq = sampleRate / refinedTau;
  if (freq < minFreq || freq > maxFreq) return null;

  return { ...freqToPitchInfo(freq), rms };
}

export class MicPitchDetector {
  constructor(onPitch, onStatus, options = {}) {
    this.onPitch = onPitch;
    this.onStatus = onStatus;
    this.instrument = ['bass', 'ukulele', 'mandolin', 'banjo', 'piano'].includes(options.instrument) ? options.instrument : 'guitar';
    this.minFreq = Number.isFinite(Number(options.minFreq))
      ? Math.max(28, Number(options.minFreq))
      : (this.instrument === 'bass' ? DEFAULT_BASS_MIN_FREQ : (this.instrument === 'piano' ? 55 : (this.instrument === 'ukulele' ? 240 : (this.instrument === 'mandolin' ? 185 : (this.instrument === 'banjo' ? 135 : DEFAULT_GUITAR_MIN_FREQ)))));
    this.maxFreq = Number.isFinite(Number(options.maxFreq))
      ? Math.max(this.minFreq + 50, Number(options.maxFreq))
      : ((this.instrument === 'mandolin' || this.instrument === 'ukulele' || this.instrument === 'piano') ? 1600 : DEFAULT_MAX_FREQ);
    this.ctx = null;
    this.stream = null;
    this.analyser = null;
    this.buf = null;
    this.rafId = null;
    this.active = false;
    this.lastEmitAt = 0;
  }

  setInstrument(instrument = 'guitar') {
    const next = ['bass', 'ukulele', 'mandolin', 'banjo', 'piano'].includes(instrument) ? instrument : 'guitar';
    this.instrument = next;
    this.minFreq = next === 'bass' ? DEFAULT_BASS_MIN_FREQ : (next === 'piano' ? 55 : (next === 'ukulele' ? 240 : (next === 'mandolin' ? 185 : (next === 'banjo' ? 135 : DEFAULT_GUITAR_MIN_FREQ))));
    this.maxFreq = (next === 'mandolin' || next === 'ukulele' || next === 'piano') ? 1600 : DEFAULT_MAX_FREQ;
    if (this.active) {
      this.onStatus?.(`Listening to ${next}...`, 'active');
    }
  }

  setMinFreq(minFreq) {
    const parsed = Number(minFreq);
    if (Number.isFinite(parsed) && parsed >= 28 && parsed <= 200) {
      this.minFreq = parsed;
    }
  }

  async start() {
    if (this.active) return;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.onStatus?.('Microphone API unavailable in this browser.', 'error');
      return;
    }

    try {
      this.onStatus?.('Requesting microphone...', 'loading');
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AudioCtx();
      const source = this.ctx.createMediaStreamSource(this.stream);
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 4096;
      source.connect(this.analyser);
      this.buf = new Float32Array(this.analyser.fftSize);

      this.active = true;
      this.onStatus?.(this.instrument === 'bass' ? 'Listening to bass...' : 'Listening to guitar...', 'active');
      this.loop();
    } catch (err) {
      this.stop();
      this.onStatus?.(err?.name === 'NotAllowedError' ? 'Mic permission denied.' : `Mic error: ${err?.message || 'unavailable'}`, 'error');
    }
  }

  loop() {
    if (!this.active || !this.analyser) return;
    this.analyser.getFloatTimeDomainData(this.buf);
    const now = performance.now();
    if (now - this.lastEmitAt > 55) {
      this.lastEmitAt = now;
      const pitch = detectPitchYIN(this.buf, this.ctx.sampleRate, {
        minFreq: this.minFreq,
        maxFreq: this.maxFreq,
      });
      this.onPitch?.(pitch);
    }
    this.rafId = requestAnimationFrame(() => this.loop());
  }

  /**
   * Deterministic QA hook to simulate a plucked guitar note without physical mic hardware.
   */
  simulateMidi(midi, cents = 0) {
    const freq = 440 * Math.pow(2, (midi + cents / 100 - 69) / 12);
    const info = { ...freqToPitchInfo(freq), cents, rms: 0.18, simulated: true };
    this.onPitch?.(info);
    return info;
  }

  stop() {
    this.active = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.analyser = null;
    this.onPitch?.(null);
    this.onStatus?.('Off', 'idle');
  }
}
