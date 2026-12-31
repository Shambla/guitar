/**
 * Offline, zero-dependency Web Audio Percussion Engine & Lookahead Groove Scheduler.
 *
 * Features:
 *   - Sample-accurate Web Audio lookahead clock (25ms tick / 100ms lookahead)
 *   - 2 synthesized drum kits: 'acoustic' (punchy live kit) and 'lofi' (warm mellow kit)
 *   - 9 guitar-improv grooves (+ off) with realistic velocity dynamics & swing feel
 *   - Supports both standalone "Drums Only" practice and Jam-Loop chord synchronization
 */

export const DRUM_GROOVES = {
  off: {
    id: 'off',
    label: 'Drums: Off',
    swing: 0,
    steps: [],
  },
  metronome: {
    id: 'metronome',
    label: 'Metronome',
    swing: 0,
    steps: [
      { s: 0, v: 'rim', g: 0.95 },
      { s: 4, v: 'rim', g: 0.45 },
      { s: 8, v: 'rim', g: 0.45 },
      { s: 12, v: 'rim', g: 0.45 },
    ],
  },
  rock: {
    id: 'rock',
    label: 'Rock / Pop',
    swing: 0,
    steps: [
      { s: 0, v: 'kick', g: 1.0 }, { s: 0, v: 'hh', g: 0.72 },
      { s: 2, v: 'hh', g: 0.45 },
      { s: 4, v: 'snare', g: 0.92 }, { s: 4, v: 'hh', g: 0.68 },
      { s: 6, v: 'hh', g: 0.45 },
      { s: 8, v: 'kick', g: 0.92 }, { s: 8, v: 'hh', g: 0.72 },
      { s: 10, v: 'kick', g: 0.55 }, { s: 10, v: 'hh', g: 0.48 },
      { s: 12, v: 'snare', g: 0.95 }, { s: 12, v: 'hh', g: 0.7 },
      { s: 14, v: 'hh', g: 0.5 },
    ],
  },
  jazz: {
    id: 'jazz',
    label: 'Jazz Swing',
    swing: 0.32,
    steps: [
      { s: 0, v: 'ride', g: 0.82 }, { s: 0, v: 'kick', g: 0.36 },
      { s: 4, v: 'ride', g: 0.76 }, { s: 4, v: 'hh', g: 0.62 },
      { s: 6, v: 'ride', g: 0.55 },
      { s: 8, v: 'ride', g: 0.8 }, { s: 8, v: 'kick', g: 0.32 },
      { s: 10, v: 'snare', g: 0.25 },
      { s: 12, v: 'ride', g: 0.78 }, { s: 12, v: 'hh', g: 0.64 },
      { s: 14, v: 'ride', g: 0.58 },
    ],
  },
  shuffle: {
    id: 'shuffle',
    label: 'Blues Shuffle',
    swing: 0.34,
    steps: [
      { s: 0, v: 'kick', g: 0.96 }, { s: 0, v: 'hh', g: 0.72 },
      { s: 2, v: 'hh', g: 0.52 },
      { s: 4, v: 'snare', g: 0.88 }, { s: 4, v: 'hh', g: 0.68 },
      { s: 6, v: 'hh', g: 0.54 }, { s: 6, v: 'kick', g: 0.48 },
      { s: 8, v: 'kick', g: 0.9 }, { s: 8, v: 'hh', g: 0.72 },
      { s: 10, v: 'hh', g: 0.52 },
      { s: 12, v: 'snare', g: 0.92 }, { s: 12, v: 'hh', g: 0.7 },
      { s: 14, v: 'hh', g: 0.56 }, { s: 14, v: 'snare', g: 0.24 },
    ],
  },
  funk: {
    id: 'funk',
    label: 'Funk 16th',
    swing: 0.08,
    steps: [
      { s: 0, v: 'kick', g: 1.0 }, { s: 0, v: 'hh', g: 0.78 },
      { s: 1, v: 'hh', g: 0.34 },
      { s: 2, v: 'hh', g: 0.56 }, { s: 2, v: 'kick', g: 0.62 },
      { s: 3, v: 'hh', g: 0.32 },
      { s: 4, v: 'snare', g: 0.96 }, { s: 4, v: 'hh', g: 0.72 },
      { s: 5, v: 'hh', g: 0.34 },
      { s: 6, v: 'hh', g: 0.54 }, { s: 6, v: 'snare', g: 0.28 },
      { s: 7, v: 'snare', g: 0.24 },
      { s: 8, v: 'hh', g: 0.72 },
      { s: 9, v: 'snare', g: 0.28 }, { s: 9, v: 'hh', g: 0.34 },
      { s: 10, v: 'kick', g: 0.92 }, { s: 10, v: 'hh', g: 0.58 },
      { s: 11, v: 'hh', g: 0.32 },
      { s: 12, v: 'snare', g: 0.95 }, { s: 12, v: 'hh', g: 0.74 },
      { s: 13, v: 'hh', g: 0.34 },
      { s: 14, v: 'hhOpen', g: 0.58 },
      { s: 15, v: 'snare', g: 0.26 },
    ],
  },
  bossa: {
    id: 'bossa',
    label: 'Bossa Nova',
    swing: 0,
    steps: [
      { s: 0, v: 'kick', g: 0.88 }, { s: 0, v: 'rim', g: 0.78 }, { s: 0, v: 'hh', g: 0.42 },
      { s: 2, v: 'hh', g: 0.32 },
      { s: 3, v: 'rim', g: 0.72 }, { s: 3, v: 'kick', g: 0.48 },
      { s: 4, v: 'kick', g: 0.72 }, { s: 4, v: 'hh', g: 0.4 },
      { s: 6, v: 'rim', g: 0.74 }, { s: 6, v: 'hh', g: 0.32 },
      { s: 8, v: 'kick', g: 0.84 }, { s: 8, v: 'hh', g: 0.42 },
      { s: 10, v: 'rim', g: 0.7 }, { s: 10, v: 'hh', g: 0.32 },
      { s: 11, v: 'kick', g: 0.5 },
      { s: 12, v: 'kick', g: 0.72 }, { s: 12, v: 'hh', g: 0.4 },
      { s: 14, v: 'rim', g: 0.68 }, { s: 14, v: 'hh', g: 0.32 },
    ],
  },
  neosoul: {
    id: 'neosoul',
    label: 'Neo-Soul',
    swing: 0.22,
    steps: [
      { s: 0, v: 'kick', g: 0.95 }, { s: 0, v: 'hh', g: 0.56 },
      { s: 2, v: 'hh', g: 0.38 },
      { s: 4, v: 'snare', g: 0.78 }, { s: 4, v: 'rim', g: 0.52 }, { s: 4, v: 'hh', g: 0.5 },
      { s: 6, v: 'hh', g: 0.38 },
      { s: 7, v: 'kick', g: 0.62 },
      { s: 8, v: 'hh', g: 0.54 },
      { s: 10, v: 'kick', g: 0.82 }, { s: 10, v: 'hh', g: 0.38 },
      { s: 12, v: 'snare', g: 0.82 }, { s: 12, v: 'rim', g: 0.48 }, { s: 12, v: 'hh', g: 0.52 },
      { s: 14, v: 'hhOpen', g: 0.42 },
    ],
  },
  halftime: {
    id: 'halftime',
    label: 'Half-Time',
    swing: 0.06,
    steps: [
      { s: 0, v: 'kick', g: 1.0 }, { s: 0, v: 'hh', g: 0.68 },
      { s: 2, v: 'hh', g: 0.42 },
      { s: 4, v: 'hh', g: 0.62 },
      { s: 6, v: 'hh', g: 0.44 }, { s: 6, v: 'kick', g: 0.68 },
      { s: 8, v: 'snare', g: 0.98 }, { s: 8, v: 'hh', g: 0.7 },
      { s: 10, v: 'hh', g: 0.44 },
      { s: 12, v: 'hh', g: 0.62 }, { s: 12, v: 'kick', g: 0.54 },
      { s: 14, v: 'hhOpen', g: 0.48 },
    ],
  },
  velvet_fusion: {
    id: 'velvet_fusion',
    label: 'Velvet Fusion (AI)',
    swing: 0.22,
    steps: [
      { s: 0, v: 'kick', g: 0.95 }, { s: 0, v: 'hh', g: 0.78 },
      { s: 2, v: 'hh', g: 0.62 },
      { s: 3, v: 'kick', g: 0.55 },
      { s: 4, v: 'snare', g: 0.9 }, { s: 4, v: 'hh', g: 0.74 },
      { s: 5, v: 'hh', g: 0.35 },
      { s: 6, v: 'kick', g: 0.85 }, { s: 6, v: 'hh', g: 0.6 },
      { s: 7, v: 'snare', g: 0.28 },
      { s: 8, v: 'hh', g: 0.76 },
      { s: 9, v: 'snare', g: 0.24 },
      { s: 10, v: 'kick', g: 0.88 }, { s: 10, v: 'hh', g: 0.58 },
      { s: 11, v: 'rim', g: 0.36 },
      { s: 12, v: 'snare', g: 0.92 }, { s: 12, v: 'hh', g: 0.75 },
      { s: 13, v: 'hh', g: 0.36 },
      { s: 14, v: 'snare', g: 0.32 }, { s: 14, v: 'hhOpen', g: 0.64 },
      { s: 15, v: 'kick', g: 0.42 },
    ],
  },
};

export class DrumEngine {
  constructor(guitarAudioEngine) {
    this.guitarAudio = guitarAudioEngine;
    this.drumGain = null;
    this.noiseBuffer = null;

    this.grooveId = 'rock';
    this.kit = 'acoustic'; // 'acoustic' | 'lofi'
    this.volume = 0.72;
    this.bpm = 96;

    this.isRunning = false;
    this.timerId = null;
    this.currentStep = 0; // 0..15
    this.currentBar = 0;
    this.nextStepTime = 0;
    this.onBeatCallback = null;
  }

  ensureBus() {
    let ctx = null;
    let destination = null;
    if (typeof this.guitarAudio?.getDryBus === 'function') {
      const bus = this.guitarAudio.getDryBus();
      if (bus) {
        ctx = bus.ctx;
        destination = bus.destination;
      }
    } else if (typeof this.guitarAudio?.ensureContext === 'function') {
      ctx = this.guitarAudio.ensureContext();
      destination = this.guitarAudio.compressor || this.guitarAudio.masterGain || ctx?.destination;
    }
    if (!ctx || !destination) return null;

    if (!this.drumGain || this.drumGain.context !== ctx) {
      this.drumGain = ctx.createGain();
      this.drumGain.gain.value = this.volume;
      this.drumGain.connect(destination);
    }

    if (!this.noiseBuffer || this.noiseBuffer.sampleRate !== ctx.sampleRate) {
      const length = Math.floor(ctx.sampleRate * 0.5);
      this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i += 1) {
        data[i] = Math.random() * 2 - 1;
      }
    }

    return { ctx, out: this.drumGain };
  }

  setGroove(id) {
    if (DRUM_GROOVES[id]) {
      this.grooveId = id;
    }
  }

  setKit(kitId) {
    if (kitId === 'acoustic' || kitId === 'lofi') {
      this.kit = kitId;
    }
  }

  setVolume(val) {
    this.volume = Math.max(0, Math.min(1, Number(val) || 0));
    if (this.drumGain) {
      this.drumGain.gain.setTargetAtTime(this.volume, this.drumGain.context.currentTime, 0.015);
    }
  }

  setBpm(bpm) {
    const prevBpm = this.bpm;
    const raw = Number(bpm);
    const parsed = bpm === '' || bpm === null || bpm === undefined || Number.isNaN(raw) ? 96 : raw;
    const nextBpm = Math.max(40, Math.min(220, parsed));
    if (this.isRunning && this.drumGain && nextBpm !== prevBpm) {
      const now = this.drumGain.context.currentTime;
      const minNext = Math.max(now + 0.005, (this.lastScheduledTime || now) + 0.01);
      const remaining = this.nextStepTime - now;
      if (remaining < 0 || remaining > 0.5) {
        this.nextStepTime = minNext;
      } else {
        const scaled = now + remaining * (prevBpm / nextBpm);
        this.nextStepTime = Math.max(minNext, scaled);
      }
    }
    this.bpm = nextBpm;
  }

  start({ bpm, onBeat } = {}) {
    this.stop();
    if (bpm) this.setBpm(bpm);
    this.onBeatCallback = typeof onBeat === 'function' ? onBeat : null;

    const bus = this.ensureBus();
    if (!bus) return false;

    if (bus.ctx.state === 'suspended') {
      bus.ctx.resume().catch(() => {});
    }

    this.isRunning = true;
    this.currentStep = 0;
    this.currentBar = 0;
    this.lastScheduledTime = bus.ctx.currentTime;
    this.nextStepTime = bus.ctx.currentTime + 0.04;

    const lookaheadSec = 0.11;
    const tickMs = 25;

    const schedule = () => {
      if (!this.isRunning) return;
      if (bus.ctx.state === 'suspended') {
        bus.ctx.resume().catch(() => {});
        return;
      }
      const now = bus.ctx.currentTime;
      // Tab-sleep catch-up clamp prevents bursts of missed drum hits after backgrounding
      if (now - this.nextStepTime > 0.25) {
        this.nextStepTime = now + 0.02;
      }
      while (this.nextStepTime < now + lookaheadSec) {
        this.scheduleStep(this.currentBar, this.currentStep, this.nextStepTime);
        this.advanceStep();
      }
    };

    schedule();
    this.timerId = setInterval(schedule, tickMs);
    return true;
  }

  /**
   * Audition a custom multi-bar percussion transcription or rudiment (TODO #57 Beta).
   * Loops `bars` (`[{ bar, steps: [{ s, v, g }] }]`) at `bpm`, firing `onStep({ bar, barNum, step })`
   * synced to the Web Audio lookahead clock so the SVG drum score highlights each beat live.
   */
  startCustomBars(bars, { bpm, stepsPerBar = 16, timeSig = '4/4', onStep } = {}) {
    this.stop();
    const safeBars = Array.isArray(bars) ? bars.filter((b) => b && Array.isArray(b.steps)) : [];
    if (!safeBars.length) return false;
    if (bpm) this.setBpm(bpm);
    const parsedSteps = Math.round(Number(stepsPerBar) || 16);
    const stepCount = Math.max(4, Math.min(32, parsedSteps));
    const isTripletBar = stepCount === 12 && String(timeSig || '4/4') === '4/4';

    const bus = this.ensureBus();
    if (!bus) return false;
    if (bus.ctx.state === 'suspended') {
      bus.ctx.resume().catch(() => {});
    }

    this.isRunning = true;
    this.currentStep = 0;
    this.currentBar = 0;
    this.lastScheduledTime = bus.ctx.currentTime;
    this.nextStepTime = bus.ctx.currentTime + 0.04;

    const lookaheadSec = 0.11;
    const tickMs = 25;

    const scheduleCustom = () => {
      if (!this.isRunning) return;
      if (bus.ctx.state === 'suspended') {
        bus.ctx.resume().catch(() => {});
        return;
      }
      const now = bus.ctx.currentTime;
      if (now - this.nextStepTime > 0.25) {
        this.nextStepTime = now + 0.02;
      }
      const stepSec = isTripletBar ? (60 / this.bpm / 3) : (60 / this.bpm / 4);
      while (this.nextStepTime < now + lookaheadSec) {
        const barIdx = this.currentBar % safeBars.length;
        const barObj = safeBars[barIdx];
        const barNum = barObj.bar ?? (barIdx + 1);
        const step = this.currentStep;
        const hitTime = this.nextStepTime;
        this.lastScheduledTime = Math.max(this.lastScheduledTime || 0, hitTime);

        const voices = [];
        if (this.volume > 0.001 && !this.guitarAudio?.muted) {
          for (let i = 0; i < barObj.steps.length; i += 1) {
            const hit = barObj.steps[i];
            if (hit.s !== step) continue;
            voices.push(hit.v);
            let vel = hit.accent ? Math.min(1.0, hit.g ?? 0.96) : (hit.g ?? 0.65);
            if (hit.ghost) vel = Math.min(vel, 0.34);

            if (hit.grace === 'flam') {
              this.triggerVoice(hit.v, Math.max(now, hitTime - 0.026), vel * 0.36);
              this.triggerVoice(hit.v, hitTime, vel);
            } else if (hit.grace === 'drag') {
              this.triggerVoice(hit.v, Math.max(now, hitTime - 0.052), vel * 0.32);
              this.triggerVoice(hit.v, Math.max(now, hitTime - 0.026), vel * 0.34);
              this.triggerVoice(hit.v, hitTime, vel);
            } else if (hit.diddle) {
              this.triggerVoice(hit.v, hitTime, vel);
              this.triggerVoice(hit.v, hitTime + stepSec * 0.5, vel * 0.9);
            } else if (hit.buzz) {
              this.triggerVoice(hit.v, hitTime, vel * 0.9);
              this.triggerVoice(hit.v, hitTime + stepSec * 0.24, vel * 0.68);
              this.triggerVoice(hit.v, hitTime + stepSec * 0.48, vel * 0.52);
              this.triggerVoice(hit.v, hitTime + stepSec * 0.72, vel * 0.38);
            } else {
              this.triggerVoice(hit.v, hitTime, vel);
            }
          }
        }
        if (typeof onStep === 'function') {
          const delayMs = Math.max(0, (hitTime - bus.ctx.currentTime) * 1000);
          setTimeout(() => {
            if (this.isRunning) onStep({ bar: barIdx, barNum, step, voices });
          }, delayMs);
        }
        this.nextStepTime += stepSec;
        this.currentStep += 1;
        if (this.currentStep >= stepCount) {
          this.currentStep = 0;
          this.currentBar += 1;
        }
      }
    };

    scheduleCustom();
    this.timerId = setInterval(scheduleCustom, tickMs);
    return true;
  }

  stop() {
    this.isRunning = false;
    this.lastScheduledTime = 0;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
    this.onBeatCallback = null;
  }

  advanceStep() {
    const sixteenthSec = 60 / this.bpm / 4;
    this.nextStepTime += sixteenthSec;
    this.currentStep += 1;
    if (this.currentStep >= 16) {
      this.currentStep = 0;
      this.currentBar += 1;
    }
  }

  scheduleStep(bar, step, baseTime) {
    const groove = DRUM_GROOVES[this.grooveId] || DRUM_GROOVES.rock;
    const sixteenthSec = 60 / this.bpm / 4;

    // Apply swing to offbeat 8ths (steps 2, 6, 10, 14) and subtle 16th push
    let swungTime = baseTime;
    if (groove.swing > 0 && step % 4 === 2) {
      swungTime = baseTime + sixteenthSec * groove.swing;
    } else if (groove.swing > 0 && step % 2 === 1) {
      swungTime = baseTime + sixteenthSec * (groove.swing * 0.4);
    }
    this.lastScheduledTime = Math.max(this.lastScheduledTime || 0, baseTime, swungTime);

    // Fire quarter-note beat callback for Jam Loop chords & beat LEDs
    if (step % 4 === 0 && this.onBeatCallback) {
      const beat = step / 4;
      const delayMs = Math.max(0, (baseTime - this.drumGain.context.currentTime) * 1000);
      this.onBeatCallback({ bar, beat, scheduledTime: baseTime, delayMs });
    }

    if (this.grooveId === 'off' || this.volume <= 0.001 || this.guitarAudio?.muted) {
      return;
    }

    for (let i = 0; i < groove.steps.length; i += 1) {
      const hit = groove.steps[i];
      if (hit.s === step) {
        this.triggerVoice(hit.v, swungTime, hit.g);
      }
    }
  }

  triggerVoice(voice, time, velocity = 0.8) {
    const bus = this.ensureBus();
    if (!bus) return;
    const { ctx, out } = bus;
    const lofi = this.kit === 'lofi';

    if (voice === 'kick') {
      // Deep sub-bass fundamental
      const osc = ctx.createOscillator();
      osc.type = lofi ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(lofi ? 125 : 165, time);
      osc.frequency.exponentialRampToValueAtTime(lofi ? 44 : 48, time + 0.085);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, time);
      gain.gain.linearRampToValueAtTime(velocity * (lofi ? 1.05 : 1.25), time + 0.003);
      gain.gain.exponentialRampToValueAtTime(0.0008, time + (lofi ? 0.24 : 0.30));

      osc.connect(gain);
      gain.connect(out);
      osc.start(time);
      osc.stop(time + 0.32);

      // Upper-harmonic punch layer (helps laptop/phone/iPad speakers reproduce kick thump)
      const punchOsc = ctx.createOscillator();
      punchOsc.type = 'triangle';
      punchOsc.frequency.setValueAtTime(lofi ? 260 : 310, time);
      punchOsc.frequency.exponentialRampToValueAtTime(lofi ? 105 : 118, time + 0.055);
      const punchLp = ctx.createBiquadFilter();
      punchLp.type = 'lowpass';
      punchLp.frequency.value = 950;
      const punchGain = ctx.createGain();
      punchGain.gain.setValueAtTime(0.0001, time);
      punchGain.gain.linearRampToValueAtTime(velocity * (lofi ? 0.36 : 0.48), time + 0.002);
      punchGain.gain.exponentialRampToValueAtTime(0.001, time + 0.11);
      punchOsc.connect(punchLp);
      punchLp.connect(punchGain);
      punchGain.connect(out);
      punchOsc.start(time);
      punchOsc.stop(time + 0.12);

      // Crisp beater slap click (audible cut-through on everyday speakers)
      const click = ctx.createBufferSource();
      click.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = lofi ? 2200 : 2800;
      bp.Q.value = 1.4;
      const cg = ctx.createGain();
      cg.gain.setValueAtTime(velocity * (lofi ? 0.16 : 0.34), time);
      cg.gain.exponentialRampToValueAtTime(0.001, time + 0.018);
      click.connect(bp);
      bp.connect(cg);
      cg.connect(out);
      click.start(time);
      click.stop(time + 0.022);
      return;
    }

    if (voice === 'snare') {
      // Filtered noise snap
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'bandpass';
      hp.frequency.value = lofi ? 1500 : 2400;
      hp.Q.value = lofi ? 0.9 : 0.7;

      const ng = ctx.createGain();
      const dur = velocity < 0.4 ? 0.07 : (lofi ? 0.13 : 0.16);
      ng.gain.setValueAtTime(0.0001, time);
      ng.gain.linearRampToValueAtTime(velocity * (lofi ? 0.46 : 0.56), time + 0.003);
      ng.gain.exponentialRampToValueAtTime(0.0008, time + dur);

      noise.connect(hp);
      hp.connect(ng);
      ng.connect(out);
      noise.start(time);
      noise.stop(time + dur + 0.02);

      // Tuned snare shell body
      const body = ctx.createOscillator();
      body.type = 'triangle';
      body.frequency.setValueAtTime(lofi ? 168 : 210, time);
      body.frequency.exponentialRampToValueAtTime(lofi ? 112 : 138, time + 0.06);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(velocity * 0.34, time);
      bg.gain.exponentialRampToValueAtTime(0.001, time + 0.085);
      body.connect(bg);
      bg.connect(out);
      body.start(time);
      body.stop(time + 0.095);
      return;
    }

    if (voice === 'rim') {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(lofi ? 640 : 860, time);
      osc.frequency.exponentialRampToValueAtTime(lofi ? 280 : 380, time + 0.035);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(velocity * 0.42, time + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0008, time + 0.045);
      osc.connect(g);
      g.connect(out);
      osc.start(time);
      osc.stop(time + 0.055);
      return;
    }

    if (voice === 'hh' || voice === 'hhOpen') {
      const isOpen = voice === 'hhOpen';
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = lofi ? 5400 : 7600;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = lofi ? 7200 : 10200;
      bp.Q.value = 1.2;

      const dur = isOpen ? (lofi ? 0.22 : 0.28) : (lofi ? 0.045 : 0.055);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(velocity * (isOpen ? 0.24 : 0.22), time + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0008, time + dur);

      noise.connect(hp);
      hp.connect(bp);
      bp.connect(g);
      g.connect(out);
      noise.start(time);
      noise.stop(time + dur + 0.02);
      return;
    }

    if (voice === 'ride') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = lofi ? 4800 : 6800;
      bp.Q.value = 2.4;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(velocity * 0.22, time + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0008, time + 0.24);

      noise.connect(bp);
      bp.connect(g);
      g.connect(out);
      noise.start(time);
      noise.stop(time + 0.26);

      // Subtle metallic ride ping
      const ping = ctx.createOscillator();
      ping.type = 'sine';
      ping.frequency.value = lofi ? 2280 : 3180;
      const pg = ctx.createGain();
      pg.gain.setValueAtTime(velocity * 0.055, time);
      pg.gain.exponentialRampToValueAtTime(0.0006, time + 0.14);
      ping.connect(pg);
      pg.connect(out);
      ping.start(time);
      ping.stop(time + 0.16);
      return;
    }

    if (voice === 'tom1' || voice === 'tom2' || voice === 'floor') {
      const startHz = voice === 'tom1' ? (lofi ? 200 : 230) : voice === 'tom2' ? (lofi ? 154 : 176) : (lofi ? 115 : 132);
      const endHz = voice === 'tom1' ? (lofi ? 118 : 132) : voice === 'tom2' ? (lofi ? 92 : 102) : (lofi ? 64 : 72);
      const decay = voice === 'tom1' ? 0.24 : voice === 'tom2' ? 0.28 : 0.36;
      const stickFreq = voice === 'tom1' ? 2400 : voice === 'tom2' ? 1950 : 1500;

      // 1. Fundamental pitch-drop body
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(startHz, time);
      osc.frequency.exponentialRampToValueAtTime(endHz, time + decay * 0.65);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(velocity * (lofi ? 0.95 : 1.12), time + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0008, time + decay);
      osc.connect(g);
      g.connect(out);
      osc.start(time);
      osc.stop(time + decay + 0.02);

      // 2. Membrane overtone / punch harmonic (cuts through laptop/phone speakers)
      const punchOsc = ctx.createOscillator();
      punchOsc.type = 'triangle';
      punchOsc.frequency.setValueAtTime(startHz * 1.58, time);
      punchOsc.frequency.exponentialRampToValueAtTime(endHz * 1.58, time + 0.12);
      const punchLp = ctx.createBiquadFilter();
      punchLp.type = 'lowpass';
      punchLp.frequency.value = 1400;
      const punchGain = ctx.createGain();
      punchGain.gain.setValueAtTime(0.0001, time);
      punchGain.gain.linearRampToValueAtTime(velocity * (lofi ? 0.34 : 0.46), time + 0.002);
      punchGain.gain.exponentialRampToValueAtTime(0.0008, time + 0.14);
      punchOsc.connect(punchLp);
      punchLp.connect(punchGain);
      punchGain.connect(out);
      punchOsc.start(time);
      punchOsc.stop(time + 0.16);

      // 3. Stick-on-head attack transient
      const attack = ctx.createBufferSource();
      attack.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = stickFreq;
      bp.Q.value = 1.4;
      const ag = ctx.createGain();
      ag.gain.setValueAtTime(0.0001, time);
      ag.gain.linearRampToValueAtTime(velocity * (lofi ? 0.16 : 0.28), time + 0.0015);
      ag.gain.exponentialRampToValueAtTime(0.0008, time + 0.024);
      attack.connect(bp);
      bp.connect(ag);
      ag.connect(out);
      attack.start(time);
      attack.stop(time + 0.03);
      return;
    }

    if (voice === 'crash') {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = lofi ? 3200 : 4200;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = lofi ? 5200 : 6800;
      bp.Q.value = 0.6;
      const dur = lofi ? 0.38 : 0.52;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, time);
      g.gain.linearRampToValueAtTime(velocity * 0.32, time + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0008, time + dur);
      noise.connect(hp);
      hp.connect(bp);
      bp.connect(g);
      g.connect(out);
      noise.start(time);
      noise.stop(time + dur + 0.03);
      return;
    }

    if (voice === 'woodblock') {
      this.playCountInClick(time, velocity >= 0.85, velocity);
    }
  }

  /**
   * Synthesize a crisp studio woodblock/clave count-in click on the dry master bus.
   * Returns a handle with stop() so mid-count-in cancellation can silence queued hits immediately.
   */
  playCountInClick(time = null, accent = false, velocity = 0.85) {
    const bus = this.ensureBus();
    if (!bus || this.guitarAudio?.muted) return null;
    const { ctx, out } = bus;
    const startAt = Number.isFinite(time) ? Math.max(ctx.currentTime, time) : ctx.currentTime + 0.005;
    const lofi = this.kit === 'lofi';

    // Ensure count-in click stays clearly audible even if drum volume is turned low
    const clickLevel = Math.max(0.42, Math.min(0.95, velocity * (accent ? 0.92 : 0.68)));
    const mainFreq = accent ? (lofi ? 1040 : 1240) : (lofi ? 760 : 880);
    const overtoneFreq = mainFreq * 2.18;

    const osc1 = ctx.createOscillator();
    osc1.type = 'triangle';
    osc1.frequency.setValueAtTime(mainFreq, startAt);
    osc1.frequency.exponentialRampToValueAtTime(mainFreq * 0.86, startAt + 0.036);

    const osc2 = ctx.createOscillator();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(overtoneFreq, startAt);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = mainFreq * 1.15;
    bp.Q.value = 2.8;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.linearRampToValueAtTime(clickLevel * 0.65, startAt + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0008, startAt + 0.044);

    // Connect straight to dry destination so count-in works even when drumGain is muted/low
    const dest = this.guitarAudio?.compressor || this.guitarAudio?.masterGain || out;
    osc1.connect(bp);
    osc2.connect(bp);
    bp.connect(gain);
    gain.connect(dest);

    osc1.start(startAt);
    osc2.start(startAt);
    osc1.stop(startAt + 0.052);
    osc2.stop(startAt + 0.052);

    return {
      stop: () => {
        try {
          gain.gain.cancelScheduledValues(ctx.currentTime);
          gain.gain.setValueAtTime(0.0001, ctx.currentTime);
          osc1.stop(ctx.currentTime + 0.002);
          osc2.stop(ctx.currentTime + 0.002);
        } catch {
          // already ended
        }
      },
    };
  }
}
