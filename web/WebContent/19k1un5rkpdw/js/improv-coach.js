/**
 * Deterministic Guide-Tone & Beat Improv Coach (100% local, in-memory session log).
 *
 * Pitch scoring runs against active chord on BOTH Jam Loop and YouTube timelines:
 *   - 'guide'   : 3rd or 7th of active chord (highest musical priority)
 *   - 'chord'   : Root, 5th, or other chord tone
 *   - 'scale'   : Diatonic tone in active key/mode
 *   - 'outside' : Chromatic / non-diatonic tone
 *
 * Beat timing scoring runs against Jam Loop AND any YouTube timeline that carries
 * verified beat-grid metadata (bpm > 0, firstBeatSec), skipping beat timing cleanly on
 * beat-gridless timelines. Applies configurable latency compensation for microphone YIN
 * window + audio output buffer.
 */

const GUIDE_INTERVALS = new Set([3, 4, 10, 11]); // m3, M3, m7, M7
const MAX_LOG_EVENTS = 120;

function toPcSet(chord) {
  const out = new Set();
  const pcs = chord?.chordPcs;
  if (!pcs) return out;
  if (typeof pcs.forEach === 'function') {
    pcs.forEach((v) => {
      const n = Number(v);
      if (Number.isFinite(n)) out.add(((Math.round(n) % 12) + 12) % 12);
    });
  } else if (Array.isArray(pcs)) {
    pcs.forEach((v) => {
      const n = Number(v);
      if (Number.isFinite(n)) out.add(((Math.round(n) % 12) + 12) % 12);
    });
  }
  return out;
}

export class ImprovCoach {
  constructor({ latencyMs = 85, timingWindowBeats = 0.35 } = {}) {
    this.latencyMs = Math.max(0, Number(latencyMs) || 0);
    this.timingWindowBeats = Math.max(0.1, Number(timingWindowBeats) || 0.35);
    this.reset();
  }

  reset() {
    this.events = []; // in-memory only (avoids localStorage bloat)
    this.total = 0;
    this.guideHits = 0;
    this.chordHits = 0;
    this.scaleHits = 0;
    this.outsideHits = 0;
    this.onBeatHits = 0;
    this.beatTotal = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.lastEventAt = 0;
    this.lastPc = -1;
  }

  /**
   * Score a detected pitch against the active chord/key (and optional Jam Loop beat clock).
   *
   * @param {object} params
   * @param {number} params.midi - MIDI pitch number
   * @param {number} [params.pc] - Pitch class (0..11)
   * @param {object|null} params.chord - Active chord ({ rootPc, chordPcs, symbol })
   * @param {object|null} params.keyCtx - Active getKeyContext() object
   * @param {'jam'|'youtube'|'free'} [params.mode='free']
   * @param {{ beatTimeSec: number, eventTimeSec: number, bpm: number }|null} [params.beatInfo=null]
   * @param {number} [params.nowMs] - Optional deterministic timestamp for testing
   */
  evaluateNote({
    midi,
    pc = null,
    chord = null,
    keyCtx = null,
    mode = 'free',
    beatInfo = null,
    nowMs = performance.now(),
  }) {
    const pitchClass = pc !== null && pc !== undefined
      ? ((Math.round(pc) % 12) + 12) % 12
      : ((Math.round(Number(midi) || 0) % 12) + 12) % 12;

    // Debounce sustained vibrato/decay on the exact same pitch within 350ms
    if (pitchClass === this.lastPc && nowMs - this.lastEventAt < 350) {
      return null;
    }
    this.lastPc = pitchClass;
    this.lastEventAt = nowMs;

    const chordPcs = toPcSet(chord);
    const hasRoot = Number.isInteger(chord?.rootPc);
    const interval = hasRoot ? (pitchClass - chord.rootPc + 12) % 12 : -1;

    let pitchGrade = 'scale';
    if (chord && chordPcs.has(pitchClass)) {
      pitchGrade = GUIDE_INTERVALS.has(interval) ? 'guide' : 'chord';
    } else if (keyCtx?.pcMap?.has(pitchClass)) {
      pitchGrade = 'scale';
    } else {
      pitchGrade = 'outside';
    }

    // Beat timing runs on Jam Loop OR on YouTube timelines that explicitly provide a beat grid (bpm > 0)
    let timingGrade = null;
    let beatOffset = null;
    const allowsBeatTiming = mode === 'jam' || mode === 'youtube';
    if (allowsBeatTiming && beatInfo && Number.isFinite(beatInfo.bpm) && beatInfo.bpm > 0) {
      const beatSec = 60 / beatInfo.bpm;
      const compensatedElapsedSec = (beatInfo.eventTimeSec - beatInfo.beatTimeSec) - (this.latencyMs / 1000);
      const rawBeats = compensatedElapsedSec / beatSec;
      beatOffset = rawBeats - Math.round(rawBeats);
      timingGrade = Math.abs(beatOffset) <= this.timingWindowBeats ? 'on-beat' : 'off-beat';
      this.beatTotal += 1;
      if (timingGrade === 'on-beat') this.onBeatHits += 1;
    }

    this.total += 1;
    if (pitchGrade === 'guide') {
      this.guideHits += 1;
      this.streak += 1;
    } else if (pitchGrade === 'chord') {
      this.chordHits += 1;
      this.streak += 1;
    } else if (pitchGrade === 'scale') {
      this.scaleHits += 1;
    } else {
      this.outsideHits += 1;
      this.streak = 0;
    }
    if (this.streak > this.bestStreak) this.bestStreak = this.streak;

    const entry = {
      atMs: nowMs,
      midi: Math.round(Number(midi) || 0),
      pc: pitchClass,
      chordSymbol: chord?.symbol || null,
      pitchGrade,
      timingGrade,
      beatOffset: beatOffset !== null ? Number(beatOffset.toFixed(3)) : null,
      mode,
    };
    this.events.push(entry);
    if (this.events.length > MAX_LOG_EVENTS) {
      this.events.shift();
    }
    return entry;
  }

  getSummary() {
    const chordPct = this.total ? Math.round(((this.guideHits + this.chordHits) / this.total) * 100) : 0;
    const guidePct = this.total ? Math.round((this.guideHits / this.total) * 100) : 0;
    const onBeatPct = this.beatTotal ? Math.round((this.onBeatHits / this.beatTotal) * 100) : null;
    return {
      total: this.total,
      guideHits: this.guideHits,
      chordHits: this.chordHits,
      scaleHits: this.scaleHits,
      outsideHits: this.outsideHits,
      chordPct,
      guidePct,
      onBeatHits: this.onBeatHits,
      beatTotal: this.beatTotal,
      onBeatPct,
      streak: this.streak,
      bestStreak: this.bestStreak,
    };
  }
}
