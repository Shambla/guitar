/**
 * Live Guitar Microphone Pitch Detector (YIN / Normalized Autocorrelation).
 * 100% offline in-browser Web Audio DSP (75 Hz Low E2 -> 1050 Hz High E5+).
 */

const NOTE_NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];

function freqToPitchInfo(freq) {
  const exactMidi = 69 + 12 * Math.log2(freq / 440);
  const midi = Math.round(exactMidi);
  const cents = Math.round((exactMidi - midi) * 100);
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return {
    frequency: freq,
    midi,
    pc,
    noteName: NOTE_NAMES[pc],
    octave,
    display: `${NOTE_NAMES[pc]}${octave}`,
    cents,
  };
}

/**
 * YIN-style pitch estimator tuned for monophonic guitar (75 Hz .. 1050 Hz).
 */
function detectPitchYIN(buffer, sampleRate) {
  const n = buffer.length;
  let rms = 0;
  for (let i = 0; i < n; i += 1) rms += buffer[i] * buffer[i];
  rms = Math.sqrt(rms / n);
  if (rms < 0.012) return null; // noise gate

  const minLag = Math.max(16, Math.floor(sampleRate / 1050));
  const maxLag = Math.min(Math.floor(n / 2), Math.ceil(sampleRate / 72));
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
  if (freq < 72 || freq > 1080) return null;

  return { ...freqToPitchInfo(freq), rms };
}

export class MicPitchDetector {
  constructor(onPitch, onStatus) {
    this.onPitch = onPitch;
    this.onStatus = onStatus;
    this.ctx = null;
    this.stream = null;
    this.analyser = null;
    this.buf = null;
    this.rafId = null;
    this.active = false;
    this.lastEmitAt = 0;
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
      this.onStatus?.('Listening to guitar...', 'active');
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
      const pitch = detectPitchYIN(this.buf, this.ctx.sampleRate);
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
