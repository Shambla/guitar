/**
 * Offline, zero-latency Web Audio API guitar synthesizer.
 * Features 3 genuinely distinct DSP voice architectures + per-(tone, midi) AudioBuffer caching:
 *   - 'acoustic' (Warm Acoustic): woody nylon/steel Karplus-Strong + pick transient + dual body formants
 *   - 'electric' (Clean Electric): glassy single-coil Karplus-Strong + pickup chime + LFO stereo chorus
 *   - 'neon'     (Neon Synth Pluck): pure analog synthwave dual-detuned saw + sub-octave + snapping resonant filter
 */

import { midiToFrequency } from './music-theory.js';

const PRESETS = {
  acoustic: {
    label: 'Warm Acoustic',
    damping: 0.493,
    brightness: 0.42,
    reverbMix: 0.14,
    gain: 0.62,
    duration: 2.0,
  },
  electric: {
    label: 'Clean Electric',
    damping: 0.4992,
    brightness: 0.96,
    reverbMix: 0.30,
    gain: 0.52,
    duration: 2.4,
  },
  neon: {
    label: 'Neon Synth',
    reverbMix: 0.46,
    gain: 0.40,
    duration: 1.45,
  },
  overdrive: {
    label: 'Overdrive',
    damping: 0.4995,
    brightness: 0.98,
    reverbMix: 0.16,
    gain: 0.46,
    duration: 2.1,
  },
};

function makeTubeDriveCurve(drive = 22) {
  const n = 2048;
  const curve = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * drive) / Math.tanh(drive);
  }
  return curve;
}

export class GuitarAudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.compressor = null;
    this.reverbNode = null;
    this.reverbSend = null;
    this.pickNoiseBuffer = null;
    this.driveCurve = makeTubeDriveCurve(16);
    this.bufferCache = new Map();
    this.activeNodes = new Set();
    this.tone = 'electric';
    this.muted = false;
    this.volume = 0.88;
    this.capo = 0;

    if (typeof window !== 'undefined') {
      window.__STUDIO_AUDIO_LOG__ = window.__STUDIO_AUDIO_LOG__ || [];
    }
  }

  ensureContext() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    this.ctx = new AudioCtx();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.volume;

    const comp = this.ctx.createDynamicsCompressor();
    comp.threshold.value = -13;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.14;
    this.compressor = comp;

    this.reverbNode = this.createReverbImpulse(1.5, 2.4);
    const reverbGain = this.ctx.createGain();
    const activePreset = PRESETS[this.tone] || PRESETS.electric;
    reverbGain.gain.value = activePreset.reverbMix;
    this.reverbSend = reverbGain;

    this.masterGain.connect(comp);
    this.masterGain.connect(this.reverbNode);
    this.reverbNode.connect(reverbGain);
    reverbGain.connect(comp);
    comp.connect(this.ctx.destination);

    // Pre-build a tiny 4ms pick-click noise buffer for Warm Acoustic attack
    const pickLen = Math.max(32, Math.floor(this.ctx.sampleRate * 0.004));
    this.pickNoiseBuffer = this.ctx.createBuffer(1, pickLen, this.ctx.sampleRate);
    const pickData = this.pickNoiseBuffer.getChannelData(0);
    for (let i = 0; i < pickLen; i += 1) {
      pickData[i] = (Math.random() * 2 - 1) * (1 - i / pickLen);
    }

    return this.ctx;
  }

  createReverbImpulse(durationSec, decay) {
    const ctx = this.ctx;
    const rate = ctx.sampleRate;
    const length = Math.floor(rate * durationSec);
    const impulse = ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch += 1) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i += 1) {
        const env = Math.pow(1 - i / length, decay);
        data[i] = (Math.random() * 2 - 1) * env * 0.46;
      }
    }
    const convolver = ctx.createConvolver();
    convolver.buffer = impulse;
    return convolver;
  }

  /**
   * Expose the dry master compressor bus so the DrumEngine shares the same
   * AudioContext and limiter without getting washed out by guitar reverb.
   */
  getDryBus() {
    const ctx = this.ensureContext();
    if (!ctx || !this.compressor) return null;
    return { ctx, destination: this.compressor };
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val) || 0));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.015);
    }
  }

  setCapo(semitones) {
    this.capo = Math.max(0, Math.min(7, Number(semitones) || 0));
  }

  setTone(toneId) {
    if (PRESETS[toneId]) {
      this.tone = toneId;
      if (this.reverbSend && this.ctx) {
        this.reverbSend.gain.setTargetAtTime(PRESETS[toneId].reverbMix, this.ctx.currentTime, 0.02);
      }
    }
  }

  getCachedPluckBuffer(toneId, midi, preset) {
    const key = `${toneId}:${midi}`;
    if (this.bufferCache.has(key)) {
      return this.bufferCache.get(key);
    }

    const ctx = this.ctx;
    const sr = ctx.sampleRate;
    const freq = midiToFrequency(midi);
    const totalSamples = Math.floor(sr * preset.duration);
    const buffer = ctx.createBuffer(1, totalSamples, sr);
    const out = buffer.getChannelData(0);

    const period = Math.max(2, Math.round(sr / freq));
    const ring = new Float32Array(period);

    let prevNoise = 0;
    const bright = preset.brightness;
    for (let i = 0; i < period; i += 1) {
      const white = Math.random() * 2 - 1;
      const shaped = white * bright + prevNoise * (1 - bright);
      prevNoise = shaped;
      const fundamental = Math.sin((2 * Math.PI * i) / period) * (toneId === 'acoustic' ? 0.48 : 0.22);
      const secondHarm = Math.sin((4 * Math.PI * i) / period) * (toneId === 'electric' ? 0.16 : 0.05);
      ring[i] = Math.max(-1, Math.min(1, shaped * 0.72 + fundamental + secondHarm));
    }

    const damping = preset.damping;
    let idx = 0;
    for (let i = 0; i < totalSamples; i += 1) {
      const current = ring[idx];
      const next = ring[(idx + 1) % period];
      const filtered = (current + next) * damping;
      ring[idx] = filtered;
      const tail = i > totalSamples * 0.86
        ? 1 - (i - totalSamples * 0.86) / (totalSamples * 0.14)
        : 1;
      out[i] = current * tail;
      idx = (idx + 1) % period;
    }

    this.bufferCache.set(key, buffer);
    return buffer;
  }

  trackNode(node) {
    this.activeNodes.add(node);
    node.onended = () => this.activeNodes.delete(node);
  }

  playAcoustic(ctx, now, midi, freq, duration, preset) {
    const src = ctx.createBufferSource();
    src.buffer = this.getCachedPluckBuffer('acoustic', midi, preset);

    // Dual wooden acoustic body resonances (air cavity + spruce top plate)
    const airBody = ctx.createBiquadFilter();
    airBody.type = 'peaking';
    airBody.frequency.value = 110;
    airBody.Q.value = 2.2;
    airBody.gain.value = 6.5;

    const topPlate = ctx.createBiquadFilter();
    topPlate.type = 'peaking';
    topPlate.frequency.value = 245;
    topPlate.Q.value = 1.8;
    topPlate.gain.value = 4.5;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2800, now);
    lp.frequency.exponentialRampToValueAtTime(Math.max(680, freq * 2.0), now + duration * 0.8);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(preset.gain, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0008, now + duration);

    src.connect(airBody);
    airBody.connect(topPlate);
    topPlate.connect(lp);
    lp.connect(env);
    env.connect(this.masterGain);

    src.start(now);
    src.stop(now + duration + 0.03);
    this.trackNode(src);

    // Subtle organic wooden pick-click transient
    if (this.pickNoiseBuffer) {
      const pick = ctx.createBufferSource();
      pick.buffer = this.pickNoiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1900;
      bp.Q.value = 1.6;
      const pGain = ctx.createGain();
      pGain.gain.setValueAtTime(0.16, now);
      pGain.gain.exponentialRampToValueAtTime(0.001, now + 0.008);
      pick.connect(bp);
      bp.connect(pGain);
      pGain.connect(this.masterGain);
      pick.start(now);
      pick.stop(now + 0.01);
      this.trackNode(pick);
    }
  }

  playElectric(ctx, now, midi, freq, duration, preset) {
    const src = ctx.createBufferSource();
    src.buffer = this.getCachedPluckBuffer('electric', midi, preset);

    // Single-coil glassy pickup presence & chime
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 1450;
    presence.Q.value = 1.3;
    presence.gain.value = 4.0;

    const chime = ctx.createBiquadFilter();
    chime.type = 'peaking';
    chime.frequency.value = 2900;
    chime.Q.value = 1.5;
    chime.gain.value = 3.5;

    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(6400, now);
    lp.frequency.exponentialRampToValueAtTime(Math.max(1400, freq * 3.8), now + duration * 0.88);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(preset.gain, now + 0.005);
    env.gain.exponentialRampToValueAtTime(0.0012, now + duration);

    // Dry path
    src.connect(presence);
    presence.connect(chime);
    chime.connect(lp);
    lp.connect(env);
    env.connect(this.masterGain);

    // Modulated chorus path (14ms delay modulated by 1.3Hz sine LFO)
    const chorusDelay = ctx.createDelay(0.05);
    chorusDelay.delayTime.value = 0.014;
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 1.3;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.0025;
    lfo.connect(lfoDepth);
    lfoDepth.connect(chorusDelay.delayTime);

    const chorusGain = ctx.createGain();
    chorusGain.gain.value = 0.36;
    env.connect(chorusDelay);
    chorusDelay.connect(chorusGain);
    chorusGain.connect(this.masterGain);

    src.start(now);
    src.stop(now + duration + 0.04);
    lfo.start(now);
    lfo.stop(now + duration + 0.04);
    this.trackNode(src);
    this.trackNode(lfo);
  }

  playNeonSynth(ctx, now, freq, duration, preset) {
    // Pure retro-synthwave analog pluck: dual detuned sawtooth + sub-octave triangle + snapping resonant filter
    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.setValueAtTime(freq, now);
    oscA.detune.setValueAtTime(-8, now);

    const oscB = ctx.createOscillator();
    oscB.type = 'sawtooth';
    oscB.frequency.setValueAtTime(freq, now);
    oscB.detune.setValueAtTime(8, now);

    const sub = ctx.createOscillator();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(freq * 0.5, now);

    const subGain = ctx.createGain();
    subGain.gain.value = 0.32;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 5.4;
    filter.frequency.setValueAtTime(Math.min(12000, freq * 8.5), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(260, freq * 1.5), now + 0.24);

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, now);
    env.gain.linearRampToValueAtTime(preset.gain, now + 0.008);
    env.gain.exponentialRampToValueAtTime(preset.gain * 0.24, now + 0.26);
    env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    oscA.connect(filter);
    oscB.connect(filter);
    sub.connect(subGain);
    subGain.connect(filter);
    filter.connect(env);
    env.connect(this.masterGain);

    const stopAt = now + duration + 0.04;
    oscA.start(now);
    oscB.start(now);
    sub.start(now);
    oscA.stop(stopAt);
    oscB.stop(stopAt);
    sub.stop(stopAt);
    this.trackNode(oscA);
    this.trackNode(oscB);
    this.trackNode(sub);
  }

  playOverdrive(ctx, now, midi, freq, duration, preset) {
    const src = ctx.createBufferSource();
    src.buffer = this.getCachedPluckBuffer('overdrive', midi, preset);

    // Pre-gain into warm tube soft-clipping WaveShaperNode -> tight 4x12 guitar cabinet filter
    const preGain = ctx.createGain();
    preGain.gain.value = 2.8;

    const shaper = ctx.createWaveShaper();
    shaper.curve = this.driveCurve;
    shaper.oversample = '2x';

    const midPush = ctx.createBiquadFilter();
    midPush.type = 'peaking';
    midPush.frequency.value = 920;
    midPush.Q.value = 1.1;
    midPush.gain.value = 4.2;

    const cabLp = ctx.createBiquadFilter();
    cabLp.type = 'lowpass';
    cabLp.frequency.value = 3400;
    cabLp.Q.value = 0.85;

    const cabHp = ctx.createBiquadFilter();
    cabHp.type = 'highpass';
    cabHp.frequency.value = 95;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.001, now);
    env.gain.linearRampToValueAtTime(preset.gain, now + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0012, now + duration);

    src.connect(preGain);
    preGain.connect(shaper);
    shaper.connect(midPush);
    midPush.connect(cabLp);
    cabLp.connect(cabHp);
    cabHp.connect(env);
    env.connect(this.masterGain);

    src.start(now);
    src.stop(now + duration + 0.04);
    this.trackNode(src);
  }

  playNote(midi, options = {}) {
    const toneId = options.tone || this.tone;
    const preset = PRESETS[toneId] || PRESETS.electric;
    const duration = options.duration || preset.duration;
    const startOffset = options.startOffset || 0;
    const gainScale = options.gainScale ?? 1.0;

    if (typeof window !== 'undefined' && !options.silentLog) {
      window.__STUDIO_AUDIO_LOG__ = window.__STUDIO_AUDIO_LOG__ || [];
      window.__STUDIO_AUDIO_LOG__.push({
        midi,
        tone: toneId,
        stringNumber: options.stringNumber ?? null,
        fret: options.fret ?? null,
        at: Date.now(),
      });
      if (window.__STUDIO_AUDIO_LOG__.length > 10) {
        window.__STUDIO_AUDIO_LOG__.shift();
      }
    }

    if (this.muted) return;

    const ctx = this.ensureContext();
    if (!ctx) return;

    if (this.reverbSend) {
      this.reverbSend.gain.setTargetAtTime(preset.reverbMix, ctx.currentTime, 0.015);
    }

    const now = ctx.currentTime + startOffset;
    const soundingMidi = midi + (this.capo || 0);
    const freq = midiToFrequency(soundingMidi);
    const scaledPreset = gainScale === 1.0 ? preset : { ...preset, gain: preset.gain * gainScale };

    if (toneId === 'acoustic') {
      this.playAcoustic(ctx, now, soundingMidi, freq, duration, scaledPreset);
    } else if (toneId === 'neon') {
      this.playNeonSynth(ctx, now, freq, duration, scaledPreset);
    } else if (toneId === 'overdrive') {
      this.playOverdrive(ctx, now, soundingMidi, freq, duration, scaledPreset);
    } else {
      this.playElectric(ctx, now, soundingMidi, freq, duration, scaledPreset);
    }
  }

  /**
   * Strum a guitar chord voicing low-to-high with realistic inter-string timing.
   */
  playChord(midis, options = {}) {
    if (!midis || !midis.length) return;
    const strumSec = (options.strumMs ?? 24) / 1000;
    const baseOffset = Math.max(0, options.startOffset ?? 0);
    const duration = options.duration ?? 2.1;
    const toneId = options.tone || this.tone;
    const scale = Math.min(0.68, 2.2 / Math.max(3, midis.length)) * (options.velocity ?? 1.0);

    midis.forEach((midi, idx) => {
      this.playNote(midi, {
        tone: toneId,
        duration,
        startOffset: baseOffset + idx * strumSec,
        gainScale: scale,
        silentLog: idx > 0,
      });
    });
  }

  /**
   * Subtle rhythmic wood-rim pulse for Jam Loop timing.
   */
  playBeatPulse(isDownbeat = false) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(isDownbeat ? 190 : 420, now);
    osc.frequency.exponentialRampToValueAtTime(isDownbeat ? 68 : 180, now + 0.045);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(isDownbeat ? 0.14 : 0.055, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.06);
    this.trackNode(osc);
  }

  previewTone(midi) {
    this.playNote(midi, { tone: this.tone, duration: 0.95 });
  }

  stopAll() {
    for (const node of this.activeNodes) {
      try {
        node.stop();
      } catch {
        // already ended
      }
    }
    this.activeNodes.clear();
  }
}
