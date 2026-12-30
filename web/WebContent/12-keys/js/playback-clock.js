/**
 * Smooth, monotonic playback clock for the YouTube IFrame player / <audio> deck (TODO #18 & Sync Drift).
 *
 * The YouTube IFrame API only refreshes getCurrentTime() when the iframe posts an
 * "infoDelivery" message (roughly every 250 ms, slower when the tab or CPU is busy),
 * and each reading arrives a little late. Drawing those raw readings directly makes the
 * playhead freeze between updates and hop backward when a late reading lands.
 *
 * This clock extrapolates smoothly with performance.now() between readings, rebases
 * cleanly on playback-rate changes without retroactive warps, converges both positive
 * and negative drift via bounded proportional rate-slewing (no monotonic freeze trap),
 * holds target time across async iframe seeks (including short adjacent-chord seeks),
 * guards against background-tab wake-up spikes and silent stalls, and hard-resyncs
 * immediately on genuine jumps (> HARD_RESYNC_SEC of disagreement).
 */

/** Disagreement larger than this is treated as a seek / A-B loop jump and snapped immediately. */
export const HARD_RESYNC_SEC = 0.50;
/** Fraction of positive drift corrected immediately on each fresh player reading. */
export const DRIFT_BLEND = 0.45;
/** Max media-seconds we extrapolate past the last fresh reading before holding (player stalled). */
export const MAX_EXTRAPOLATE_SEC = 0.85;
/** Proportional rate-slew gain for smoothly bleeding residual drift without freezing or hopping. */
export const SLEW_GAIN = 1.5;
export const SLEW_MIN_FACTOR = 0.60;
export const SLEW_MAX_FACTOR = 1.35;

export class PlaybackClock {
  constructor() {
    this.reset(0);
  }

  /** Forget history and pin the clock to `mediaTime` (call on new video or load). */
  reset(mediaTime = 0) {
    const t = Number.isFinite(mediaTime) ? Math.max(0, mediaTime) : 0;
    this.anchorMedia = t;
    this.anchorPerf = null;
    this.lastRaw = null;
    this.lastRawPerf = null;
    this.lastFramePerf = null;
    this.lastRate = 1;
    this.lastOut = t;
    this.residualDrift = 0;
    this.playing = false;
    this.seekTarget = null;
    this.seekHoldUntil = 0;
    this.seekOriginRaw = null;
    this.forceResyncNext = false;
  }

  /**
   * Rebase the clock cleanly when effective playback speed changes so elapsed time
   * since the previous anchor is never retroactively warped by the new rate.
   */
  setRate(newRate, nowMs = null) {
    const speed = Number.isFinite(newRate) && newRate > 0 ? newRate : 1;
    if (this.playing && this.anchorPerf !== null && Number.isFinite(nowMs)) {
      const refPerf = this.lastFramePerf !== null ? this.lastFramePerf : this.anchorPerf;
      const dtSec = Math.max(0, (nowMs - refPerf) / 1000);
      if (dtSec > 0 && dtSec <= 0.5) {
        let advanced = this.lastOut + dtSec * this.lastRate;
        if (this.lastRaw !== null) {
          const stallCap = this.lastRaw + MAX_EXTRAPOLATE_SEC * this.lastRate;
          if (advanced > stallCap) advanced = stallCap;
        }
        this.lastOut = Math.max(this.lastOut, advanced);
      }
      this.anchorMedia = this.lastOut;
      this.anchorPerf = nowMs;
      this.lastFramePerf = nowMs;
      this.residualDrift = 0;
    }
    this.lastRate = speed;
  }

  /**
   * Ask the next playing frame to snap cleanly to the player's reported media time
   * (e.g. when returning from a backgrounded browser tab).
   */
  markVisibilityResume() {
    this.forceResyncNext = true;
    this.residualDrift = 0;
  }

  /**
   * Pin the clock to `targetTime` while an asynchronous player seek settles, ignoring
   * stale pre-seek `getCurrentTime()` readings for up to `holdMs` until a fresh reading
   * lands near `targetTime` (including short seeks to adjacent chords).
   */
  beginSeek(targetTime, nowMs, holdMs = 900) {
    const t = Number.isFinite(targetTime) ? Math.max(0, targetTime) : 0;
    this.seekOriginRaw = this.lastRaw;
    this.anchorMedia = t;
    this.anchorPerf = nowMs;
    this.lastFramePerf = nowMs;
    this.lastRaw = null;
    this.lastRawPerf = nowMs;
    this.lastOut = t;
    this.residualDrift = 0;
    this.seekTarget = t;
    this.seekHoldUntil = nowMs + Math.max(0, holdMs);
    this.forceResyncNext = false;
  }

  /**
   * Feed one player reading and get the smoothed media time to draw.
   *
   * @param {number} raw - Player-reported media time in seconds.
   * @param {number} nowMs - performance.now() for this frame.
   * @param {boolean} playing - True only while the player is actually advancing.
   * @param {number} [rate=1] - Effective playback rate.
   * @returns {number} Smoothed media time in seconds.
   */
  sample(raw, nowMs, playing, rate = 1) {
    const r = Number.isFinite(raw) ? Math.max(0, raw) : this.lastOut;
    const speed = Number.isFinite(rate) && rate > 0 ? rate : 1;

    // While an async seek is in flight, ignore stale pre-seek readings until a fresh reading lands near seekTarget
    if (this.seekTarget !== null && nowMs < this.seekHoldUntil) {
      const rawIsFresh = this.seekOriginRaw === null || r !== this.seekOriginRaw;
      if (rawIsFresh && Math.abs(r - this.seekTarget) <= 0.90) {
        this.seekTarget = null;
        this.seekHoldUntil = 0;
        this.seekOriginRaw = null;
        this.anchorMedia = r;
        this.anchorPerf = nowMs;
        this.lastRaw = r;
        this.lastRawPerf = nowMs;
        this.lastFramePerf = nowMs;
        this.lastRate = speed;
        this.residualDrift = 0;
        this.lastOut = r;
        this.playing = Boolean(playing);
        return r;
      }
      const elapsed = playing && this.anchorPerf !== null
        ? Math.max(0, (nowMs - this.anchorPerf) / 1000) * speed
        : 0;
      const held = this.seekTarget + Math.min(0.60, elapsed);
      this.lastOut = held;
      this.lastFramePerf = nowMs;
      this.lastRate = speed;
      this.playing = Boolean(playing);
      return held;
    } else if (this.seekTarget !== null) {
      this.seekTarget = null;
      this.seekHoldUntil = 0;
      this.seekOriginRaw = null;
    }

    if (!playing) {
      this.anchorMedia = r;
      this.anchorPerf = nowMs;
      this.lastRaw = r;
      this.lastRawPerf = nowMs;
      this.lastFramePerf = nowMs;
      this.lastRate = speed;
      this.residualDrift = 0;
      this.forceResyncNext = false;
      this.lastOut = r;
      this.playing = false;
      return r;
    }

    if (!this.playing || this.anchorPerf === null || this.forceResyncNext) {
      this.anchorMedia = r;
      this.anchorPerf = nowMs;
      this.lastRaw = r;
      this.lastRawPerf = nowMs;
      this.lastFramePerf = nowMs;
      this.lastRate = speed;
      this.residualDrift = 0;
      this.forceResyncNext = false;
      this.lastOut = r;
      this.playing = true;
      return r;
    }

    // Rebase seamlessly if caller switched playback speed between frames
    if (Math.abs(speed - this.lastRate) > 1e-4) {
      this.anchorMedia = this.lastOut;
      this.anchorPerf = this.lastFramePerf !== null ? this.lastFramePerf : nowMs;
      this.residualDrift = 0;
      this.lastRate = speed;
    }

    const rawDtSec = this.lastFramePerf !== null
      ? Math.max(0, (nowMs - this.lastFramePerf) / 1000)
      : Math.max(0, (nowMs - this.anchorPerf) / 1000);

    // Guard against background-tab rAF throttling spikes when no fresh player reading arrived yet
    const stepDt = (rawDtSec > 0.5 && r === this.lastRaw) ? Math.min(rawDtSec, 0.1) : rawDtSec;

    const slewFactor = Math.max(
      SLEW_MIN_FACTOR,
      Math.min(SLEW_MAX_FACTOR, 1 + this.residualDrift * SLEW_GAIN),
    );
    let predicted = this.lastOut + stepDt * speed * slewFactor;

    const correctionApplied = stepDt * speed * (slewFactor - 1);
    if (this.residualDrift > 0) {
      this.residualDrift = Math.max(0, this.residualDrift - correctionApplied);
    } else if (this.residualDrift < 0) {
      this.residualDrift = Math.min(0, this.residualDrift - correctionApplied);
    }

    if (r !== this.lastRaw) {
      this.lastRaw = r;
      this.lastRawPerf = nowMs;
      const drift = r - predicted;
      if (Math.abs(drift) > HARD_RESYNC_SEC) {
        this.anchorMedia = r;
        this.anchorPerf = nowMs;
        this.lastFramePerf = nowMs;
        this.lastRate = speed;
        this.residualDrift = 0;
        this.lastOut = r;
        return r;
      }
      if (drift >= 0) {
        const blend = drift > 0.18 ? 0.55 : DRIFT_BLEND;
        predicted += drift * blend;
        this.residualDrift = drift * (1 - blend);
      } else {
        // Clock is slightly ahead of player: avoid backward hops and avoid freezing by slewing down smoothly
        this.residualDrift = drift;
      }
    }

    let out = predicted;

    // Stall guard: if the player stopped sending fresh readings, don't run away from it
    if (this.lastRaw !== null) {
      const stallCap = this.lastRaw + MAX_EXTRAPOLATE_SEC * speed;
      if (out > stallCap) out = stallCap;
    }

    // Monotonic: small backward corrections never hop backward
    if (out < this.lastOut) out = this.lastOut;

    this.anchorMedia = out;
    this.anchorPerf = nowMs;
    this.lastFramePerf = nowMs;
    this.lastRate = speed;
    this.lastOut = out;
    return out;
  }
}
