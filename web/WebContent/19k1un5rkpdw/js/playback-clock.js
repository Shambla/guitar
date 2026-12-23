/**
 * Smooth, monotonic playback clock for the YouTube IFrame player / <audio> deck (TODO #18).
 *
 * The YouTube IFrame API only refreshes getCurrentTime() when the iframe posts an
 * "infoDelivery" message (roughly every 250 ms, slower when the tab or CPU is busy),
 * and each reading arrives a little late. Drawing those raw readings directly makes the
 * playhead freeze between updates and hop backward when a late reading lands.
 *
 * This clock extrapolates with performance.now() between readings, gently blends toward
 * each fresh reading instead of snapping, never steps backward for small corrections,
 * holds target time across async iframe seeks so the slider never snaps back, and
 * hard-resyncs only on genuine jumps (> HARD_RESYNC_SEC of disagreement).
 */

/** Disagreement larger than this is treated as a seek / A-B loop jump and snapped immediately. */
export const HARD_RESYNC_SEC = 0.75;
/** Fraction of the drift corrected on each fresh player reading. */
export const DRIFT_BLEND = 0.25;
/** Max seconds we extrapolate past the last fresh reading before holding (player stalled). */
export const MAX_EXTRAPOLATE_SEC = 1.25;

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
    this.lastOut = t;
    this.playing = false;
    this.seekTarget = null;
    this.seekHoldUntil = 0;
  }

  /**
   * Pin the clock to `targetTime` while an asynchronous player seek settles, ignoring
   * stale pre-seek `getCurrentTime()` readings for up to `holdMs` until the player catches up.
   */
  beginSeek(targetTime, nowMs, holdMs = 700) {
    const t = Number.isFinite(targetTime) ? Math.max(0, targetTime) : 0;
    this.anchorMedia = t;
    this.anchorPerf = nowMs;
    this.lastRaw = null;
    this.lastRawPerf = nowMs;
    this.lastOut = t;
    this.seekTarget = t;
    this.seekHoldUntil = nowMs + Math.max(0, holdMs);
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

    // While an async seek is in flight, ignore stale pre-seek readings until the player lands near seekTarget
    if (this.seekTarget !== null && nowMs < this.seekHoldUntil) {
      if (Math.abs(r - this.seekTarget) <= 1.25) {
        this.seekTarget = null;
        this.seekHoldUntil = 0;
      } else {
        const elapsed = playing && this.anchorPerf !== null
          ? Math.max(0, (nowMs - this.anchorPerf) / 1000) * speed
          : 0;
        const held = this.seekTarget + Math.min(0.75, elapsed);
        this.lastOut = held;
        this.playing = Boolean(playing);
        return held;
      }
    } else if (this.seekTarget !== null) {
      this.seekTarget = null;
      this.seekHoldUntil = 0;
    }

    if (!playing) {
      this.anchorMedia = r;
      this.anchorPerf = nowMs;
      this.lastRaw = r;
      this.lastRawPerf = nowMs;
      this.lastOut = r;
      this.playing = false;
      return r;
    }

    if (!this.playing || this.anchorPerf === null) {
      this.anchorMedia = r;
      this.anchorPerf = nowMs;
      this.lastRaw = r;
      this.lastRawPerf = nowMs;
      this.lastOut = r;
      this.playing = true;
      return r;
    }

    const predicted = this.anchorMedia + ((nowMs - this.anchorPerf) / 1000) * speed;

    if (r !== this.lastRaw) {
      this.lastRaw = r;
      this.lastRawPerf = nowMs;
      const drift = r - predicted;
      if (Math.abs(drift) > HARD_RESYNC_SEC) {
        this.anchorMedia = r;
        this.anchorPerf = nowMs;
        this.lastOut = r;
        return r;
      }
      this.anchorMedia = predicted + drift * DRIFT_BLEND;
      this.anchorPerf = nowMs;
    }

    let out = this.anchorMedia + ((nowMs - this.anchorPerf) / 1000) * speed;

    // Stall guard: if the player stopped sending fresh readings, don't run away from it
    if (this.lastRaw !== null) {
      const stallCap = this.lastRaw + MAX_EXTRAPOLATE_SEC * speed;
      if (out > stallCap) out = stallCap;
    }

    // Monotonic: small backward corrections hold position instead of hopping back
    if (out < this.lastOut) out = this.lastOut;

    this.lastOut = out;
    return out;
  }
}
