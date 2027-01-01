/**
 * YouTube Play-Along & Real-Time Audio Chord Detector Studio (ToS-compliant).
 * Combines:
 *   1. Official embedded YouTube IFrame Player (no audio downloading or background play)
 *   2. Pre-saved chord timelines (./timelines/{id}.json) & client-side Local Audio FFT analysis
 *   3. Optional Live Tab Audio Capture (getDisplayMedia) for real-time streaming analysis
 */

import {
  alignDownbeatPhase,
  analyzeAudioBuffer,
  analyzeLiveAnalyser,
  buildKeyNeighborhood,
  cleanTimelineSegments,
  detectKeyFromChroma,
  estimateLiveBeatGrid,
  estimateTuningFromPeaks,
  quantizeSegmentsToBeatGrid,
  TUNING_CONFIG,
} from './chord-detector.js?v=83';
import {
  CHORD_INTERVALS,
  QUALITY_SUFFIX,
  ensurePlayableChord,
  getDiatonicChords,
  normalizeChordPcs,
  renderMiniChordSVG,
} from './chord-engine.js?v=83';
import { FLAT_NAMES, NEUTRAL_PC_LABELS, SHARP_NAMES } from './music-theory.js?v=83';
import { PlaybackClock } from './playback-clock.js?v=83';

/** Live Tab: require this many agreeing frames (~160ms each) before flipping the chord. */
const LIVE_CONFIRM_FRAMES = 3;
/** Live Tab: hold the current chord at least this long before a switch is allowed. */
const LIVE_MIN_HOLD_MS = 750;
/** Live Tab: consecutive gated/silent frames (~160ms each) before releasing active chord to N.C. */
const LIVE_SILENCE_RELEASE_FRAMES = 6;

/** Lookahead ribbon geometry constants. */
const RIBBON_PX_PER_SEC = 64;
const RIBBON_MIN_BLOCK_PX = 46;
const RIBBON_GAP_PX = 2;
const RIBBON_PLAYHEAD_OFFSET_PX = 68;
const MAX_BAR_RAIL_TICKS = 1600;

/**
 * Pure YouTube commercial / end-of-song detector for Live Tab scanning.
 * Combines IFrame API state, video_id, duration drop, frozen playhead, and past-end checks.
 */
export function detectYouTubeAdOrEnd(snapshot = {}) {
  const {
    playerState = null,
    expectedVideoId = '',
    actualVideoId = '',
    currentTime = null,
    duration = 0,
    knownSongDuration = 0,
    frozenTicks = 0,
    songEnded = false,
  } = snapshot;

  if (songEnded || playerState === 0) {
    return {
      allowRecord: false,
      reason: 'ended',
      label: 'Song ended — chord scanning paused',
      isAd: false,
      isEnded: true,
    };
  }
  if (playerState !== null && playerState !== undefined && playerState !== 1) {
    return {
      allowRecord: false,
      reason: 'not-playing',
      label: null,
      isAd: false,
      isEnded: false,
    };
  }
  if (expectedVideoId && actualVideoId && actualVideoId !== expectedVideoId) {
    return {
      allowRecord: false,
      reason: 'ad-video-id',
      label: 'Ad / different video detected — scanning paused',
      isAd: true,
      isEnded: false,
    };
  }
  if (knownSongDuration >= 45 && duration > 0 && duration < knownSongDuration * 0.65 && duration <= 65) {
    return {
      allowRecord: false,
      reason: 'ad-duration',
      label: 'YouTube commercial detected — scanning paused',
      isAd: true,
      isEnded: false,
    };
  }
  if (frozenTicks >= 5) {
    return {
      allowRecord: false,
      reason: 'ad-frozen-clock',
      label: 'YouTube commercial detected — scanning paused',
      isAd: true,
      isEnded: false,
    };
  }
  if (knownSongDuration >= 20 && Number.isFinite(currentTime) && currentTime >= knownSongDuration - 0.35) {
    return {
      allowRecord: false,
      reason: 'ended',
      label: 'Song ended — chord scanning paused',
      isAd: false,
      isEnded: true,
    };
  }
  return { allowRecord: true, reason: null, label: null, isAd: false, isEnded: false };
}

/**
 * Pure geometry builder mirroring renderTimeline() block widths and positions.
 * Enables deterministic bar-rail positioning both in the browser and in Node unit tests.
 */
export function buildRibbonLayoutMetrics(segments = []) {
  if (!Array.isArray(segments) || !segments.length) return [];
  const layout = [];
  let cursorX = 0;
  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    const start = Math.max(0, Number(seg?.start) || 0);
    const end = Math.max(start + 0.05, Number(seg?.end) || start + 0.05);
    const dur = end - start;
    const width = Math.max(RIBBON_MIN_BLOCK_PX, Math.round(dur * RIBBON_PX_PER_SEC));
    layout.push({ start, end, x: cursorX, width });
    cursorX += width + RIBBON_GAP_PX;
  }
  return layout;
}

/**
 * Map a song timestamp (seconds) to exact horizontal pixel coordinate inside .yt-ribbon-track.
 * Uses the exact same piecewise interpolation as updateRibbonPosition() so barlines hit the needle at 0px drift.
 */
export function mapTimeToRibbonX(timeSec, layout) {
  if (!Array.isArray(layout) || !layout.length) return null;
  const t = Number(timeSec);
  if (!Number.isFinite(t)) return null;
  const first = layout[0];
  const last = layout[layout.length - 1];
  if (t < first.start - 0.005 || t > last.end + 0.005) return null;
  if (t <= first.start) return first.x;
  if (t >= last.end) return last.x + last.width;

  for (let i = 0; i < layout.length; i += 1) {
    const item = layout[i];
    const isLast = i === layout.length - 1;
    if (t >= item.start && (t < item.end || (isLast && t <= item.end))) {
      const frac = Math.max(0, Math.min(1, (t - item.start) / Math.max(0.05, item.end - item.start)));
      return item.x + frac * item.width;
    }
    if (!isLast && t >= item.end && t < layout[i + 1].start) {
      const nextItem = layout[i + 1];
      const gapDur = Math.max(0.001, nextItem.start - item.end);
      const gapFrac = Math.max(0, Math.min(1, (t - item.end) / gapDur));
      const gapSpanPx = Math.max(0, nextItem.x - (item.x + item.width));
      return item.x + item.width + gapFrac * gapSpanPx;
    }
  }
  return last.x + last.width;
}

/**
 * Compute deterministic ribbon scroll state (active index, fill fraction, exact track X,
 * and translate3d offset) using the exact same piecewise interpolation as mapTimeToRibbonX().
 * Guarantees 0.00px drift between barlines, chord block boundaries, and the playhead needle
 * across normal blocks, minimum-width clamped blocks, pre-song intro lead-ins, and mid-song gaps.
 */
export function computeRibbonScrollState(timeSec, layout, needleOffsetPx = RIBBON_PLAYHEAD_OFFSET_PX) {
  if (!Array.isArray(layout) || !layout.length) return null;
  const t = Math.max(0, Number(timeSec) || 0);
  const needleX = Number.isFinite(needleOffsetPx) && needleOffsetPx > 0
    ? needleOffsetPx
    : RIBBON_PLAYHEAD_OFFSET_PX;
  const first = layout[0];
  const last = layout[layout.length - 1];

  let activeIdx = 0;
  let frac = 0;
  let playheadTrackX = first.x;
  let fillRemaining = 0;

  if (t < first.start) {
    activeIdx = 0;
    frac = 0;
    const leadInPx = Math.min(240, (first.start - t) * RIBBON_PX_PER_SEC);
    playheadTrackX = first.x - leadInPx;
    fillRemaining = 0;
  } else if (t >= last.end) {
    activeIdx = layout.length - 1;
    frac = 1;
    playheadTrackX = last.x + last.width;
    fillRemaining = 0;
  } else {
    for (let i = 0; i < layout.length; i += 1) {
      const item = layout[i];
      if (t >= item.start && t < item.end) {
        activeIdx = i;
        frac = Math.max(0, Math.min(1, (t - item.start) / Math.max(0.05, item.end - item.start)));
        playheadTrackX = item.x + frac * item.width;
        fillRemaining = Math.max(0, Math.min(1, 1 - frac));
        break;
      }
      if (i < layout.length - 1 && t >= item.end && t < layout[i + 1].start) {
        activeIdx = i;
        frac = 1;
        const nextItem = layout[i + 1];
        const gapDur = Math.max(0.001, nextItem.start - item.end);
        const gapFrac = Math.max(0, Math.min(1, (t - item.end) / gapDur));
        const gapSpanPx = Math.max(0, nextItem.x - (item.x + item.width));
        playheadTrackX = item.x + item.width + gapFrac * gapSpanPx;
        fillRemaining = 0;
        break;
      }
    }
  }

  return {
    activeIdx,
    frac,
    playheadTrackX,
    tx: needleX - playheadTrackX,
    fillRemaining,
  };
}

/**
 * Compute proportional 4-beat (or beatsPerBar) measure barlines and beat ticks for #yt-timeline.
 * Returns [] cleanly when bpm is absent or invalid.
 */
export function computeBarRails(analysis, ribbonLayout = null) {
  if (!analysis || typeof analysis !== 'object') return [];
  const bpm = Number(analysis.bpm);
  if (!Number.isFinite(bpm) || bpm <= 0) return [];

  const clampedBpm = Math.max(20, Math.min(300, bpm));
  const beatsPerBar = Math.max(2, Math.min(12, Math.round(Number(analysis.beatsPerBar) || 4)));
  const beatSec = 60 / clampedBpm;
  const firstBeatSec = Math.max(0, Number(analysis.firstBeatSec) || 0);

  const layout = (Array.isArray(ribbonLayout) && ribbonLayout.length)
    ? ribbonLayout
    : buildRibbonLayoutMetrics(analysis.segments);

  const ticks = [];
  if (layout.length) {
    const minTime = layout[0].start;
    const maxTime = layout[layout.length - 1].end;
    const kStart = firstBeatSec < minTime
      ? Math.max(0, Math.ceil((minTime - firstBeatSec - 0.001) / beatSec))
      : 0;

    for (let k = kStart; ticks.length < MAX_BAR_RAIL_TICKS; k += 1) {
      const timeSec = firstBeatSec + k * beatSec;
      if (timeSec > maxTime + 0.005) break;
      const x = mapTimeToRibbonX(timeSec, layout);
      if (x === null) continue;
      const barNumber = Math.floor(k / beatsPerBar) + 1;
      const beatInBar = (k % beatsPerBar) + 1;
      ticks.push({
        barNumber,
        beatInBar,
        isDownbeat: beatInBar === 1,
        timeSec: Number(timeSec.toFixed(4)),
        x: Number(x.toFixed(2)),
      });
    }
    return ticks;
  }

  const duration = Math.max(0, Number(analysis.duration) || 0);
  if (duration <= firstBeatSec) return [];
  for (let k = 0; ticks.length < MAX_BAR_RAIL_TICKS; k += 1) {
    const timeSec = firstBeatSec + k * beatSec;
    if (timeSec > duration + 0.005) break;
    const barNumber = Math.floor(k / beatsPerBar) + 1;
    const beatInBar = (k % beatsPerBar) + 1;
    ticks.push({
      barNumber,
      beatInBar,
      isDownbeat: beatInBar === 1,
      timeSec: Number(timeSec.toFixed(4)),
      x: Number(((timeSec - firstBeatSec) * RIBBON_PX_PER_SEC).toFixed(2)),
    });
  }
  return ticks;
}

/**
 * Convert an array of user-tapped chord timestamps into a clean schema-v2 timeline analysis object.
 * Filters N.C. gaps cleanly (ending the previous chord without emitting a fake N.C. segment)
 * and synthesizes a 12-bin chromaSummary so the diagnostics spectrum stays alive.
 */
export function buildTimelineFromTapIns(taps = [], options = {}) {
  const {
    keyId = 'C',
    focusMode = 'major',
    keyLabel = 'C Major / A minor',
    durationSec = 0,
    bpm = null,
    tailHoldSec = 4.0,
  } = options;

  const sorted = (Array.isArray(taps) ? taps : [])
    .filter((t) => t && Number.isFinite(Number(t.time)))
    .map((t) => ({ ...t, time: Math.max(0, Math.round(Number(t.time) * 1000) / 1000) }))
    .sort((a, b) => a.time - b.time);

  // Deduplicate simultaneous taps at the exact same timestamp (keep latest)
  const deduped = [];
  for (const item of sorted) {
    if (deduped.length && Math.abs(deduped[deduped.length - 1].time - item.time) < 0.08) {
      deduped[deduped.length - 1] = item;
    } else {
      deduped.push(item);
    }
  }

  const lastTapTime = deduped.length ? deduped[deduped.length - 1].time : 0;
  const effectiveDuration = Math.max(
    Number(durationSec) || 0,
    lastTapTime + Math.max(1.0, Number(tailHoldSec) || 4.0),
  );

  const segments = [];
  const chromaCounts = new Array(12).fill(0);

  for (let i = 0; i < deduped.length; i += 1) {
    const cur = deduped[i];
    if (cur.isNoChord) continue;
    const nextTime = i + 1 < deduped.length ? deduped[i + 1].time : effectiveDuration;
    const start = cur.time;
    const end = Math.max(start + 0.25, Math.round(nextTime * 1000) / 1000);
    const rootPc = Number.isFinite(Number(cur.rootPc))
      ? ((Math.round(Number(cur.rootPc)) % 12) + 12) % 12
      : 0;
    const quality = String(cur.quality || 'maj');
    const pcs = normalizeChordPcs(cur.chordPcs, rootPc, quality);
    const durWeight = Math.max(0.25, end - start);
    pcs.forEach((pc) => {
      if (pc >= 0 && pc < 12) chromaCounts[pc] += durWeight;
    });
    const tones = Array.isArray(cur.chordToneNames) && cur.chordToneNames.length
      ? cur.chordToneNames.map(String)
      : [...pcs].map((pc) => NEUTRAL_PC_LABELS[pc]);

    segments.push({
      start,
      end,
      symbol: String(cur.symbol || `${NEUTRAL_PC_LABELS[rootPc]}${QUALITY_SUFFIX[quality] || ''}`),
      roman: String(cur.roman || ''),
      func: String(cur.func || 'tonic'),
      id: String(cur.id || `${rootPc}:${quality}`),
      rootPc,
      quality,
      chordPcs: pcs,
      chordToneNames: tones,
    });
  }

  const maxChroma = Math.max(0.001, ...chromaCounts);
  const chromaSummary = chromaCounts.map((v) => Math.round((v / maxChroma) * 1000) / 1000);

  const doc = {
    duration: Math.round(effectiveDuration * 1000) / 1000,
    keyId: String(keyId || 'C'),
    focusMode: String(focusMode || 'major'),
    keyLabel: String(keyLabel || `${keyId || 'C'} ${focusMode || 'major'}`),
    keyConfidence: segments.length ? 0.92 : 0,
    segments,
    chromaSummary,
    source: 'tap-in',
  };
  if (Number.isFinite(Number(bpm)) && Number(bpm) >= 40 && Number(bpm) <= 240) {
    doc.bpm = Math.round(Number(bpm) * 100) / 100;
    doc.firstBeatSec = segments.length ? segments[0].start : 0;
    doc.beatsPerBar = 4;
  }
  return doc;
}

/** 3-tier localStorage timeline cache (40-song LRU). */
const TL_STORAGE_PREFIX = 'yt_tl_';
const TL_LRU_KEY = 'yt_tl_lru_index';
const TL_LRU_MAX = 40;

/** Shared timeline API base (auto-routes static brianstreckfus.com to Vercel Blob API). */
const TL_API_BASE_STORAGE_KEY = '12keys_timeline_api_base';
export const DEFAULT_SHARED_TIMELINE_API_BASE = 'https://12-keys-guitar-studio.vercel.app';
const AUTO_SHARE_MIN_SEGMENTS = 4;
const AUTO_SHARE_MIN_COVERAGE_SEC = 15;

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YT_URL_RE = /(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([A-Za-z0-9_-]{11})/;

export function getTimelineApiBase(hostnameOverride = null) {
  try {
    const winBase = typeof window !== 'undefined' ? window.STUDIO_TIMELINE_API_BASE : '';
    const storedBase = typeof localStorage !== 'undefined' ? localStorage.getItem(TL_API_BASE_STORAGE_KEY) : '';
    const raw = String(winBase || storedBase || '').trim().replace(/\/+$/, '');
    if (raw) return raw;
    const host = String(
      hostnameOverride !== null
        ? hostnameOverride
        : (typeof window !== 'undefined' ? (window.location?.hostname || '') : ''),
    ).trim().toLowerCase();
    if (host === 'brianstreckfus.com' || host.endsWith('.brianstreckfus.com')) {
      return DEFAULT_SHARED_TIMELINE_API_BASE;
    }
    return '.';
  } catch {
    return '.';
  }
}

/**
 * Build a plain-English tooltip explaining why a chord was flagged as uncertain (TODO #56 Phase 2).
 */
export function formatUncertaintyTooltip(seg) {
  if (!seg?.uncertain) return '';
  if (seg.uncertainReason === 'possible-vocal-bleed') {
    return seg.likelyDiatonic
      ? `Uncertain — possible vocal bleed (likely ${seg.likelyDiatonic})`
      : 'Uncertain — possible vocal bleed';
  }
  if (seg.uncertainReason === 'distant-chromatic') {
    return seg.likelyDiatonic
      ? `Distant out-of-key chord (likely ${seg.likelyDiatonic})`
      : 'Distant out-of-key chord';
  }
  return seg.likelyDiatonic
    ? `Close parallel chord — likely ${seg.likelyDiatonic}`
    : 'Uncertain — close parallel chord';
}

/**
 * Format a compact non-standard tuning warning badge when a track deviates meaningfully from A=440 Hz.
 */
export function formatTuningWarning(tuning) {
  if (!tuning?.warning) return null;
  const cents = Number(tuning.cents);
  if (!Number.isFinite(cents) || Math.abs(cents) < TUNING_CONFIG.warnThresholdCents) return null;
  const sign = cents > 0 ? '+' : '';
  const roundedCents = Math.round(cents);
  const rawHz = Number(tuning.refA4Hz || (440 * Math.pow(2, cents / 1200)));
  return {
    text: `⚠ A≈${rawHz.toFixed(0)} Hz (${sign}${roundedCents}¢)`,
    title: `Non-standard tuning detected (A≈${rawHz.toFixed(1)} Hz, ${sign}${cents.toFixed(1)}¢ from A=440). Scanner auto-calibrated pitch mapping — tune your instrument to match if playing along.`,
  };
}

function serializeSegment(seg) {
  if (!seg) return seg;
  const rawPcs = seg.rawChordPcs ?? seg.chordPcs;
  const chordPcs = rawPcs instanceof Set
    ? [...rawPcs]
    : Array.isArray(rawPcs)
      ? rawPcs
      : [];
  const out = {
    start: seg.start,
    end: seg.end,
    id: seg.id,
    symbol: seg.rawSymbol || seg.soundingSymbol || seg.symbol,
    roman: seg.roman,
    func: seg.func,
    rootPc: Number.isFinite(seg.soundingRootPc) ? seg.soundingRootPc : seg.rootPc,
    quality: seg.rawQuality || seg.quality,
    chordToneNames: Array.isArray(seg.rawChordToneNames) && seg.rawChordToneNames.length
      ? seg.rawChordToneNames
      : (seg.chordToneNames || []),
    confidence: seg.confidence,
    chordPcs,
  };
  if (seg.uncertain) {
    out.uncertain = true;
    if (seg.likelyDiatonic) out.likelyDiatonic = seg.likelyDiatonic;
    if (seg.uncertainReason) out.uncertainReason = seg.uncertainReason;
  }
  return out;
}

export function buildTimelineFilename(body) {
  const id = String(body?.id || '').trim();
  if (id && VIDEO_ID_RE.test(id)) {
    return `${id}.json`;
  }
  const rawTitle = String(body?.title || id || '')
    .replace(/\.[^/.\\]+$/, '')
    .replace(/[^a-z0-9_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${rawTitle || 'timeline'}.json`;
}

function computeChromaFromSegments(segments) {
  const bins = new Array(12).fill(0);
  if (!Array.isArray(segments) || !segments.length) return bins;
  for (const seg of segments) {
    const dur = Math.max(0.1, (Number(seg.end) || 0) - (Number(seg.start) || 0));
    const pcs = seg.chordPcs instanceof Set
      ? [...seg.chordPcs]
      : (Array.isArray(seg.chordPcs) ? seg.chordPcs : []);
    for (const pc of pcs) {
      if (Number.isInteger(pc) && pc >= 0 && pc < 12) {
        bins[pc] += dur * (pc === seg.rootPc ? 1.35 : 1.0);
      }
    }
  }
  const maxV = Math.max(...bins);
  return maxV > 0 ? bins.map((v) => v / maxV) : bins;
}

function reviveSegment(seg) {
  const rootPc = Number.isFinite(seg?.rootPc) ? seg.rootPc : 0;
  const quality = seg?.quality || 'maj';
  return {
    chordToneNames: [],
    roman: '',
    func: 'tonic',
    id: '',
    symbol: '?',
    ...seg,
    chordPcs: normalizeChordPcs(seg?.chordPcs, rootPc, quality),
  };
}

function extractClientVideoId(raw) {
  const q = (raw || '').trim();
  if (VIDEO_ID_RE.test(q)) return q;
  const m = q.match(YT_URL_RE);
  return m ? m[1] : null;
}

function formatTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${String(rem).padStart(2, '0')}`;
}

export class YouTubeChordStudio {
  constructor({
    onChordChange,
    onUpcomingChord,
    onKeyDetected,
    getCurrentKeyContext,
    getChordOptions,
    isProFeatureLocked,
    openProPaywallModal,
    isMelodyHintsEnabled,
    onMelodyHint,
    isCountInEnabled,
    runCountIn,
    cancelCountIn,
  }) {
    this.onChordChange = onChordChange;
    this.onUpcomingChord = onUpcomingChord || null;
    this.onKeyDetected = onKeyDetected;
    this.getCurrentKeyContext = getCurrentKeyContext;
    this.getChordOptions = getChordOptions || (() => ({ difficulty: 'beginner', voicingStyle: 'triads' }));
    this.isProFeatureLocked = isProFeatureLocked || (() => false);
    this.openProPaywallModal = openProPaywallModal || (() => {});
    this.isMelodyHintsEnabled = isMelodyHintsEnabled || (() => false);
    this.onMelodyHint = onMelodyHint || null;
    this.isCountInEnabled = isCountInEnabled || (() => false);
    this.runCountIn = runCountIn || null;
    this.cancelCountIn = cancelCountIn || null;

    this.analysis = null;
    this.videoMeta = null;
    this.activeSegIdx = -1;
    this.lastUpcomingKey = null;
    this.lastCountdownText = '';
    this.activeKeyChangeIdx = -1;
    this.modToastTimer = null;
    this.modToastFadeTimer = null;
    this.ytPlayer = null;
    this.ytPlayerReady = false;
    this.pendingPlay = false;
    this.playWatchdogTimer = null;
    this.rafId = null;
    this.localAudioObjectUrl = null;
    this.liveChordId = null;
    this.liveCaptureStartedAt = 0;
    this.liveCandidateId = null;
    this.liveCandidateCount = 0;
    this.liveChordChangedAt = 0;
    this.liveSmoothedChroma = null;
    this.liveSilentFrames = 0;
    this.activeNoChordKey = null;
    this.liveChromaAccum = null;
    this.liveTuningAccum = null;
    this.liveChromaFrames = 0;
    this.liveRmsSamples = [];
    this.liveScanDirty = false;
    this.lastLoadedSource = null;

    // Lookahead ribbon layout & monotonic playback clock between ~4 Hz YT ticks (TODO #18)
    this.ribbonLayout = [];
    this.ribbonTrackEl = null;
    this.ribbonRailsEl = null;
    this.ribbonNeedleEl = null;
    this.lastFilledSegIdx = -1;
    this.playbackClock = new PlaybackClock();
    this.isCountingIn = false;

    // Unified volume, mute, playback speed, and A-B loop state (100% default for max Live Tab SNR)
    this.volume = 100;
    this.muted = false;
    this.lastNonZeroVolume = 100;
    this.playbackRate = 1.0;
    this.effectiveYtRate = 1.0;
    this.rateVerifyTimer = null;
    this.resizeRibbonTimer = null;
    this.loopA = null;
    this.loopB = null;
    this.lastLoopSeekAt = 0;
    this.isSeeking = false;

    // Live Tab Audio Capture state
    this.tabStream = null;
    this.tabCtx = null;
    this.tabAnalyser = null;
    this.tabSideAnalyser = null;
    this.tabDelayNode = null;
    this.tabOutGain = null;
    this.tabRafId = null;
    this.liveCapturePausedForSaved = false;
    this.liveAutoKeyCandidate = null;
    this.liveAutoKeyLocked = false;

    // 4s Lookahead Buffer preference (defaults ON for uncached songs, auto-off for cached timelines)
    this.lookaheadUserPref = true;
    try {
      const savedLookahead = localStorage.getItem('12keys_yt_lookahead_4s');
      if (savedLookahead === 'false') this.lookaheadUserPref = false;
    } catch { /* ignore storage errors */ }
    this.lookaheadAutoOffForCache = false;
    this.liveLookaheadActive = false;
    this.tabStreamSuppressedLocal = false;
    this.liveLookaheadRenderedIdx = -1;
    this.liveScanEndedForVideo = false;
    this.liveKnownSongDuration = 0;
    this.liveLastYtTime = -1;
    this.liveFrozenClockTicks = 0;
    this.liveLastGuardReason = null;
    this.quantizeChordsEnabled = true;
    try {
      const savedQ = localStorage.getItem('12keys_yt_quantize_v1');
      if (savedQ === 'false') this.quantizeChordsEnabled = false;
    } catch { /* ignore storage errors */ }
    this.wireLookaheadToggle();
    this.wireQuantizeToggle();

    // Composition Focus (Vocal / Lyrics Rejection — TODO #22, reversible toggle)
    this.vocalSuppressionEnabled = true;
    try {
      const savedVocal = localStorage.getItem('12keys_yt_vocal_suppress');
      if (savedVocal === 'false') this.vocalSuppressionEnabled = false;
    } catch { /* ignore storage errors */ }

    // Scanner v2 Phase 3: Chord Detail & Genre Profile preferences
    this.displayMode = 'detailed';
    this.genreProfile = 'auto';
    try {
      const savedDetail = localStorage.getItem('12keys_chord_detail_v1');
      if (savedDetail === 'detailed' || savedDetail === 'clean') {
        this.displayMode = savedDetail;
      } else if (savedDetail === 'extended_pro' && !this.isProFeatureLocked?.('extendedChords')) {
        this.displayMode = 'extended_pro';
      }
      const savedGenre = localStorage.getItem('12keys_genre_profile_v1');
      if (
        savedGenre === 'auto'
        || savedGenre === 'rock_distorted'
        || savedGenre === 'pop_acoustic'
        || savedGenre === 'blues_classic'
        || savedGenre === 'jazz_neo_soul'
        || savedGenre === 'hip_hop_rap'
      ) {
        this.genreProfile = savedGenre;
      }
    } catch { /* ignore storage errors */ }

    this.initChromaBars();
    this.wireDeckControls();
    this.loadYouTubeIframeApi();
  }

  wireDeckControls() {
    const vocalChk = document.getElementById('chk-yt-vocal-suppress');
    const vocalBadge = document.getElementById('yt-vocal-status-badge');
    const syncVocalBadge = (text = null) => {
      if (!vocalBadge) return;
      if (text) {
        vocalBadge.textContent = text;
        return;
      }
      vocalBadge.textContent = this.vocalSuppressionEnabled
        ? 'Composition Focus: ON (Stereo Vocal Masking)'
        : 'Composition Focus: OFF (Full Mix)';
      vocalBadge.classList.toggle('is-off', !this.vocalSuppressionEnabled);
    };
    this.updateVocalBadge = syncVocalBadge;
    if (vocalChk) {
      vocalChk.checked = this.vocalSuppressionEnabled;
      syncVocalBadge();
      vocalChk.addEventListener('change', () => {
        this.vocalSuppressionEnabled = Boolean(vocalChk.checked);
        try {
          localStorage.setItem('12keys_yt_vocal_suppress', String(this.vocalSuppressionEnabled));
        } catch { /* ignore */ }
        syncVocalBadge();
      });
    }

    const detailSelect = document.getElementById('select-chord-detail');
    if (detailSelect) {
      detailSelect.value = this.getDisplayMode();
      detailSelect.addEventListener('change', () => {
        const raw = detailSelect.value;
        if (raw === 'extended_pro' && this.isProFeatureLocked?.('extendedChords')) {
          detailSelect.value = this.displayMode === 'extended_pro' ? 'detailed' : this.displayMode;
          this.onProFeatureBlocked?.('Extended & Altered Chords (9, 11, 13, ♭9, ♯11)');
          return;
        }
        const next = (raw === 'clean' || raw === 'extended_pro') ? raw : 'detailed';
        this.displayMode = next;
        try {
          localStorage.setItem('12keys_chord_detail_v1', next);
        } catch { /* ignore */ }
        this.renderGenrePill();
      });
    }

    const genreSelect = document.getElementById('select-genre-profile');
    if (genreSelect) {
      genreSelect.value = this.getGenreProfile();
      genreSelect.addEventListener('change', () => {
        const v = String(genreSelect.value || 'auto');
        const next = (
          v === 'rock_distorted'
          || v === 'pop_acoustic'
          || v === 'blues_classic'
          || v === 'jazz_neo_soul'
          || v === 'hip_hop_rap'
        ) ? v : 'auto';
        this.genreProfile = next;
        try {
          localStorage.setItem('12keys_genre_profile_v1', next);
        } catch { /* ignore */ }
        this.renderGenrePill();
      });
    }

    const playBtn = document.getElementById('btn-deck-play');
    const seekInput = document.getElementById('input-deck-seek');
    const muteBtn = document.getElementById('btn-deck-mute');
    const volInput = document.getElementById('input-deck-volume');

    playBtn?.addEventListener('click', () => this.togglePlayPause());

    muteBtn?.addEventListener('click', () => {
      if (this.muted || this.volume === 0) {
        this.muted = false;
        if (this.volume === 0) this.volume = this.lastNonZeroVolume || 100;
      } else {
        if (this.volume > 0) this.lastNonZeroVolume = this.volume;
        this.muted = true;
      }
      this.applyVolumeToPlayers();
    });

    volInput?.addEventListener('input', (ev) => {
      const val = Math.max(0, Math.min(100, Number(ev.target.value)));
      this.volume = val;
      if (val > 0) {
        this.lastNonZeroVolume = val;
        this.muted = false;
      } else {
        this.muted = true;
      }
      this.applyVolumeToPlayers();
    });

    const releaseSeekLock = () => {
      if (this.isSeeking) {
        this.isSeeking = false;
      }
    };
    seekInput?.addEventListener('pointerdown', () => { this.isSeeking = true; });
    window.addEventListener('pointerup', releaseSeekLock);
    window.addEventListener('pointercancel', releaseSeekLock);
    seekInput?.addEventListener('input', (ev) => {
      this.isSeeking = true;
      const previewSec = Math.max(0, Number(ev.target.value) || 0);
      const dur = this.getEffectiveDuration();
      const timeEl = document.getElementById('yt-playhead-time');
      if (timeEl) {
        timeEl.textContent = `${formatTime(previewSec)} / ${formatTime(dur)}`;
      }
      this.updateRibbonPosition(previewSec);
    });
    seekInput?.addEventListener('change', (ev) => {
      this.isSeeking = false;
      const targetSec = Math.max(0, Number(ev.target.value) || 0);
      this.seekTo(targetSec);
    });

    // Playback Speed (1.00x free; slow-motion 0.50x..0.95x is a Pro feature)
    document.getElementById('select-deck-speed')?.addEventListener('change', (ev) => {
      const nextRate = Math.max(0.5, Math.min(1.5, Number(ev.target.value) || 1.0));
      if (Math.abs(nextRate - 1.0) > 0.01 && this.isProFeatureLocked('ytSpeed')) {
        ev.target.value = '1';
        this.openProPaywallModal('YouTube Slow-Motion Playback Speed');
        return;
      }
      this.playbackRate = nextRate;
      this.applyPlaybackRateToPlayers();
    });

    // A-B Section Loop controls
    document.getElementById('btn-deck-loop-a')?.addEventListener('click', () => {
      const { time } = this.getCurrentPlaybackTime();
      this.loopA = Math.max(0, time);
      if (this.loopB !== null && this.loopB <= this.loopA + 0.5) this.loopB = null;
      this.updateABLoopUI();
    });
    document.getElementById('btn-deck-loop-b')?.addEventListener('click', () => {
      const { time } = this.getCurrentPlaybackTime();
      if (this.loopA === null) this.loopA = 0;
      if (time > this.loopA + 0.5) {
        this.loopB = time;
        this.startABLoopFromA();
      }
      this.updateABLoopUI();
    });
    document.getElementById('btn-deck-loop-clear')?.addEventListener('click', () => {
      if (this.isCountingIn) {
        this.isCountingIn = false;
        this.cancelCountIn?.();
      }
      this.loopA = null;
      this.loopB = null;
      this.updateABLoopUI();
    });

    this.applyVolumeToPlayers();
    this.updateABLoopUI();

    // "Enlarge Chords" full-screen stage mode (shows huge NOW/NEXT diagrams + JSON timeline)
    const enlargeBtn = document.getElementById('btn-yt-enlarge-chords');
    const stagePlayBtn = document.getElementById('btn-stage-play');
    stagePlayBtn?.addEventListener('click', () => this.togglePlayPause());
    enlargeBtn?.addEventListener('click', () => this.toggleChordsFullscreen());
    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape') {
        if (this.isChordsFullscreen) {
          this.toggleChordsFullscreen(false);
        }
        this.hideSearchResults();
      }
    });
    window.addEventListener('resize', () => {
      if (this.resizeRibbonTimer) clearTimeout(this.resizeRibbonTimer);
      this.resizeRibbonTimer = setTimeout(() => {
        this.resizeRibbonTimer = null;
        if (!this.ribbonLayout.length) return;
        const changed = this.syncRibbonLayoutFromDOM();
        if (changed) this.renderBarRails();
        const { time } = this.getInterpolatedPlaybackTime();
        this.updateRibbonPosition(time);
      }, 90);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        this.playbackClock?.markVisibilityResume?.();
        this.syncPlayheadUI();
      }
    });
    document.addEventListener('click', (ev) => {
      const box = document.getElementById('yt-search-results');
      if (!box || box.hidden) return;
      const target = ev.target;
      if (!box.contains(target) && !target?.closest?.('.yt-search-row')) {
        this.hideSearchResults();
      }
    });

    // Prompt banner inside YouTube deck encouraging Live Tab Audio sharing on new songs
    document.getElementById('btn-yt-prompt-share')?.addEventListener('click', async () => {
      const active = await this.toggleTabCapture();
      const tabBtn = document.getElementById('btn-yt-tab-capture');
      if (tabBtn) tabBtn.classList.toggle('is-active', Boolean(active));
    });
    document.getElementById('btn-yt-prompt-tapin')?.addEventListener('click', () => {
      this.showLiveAudioPrompt(false);
      this.toggleTapInPanel(true);
    });
    document.getElementById('btn-yt-prompt-dismiss')?.addEventListener('click', () => {
      this.showLiveAudioPrompt(false);
    });

    // Tap-In Chord Scratchpad (Pillar 3 fallback for Error 150 / uncached songs)
    this.tapInEvents = [];
    this.tapInOpen = false;
    this.tapInTimerRunning = false;
    this.tapInBaseSec = 0;
    this.tapInStartedPerf = 0;
    this.tapInRafId = null;
    this.initTapInScratchpad();
  }

  initTapInScratchpad() {
    document.getElementById('btn-yt-tapin-toggle')?.addEventListener('click', () => {
      const menu = document.getElementById('menu-yt-tools');
      if (menu) menu.open = false;
      this.toggleTapInPanel();
    });
    document.getElementById('btn-tapin-close')?.addEventListener('click', () => {
      this.toggleTapInPanel(false);
    });
    document.getElementById('btn-tapin-timer')?.addEventListener('click', () => {
      this.toggleTapInTimer();
    });
    document.getElementById('btn-tapin-undo')?.addEventListener('click', () => {
      this.undoTapIn();
    });
    document.getElementById('btn-tapin-clear')?.addEventListener('click', () => {
      this.clearTapIn();
    });
    document.getElementById('btn-tapin-apply')?.addEventListener('click', () => {
      this.applyTapInTimeline();
    });
    document.getElementById('btn-tapin-add-custom')?.addEventListener('click', () => {
      const rootSel = document.getElementById('select-tapin-root');
      const qualSel = document.getElementById('select-tapin-quality');
      const rootPc = Number(rootSel?.value ?? 0);
      const quality = String(qualSel?.value || 'maj');
      const ctx = this.getCurrentKeyContext?.();
      const useFlats = ctx?.key?.sigType === 'flat' || [1, 3, 5, 8, 10].includes(rootPc);
      const rootName = (useFlats ? FLAT_NAMES : SHARP_NAMES)[((rootPc % 12) + 12) % 12];
      const suffix = QUALITY_SUFFIX[quality] ?? '';
      const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.maj;
      const chordPcs = new Set(intervals.map((iv) => (rootPc + iv) % 12));
      const chordToneNames = [...chordPcs].map((pc) => (useFlats ? FLAT_NAMES : SHARP_NAMES)[pc]);
      this.recordTapInChord({
        symbol: `${rootName}${suffix}`,
        roman: 'chr',
        func: quality === '7' || quality === 'dim' || quality === 'm7b5' ? 'dominant' : 'predominant',
        rootPc,
        quality,
        chordPcs,
        chordToneNames,
      });
    });

    window.addEventListener('keydown', (ev) => {
      if (!this.tapInOpen) return;
      const tag = (ev.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || ev.target?.isContentEditable) return;
      if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (ev.key >= '1' && ev.key <= '7') {
        const idx = Number(ev.key) - 1;
        const pads = document.querySelectorAll('#yt-tapin-pads .yt-tapin-pad[data-tapin-idx]');
        const pad = pads[idx];
        if (pad) {
          ev.preventDefault();
          pad.click();
        }
      } else if (ev.key === '0') {
        const ncPad = document.querySelector('#yt-tapin-pads .yt-tapin-pad[data-tapin-nc="true"]');
        if (ncPad) {
          ev.preventDefault();
          ncPad.click();
        }
      }
    });

    this.refreshTapInPads();
  }

  toggleTapInPanel(force = null) {
    const panel = document.getElementById('yt-tapin-panel');
    if (!panel) return;
    const next = force === null ? panel.hidden : Boolean(force);
    this.tapInOpen = next;
    panel.hidden = !next;
    if (next) {
      this.refreshTapInPads();
      this.renderTapInLog();
      this.startTapInClockLoop();
      panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      this.stopTapInTimer();
      if (this.tapInRafId) {
        cancelAnimationFrame(this.tapInRafId);
        this.tapInRafId = null;
      }
    }
  }

  getTapInClockSec() {
    if (this.isPlaying && typeof this.getCurrentTime === 'function') {
      const live = Number(this.getCurrentTime());
      if (Number.isFinite(live) && live > 0) return live;
    }
    if (this.tapInTimerRunning) {
      return this.tapInBaseSec + Math.max(0, (performance.now() - this.tapInStartedPerf) / 1000);
    }
    if (typeof this.getCurrentTime === 'function') {
      const cur = Number(this.getCurrentTime());
      if (Number.isFinite(cur) && cur > 0) return cur;
    }
    return this.tapInBaseSec;
  }

  toggleTapInTimer() {
    if (this.tapInTimerRunning) {
      this.stopTapInTimer();
    } else {
      this.tapInTimerRunning = true;
      this.tapInStartedPerf = performance.now();
      const btn = document.getElementById('btn-tapin-timer');
      if (btn) {
        btn.textContent = '⏸ Pause Clock';
        btn.classList.add('is-active');
      }
      this.startTapInClockLoop();
    }
  }

  stopTapInTimer() {
    if (this.tapInTimerRunning) {
      this.tapInBaseSec = this.getTapInClockSec();
      this.tapInTimerRunning = false;
    }
    const btn = document.getElementById('btn-tapin-timer');
    if (btn) {
      btn.textContent = '⏱ Start Clock';
      btn.classList.remove('is-active');
    }
  }

  startTapInClockLoop() {
    if (this.tapInRafId) return;
    const tick = () => {
      if (!this.tapInOpen) {
        this.tapInRafId = null;
        return;
      }
      const clockEl = document.getElementById('yt-tapin-clock');
      if (clockEl) {
        const sec = this.getTapInClockSec();
        const mins = Math.floor(sec / 60);
        const rem = (sec % 60).toFixed(1).padStart(4, '0');
        clockEl.textContent = `${mins}:${rem}`;
      }
      this.tapInRafId = requestAnimationFrame(tick);
    };
    this.tapInRafId = requestAnimationFrame(tick);
  }

  refreshTapInPads() {
    const mount = document.getElementById('yt-tapin-pads');
    if (!mount) return;
    const ctx = this.getCurrentKeyContext?.();
    if (!ctx) return;
    const opts = this.getChordOptions?.() || {};
    const chords = getDiatonicChords(ctx, opts.voicingStyle || 'triads', {
      difficulty: opts.difficulty || 'beginner',
      capo: 0,
      instrument: opts.instrument || ctx.instrument || 'guitar',
    });

    mount.innerHTML = '';
    chords.forEach((ch, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `yt-tapin-pad func-${ch.func || 'tonic'}`;
      btn.dataset.tapinIdx = String(idx);
      btn.title = `Tap ${ch.symbol} (${ch.roman}) — shortcut key ${idx + 1}`;

      const kbd = document.createElement('span');
      kbd.className = 'tapin-pad-key';
      kbd.textContent = String(idx + 1);
      const roman = document.createElement('span');
      roman.className = 'tapin-pad-roman';
      roman.textContent = ch.roman || '';
      const sym = document.createElement('strong');
      sym.className = 'tapin-pad-sym';
      sym.textContent = ch.soundingSymbol || ch.symbol;

      btn.append(kbd, roman, sym);
      btn.addEventListener('click', () => {
        btn.classList.remove('is-tapped');
        void btn.offsetWidth;
        btn.classList.add('is-tapped');
        this.recordTapInChord({
          symbol: ch.soundingSymbol || ch.symbol,
          roman: ch.roman,
          func: ch.func,
          rootPc: ch.rootPc,
          quality: ch.quality,
          chordPcs: ch.chordPcs,
          chordToneNames: ch.chordToneNames,
        });
      });
      mount.appendChild(btn);
    });

    // N.C. / Silence pad (shortcut 0)
    const ncBtn = document.createElement('button');
    ncBtn.type = 'button';
    ncBtn.className = 'yt-tapin-pad is-nc-pad';
    ncBtn.dataset.tapinNc = 'true';
    ncBtn.title = 'Tap No Chord / Silence break — shortcut key 0';
    const kbd = document.createElement('span');
    kbd.className = 'tapin-pad-key';
    kbd.textContent = '0';
    const roman = document.createElement('span');
    roman.className = 'tapin-pad-roman';
    roman.textContent = 'Break';
    const sym = document.createElement('strong');
    sym.className = 'tapin-pad-sym';
    sym.textContent = 'N.C.';
    ncBtn.append(kbd, roman, sym);
    ncBtn.addEventListener('click', () => {
      this.recordTapInChord({ symbol: 'N.C.', isNoChord: true });
    });
    mount.appendChild(ncBtn);
  }

  recordTapInChord(chordSpec) {
    // Auto-start internal clock if neither YouTube nor clock is running and user taps after first chord
    if (!this.isPlaying && !this.tapInTimerRunning && this.tapInEvents.length === 0) {
      this.toggleTapInTimer();
    }
    const nowSec = Math.max(0, Math.round(this.getTapInClockSec() * 100) / 100);
    this.tapInEvents.push({
      ...chordSpec,
      time: nowSec,
    });
    this.renderTapInLog();
    if (!chordSpec.isNoChord) {
      const playable = this.hydrateChord(chordSpec) || chordSpec;
      this.paintNowChord(playable, 'TAP-IN');
      this.onChordChange?.(playable);
    } else {
      this.paintNoChord(null, 'TAP-IN', 'No Chord / Break');
      this.onChordChange?.(null);
    }
  }

  undoTapIn() {
    if (!this.tapInEvents.length) return;
    this.tapInEvents.pop();
    this.renderTapInLog();
  }

  clearTapIn() {
    this.tapInEvents = [];
    this.stopTapInTimer();
    this.tapInBaseSec = 0;
    this.renderTapInLog();
  }

  renderTapInLog() {
    const logEl = document.getElementById('yt-tapin-log');
    const countEl = document.getElementById('yt-tapin-count');
    const chordCount = this.tapInEvents.filter((e) => !e.isNoChord).length;
    if (countEl) {
      countEl.textContent = `${chordCount} chord${chordCount === 1 ? '' : 's'} tapped`;
    }
    if (!logEl) return;
    logEl.innerHTML = '';
    if (!this.tapInEvents.length) {
      const empty = document.createElement('span');
      empty.className = 'yt-tapin-empty';
      empty.textContent = 'No chords tapped yet — tap any pad above to stamp the first change.';
      logEl.appendChild(empty);
      return;
    }
    this.tapInEvents.forEach((ev, idx) => {
      const chip = document.createElement('span');
      chip.className = `yt-tapin-chip ${ev.isNoChord ? 'is-nc' : `func-${ev.func || 'tonic'}`}`;
      const ts = document.createElement('small');
      ts.textContent = formatTime(ev.time);
      const sym = document.createElement('strong');
      sym.textContent = ev.isNoChord ? 'N.C.' : ev.symbol;
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'tapin-chip-del';
      del.setAttribute('aria-label', `Remove ${ev.symbol} at ${formatTime(ev.time)}`);
      del.textContent = '×';
      del.addEventListener('click', () => {
        this.tapInEvents.splice(idx, 1);
        this.renderTapInLog();
      });
      chip.append(ts, sym, del);
      logEl.appendChild(chip);
    });
    logEl.scrollLeft = logEl.scrollWidth;
  }

  async applyTapInTimeline() {
    const chordEvents = this.tapInEvents.filter((e) => !e.isNoChord);
    if (!chordEvents.length) {
      this.setStatus('Tap at least one chord pad before applying to the timeline.', 'error');
      return false;
    }
    this.stopTapInTimer();
    const ctx = this.getCurrentKeyContext?.();
    const keyId = ctx?.key?.id || 'C';
    const focusMode = ctx?.focusMode || 'major';
    const keyLabel = ctx?.headline || `${keyId} ${focusMode}`;
    const ytDur = typeof this.getEffectiveDuration === 'function' ? Number(this.getEffectiveDuration()) : 0;

    this.analysis = buildTimelineFromTapIns(this.tapInEvents, {
      keyId,
      focusMode,
      keyLabel,
      durationSec: Number.isFinite(ytDur) && ytDur > 0 ? ytDur : 0,
    });
    const neighborhood = buildKeyNeighborhood(keyId, focusMode);
    this.analysis.baseKeyId = keyId;
    this.analysis.baseFocusMode = focusMode;
    this.analysis.baseKeyLabel = keyLabel;
    this.analysis.activeModalOffset = neighborhood.initialOffset;

    if (!this.videoMeta) {
      this.videoMeta = {
        id: 'tapin-scratch',
        title: `Tap-In Scratchpad (${keyLabel})`,
        uploader: 'Tap-In Chord Scratchpad',
        duration: this.analysis.duration,
      };
    }

    this.applyBeatAlignmentAndQuantization({ rerender: false });
    this.activeSegIdx = -1;
    this.activeNoChordKey = null;
    this.lastUpcomingKey = null;
    this.lastCountdownText = '';
    this.renderAnalysisSummary();
    this.renderTimeline();
    this.updateChromaBars(this.analysis.chromaSummary);
    this.updateSyncKeyButton();
    if (this.analysis.segments.length) {
      this.activateSegment(0);
    }
    this.updateRibbonPosition(0);
    this.syncPlayheadUI();

    if (VIDEO_ID_RE.test(String(this.videoMeta?.id || ''))) {
      await this.persistTimeline(this.videoMeta, {
        autoUpload: false,
        force: true,
        source: 'tap-in',
        downloadFallback: false,
      });
    }
    this.setStatus(
      `Applied ${this.analysis.segments.length} tapped chord${this.analysis.segments.length === 1 ? '' : 's'} to the ribbon — click Save Timeline JSON to export anytime!`,
      'ready'
    );
    return true;
  }

  showLiveAudioPrompt(show) {
    const promptEl = document.getElementById('yt-live-audio-prompt');
    const tabBtn = document.getElementById('btn-yt-tab-capture');
    const shouldShow = Boolean(show) && !this.tabStream;
    if (promptEl) promptEl.hidden = !shouldShow;
    if (tabBtn) tabBtn.classList.toggle('is-needs-scan', shouldShow);
  }

  toggleChordsFullscreen(force = null) {
    const stage = document.getElementById('yt-chords-stage');
    const enlargeBtn = document.getElementById('btn-yt-enlarge-chords');
    const stagePlayBtn = document.getElementById('btn-stage-play');
    const stageMeta = document.getElementById('yt-stage-meta');
    if (!stage) return;
    const next = force === null ? !this.isChordsFullscreen : Boolean(force);
    this.isChordsFullscreen = next;
    stage.classList.toggle('is-chords-fullscreen', next);
    document.body?.classList?.toggle('has-chords-fullscreen', next);
    if (enlargeBtn) {
      enlargeBtn.textContent = next ? '✕ Exit Full Screen' : '⛶ Enlarge Chords';
      enlargeBtn.setAttribute('aria-pressed', String(next));
    }
    if (stagePlayBtn) stagePlayBtn.hidden = !next;
    if (stageMeta) stageMeta.hidden = !next;
    if (this.ribbonLayout.length) {
      const changed = this.syncRibbonLayoutFromDOM();
      if (changed) this.renderBarRails();
    }
    this.syncPlayheadUI();
  }

  updateSpeedLabels() {
    const sel = document.getElementById('select-deck-speed');
    if (!sel) return;
    const baseBpm = Number(this.analysis?.bpm);
    const hasBpm = Number.isFinite(baseBpm) && baseBpm > 0;
    const lockSpeed = this.isProFeatureLocked('ytSpeed');
    Array.from(sel.options).forEach((opt) => {
      const rate = Number(opt.value);
      if (!Number.isFinite(rate) || rate <= 0) return;
      const pctStr = `${rate.toFixed(2)}×`;
      const isSlow = Math.abs(rate - 1) > 0.01;
      const lockPrefix = (lockSpeed && isSlow) ? '🔒 ' : '';
      if (hasBpm) {
        const scaledBpm = Math.round(baseBpm * rate);
        opt.textContent = rate === 1
          ? `${pctStr} (${Math.round(baseBpm)} BPM)`
          : `${lockPrefix}${pctStr} (${scaledBpm} BPM)`;
      } else {
        opt.textContent = rate === 1
          ? '1.00× Normal'
          : `${lockPrefix}${rate === 0.5 ? '0.50× Half' : pctStr}`;
      }
    });
  }

  applyPlaybackRateToPlayers() {
    if (this.rateVerifyTimer) {
      clearTimeout(this.rateVerifyTimer);
      this.rateVerifyTimer = null;
    }
    const audioEl = document.getElementById('yt-fallback-audio');
    if (audioEl) {
      audioEl.playbackRate = this.playbackRate;
    }
    this.effectiveYtRate = this.playbackRate;
    const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.playbackClock?.setRate?.(this.effectiveYtRate, nowPerf);
    if (this.ytPlayer && typeof this.ytPlayer.setPlaybackRate === 'function') {
      try {
        // Request the exact 0.05x step first. Because YT IFrame setPlaybackRate() is
        // asynchronous over postMessage, do NOT overwrite effectiveYtRate synchronously
        // with the pre-message getPlaybackRate() reading; verify after the iframe settles
        // (and onPlaybackRateChange will confirm immediately when supported).
        const requestedRate = this.playbackRate;
        this.ytPlayer.setPlaybackRate(requestedRate);
        if (typeof this.ytPlayer.getPlaybackRate === 'function') {
          this.rateVerifyTimer = setTimeout(() => {
            this.rateVerifyTimer = null;
            if (!this.ytPlayer || typeof this.ytPlayer.getPlaybackRate !== 'function') return;
            try {
              const actual = Number(this.ytPlayer.getPlaybackRate());
              if (Number.isFinite(actual) && actual > 0) {
                const prev = this.effectiveYtRate;
                this.effectiveYtRate = actual;
                if (Math.abs(actual - prev) > 0.005) {
                  this.playbackClock?.setRate?.(actual, typeof performance !== 'undefined' ? performance.now() : Date.now());
                  if (this.analysis) this.renderAnalysisSummary();
                }
                if (Math.abs(actual - requestedRate) > 0.02) {
                  this.setStatus(
                    `YouTube embed snapped ${requestedRate.toFixed(2)}× → ${actual.toFixed(2)}×; chord timeline stays locked to ${actual.toFixed(2)}×.`,
                    'ready',
                  );
                }
              }
            } catch {
              /* ignore */
            }
          }, 350);
        }
      } catch {
        // YT player may not be ready yet; onReady will re-apply
      }
    }
    if (this.analysis) {
      this.renderAnalysisSummary();
    }
  }

  updateABLoopUI() {
    const btnA = document.getElementById('btn-deck-loop-a');
    const btnB = document.getElementById('btn-deck-loop-b');
    const btnClear = document.getElementById('btn-deck-loop-clear');
    if (btnA) {
      btnA.textContent = this.loopA !== null ? `A: ${formatTime(this.loopA)}` : 'Set A';
      btnA.classList.toggle('is-active', this.loopA !== null);
    }
    if (btnB) {
      btnB.textContent = this.loopB !== null ? `B: ${formatTime(this.loopB)}` : 'Set B';
      btnB.classList.toggle('is-active', this.loopB !== null);
    }
    if (btnClear) {
      btnClear.hidden = this.loopA === null && this.loopB === null;
    }
  }

  applyVolumeToPlayers() {
    const effectiveMuted = this.muted || this.volume === 0;
    const effectiveVol = effectiveMuted ? 0 : this.volume;

    // 1. Sync HTML5 <audio> player
    const audioEl = document.getElementById('yt-fallback-audio');
    if (audioEl) {
      audioEl.volume = effectiveVol / 100;
      audioEl.muted = effectiveMuted;
    }

    // 2. Sync YouTube IFrame Player API
    if (this.ytPlayer) {
      try {
        if (typeof this.ytPlayer.setVolume === 'function') {
          this.ytPlayer.setVolume(this.volume);
        }
        if (effectiveMuted && typeof this.ytPlayer.mute === 'function') {
          this.ytPlayer.mute();
        } else if (!effectiveMuted && typeof this.ytPlayer.unMute === 'function') {
          this.ytPlayer.unMute();
        }
      } catch {
        // YT player may still be booting; onReady will re-apply
      }
    }

    // 3. Update Studio Deck UI
    const muteBtn = document.getElementById('btn-deck-mute');
    const volInput = document.getElementById('input-deck-volume');
    const volVal = document.getElementById('deck-vol-val');
    if (muteBtn) {
      muteBtn.textContent = effectiveMuted ? '🔇' : '🔊';
      muteBtn.setAttribute('aria-pressed', String(effectiveMuted));
      muteBtn.classList.toggle('is-muted', effectiveMuted);
    }
    if (volInput) volInput.value = String(effectiveVol);
    if (volVal) volVal.textContent = `${effectiveVol}%`;
  }

  clearPlayWatchdog() {
    if (this.playWatchdogTimer) {
      clearTimeout(this.playWatchdogTimer);
      this.playWatchdogTimer = null;
    }
  }

  armPlayWatchdog() {
    this.clearPlayWatchdog();
    this.playWatchdogTimer = setTimeout(() => {
      this.playWatchdogTimer = null;
      const { playing, buffering } = this.getCurrentPlaybackTime();
      if (!playing && !buffering && !this.pendingPlay) {
        const playBtn = document.getElementById('btn-deck-play');
        if (playBtn) playBtn.textContent = '▶';
        this.setStatus(
          'Browser blocked external autoplay — click Play directly on the YouTube video once to unlock audio, then the lower deck stays synced.',
          'idle',
        );
      }
    }, 1600);
  }

  startABLoopFromA() {
    if (this.loopA === null) return;
    if (this.isCountInEnabled?.() && typeof this.runCountIn === 'function') {
      this.pauseYouTube();
      const baseBpm = Number(this.analysis?.bpm);
      const rate = Number.isFinite(this.effectiveYtRate) && this.effectiveYtRate > 0
        ? this.effectiveYtRate
        : (this.playbackRate || 1);
      const countBpm = Number.isFinite(baseBpm) && baseBpm > 0
        ? Math.max(40, Math.min(220, Math.round(baseBpm * rate)))
        : 96;
      const playBtn = document.getElementById('btn-deck-play');
      if (playBtn) playBtn.textContent = '■';
      this.isCountingIn = true;
      this.runCountIn({
        beats: 3,
        countdown: true,
        bpm: countBpm,
        label: 'A–B Loop Count-Off',
        onComplete: () => {
          this.isCountingIn = false;
          if (this.loopA !== null) this.seekTo(this.loopA);
        },
        onCancel: () => {
          this.isCountingIn = false;
          this.syncPlayheadUI();
        },
      });
      return;
    }
    this.seekTo(this.loopA);
  }

  togglePlayPause() {
    const audioEl = document.getElementById('yt-fallback-audio');
    const playBtn = document.getElementById('btn-deck-play');
    const { playing, buffering } = this.getCurrentPlaybackTime();

    if (this.isCountingIn) {
      this.isCountingIn = false;
      this.cancelCountIn?.();
      if (playBtn) playBtn.textContent = '▶';
      this.syncPlayheadUI();
      return;
    }

    if (playing || buffering || this.pendingPlay) {
      this.pendingPlay = false;
      this.clearPlayWatchdog();
      if (audioEl && !audioEl.paused) audioEl.pause();
      if (this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
        try { this.ytPlayer.pauseVideo(); } catch { /* ignore */ }
      }
      if (playBtn) playBtn.textContent = '▶';
      this.syncPlayheadUI();
      return;
    }

    // If an A-B loop is set and Count-In is enabled, give a crisp 3-2-1 count-off before jumping into A
    if (
      this.loopA !== null
      && this.loopB !== null
      && (this.ytPlayer || (audioEl && audioEl.src))
      && this.isCountInEnabled?.()
      && typeof this.runCountIn === 'function'
    ) {
      this.startABLoopFromA();
      return;
    }

    // If no track is mounted yet, auto-load the URL/ID in #input-yt-query and play as soon as ready
    if (!this.ytPlayer && !(audioEl && audioEl.src)) {
      const queryVal = document.getElementById('input-yt-query')?.value?.trim();
      if (queryVal) {
        this.pendingPlay = true;
        if (playBtn) playBtn.textContent = '⏳';
        this.loadAndAnalyze(queryVal);
        return;
      }
      this.setStatus('Paste a YouTube URL / video ID and click Load (or load a Local Audio file) first.', 'idle');
      return;
    }

    this.applyVolumeToPlayers();

    // Local Audio takes priority when a local file is loaded without an active YouTube embed
    if (audioEl && audioEl.src && !this.ytPlayer) {
      audioEl.play().catch(() => {});
      this.startSyncLoop();
      return;
    }

    // If YouTube iframe is still completing its handshake, queue playback for onReady
    if (this.videoMeta?.id && (!this.ytPlayer || !this.ytPlayerReady || typeof this.ytPlayer.playVideo !== 'function')) {
      this.pendingPlay = true;
      if (playBtn) playBtn.textContent = '⏳';
      this.setStatus('Starting YouTube player…', 'loading');
      if (!this.ytPlayer) this.mountYouTubePlayer(this.videoMeta.id);
      this.startSyncLoop();
      return;
    }

    if (this.ytPlayer && typeof this.ytPlayer.playVideo === 'function') {
      try {
        if (audioEl && !audioEl.paused) audioEl.pause();
        this.ytPlayer.playVideo();
        if (playBtn) playBtn.textContent = '⏸';
        this.armPlayWatchdog();
        this.startSyncLoop();
        return;
      } catch {
        // fallback to synced audio element
      }
    }
    if (audioEl && audioEl.src) {
      audioEl.play().catch(() => {});
      this.startSyncLoop();
    }
  }

  pauseYouTube() {
    if (this.isCountingIn) {
      this.isCountingIn = false;
      this.cancelCountIn?.();
    }
    this.pendingPlay = false;
    this.clearPlayWatchdog();
    if (this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
      try { this.ytPlayer.pauseVideo(); } catch { /* ignore */ }
    }
    const audioEl = document.getElementById('yt-fallback-audio');
    if (!audioEl || audioEl.paused) {
      const playBtn = document.getElementById('btn-deck-play');
      if (playBtn) playBtn.textContent = '▶';
    }
    this.emitUpcomingChord(null);
  }

  initChromaBars() {
    const mount = document.getElementById('yt-chroma-bars');
    if (!mount) return;
    mount.innerHTML = '';
    NEUTRAL_PC_LABELS.forEach((lbl, idx) => {
      const col = document.createElement('div');
      col.className = 'chroma-col';
      const track = document.createElement('div');
      track.className = 'chroma-bar-track';
      const fill = document.createElement('div');
      fill.className = 'chroma-bar-fill';
      fill.dataset.chromaPc = String(idx);
      fill.style.height = '8%';
      track.appendChild(fill);
      const labelEl = document.createElement('span');
      labelEl.className = 'chroma-label';
      labelEl.textContent = lbl;
      col.append(track, labelEl);
      mount.appendChild(col);
    });
  }

  updateChromaBars(values) {
    if (!values || values.length !== 12) return;
    values.forEach((v, idx) => {
      const el = document.querySelector(`.chroma-bar-fill[data-chroma-pc="${idx}"]`);
      if (el) el.style.height = `${Math.max(6, Math.round(v * 100))}%`;
    });
  }

  loadYouTubeIframeApi() {
    if (window.YT && window.YT.Player) {
      return;
    }
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      if (typeof prev === 'function') prev();
      if (this.videoMeta?.id && !this.ytPlayer) {
        this.mountYouTubePlayer(this.videoMeta.id);
      }
    };
    if (!document.getElementById('yt-iframe-api-script')) {
      const s = document.createElement('script');
      s.id = 'yt-iframe-api-script';
      s.src = 'https://www.youtube.com/iframe_api';
      s.async = true;
      document.head.appendChild(s);
    }
  }

  mountYouTubePlayer(videoId) {
    const mount = document.getElementById('yt-player-mount');
    if (!mount) return;

    // Cleanly destroy any prior YT.Player instance so switching videos never leaves a stale dark frame
    this.ytPlayerReady = false;
    this.clearPlayWatchdog();
    this.playbackClock.reset(0);
    if (this.ytPlayer) {
      try {
        if (typeof this.ytPlayer.destroy === 'function') this.ytPlayer.destroy();
      } catch {
        // ignore cleanup errors
      }
      this.ytPlayer = null;
    }

    // Clear any prior embed error highlight when mounting a fresh player
    document.getElementById('yt-player-frame')?.classList.remove('is-embed-error');

    const hasHttpOrigin = typeof window !== 'undefined'
      && window.location
      && /^https?:$/i.test(window.location.protocol);

    if (window.YT && window.YT.Player) {
      mount.innerHTML = '<div id="yt-iframe-slot"></div>';
      const playerVars = {
        rel: 0,
        enablejsapi: 1,
        playsinline: 1,
      };
      if (hasHttpOrigin && window.location.origin && window.location.origin !== 'null') {
        playerVars.origin = window.location.origin;
      }
      this.ytPlayer = new window.YT.Player('yt-iframe-slot', {
        videoId,
        width: '100%',
        height: '100%',
        playerVars,
        events: {
          onReady: () => {
            this.ytPlayerReady = true;
            this.applyVolumeToPlayers();
            this.applyPlaybackRateToPlayers();
            this.syncPlayheadUI();
            if (this.pendingPlay) {
              this.pendingPlay = false;
              try {
                this.ytPlayer.playVideo();
                this.armPlayWatchdog();
              } catch {
                /* ignore */
              }
            }
            this.startSyncLoop();
          },
          onPlaybackRateChange: (ev) => {
            const r = Number(ev?.data);
            if (Number.isFinite(r) && r > 0) {
              if (this.rateVerifyTimer) {
                clearTimeout(this.rateVerifyTimer);
                this.rateVerifyTimer = null;
              }
              this.effectiveYtRate = r;
              this.playbackClock?.setRate?.(r, typeof performance !== 'undefined' ? performance.now() : Date.now());
              if (this.analysis) this.renderAnalysisSummary();
            }
          },
          onStateChange: (ev) => {
            if (ev.data === 1) {
              this.pendingPlay = false;
              this.clearPlayWatchdog();
              const audioEl = document.getElementById('yt-fallback-audio');
              if (audioEl && !audioEl.paused) audioEl.pause();
              if (!this.rateVerifyTimer && this.ytPlayer && typeof this.ytPlayer.getPlaybackRate === 'function') {
                const r = Number(this.ytPlayer.getPlaybackRate());
                if (Number.isFinite(r) && r > 0) {
                  this.effectiveYtRate = r;
                  this.playbackClock?.setRate?.(r, typeof performance !== 'undefined' ? performance.now() : Date.now());
                }
              }
              if (this.liveScanEndedForVideo && this.ytPlayer && typeof this.ytPlayer.getCurrentTime === 'function') {
                const curT = Number(this.ytPlayer.getCurrentTime());
                if (Number.isFinite(curT) && curT < (this.liveKnownSongDuration || 9999) - 2) {
                  this.liveScanEndedForVideo = false;
                }
              }
              this.applyVolumeToPlayers();
              this.syncPlayheadUI();
              this.startSyncLoop();
            } else if (ev.data === 3) {
              this.startSyncLoop();
            } else if (ev.data === 0 || ev.data === 2) {
              this.pendingPlay = false;
              this.clearPlayWatchdog();
              this.emitUpcomingChord(null);
              this.syncPlayheadUI();
              if (ev.data === 0) {
                this.liveScanEndedForVideo = true;
                if (this.liveScanDirty) {
                  // Video finished playing while scanning — auto-cache the completed scan
                  this.autoShareSuccessfulScan();
                }
                if (this.hasActiveTabCapture()) {
                  this.setStatus('Song ended — timeline finalized (chord scanning paused).', 'idle');
                }
              }
            }
          },
          onError: (ev) => {
            this.pendingPlay = false;
            this.clearPlayWatchdog();
            const code = Number(ev?.data);
            document.getElementById('yt-player-frame')?.classList.add('is-embed-error');
            this.emitUpcomingChord(null);
            if (code === 100 || code === 101 || code === 150) {
              const reason = code === 100
                ? 'Video unavailable or removed (Error 100)'
                : `Embed disabled by video owner (Error ${code})`;
              this.setStatus(
                `${reason}. Try an alternate upload or lyric video, or use Local Audio (MP3/WAV) to analyze chords directly in-browser.`,
                'error'
              );
            } else {
              this.setStatus(
                `YouTube embed error (code ${code || 'unknown'}). Try an alternate video or use Local Audio (MP3/WAV).`,
                'error'
              );
            }
          },
        },
      });
    } else {
      mount.textContent = '';
      const iframe = document.createElement('iframe');
      iframe.className = 'yt-iframe-embed';
      iframe.src = `https://www.youtube.com/embed/${encodeURIComponent(videoId)}?enablejsapi=1&rel=0`;
      iframe.title = 'YouTube music player';
      iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture';
      iframe.allowFullscreen = true;
      mount.appendChild(iframe);
    }
  }

  setStatus(text, state = 'idle') {
    const el = document.getElementById('yt-status');
    if (!el) return;
    el.textContent = text;
    el.dataset.status = state;
  }

  readTimelineLru() {
    try {
      const raw = localStorage.getItem(TL_LRU_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter((id) => VIDEO_ID_RE.test(id)) : [];
    } catch {
      return [];
    }
  }

  writeTimelineLru(list) {
    try {
      localStorage.setItem(TL_LRU_KEY, JSON.stringify(list));
    } catch {
      // ignore storage errors
    }
  }

  touchTimelineLru(videoId) {
    if (!videoId || !VIDEO_ID_RE.test(videoId)) return;
    const list = this.readTimelineLru().filter((id) => id !== videoId);
    list.unshift(videoId);
    while (list.length > TL_LRU_MAX) {
      const evicted = list.pop();
      try { localStorage.removeItem(`${TL_STORAGE_PREFIX}${evicted}`); } catch { /* ignore */ }
    }
    this.writeTimelineLru(list);
  }

  saveTimelineToLocalStorage(videoId, payload) {
    if (!videoId || !VIDEO_ID_RE.test(videoId) || !payload?.segments?.length) return false;
    const serialized = JSON.stringify(payload);
    const key = `${TL_STORAGE_PREFIX}${videoId}`;
    try {
      localStorage.setItem(key, serialized);
      this.touchTimelineLru(videoId);
      return true;
    } catch {
      // Attempt LRU eviction once on quota pressure
      try {
        const list = this.readTimelineLru().filter((id) => id !== videoId);
        for (let i = 0; i < 5 && list.length; i += 1) {
          const evicted = list.pop();
          localStorage.removeItem(`${TL_STORAGE_PREFIX}${evicted}`);
        }
        this.writeTimelineLru(list);
        localStorage.setItem(key, serialized);
        this.touchTimelineLru(videoId);
        return true;
      } catch {
        return false;
      }
    }
  }

  loadTimelineFromLocalStorage(videoId) {
    if (!videoId || !VIDEO_ID_RE.test(videoId)) return null;
    try {
      const raw = localStorage.getItem(`${TL_STORAGE_PREFIX}${videoId}`);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || !Array.isArray(data.segments) || !data.segments.length) return null;
      this.touchTimelineLru(videoId);
      return data;
    } catch {
      return null;
    }
  }

  async fetchSavedTimeline(videoId) {
    if (!videoId) return null;
    this.lastLoadedSource = null;
    const apiBase = getTimelineApiBase();
    // Tier 1a: Shared server timeline API (quality-gated community cache)
    try {
      const apiRes = await fetch(`${apiBase}/api/chord-timeline/${encodeURIComponent(videoId)}`, { cache: 'no-store' });
      const contentType = apiRes.headers.get('content-type') || '';
      if (apiRes.ok && contentType.includes('json')) {
        const data = await apiRes.json();
        if (data && Array.isArray(data.segments) && data.segments.length) {
          this.lastLoadedSource = 'shared-server';
          return data;
        }
      }
    } catch {
      // fall through to static timelines/ folder
    }
    // Tier 1b: Static timelines/{id}.json fallback (GitHub Pages / static host)
    try {
      const res = await fetch(`./timelines/${videoId}.json`, { cache: 'no-store' });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('json')) {
        const data = await res.json();
        if (data && Array.isArray(data.segments) && data.segments.length) {
          this.lastLoadedSource = 'server';
          return data;
        }
      }
    } catch {
      // fall through to localStorage
    }
    // Tier 2: Browser localStorage LRU cache
    const cached = this.loadTimelineFromLocalStorage(videoId);
    if (cached) {
      this.lastLoadedSource = 'localStorage';
      return cached;
    }
    return null;
  }

  showVideo(videoId, title, uploader) {
    this.videoMeta = { id: videoId, title: title || `YouTube (${videoId})`, uploader: uploader || 'YouTube' };
    this.liveScanEndedForVideo = false;
    this.liveKnownSongDuration = 0;
    this.liveLastYtTime = -1;
    this.liveFrozenClockTicks = 0;
    this.liveLastGuardReason = null;
    this.mountYouTubePlayer(videoId);
    const titleEl = document.getElementById('yt-track-title');
    if (titleEl) {
      titleEl.textContent = uploader ? `${this.videoMeta.title} — ${uploader}` : this.videoMeta.title;
    }
  }

  applyTimeline(data, statusText) {
    const segments = (data.segments || []).map((seg) => reviveSegment(seg));
    const lastEnd = segments.length ? Number(segments[segments.length - 1].end) || 0 : 0;
    const keyChanges = Array.isArray(data.keyChanges) ? data.keyChanges : [];
    const hasSavedChroma = Array.isArray(data.chromaSummary)
      && data.chromaSummary.length === 12
      && data.chromaSummary.some((v) => Number(v) > 0);
    const chromaSummary = hasSavedChroma
      ? data.chromaSummary
      : computeChromaFromSegments(segments);
    const parsedBpm = Number(data.bpm);
    const hasBeatGrid = Number.isFinite(parsedBpm) && parsedBpm >= 40 && parsedBpm <= 240;
    const parsedFirstBeat = Number(data.firstBeatSec);
    const parsedBpb = Number(data.beatsPerBar);
    const neighborhood = buildKeyNeighborhood(data.keyId || 'C', data.focusMode || 'major');
    this.analysis = {
      keyId: data.keyId || '',
      focusMode: data.focusMode || 'major',
      baseKeyId: data.keyId || '',
      baseFocusMode: data.focusMode || 'major',
      activeModalOffset: neighborhood.initialOffset,
      keyConfidence: Number(data.keyConfidence || 0),
      keyLabel: data.keyLabel || data.keyId || 'Unknown',
      duration: Number(data.duration) || lastEnd,
      segments,
      keyChanges,
      chromaSummary,
      ...(data.tuning && typeof data.tuning === 'object' ? { tuning: data.tuning } : {}),
      ...(hasBeatGrid ? {
        bpm: Number(parsedBpm.toFixed(2)),
        firstBeatSec: Number.isFinite(parsedFirstBeat) && parsedFirstBeat >= 0 ? Number(parsedFirstBeat.toFixed(3)) : 0,
        beatsPerBar: Number.isInteger(parsedBpb) && parsedBpb >= 2 && parsedBpb <= 12 ? parsedBpb : 4,
      } : {}),
    };
    this.applyBeatAlignmentAndQuantization({ rerender: false });
    this.activeSegIdx = -1;
    this.activeNoChordKey = null;
    this.activeKeyChangeIdx = this.findKeyChangeIndex(0);
    this.lastUpcomingKey = null;
    this.lastCountdownText = '';
    this.playbackClock.reset(0);
    this.emitUpcomingChord(null);
    this.renderAnalysisSummary();
    this.renderTimeline();
    this.updateChromaBars(this.analysis.chromaSummary);
    this.setStatus(statusText, 'ready');
    const autoSync = document.getElementById('chk-yt-autosync');
    if (!autoSync || autoSync.checked) {
      if (this.analysis.keyId) {
        this.onKeyDetected?.(this.analysis.keyId, this.analysis.focusMode);
      }
    }
    this.updateSyncKeyButton();
    if (segments.length) {
      const firstStart = Number(segments[0].start) || 0;
      if (firstStart >= 1.5) {
        this.activateNoChord(segments[0], `Music at ${formatTime(firstStart)}`);
      } else {
        this.activateSegment(0);
      }
    }
    this.updateRibbonPosition(0);
    this.startSyncLoop();
  }

  findKeyChangeIndex(timeSec) {
    const kcs = this.analysis?.keyChanges;
    if (!Array.isArray(kcs) || !kcs.length) return -1;
    let idx = -1;
    for (let i = 0; i < kcs.length; i += 1) {
      if ((Number(kcs[i]?.time) || 0) <= timeSec) idx = i;
      else break;
    }
    return idx;
  }

  showModulationToast(message) {
    const toast = document.getElementById('yt-mod-toast');
    if (!toast || !message) return;
    if (this.modToastTimer) {
      clearTimeout(this.modToastTimer);
      this.modToastTimer = null;
    }
    if (this.modToastFadeTimer) {
      clearTimeout(this.modToastFadeTimer);
      this.modToastFadeTimer = null;
    }
    toast.textContent = message;
    toast.hidden = false;
    // Trigger CSS fade-in on next frame
    requestAnimationFrame(() => toast.classList.add('is-visible'));
    this.modToastTimer = setTimeout(() => {
      this.modToastTimer = null;
      toast.classList.remove('is-visible');
      this.modToastFadeTimer = setTimeout(() => {
        this.modToastFadeTimer = null;
        if (!toast.classList.contains('is-visible')) toast.hidden = true;
      }, 260);
    }, 3600);
  }

  emitUpcomingChord(chord) {
    const key = chord ? `${chord.id || chord.symbol || ''}:${chord.start ?? ''}` : null;
    if (key === this.lastUpcomingKey) return;
    this.lastUpcomingKey = key;
    this.onUpcomingChord?.(chord || null);
  }

  getBeatGrid() {
    const bpm = Number(this.analysis?.bpm);
    if (!Number.isFinite(bpm) || bpm <= 0) return null;
    const firstBeatSec = Number.isFinite(Number(this.analysis?.firstBeatSec))
      ? Math.max(0, Number(this.analysis.firstBeatSec))
      : 0;
    const beatsPerBar = Number.isInteger(this.analysis?.beatsPerBar)
      ? this.analysis.beatsPerBar
      : 4;
    const { time, playing } = this.getInterpolatedPlaybackTime();
    return {
      bpm,
      firstBeatSec,
      beatsPerBar,
      currentTimeSec: time,
      playing,
    };
  }

  timelinePayload(meta) {
    if (!this.analysis?.segments?.length) return null;
    const hasBpm = Number.isFinite(Number(this.analysis.bpm)) && Number(this.analysis.bpm) > 0;
    return {
      id: meta?.id || this.videoMeta?.id || '',
      title: meta?.title || this.videoMeta?.title || '',
      uploader: meta?.uploader || this.videoMeta?.uploader || '',
      duration: this.analysis.duration,
      keyId: this.analysis.keyId,
      focusMode: this.analysis.focusMode,
      keyLabel: this.analysis.keyLabel,
      keyConfidence: this.analysis.keyConfidence,
      ...(hasBpm ? {
        bpm: Number(this.analysis.bpm),
        firstBeatSec: Number.isFinite(Number(this.analysis.firstBeatSec)) ? Number(this.analysis.firstBeatSec) : 0,
        beatsPerBar: Number.isInteger(this.analysis.beatsPerBar) ? this.analysis.beatsPerBar : 4,
      } : {}),
      keyChanges: Array.isArray(this.analysis.keyChanges) ? this.analysis.keyChanges : [],
      ...(this.analysis.tuning?.warning && Number.isFinite(Number(this.analysis.tuning.cents))
        ? { tuning: this.analysis.tuning }
        : {}),
      chromaSummary: Array.isArray(this.analysis.chromaSummary)
        ? this.analysis.chromaSummary.map((v) => Math.round((Number(v) || 0) * 1000) / 1000)
        : undefined,
      segments: this.analysis.segments.map(serializeSegment),
    };
  }

  paintNoChord(nextSeg = null, label = 'NOW', subtitle = 'Quiet / No Chord') {
    const nowCard = document.getElementById('yt-now-chord');
    if (nowCard) {
      nowCard.className = 'yt-chord-display';
      this.applyUncertainCardUI(nowCard, null, null, false);
      nowCard.textContent = '';
      const lblEl = document.createElement('span');
      lblEl.className = 'yt-cd-label';
      lblEl.textContent = label;
      const symEl = document.createElement('strong');
      symEl.className = 'yt-cd-sym';
      symEl.textContent = 'N.C.';
      const tonesEl = document.createElement('span');
      tonesEl.className = 'yt-cd-tones';
      tonesEl.textContent = subtitle;
      nowCard.append(lblEl, symEl, tonesEl);
    }

    const nextCard = document.getElementById('yt-next-chord');
    if (nextCard) {
      if (nextSeg) {
        const hydratedNext = this.hydrateChord(nextSeg) || nextSeg;
        nextCard.className = `yt-chord-display yt-next func-${hydratedNext.func || 'tonic'}`;
        nextCard.textContent = '';
        const lblEl = document.createElement('span');
        lblEl.className = 'yt-cd-label';
        lblEl.textContent = 'NEXT';
        const countdownEl = document.createElement('span');
        countdownEl.className = 'yt-cd-countdown';
        countdownEl.hidden = true;
        this.lastCountdownText = '';
        const symEl = document.createElement('strong');
        symEl.className = 'yt-cd-sym';
        symEl.textContent = hydratedNext.symbol || '—';
        const timeEl = document.createElement('span');
        timeEl.className = 'yt-cd-tones';
        timeEl.textContent = formatTime(nextSeg.start);
        const nextDiagramMount = document.createElement('div');
        nextDiagramMount.className = 'yt-cd-diagram';
        nextCard.append(lblEl, countdownEl, symEl, timeEl, nextDiagramMount);
        this.applyUncertainCardUI(nextCard, lblEl, hydratedNext, false);
        if (hydratedNext.isPiano || (Array.isArray(hydratedNext.frets) && (hydratedNext.frets.length === 6 || hydratedNext.frets.length === 4))) {
          try {
            nextDiagramMount.appendChild(renderMiniChordSVG(hydratedNext));
          } catch {
            /* ignore diagram failures */
          }
        }
      } else {
        nextCard.className = 'yt-chord-display yt-next';
        this.applyUncertainCardUI(nextCard, null, null, false);
        nextCard.textContent = '';
        const lblEl = document.createElement('span');
        lblEl.className = 'yt-cd-label';
        lblEl.textContent = 'NEXT';
        const symEl = document.createElement('strong');
        symEl.className = 'yt-cd-sym';
        symEl.textContent = '—';
        nextCard.append(lblEl, symEl);
      }
    }

    const frame = document.getElementById('yt-player-frame');
    if (frame) {
      frame.classList.remove('func-tonic', 'func-predominant', 'func-dominant', 'is-synced');
    }
    document.querySelectorAll('.yt-seg-pill').forEach((el) => {
      el.classList.remove('is-current');
    });
  }

  activateNoChord(nextSeg = null, subtitle = 'Quiet / No Chord') {
    const key = `${nextSeg ? `${nextSeg.id || nextSeg.symbol}:${nextSeg.start}` : 'none'}:${subtitle}`;
    if (this.activeSegIdx === -2 && this.activeNoChordKey === key) return;
    this.activeSegIdx = -2;
    this.activeNoChordKey = key;
    this.paintNoChord(nextSeg, 'NOW', subtitle);
    this.onChordChange?.(null);
  }

  getScannerProfile() {
    return this.getChordOptions?.()?.instrument === 'bass' ? 'bass' : 'guitar';
  }

  getDisplayMode() {
    const el = typeof document !== 'undefined' ? document.getElementById('select-chord-detail') : null;
    const raw = el?.value ?? this.displayMode ?? 'detailed';
    if (raw === 'clean') return 'clean';
    if (raw === 'extended_pro' && !this.isProFeatureLocked?.('extendedChords')) return 'extended_pro';
    return 'detailed';
  }

  getGenreProfile() {
    const el = typeof document !== 'undefined' ? document.getElementById('select-genre-profile') : null;
    const raw = String(el?.value ?? this.genreProfile ?? 'auto');
    return (
      raw === 'rock_distorted'
      || raw === 'pop_acoustic'
      || raw === 'blues_classic'
      || raw === 'jazz_neo_soul'
    ) ? raw : 'auto';
  }

  applyUncertainCardUI(cardEl, labelEl, chord, showHintLine = false) {
    if (!cardEl) return;
    if (chord?.uncertain) {
      const tip = formatUncertaintyTooltip(chord);
      cardEl.classList.add('is-uncertain');
      if (cardEl.dataset) cardEl.dataset.uncertain = 'true';
      cardEl.title = tip;
      if (labelEl) {
        const badge = document.createElement('span');
        badge.className = 'yt-uncertain-badge';
        badge.textContent = '?';
        badge.title = tip;
        badge.setAttribute?.('aria-label', tip || 'Uncertain chord');
        labelEl.appendChild(badge);
      }
      if (showHintLine && chord.likelyDiatonic) {
        const hint = document.createElement('span');
        hint.className = 'yt-cd-uncertain';
        hint.textContent = `Likely ${chord.likelyDiatonic}`;
        cardEl.appendChild(hint);
      }
    } else {
      cardEl.classList?.remove?.('is-uncertain');
      if (cardEl.dataset) delete cardEl.dataset.uncertain;
      cardEl.title = '';
    }
  }

  paintNowChord(chord, label = 'NOW') {
    const nowCard = document.getElementById('yt-now-chord');
    if (!nowCard || !chord) return;
    nowCard.className = `yt-chord-display func-${chord.func || 'tonic'}`;
    nowCard.textContent = '';
    const lblEl = document.createElement('span');
    lblEl.className = 'yt-cd-label';
    lblEl.textContent = label;
    const symEl = document.createElement('strong');
    symEl.className = 'yt-cd-sym';
    symEl.textContent = chord.symbol || '—';
    const tonesEl = document.createElement('span');
    tonesEl.className = 'yt-cd-tones';
    const baseTones = (chord.chordToneNames || []).join(' · ');
    const capoNote = (chord.capo > 0 && chord.soundingSymbol && chord.soundingSymbol !== chord.symbol)
      ? `Capo ${chord.capo} · sounds ${chord.soundingSymbol}`
      : '';
    tonesEl.textContent = capoNote ? (baseTones ? `${capoNote} (${baseTones})` : capoNote) : baseTones;
    const diagramMount = document.createElement('div');
    diagramMount.className = 'yt-cd-diagram';
    nowCard.append(lblEl, symEl, tonesEl);
    this.applyUncertainCardUI(nowCard, lblEl, chord, true);
    nowCard.appendChild(diagramMount);
    if (chord.isPiano || (Array.isArray(chord.frets) && (chord.frets.length === 6 || chord.frets.length === 4))) {
      try {
        diagramMount.appendChild(renderMiniChordSVG(chord));
      } catch {
        /* ignore diagram failures — name/tones still useful */
      }
    }
  }

  hydrateChord(chord) {
    if (!chord) return null;
    const keyCtx = this.getCurrentKeyContext?.();
    const chordOpts = this.getChordOptions?.() || {};
    const hydrated = ensurePlayableChord(chord, keyCtx, chordOpts) || {
      ...chord,
      chordPcs: normalizeChordPcs(chord.chordPcs, chord.rootPc, chord.quality),
    };
    if (chord.uncertain) {
      hydrated.uncertain = true;
      if (chord.likelyDiatonic) hydrated.likelyDiatonic = chord.likelyDiatonic;
      if (chord.uncertainReason) hydrated.uncertainReason = chord.uncertainReason;
    }
    return hydrated;
  }

  /**
   * Append / extend a Live Tab chord into analysis.segments so the timeline
   * pills and Save Timeline JSON work without Local Audio.
   */
  recordLiveChordSegment(chord, timeSec, { deferDisplay = false } = {}) {
    if (!chord) return;
    const keyCtx = this.getCurrentKeyContext?.() || {};
    if (!this.analysis) {
      this.analysis = {
        keyId: keyCtx.key?.id || '',
        focusMode: keyCtx.focusMode || 'major',
        keyConfidence: 0,
        keyLabel: keyCtx.headline || keyCtx.key?.majorName || 'Live Tab',
        duration: 0,
        segments: [],
        chromaSummary: new Array(12).fill(0),
        source: 'live-tab',
      };
      this.activeSegIdx = -1;
    }
    const segs = this.analysis.segments;
    const last = segs[segs.length - 1];
    const t = Math.max(0, Number(timeSec) || 0);
    if (last && last.id === chord.id) {
      last.end = Math.max(last.end, t + 0.05);
      this.analysis.duration = Math.max(this.analysis.duration || 0, last.end);
      return;
    }
    if (last) last.end = Math.max(last.end, t);
    segs.push({
      ...chord,
      start: t,
      end: t + 0.25,
    });
    this.liveScanDirty = true;
    this.analysis.duration = Math.max(this.analysis.duration || 0, t + 0.25);
    this.renderTimeline();
    if (!deferDisplay) {
      this.activeSegIdx = segs.length - 1;
      document.querySelectorAll('.yt-seg-pill').forEach((el) => {
        const isCur = Number(el.dataset.segIdx) === this.activeSegIdx;
        el.classList.toggle('is-current', isCur);
      });
      this.updateRibbonPosition(t);
    }
  }

  downloadTimelineJson(metaOrBody) {
    // Estimate BPM + beat phase from Live Tab RMS envelope if not already populated (TODO #20)
    if (this.analysis
      && (!Number.isFinite(Number(this.analysis.bpm)) || Number(this.analysis.bpm) <= 0)
      && Array.isArray(this.liveRmsSamples) && this.liveRmsSamples.length >= 120) {
      const grid = estimateLiveBeatGrid(this.liveRmsSamples, 50);
      if (grid?.bpm) {
        this.analysis.bpm = grid.bpm;
        this.analysis.firstBeatSec = grid.firstBeatSec ?? 0;
        this.analysis.beatsPerBar = grid.beatsPerBar || 4;
        this.renderAnalysisSummary();
        this.renderBarRails();
      }
    }

    const body = (metaOrBody && Array.isArray(metaOrBody.segments))
      ? metaOrBody
      : this.timelinePayload(metaOrBody);
    if (!body?.segments?.length) return false;
    const filename = buildTimelineFilename(body);
    const blob = new Blob([`${JSON.stringify(body, null, 2)}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body?.appendChild(a);
    a.click();
    if (a.parentNode) a.parentNode.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return filename;
  }

  async persistTimeline(meta, opts = {}) {
    const {
      autoUpload = false,
      force = !autoUpload,
      source = autoUpload ? 'live-tab' : 'manual',
      downloadFallback = !autoUpload,
    } = opts;
    if (!this.analysis?.segments?.length) return { saved: null, localCached: false, downloaded: false };

    // Infer key from accumulated Live Tab chroma when keyConfidence is still 0
    if ((Number(this.analysis.keyConfidence) || 0) === 0 && this.liveChromaFrames > 0 && this.liveChromaAccum) {
      const avgChroma = Array.from(this.liveChromaAccum, (v) => v / this.liveChromaFrames);
      const maxVal = Math.max(...avgChroma, 1e-6);
      const normChroma = avgChroma.map((v) => v / maxVal);
      const detected = detectKeyFromChroma(normChroma);
      if (detected?.keyId) {
        const inferredConf = Math.max(0, Math.min(1, Number(detected.score ?? detected.confidence ?? 0)));
        const inferredLabel = detected.keyLabel
          || (Number.isFinite(detected.rootPc)
            ? `${NEUTRAL_PC_LABELS[detected.rootPc % 12]} ${detected.focusMode === 'minor' ? 'minor' : 'Major'}`
            : detected.keyId);
        this.analysis.keyId = detected.keyId;
        this.analysis.focusMode = detected.focusMode || 'major';
        this.analysis.baseKeyId = detected.keyId;
        this.analysis.baseFocusMode = detected.focusMode || 'major';
        this.analysis.baseKeyLabel = inferredLabel;
        this.analysis.keyLabel = inferredLabel;
        this.analysis.keyConfidence = inferredConf;
        this.analysis.chromaSummary = normChroma;
        this.renderAnalysisSummary();
        this.updateChromaBars(normChroma);
      }
    }

    // Estimate BPM + beat phase from Live Tab RMS envelope if not already populated (TODO #20)
    if ((!Number.isFinite(Number(this.analysis.bpm)) || Number(this.analysis.bpm) <= 0)
      && Array.isArray(this.liveRmsSamples) && this.liveRmsSamples.length >= 120) {
      const grid = estimateLiveBeatGrid(this.liveRmsSamples, 50);
      if (grid?.bpm) {
        this.analysis.bpm = grid.bpm;
        this.analysis.firstBeatSec = grid.firstBeatSec ?? 0;
        this.analysis.beatsPerBar = grid.beatsPerBar || 4;
        this.renderAnalysisSummary();
        this.renderBarRails();
      }
    }

    // Auto-clean transient flickers using inferred BPM + locked key (TODO #56)
    const cleaned = cleanTimelineSegments(this.analysis.segments.map(serializeSegment), {
      minDuration: 0.6,
      bpm: Number(this.analysis.bpm) || null,
      keyId: this.analysis.keyId || null,
      focusMode: this.analysis.focusMode || 'major',
    });
    if (Array.isArray(cleaned) && cleaned.length) {
      this.analysis.segments = cleaned.map((seg) => reviveSegment(seg));
      this.analysis.duration = Math.max(
        this.analysis.duration || 0,
        Number(this.analysis.segments[this.analysis.segments.length - 1].end) || 0
      );
      this.activeSegIdx = Math.min(this.activeSegIdx, this.analysis.segments.length - 1);
      this.renderTimeline();
      const { time: liveTime, playing: livePlaying } = this.getCurrentPlaybackTime();
      if (livePlaying || liveTime > 0) {
        this.updateRibbonPosition(liveTime);
      } else if (this.activeSegIdx >= 0) {
        this.updateRibbonPosition(this.analysis.segments[this.activeSegIdx].start);
      }
    }

    const body = this.timelinePayload(meta);
    if (!body?.segments?.length) return { saved: null, localCached: false, downloaded: false };

    // Tier 2: Save immediately to localStorage (40-song LRU) for instant static-host replay
    const localCached = Boolean(body.id && VIDEO_ID_RE.test(body.id) && this.saveTimelineToLocalStorage(body.id, body));

    // Tier 1: Attempt shared backend save (${apiBase}/api/chord-timeline) with quality gating
    let savedPath = null;
    let keptExisting = false;
    let serverScanCount = null;
    if (body.id && VIDEO_ID_RE.test(body.id)) {
      try {
        const apiBase = getTimelineApiBase();
        const res = await fetch(`${apiBase}/api/chord-timeline`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...body, autoUpload, force, source }),
        });
        const contentType = res.headers?.get?.('content-type') || '';
        if (res.ok && contentType.toLowerCase().includes('application/json')) {
          const saved = await res.json();
          if (saved?.accepted !== false) {
            savedPath = saved?.saved || null;
            keptExisting = Boolean(saved?.keptExisting);
            serverScanCount = Number.isFinite(Number(saved?.scanCount)) ? Number(saved.scanCount) : null;
          }
        }
      } catch {
        /* Static host cannot POST; fall through to download if manual save. */
      }
    }

    this.liveScanDirty = false;
    const downloadedName = (!savedPath && downloadFallback) ? this.downloadTimelineJson(body) : false;
    const downloaded = Boolean(downloadedName);
    if (savedPath) {
      const scansNote = serverScanCount && serverScanCount > 1 ? ` · ${serverScanCount} scans` : '';
      if (keptExisting) {
        this.setStatus(
          `☁ Community library already has a verified/higher-quality chart for this song${scansNote}${localCached ? ' (your scan is cached locally)' : ''}.`,
          'ready'
        );
      } else if (autoUpload) {
        this.setStatus(
          `☁ Shared! ${body.segments.length} chords auto-saved to the community library${scansNote} — everyone playing this song now gets them instantly.`,
          'ready'
        );
      } else {
        this.setStatus(
          `☁ Shared! ${body.segments.length} chords saved to the community library${scansNote}${localCached ? ' (also cached in browser)' : ''} — everyone playing this song now gets them instantly.`,
          'ready'
        );
      }
    } else if (downloaded) {
      const fname = typeof downloadedName === 'string' ? downloadedName : buildTimelineFilename(body);
      this.setStatus(
        `✓ Saved! ${localCached ? 'Cached in browser & d' : 'D'}ownloaded ${fname} (${body.segments.length} clean chords).`,
        'ready'
      );
    } else if (localCached) {
      this.setStatus(
        `✓ Auto-cached ${body.segments.length} clean chords in browser storage for instant replay.`,
        'ready'
      );
    }
    return { saved: savedPath, keptExisting, localCached, downloaded, filename: typeof downloadedName === 'string' ? downloadedName : null };
  }

  async autoShareSuccessfulScan() {
    if (!this.liveScanDirty || !this.analysis?.segments?.length) return false;
    if (!this.videoMeta?.id || !VIDEO_ID_RE.test(this.videoMeta.id)) return false;
    const segs = this.analysis.segments;
    const coverageSec = segs.reduce(
      (acc, s) => acc + Math.max(0, (Number(s.end) || 0) - (Number(s.start) || 0)),
      0,
    );
    if (segs.length < AUTO_SHARE_MIN_SEGMENTS || coverageSec < AUTO_SHARE_MIN_COVERAGE_SEC) {
      return false;
    }
    const result = await this.persistTimeline(this.videoMeta, {
      autoUpload: true,
      force: false,
      source: 'live-tab',
      downloadFallback: false,
    });
    return Boolean(result?.saved || result?.localCached);
  }

  hideSearchResults() {
    const box = document.getElementById('yt-search-results');
    if (box) {
      box.hidden = true;
      box.textContent = '';
    }
  }

  searchLocalCachedTimelines(query) {
    const q = (query || '').trim().toLowerCase();
    if (!q) return [];
    const matches = [];
    try {
      const ids = this.readTimelineLru();
      for (const vid of ids) {
        const raw = localStorage.getItem(`${TL_STORAGE_PREFIX}${vid}`);
        if (!raw) continue;
        const data = JSON.parse(raw);
        const hay = `${data.title || ''} ${data.uploader || ''} ${vid}`.toLowerCase();
        if (hay.includes(q)) {
          matches.push({
            id: vid,
            title: data.title || `YouTube (${vid})`,
            uploader: data.uploader || 'Browser Cache',
            durationText: data.duration ? formatTime(data.duration) : '',
            thumbnail: `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`,
            hasCachedTimeline: true,
            keyLabel: data.keyLabel || data.keyId || '',
            bpm: data.bpm || null,
          });
        }
      }
    } catch {
      // ignore storage errors
    }
    return matches;
  }

  renderSearchResults(query, items, source = 'youtube') {
    const box = document.getElementById('yt-search-results');
    if (!box) return;
    box.textContent = '';

    const head = document.createElement('div');
    head.className = 'yt-search-results-head';
    const headTitle = document.createElement('span');
    headTitle.textContent = items.length
      ? `Results for “${query}” — click a video to load`
      : `No live YouTube results found for “${query}”`;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn-mini yt-search-close';
    closeBtn.textContent = '✕';
    closeBtn.title = 'Close search results';
    closeBtn.addEventListener('click', () => this.hideSearchResults());
    head.append(headTitle, closeBtn);
    box.appendChild(head);

    if (items.length) {
      const list = document.createElement('div');
      list.className = 'yt-search-results-list';
      items.forEach((item) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'yt-search-result-item';
        row.setAttribute('role', 'option');

        const thumb = document.createElement('img');
        thumb.className = 'yt-sr-thumb';
        thumb.src = item.thumbnail || `https://i.ytimg.com/vi/${item.id}/mqdefault.jpg`;
        thumb.alt = '';
        thumb.loading = 'lazy';

        const meta = document.createElement('div');
        meta.className = 'yt-sr-meta';
        const titleEl = document.createElement('div');
        titleEl.className = 'yt-sr-title';
        titleEl.textContent = item.title || item.id;

        const subEl = document.createElement('div');
        subEl.className = 'yt-sr-sub';
        const subParts = [item.uploader || 'YouTube'];
        if (item.durationText) subParts.push(item.durationText);
        if (item.keyLabel) subParts.push(item.keyLabel);
        if (item.bpm) subParts.push(`${Math.round(Number(item.bpm))} BPM`);
        subEl.textContent = subParts.join(' · ');

        meta.append(titleEl, subEl);
        row.append(thumb, meta);

        if (item.hasCachedTimeline) {
          const badge = document.createElement('span');
          badge.className = 'yt-sr-cached-badge';
          badge.textContent = '⚡ Cached Chords';
          row.appendChild(badge);
        }

        row.addEventListener('click', () => {
          const input = document.getElementById('input-yt-query');
          if (input) input.value = item.id;
          this.hideSearchResults();
          this.loadAndAnalyze(item.id, { title: item.title, uploader: item.uploader });
        });
        list.appendChild(row);
      });
      box.appendChild(list);
    }

    // Always offer a direct YouTube fallback link (especially helpful on static hosts)
    const footer = document.createElement('div');
    footer.className = 'yt-search-results-foot';
    const extLink = document.createElement('a');
    extLink.className = 'yt-sr-ext-link';
    extLink.href = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
    extLink.target = '_blank';
    extLink.rel = 'noopener noreferrer';
    extLink.textContent = source === 'offline-fallback'
      ? `Open “${query}” on YouTube ↗ (then paste the video URL here)`
      : `See more results for “${query}” on YouTube ↗`;
    footer.appendChild(extLink);
    box.appendChild(footer);
    box.hidden = false;
  }

  async searchYouTube(query) {
    const q = (query || '').trim();
    if (!q) return;
    this.setStatus(`Searching YouTube for “${q}”…`, 'loading');
    const apiBase = getTimelineApiBase();
    const localMatches = this.searchLocalCachedTimelines(q);
    let serverResults = [];
    let source = 'offline-fallback';

    try {
      const res = await fetch(`${apiBase}/api/yt-search?q=${encodeURIComponent(q)}&limit=6`, { cache: 'no-store' });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('json')) {
        const data = await res.json();
        if (Array.isArray(data?.results)) {
          serverResults = data.results;
          source = data.source || 'youtube';
        }
      }
    } catch {
      // Static host or offline — fall back to local cache + direct YouTube link
    }

    const seen = new Set();
    const merged = [];
    for (const item of [...localMatches, ...serverResults]) {
      if (!item?.id || seen.has(item.id)) continue;
      seen.add(item.id);
      merged.push(item);
      if (merged.length >= 6) break;
    }

    this.renderSearchResults(q, merged, source);
    if (merged.length) {
      this.setStatus(`Found ${merged.length} video${merged.length === 1 ? '' : 's'} for “${q}” — click one to load the official embed.`, 'ready');
    } else {
      this.setStatus(`Couldn’t reach live search from this host — click the YouTube link below or paste any YouTube URL.`, 'idle');
    }
  }

  clearAnalysisUI({ preserveLiveCapture = false } = {}) {
    this.analysis = null;
    this.applyBeatAlignmentAndQuantization({ rerender: false });
    this.activeSegIdx = -1;
    this.activeNoChordKey = null;
    this.activeKeyChangeIdx = -1;
    this.lastUpcomingKey = null;
    this.lastCountdownText = '';
    this.ribbonLayout = [];
    this.ribbonTrackEl = null;
    this.ribbonRailsEl = null;
    this.ribbonNeedleEl = null;
    this.lastFilledSegIdx = -1;
    this.liveChordId = null;
    this.liveCandidateId = null;
    this.liveCandidateCount = 0;
    this.liveSilentFrames = 0;
    if (!preserveLiveCapture) {
      this.liveChromaAccum = null;
      this.liveTuningAccum = null;
      this.liveChromaFrames = 0;
      this.liveRmsSamples = [];
      this.liveScanDirty = false;
    }
    this.liveAutoKeyCandidate = null;
    this.liveAutoKeyLocked = false;
    this.playbackClock.reset(0);

    const badge = document.getElementById('yt-detected-key');
    if (badge) {
      badge.textContent = '';
      badge.hidden = true;
    }
    const tuningPill = document.getElementById('yt-tuning-pill');
    if (tuningPill) {
      tuningPill.textContent = '';
      tuningPill.hidden = true;
    }
    const genrePill = document.getElementById('yt-genre-pill');
    if (genrePill) {
      genrePill.textContent = '';
      genrePill.hidden = true;
    }
    const altMount = document.getElementById('yt-key-alternates');
    if (altMount) {
      altMount.textContent = '';
      altMount.hidden = true;
    }
    const syncBtn = document.getElementById('btn-yt-sync-key');
    if (syncBtn) syncBtn.hidden = true;

    this.renderTimeline();
    this.paintNoChord(null, 'NOW', 'No chord timeline loaded');
    this.updateChromaBars(new Array(12).fill(0));
    this.updateSpeedLabels();
    this.onChordChange?.(null);
    this.emitUpcomingChord(null);
  }

  hasActiveTabCapture() {
    if (!this.tabStream || !this.tabAnalyser) return false;
    const tracks = typeof this.tabStream.getAudioTracks === 'function'
      ? this.tabStream.getAudioTracks()
      : [];
    return tracks.some((t) => t && t.readyState === 'live');
  }

  resetLiveSessionForNewSong({ autoSharePrevious = true } = {}) {
    if (autoSharePrevious && this.liveScanDirty && this.analysis?.segments?.length) {
      try {
        const snap = this.timelinePayload();
        if (snap) this.saveTimelineToLocalCache?.(snap);
      } catch { /* ignore snapshot cache errors */ }
    }
    this.liveChordId = null;
    this.liveCandidateId = null;
    this.liveCandidateCount = 0;
    this.liveChordChangedAt = 0;
    this.liveSmoothedChroma = null;
    this.liveSilentFrames = 0;
    this.liveChromaAccum = new Float64Array(12);
    this.liveTuningAccum = { cosSum: 0, sinSum: 0, weightSum: 0, peakCount: 0 };
    this.liveChromaFrames = 0;
    this.liveRmsSamples = [];
    this.liveScanDirty = false;
    this.liveAutoKeyCandidate = null;
    this.liveAutoKeyLocked = false;
    this.liveCaptureStartedAt = this.tabCtx?.currentTime || 0;
  }

  evaluateLiveKeyUpdate(keyCtx) {
    if (!this.liveChromaAccum || this.liveChromaFrames < 18) return false;
    const avgC = Array.from(this.liveChromaAccum, (v) => v / this.liveChromaFrames);
    const detected = detectKeyFromChroma(avgC);
    if (!detected?.keyId || !Number.isFinite(detected.score) || detected.score < 0.55) return false;

    const detMode = detected.focusMode || 'major';
    if (
      this.liveAutoKeyCandidate
      && this.liveAutoKeyCandidate.keyId === detected.keyId
      && this.liveAutoKeyCandidate.focusMode === detMode
    ) {
      this.liveAutoKeyCandidate.count += 1;
    } else {
      this.liveAutoKeyCandidate = { keyId: detected.keyId, focusMode: detMode, count: 1 };
    }

    const confirmed = this.liveAutoKeyCandidate.count >= 2
      || (this.liveChromaFrames >= 24 && detected.score >= 0.62);
    if (!confirmed) return false;

    if (!this.analysis) {
      const nb = buildKeyNeighborhood(detected.keyId, detMode);
      const label = nb.steps?.[1]?.keyPair || detected.keyId;
      this.analysis = {
        keyId: detected.keyId,
        focusMode: detMode,
        baseKeyId: detected.keyId,
        baseFocusMode: detMode,
        baseKeyLabel: label,
        keyLabel: label,
        keyConfidence: Math.min(1, detected.score),
        activeModalOffset: nb.initialOffset,
        duration: 0,
        segments: [],
        keyChanges: [],
      };
    }

    const curKeyId = keyCtx?.key?.id;
    const curMode = keyCtx?.focusMode || 'major';
    const matchesCurrent = detected.keyId === curKeyId && detMode === curMode;
    const nextConf = Math.max(Number(this.analysis.keyConfidence) || 0, Math.min(1, detected.score));

    if (matchesCurrent) {
      this.analysis.keyConfidence = nextConf;
      this.renderAnalysisSummary();
      return false;
    }

    const autoSync = document.getElementById('chk-yt-autosync');
    if (autoSync && !autoSync.checked) return false;
    if (this.liveAutoKeyLocked) return false;

    const nb = buildKeyNeighborhood(detected.keyId, detMode);
    const label = nb.steps?.[1]?.keyPair || detected.keyId;
    this.analysis.keyId = detected.keyId;
    this.analysis.focusMode = detMode;
    this.analysis.baseKeyId = detected.keyId;
    this.analysis.baseFocusMode = detMode;
    this.analysis.baseKeyLabel = label;
    this.analysis.keyLabel = label;
    this.analysis.keyConfidence = nextConf;
    this.analysis.activeModalOffset = nb.initialOffset;
    this.liveAutoKeyLocked = true;
    this.onKeyDetected?.(detected.keyId, detMode);
    this.renderAnalysisSummary();
    this.updateSyncKeyButton();
    this.setStatus?.(
      `Live Tab Audio locked key: ${label} (${Math.round(nextConf * 100)}%).`,
      'ready'
    );
    return true;
  }

  /**
   * ToS-safe load: official YouTube embed + optional pre-saved chord JSON.
   * Accepts a full YouTube URL, 11-char video ID, OR a plain song/artist search query.
   */
  async loadAndAnalyze(query, hintMeta = null) {
    const q = (query || '').trim();
    if (!q) return;

    const directId = extractClientVideoId(q);
    if (!directId) {
      await this.searchYouTube(q);
      return;
    }

    this.hideSearchResults();
    const keepLiveCapture = this.hasActiveTabCapture();
    if (keepLiveCapture) {
      this.resetLiveSessionForNewSong({ autoSharePrevious: true });
    } else {
      this.stopTabCapture({ autoShare: false });
      this.liveChromaAccum = null;
      this.liveTuningAccum = null;
      this.liveChromaFrames = 0;
      this.liveScanDirty = false;
    }
    this.emitUpcomingChord(null);
    this.setStatus('Loading YouTube embed…', 'loading');

    const saved = await this.fetchSavedTimeline(directId);
    if (saved) {
      this.setLookaheadAutoOff(true);
      this.liveCapturePausedForSaved = keepLiveCapture;
      this.showLiveAudioPrompt(false);
      const originLabel = this.lastLoadedSource === 'shared-server'
        ? 'shared song library'
        : this.lastLoadedSource === 'localStorage'
          ? 'browser cache'
          : 'saved chord timeline';
      this.showVideo(saved.id || directId, saved.title || hintMeta?.title, saved.uploader || hintMeta?.uploader);
      this.applyTimeline(
        saved,
        `Loaded ${originLabel} (${saved.segments.length} chords). Official embed only — no YouTube audio downloaded.`
      );
      return;
    }

    this.clearAnalysisUI({ preserveLiveCapture: keepLiveCapture });
    this.setLookaheadAutoOff(false);
    this.liveCapturePausedForSaved = false;
    this.showVideo(directId, hintMeta?.title || `YouTube (${directId})`, hintMeta?.uploader || 'YouTube Embed');
    this.syncPlayheadUI();
    this.startSyncLoop();
    if (keepLiveCapture) {
      this.showLiveAudioPrompt(false);
      this.setStatus(
        'New song loaded — Live Tab Audio is still active! Press Play to scan chords automatically.',
        'ready'
      );
    } else {
      this.showLiveAudioPrompt(true);
      this.setStatus(
        'New song loaded — click “Share Tab Audio Now” (and turn ON “Also share tab audio”) while the video plays so the studio can scan the chords properly.',
        'ready'
      );
    }
  }

  /**
   * Client-side chord analysis for a local audio file the user provides.
   * If a YouTube ID is already loaded, the timeline is saved under that ID.
   */
  async loadLocalAudioFile(file) {
    if (!file) return;
    this.setLookaheadAutoOff(true);
    this.stopTabCapture();

    const keepEmbed = Boolean(this.videoMeta?.id && VIDEO_ID_RE.test(this.videoMeta.id));
    if (!keepEmbed) {
      if (this.ytPlayer) {
        try {
          if (typeof this.ytPlayer.destroy === 'function') this.ytPlayer.destroy();
        } catch { /* ignore */ }
        this.ytPlayer = null;
      }
      const mount = document.getElementById('yt-player-mount');
      if (mount) {
        mount.textContent = '';
        const placeholder = document.createElement('div');
        placeholder.className = 'yt-player-placeholder';
        placeholder.textContent = `Local Audio Loaded: ${file.name}`;
        mount.appendChild(placeholder);
      }
      const titleEl = document.getElementById('yt-track-title');
      if (titleEl) titleEl.textContent = file.name;
      this.videoMeta = {
        id: this.videoMeta?.id || '',
        title: file.name,
        uploader: 'Local Audio',
      };
    }

    this.setStatus(`Decoding "${file.name}" & detecting chords in-browser…`, 'loading');

    try {
      if (this.localAudioObjectUrl) {
        URL.revokeObjectURL(this.localAudioObjectUrl);
      }
      this.localAudioObjectUrl = URL.createObjectURL(file);

      const audioEl = document.getElementById('yt-fallback-audio');
      if (audioEl) {
        audioEl.src = this.localAudioObjectUrl;
        audioEl.onplay = () => {
          if (this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
            try { this.ytPlayer.pauseVideo(); } catch { /* ignore */ }
          }
          this.applyVolumeToPlayers();
          this.startSyncLoop();
        };
      }
      this.applyVolumeToPlayers();

      const arrBuf = await file.arrayBuffer();
      await this.decodeAndApplyAudio(arrBuf);
      await this.persistTimeline(this.videoMeta, { autoUpload: false, force: true, source: 'local-audio', downloadFallback: true });
    } catch (err) {
      this.setStatus(`Error decoding audio file: ${err?.message || 'Unsupported format.'}`, 'error');
    }
  }

  async saveCurrentTimeline() {
    if (!this.analysis?.segments?.length) {
      this.setStatus(
        'Need a chord timeline first — use Local Audio, or run Live Tab Audio long enough to capture chord changes, or Load a saved JSON.',
        'error'
      );
      return false;
    }
    const result = await this.persistTimeline(this.videoMeta, {
      autoUpload: false,
      force: true,
      source: 'manual',
      downloadFallback: true,
    });
    return Boolean(result.saved || result.localCached || result.downloaded);
  }

  async decodeAndApplyAudio(arrBuf) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const decodeCtx = new AudioCtx();
    let audioBuffer;
    try {
      audioBuffer = await decodeCtx.decodeAudioData(arrBuf);
    } finally {
      decodeCtx.close().catch(() => {});
    }

    this.analysis = analyzeAudioBuffer(audioBuffer, {
      vocalSuppression: this.vocalSuppressionEnabled,
      instrumentProfile: this.getScannerProfile(),
      displayMode: this.getDisplayMode(),
      genreProfile: this.getGenreProfile(),
    });
    if (this.analysis?.compositionStats && this.updateVocalBadge) {
      const cs = this.analysis.compositionStats;
      const modeTxt = !cs.vocalSuppression
        ? 'Composition Focus: OFF (Full Mix)'
        : cs.stereoTrack
          ? `Stereo Composition Focus (Side/Mid ${Math.round(cs.meanSideRatio * 100)}% · ${cs.soloVocalRejectedFrames} solo-vocal frames filtered)`
          : `Mono Composition Focus (${cs.soloVocalRejectedFrames} solo-vocal frames filtered)`;
      this.updateVocalBadge(modeTxt);
    }
    if (this.analysis) {
      const neighborhood = buildKeyNeighborhood(this.analysis.keyId || 'C', this.analysis.focusMode || 'major');
      this.analysis.baseKeyId = this.analysis.keyId;
      this.analysis.baseFocusMode = this.analysis.focusMode || 'major';
      this.analysis.activeModalOffset = neighborhood.initialOffset;
    }
    this.applyBeatAlignmentAndQuantization({ rerender: false });
    this.activeSegIdx = -1;
    this.activeNoChordKey = null;
    this.activeKeyChangeIdx = this.findKeyChangeIndex(0);
    this.lastUpcomingKey = null;
    this.lastCountdownText = '';
    this.playbackClock.reset(0);
    this.emitUpcomingChord(null);

    this.renderAnalysisSummary();
    this.renderTimeline();
    this.updateChromaBars(this.analysis.chromaSummary);
    const modCount = Array.isArray(this.analysis.keyChanges) ? Math.max(0, this.analysis.keyChanges.length - 1) : 0;
    const modNote = modCount > 0 ? ` · ${modCount} modulation${modCount > 1 ? 's' : ''}` : '';
    this.setStatus(
      `Analyzed ${this.analysis.segments.length} chord changes (${formatTime(this.analysis.duration)}${modNote}) · Click play or any chord below!`,
      'ready'
    );

    const autoSync = document.getElementById('chk-yt-autosync');
    if (!autoSync || autoSync.checked) {
      if (this.analysis.keyId) {
        this.onKeyDetected?.(this.analysis.keyId, this.analysis.focusMode);
      }
    }
    this.updateSyncKeyButton();

    if (this.analysis.segments.length) {
      const firstStart = Number(this.analysis.segments[0].start) || 0;
      if (firstStart >= 1.5) {
        this.activateNoChord(this.analysis.segments[0], `Music at ${formatTime(firstStart)}`);
      } else {
        this.activateSegment(0);
      }
    }
    this.updateRibbonPosition(0);
    this.syncPlayheadUI();
  }

  getSongActiveKey() {
    if (!this.analysis) return null;
    const keyId = String(this.analysis.baseKeyId || this.analysis.keyId || '').trim();
    if (!keyId) return null;
    const focusMode = this.analysis.baseFocusMode || this.analysis.focusMode || 'major';
    const label = this.analysis.baseKeyLabel || this.analysis.keyLabel || keyId;
    return { keyId, focusMode, label };
  }

  updateSyncKeyButton(studioKeyId = null, studioFocusMode = null) {
    const syncBtn = document.getElementById('btn-yt-sync-key');
    if (!syncBtn) return;
    const songKey = this.getSongActiveKey();
    if (!songKey) {
      syncBtn.hidden = true;
      return;
    }
    const ctx = this.getCurrentKeyContext?.();
    const curKeyId = studioKeyId ?? ctx?.key?.id ?? '';
    const curFocusMode = studioFocusMode ?? ctx?.focusMode ?? 'major';
    const matchesSong = Boolean(curKeyId)
      && curKeyId === songKey.keyId
      && curFocusMode === songKey.focusMode;
    syncBtn.hidden = matchesSong;
    if (!matchesSong) {
      syncBtn.textContent = `↩ Snap to Song Key (${songKey.label})`;
      syncBtn.title = `Snap the studio fretboard back to this song's active key (${songKey.label})`;
    }
  }

  resetModalOffset() {
    if (!this.analysis) return;
    const songKey = this.getSongActiveKey();
    const { initialOffset } = songKey
      ? buildKeyNeighborhood(songKey.keyId, songKey.focusMode)
      : { initialOffset: 0 };
    this.analysis.activeModalOffset = initialOffset;
    this.renderAnalysisSummary();
  }

  renderTuningBadge() {
    const pill = document.getElementById('yt-tuning-pill');
    if (!pill) return;
    const info = formatTuningWarning(this.analysis?.tuning);
    if (info) {
      pill.textContent = info.text;
      pill.title = info.title;
      pill.setAttribute?.('aria-label', info.title);
      pill.hidden = false;
    } else {
      pill.textContent = '';
      pill.hidden = true;
    }
  }

  renderGenrePill() {
    const pill = typeof document !== 'undefined' ? document.getElementById('yt-genre-pill') : null;
    if (!pill) return;
    const cs = this.analysis?.compositionStats;
    const distortionScore = Number(cs?.distortionScore);
    const activeProfile = String(cs?.activeGenreProfile || '');
    const isDistorted = activeProfile === 'rock_distorted'
      || (Number.isFinite(distortionScore) && distortionScore >= 0.55);
    if (isDistorted) {
      const pct = Number.isFinite(distortionScore) ? ` (${Math.round(distortionScore * 100)}% distortion)` : '';
      const tip = `Rock / distorted guitar profile active — overtone attenuation and power chord (5) detection enabled${pct}`;
      pill.textContent = '⚡ Distorted / 5 Chords';
      pill.title = tip;
      pill.setAttribute?.('aria-label', tip);
      pill.hidden = false;
    } else if (activeProfile === 'hip_hop_rap' || this.getGenreProfile() === 'hip_hop_rap') {
      const tip = 'Hip-Hop / Rap loop profile active — favors repeating minor vamps and jazzy 7ths while blocking false 5 chords on 808 sub-bass';
      pill.textContent = '🔁 Hip-Hop / Loop';
      pill.title = tip;
      pill.setAttribute?.('aria-label', tip);
      pill.hidden = false;
    } else {
      pill.textContent = '';
      pill.hidden = true;
    }
  }

  renderAnalysisSummary() {
    const badge = document.getElementById('yt-detected-key');
    const altMount = document.getElementById('yt-key-alternates');
    if (!this.analysis) return;

    if (badge) {
      const pct = Math.round((this.analysis.keyConfidence || 0) * 100);
      const baseBpm = Number(this.analysis.bpm);
      const activeRate = Number.isFinite(this.effectiveYtRate) && this.effectiveYtRate > 0
        ? this.effectiveYtRate
        : this.playbackRate;
      let bpmTag = '';
      if (Number.isFinite(baseBpm) && baseBpm > 0) {
        bpmTag = Math.abs(activeRate - 1) > 0.02
          ? ` · ${Math.round(baseBpm)} BPM (${Math.round(baseBpm * activeRate)} @ ${activeRate.toFixed(2)}×)`
          : ` · ${Math.round(baseBpm)} BPM`;
      }
      badge.textContent = pct > 0
        ? `Detected Key: ${this.analysis.keyLabel} (${pct}%)${bpmTag}`
        : `Detected Key: ${this.analysis.keyLabel}${bpmTag}`;
      badge.hidden = false;
    }
    this.renderTuningBadge();
    this.renderGenrePill();
    this.updateSpeedLabels();
    this.updateSyncKeyButton();

    if (altMount) {
      const anchorKeyId = this.analysis.baseKeyId || this.analysis.keyId;
      const anchorFocusMode = this.analysis.baseFocusMode || this.analysis.focusMode || 'major';
      const { steps, initialOffset } = anchorKeyId
        ? buildKeyNeighborhood(anchorKeyId, anchorFocusMode)
        : { steps: [], initialOffset: 0 };
      if (typeof this.analysis.activeModalOffset !== 'number') {
        this.analysis.activeModalOffset = initialOffset;
      }
      altMount.textContent = '';
      if (steps.length) {
        const lbl = document.createElement('span');
        lbl.className = 'yt-alt-label';
        lbl.textContent = 'Nearby keys / modes:';
        altMount.appendChild(lbl);
        const lockAdvModes = this.isProFeatureLocked('advancedModes');
        steps.forEach((step) => {
          const isActive = step.offset === this.analysis.activeModalOffset;
          const isLockedStep = lockAdvModes && step.offset !== 0;
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = `yt-key-alt-chip${isActive ? ' is-active' : ''}${isLockedStep ? ' is-pro-locked' : ''}`;
          btn.dataset.modalOffset = String(step.offset);
          btn.setAttribute('aria-pressed', String(isActive));
          btn.textContent = isLockedStep ? `🔒 ${step.label}` : step.label;
          btn.title = step.tooltip || step.label;
          btn.addEventListener('click', () => {
            if (isLockedStep) {
              this.openProPaywallModal('±1 Modal Brightness Dial (Mixolydian / Phrygian / Lydian / Dorian)');
              return;
            }
            this.analysis.activeModalOffset = step.offset;
            this.onKeyDetected?.(step.keyId, step.focusMode, { modalOffset: step.offset });
            this.renderAnalysisSummary();
          });
          altMount.appendChild(btn);
        });
        altMount.hidden = false;
      } else {
        altMount.hidden = true;
      }
    }
  }

  renderBarRails() {
    const mount = document.getElementById('yt-timeline');
    if (this.ribbonRailsEl && this.ribbonRailsEl.parentNode) {
      this.ribbonRailsEl.parentNode.removeChild(this.ribbonRailsEl);
    }
    this.ribbonRailsEl = null;

    if (!mount || !this.ribbonTrackEl || !this.ribbonLayout.length) {
      mount?.classList.remove('has-bar-rails');
      return;
    }

    const ticks = computeBarRails(this.analysis, this.ribbonLayout);
    if (!ticks.length) {
      mount.classList.remove('has-bar-rails');
      return;
    }

    mount.classList.add('has-bar-rails');
    const railsLayer = document.createElement('div');
    railsLayer.className = 'yt-bar-rails';
    railsLayer.setAttribute('aria-hidden', 'true');

    ticks.forEach((tick) => {
      const marker = document.createElement('span');
      marker.className = tick.isDownbeat ? 'yt-bar-line' : 'yt-beat-tick';
      marker.style.left = `${tick.x}px`;
      marker.dataset.bar = String(tick.barNumber);
      marker.dataset.beat = String(tick.beatInBar);
      if (tick.isDownbeat) {
        const badge = document.createElement('span');
        badge.className = 'yt-bar-num';
        badge.textContent = String(tick.barNumber);
        marker.appendChild(badge);
      }
      railsLayer.appendChild(marker);
    });

    this.ribbonTrackEl.appendChild(railsLayer);
    this.ribbonRailsEl = railsLayer;
  }

  renderTimeline() {
    const mount = document.getElementById('yt-timeline');
    if (!mount) return;
    mount.innerHTML = '';
    mount.classList.remove('has-bar-rails');
    this.ribbonLayout = [];
    this.ribbonTrackEl = null;
    this.ribbonRailsEl = null;
    this.ribbonNeedleEl = null;
    this.lastFilledSegIdx = -1;

    if (!this.analysis?.segments?.length) {
      const empty = document.createElement('span');
      empty.className = 'yt-timeline-empty';
      empty.textContent = 'Detected color-coded chords will appear here after analysis — click any chord to seek & solo over it.';
      mount.appendChild(empty);
      return;
    }

    const needle = document.createElement('div');
    needle.className = 'yt-ribbon-needle';
    needle.setAttribute('aria-hidden', 'true');
    mount.appendChild(needle);
    this.ribbonNeedleEl = needle;

    const track = document.createElement('div');
    track.className = 'yt-ribbon-track';
    mount.appendChild(track);
    this.ribbonTrackEl = track;

    let cursorX = 0;
    this.analysis.segments.forEach((rawSeg, idx) => {
      const seg = this.hydrateChord(rawSeg) || rawSeg;
      const start = Math.max(0, Number(rawSeg.start) || 0);
      const end = Math.max(start + 0.05, Number(rawSeg.end) || start + 0.05);
      const dur = end - start;
      const width = Math.max(RIBBON_MIN_BLOCK_PX, Math.round(dur * RIBBON_PX_PER_SEC));

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `yt-ribbon-block yt-seg-pill func-${seg.func || 'tonic'}`;
      btn.dataset.segIdx = String(idx);
      btn.style.width = `${width}px`;
      const fillEl = document.createElement('span');
      fillEl.className = 'yt-ribbon-fill';
      fillEl.setAttribute('aria-hidden', 'true');
      const symSpan = document.createElement('span');
      symSpan.className = 'yt-seg-sym';
      symSpan.textContent = seg.symbol;
      const metaSpan = document.createElement('span');
      metaSpan.className = 'yt-seg-meta';
      const showRoman = width >= 96 && seg.roman && seg.roman !== 'chr';
      metaSpan.textContent = showRoman ? `${seg.roman} ${formatTime(start)}` : formatTime(start);
      btn.append(fillEl, symSpan);
      const uncertainTip = formatUncertaintyTooltip(seg);
      if (seg.uncertain) {
        btn.classList.add('is-uncertain');
        if (btn.dataset) btn.dataset.uncertain = 'true';
        const qBadge = document.createElement('span');
        qBadge.className = 'yt-uncertain-badge';
        qBadge.textContent = '?';
        qBadge.title = uncertainTip;
        qBadge.setAttribute?.('aria-label', uncertainTip || 'Uncertain chord');
        btn.appendChild(qBadge);
      }
      btn.appendChild(metaSpan);
      const romanHint = seg.roman && seg.roman !== 'chr' ? ` · ${seg.roman}` : '';
      const capoHint = (seg.capo > 0 && seg.soundingSymbol && seg.soundingSymbol !== seg.symbol)
        ? ` [Capo ${seg.capo}, sounds ${seg.soundingSymbol}]`
        : '';
      const baseTitle = `${seg.symbol}${capoHint}${romanHint} (${formatTime(start)} – ${formatTime(end)}) — Click to seek & target on fretboard`;
      btn.title = uncertainTip ? `${baseTitle} · ${uncertainTip}` : baseTitle;
      btn.addEventListener('click', () => {
        this.seekTo(start);
        this.activateSegment(idx);
        this.updateRibbonPosition(start);
      });
      track.appendChild(btn);

      this.ribbonLayout.push({ start, end, x: cursorX, width, el: btn, fillEl });
      cursorX += width + RIBBON_GAP_PX;
    });

    // Calibrate layout coordinates against rendered DOM positions to eliminate sub-pixel / DPI zoom drift
    this.syncRibbonLayoutFromDOM();
    this.renderBarRails();

    const { time: nowTime, playing: nowPlaying } = this.getCurrentPlaybackTime();
    const curSeg = this.analysis.segments[this.activeSegIdx];
    const initialRibbonSec = (nowPlaying || nowTime > 0) ? nowTime : (curSeg ? curSeg.start : 0);
    this.updateRibbonPosition(initialRibbonSec);
  }

  /**
   * Measure actual rendered offsetLeft/offsetWidth of each chord block when visible in the DOM
   * so browser DPI scaling (110%/125%/150%), border rounding, or fullscreen font changes never
   * accumulate horizontal pixel drift over long songs. Returns true if any coordinate updated.
   */
  syncRibbonLayoutFromDOM() {
    if (!this.ribbonTrackEl || !this.ribbonLayout.length) return false;
    let changed = false;
    for (let i = 0; i < this.ribbonLayout.length; i += 1) {
      const item = this.ribbonLayout[i];
      const el = item?.el;
      if (!el) continue;
      const domW = Number(el.offsetWidth);
      const domX = Number(el.offsetLeft);
      if (Number.isFinite(domW) && domW > 0 && Number.isFinite(domX) && domX >= 0) {
        if (Math.abs(item.x - domX) > 0.25 || Math.abs(item.width - domW) > 0.25) {
          item.x = domX;
          item.width = domW;
          changed = true;
        }
      }
    }
    return changed;
  }

  getNeedleOffsetPx() {
    const domOffset = Number(this.ribbonNeedleEl?.offsetLeft);
    if (Number.isFinite(domOffset) && domOffset > 0) return domOffset;
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const mount = document.getElementById('yt-timeline');
      if (mount) {
        const cssVar = parseFloat(window.getComputedStyle(mount).getPropertyValue('--yt-needle-x'));
        if (Number.isFinite(cssVar) && cssVar > 0) return cssVar;
      }
    }
    return RIBBON_PLAYHEAD_OFFSET_PX;
  }

  updateRibbonPosition(timeSec) {
    if (!this.ribbonTrackEl || !this.ribbonLayout.length) return;
    const needleOffset = this.getNeedleOffsetPx();
    const state = computeRibbonScrollState(timeSec, this.ribbonLayout, needleOffset);
    if (!state) return;

    this.ribbonTrackEl.style.transform = `translate3d(${state.tx.toFixed(2)}px, 0, 0)`;

    const active = this.ribbonLayout[state.activeIdx];
    if (this.lastFilledSegIdx >= 0 && this.lastFilledSegIdx !== state.activeIdx) {
      const prev = this.ribbonLayout[this.lastFilledSegIdx];
      if (prev?.fillEl) prev.fillEl.style.transform = 'scaleX(0)';
    }
    if (active?.fillEl) {
      active.fillEl.style.transform = `scaleX(${state.fillRemaining.toFixed(3)})`;
    }
    this.lastFilledSegIdx = state.activeIdx;
  }

  getEffectiveDuration() {
    const audioEl = document.getElementById('yt-fallback-audio');
    const audioDur = audioEl && audioEl.src && Number.isFinite(audioEl.duration) && audioEl.duration > 0
      ? audioEl.duration
      : 0;
    if (audioEl && !audioEl.paused && audioDur > 0) {
      return audioDur;
    }
    let ytDur = 0;
    if (this.ytPlayer && typeof this.ytPlayer.getDuration === 'function') {
      try {
        const d = Number(this.ytPlayer.getDuration());
        if (Number.isFinite(d) && d > 0) ytDur = d;
      } catch {
        ytDur = 0;
      }
    }
    const analysisDur = Number(this.analysis?.duration) || 0;
    return Math.max(ytDur, analysisDur, audioDur);
  }

  seekTo(seconds) {
    const targetSec = Math.max(0, Number(seconds) || 0);
    const audioEl = document.getElementById('yt-fallback-audio');
    const ytPlaying = this.ytPlayer && typeof this.ytPlayer.getPlayerState === 'function' && this.ytPlayer.getPlayerState() === 1;

    this.playbackClock.beginSeek(targetSec, performance.now(), 900);

    if (audioEl && (!audioEl.paused || (!this.ytPlayer && audioEl.src))) {
      audioEl.currentTime = targetSec;
    } else if (this.ytPlayer && typeof this.ytPlayer.seekTo === 'function') {
      try {
        this.ytPlayer.seekTo(targetSec, true);
        if (!ytPlaying && typeof this.ytPlayer.playVideo === 'function') {
          this.ytPlayer.playVideo();
        }
      } catch {
        if (audioEl) audioEl.currentTime = targetSec;
      }
    } else if (audioEl) {
      audioEl.currentTime = targetSec;
    }

    // Immediately reflect seek target on chord cards, ribbon, slider, and time readout
    if (this.analysis?.segments?.length) {
      const segs = this.analysis.segments;
      const idx = segs.findIndex((s) => targetSec >= s.start && targetSec < s.end);
      if (idx >= 0) {
        this.activateSegment(idx);
      } else if (targetSec < segs[0].start && segs[0].start >= 1.5) {
        this.activateNoChord(segs[0], `Music at ${formatTime(segs[0].start)}`);
      }
      this.updateRibbonPosition(targetSec);
    }
    this.syncPlayheadUI();
    this.startSyncLoop();
  }

  getCurrentPlaybackTime() {
    const audioEl = document.getElementById('yt-fallback-audio');
    if (audioEl && !audioEl.paused && !Number.isNaN(audioEl.currentTime)) {
      return { time: audioEl.currentTime, playing: true, buffering: false, source: 'audio' };
    }
    if (this.ytPlayer && typeof this.ytPlayer.getCurrentTime === 'function') {
      try {
        const st = typeof this.ytPlayer.getPlayerState === 'function' ? this.ytPlayer.getPlayerState() : -1;
        // Keep effectiveYtRate synced even if user changed speed inside YouTube's own gear menu
        if (!this.rateVerifyTimer && typeof this.ytPlayer.getPlaybackRate === 'function') {
          const liveRate = Number(this.ytPlayer.getPlaybackRate());
          if (Number.isFinite(liveRate) && liveRate > 0 && Math.abs(liveRate - this.effectiveYtRate) > 0.01) {
            this.effectiveYtRate = liveRate;
            this.playbackClock?.setRate?.(liveRate, typeof performance !== 'undefined' ? performance.now() : Date.now());
          }
        }
        return {
          time: this.ytPlayer.getCurrentTime() || 0,
          playing: st === 1,
          buffering: st === 3,
          source: 'youtube',
        };
      } catch {
        return { time: 0, playing: false, buffering: false, source: 'youtube' };
      }
    }
    return {
      time: audioEl ? audioEl.currentTime || 0 : 0,
      playing: false,
      buffering: false,
      source: 'none',
    };
  }

  getInterpolatedPlaybackTime() {
    const { time, playing, buffering, source } = this.getCurrentPlaybackTime();
    const now = performance.now();
    if (source === 'audio') {
      this.playbackClock.reset(time);
      return { time, playing: true, buffering: false };
    }
    const ytRate = Number.isFinite(this.effectiveYtRate) ? this.effectiveYtRate : this.playbackRate;
    const smoothed = this.playbackClock.sample(time, now, playing, ytRate);
    const dur = this.getEffectiveDuration();
    const clamped = dur > 0 ? Math.min(dur, smoothed) : smoothed;
    return { time: clamped, playing, buffering };
  }

  refreshActiveChordForDifficulty() {
    if (!this.analysis?.segments?.length) return;
    // Re-render timeline ribbon so capo-transposed / difficulty-voiced chord names update immediately
    this.renderTimeline();
    const { time, playing } = this.getCurrentPlaybackTime();
    const safeTime = Number.isFinite(time) && time >= 0 ? time : 0;
    this.updateRibbonPosition(safeTime);
    this.lastUpcomingKey = null;
    this.lastCountdownText = '';
    if (this.activeSegIdx >= 0 && this.analysis.segments[this.activeSegIdx]) {
      const idx = this.activeSegIdx;
      this.activeSegIdx = -1;
      this.activateSegment(idx);
      const nextSeg = this.analysis.segments[idx + 1] || null;
      const ghostRate = Number.isFinite(this.effectiveYtRate) && this.effectiveYtRate > 0
        ? this.effectiveYtRate
        : this.playbackRate;
      if (playing && nextSeg && nextSeg.start - safeTime <= 1.0 * ghostRate && nextSeg.start - safeTime >= 0) {
        const hydratedNext = this.hydrateChord(nextSeg) || nextSeg;
        this.emitUpcomingChord({ ...nextSeg, ...hydratedNext, start: nextSeg.start, end: nextSeg.end });
      } else {
        this.emitUpcomingChord(null);
      }
    } else if (this.activeSegIdx === -2) {
      // Re-render NEXT preview diagram & symbol using the true upcoming segment at current playback time
      this.activeNoChordKey = null;
      const segs = this.analysis.segments;
      const upcoming = segs.find((s) => s.start > safeTime) || null;
      const subtitle = upcoming
        ? (upcoming === segs[0] ? `Music at ${formatTime(upcoming.start)}` : `Next at ${formatTime(upcoming.start)}`)
        : 'Outro / No Chord';
      this.activateNoChord(upcoming, subtitle);
      const ghostRate = Number.isFinite(this.effectiveYtRate) && this.effectiveYtRate > 0
        ? this.effectiveYtRate
        : this.playbackRate;
      if (playing && upcoming && upcoming.start - safeTime <= 1.0 * ghostRate && upcoming.start - safeTime >= 0) {
        const hydratedNext = this.hydrateChord(upcoming) || upcoming;
        this.emitUpcomingChord({ ...upcoming, ...hydratedNext, start: upcoming.start, end: upcoming.end });
      } else {
        this.emitUpcomingChord(null);
      }
    }
  }

  activateSegment(idx) {
    if (!this.analysis || !this.analysis.segments[idx]) return;
    if (this.activeSegIdx === idx) return;
    this.activeSegIdx = idx;
    this.activeNoChordKey = null;

    const rawSeg = this.analysis.segments[idx];
    const seg = this.hydrateChord(rawSeg) || rawSeg;
    const hydratedSeg = { ...rawSeg, ...seg, start: rawSeg.start, end: rawSeg.end };
    const nextSeg = this.analysis.segments[idx + 1] || null;

    const nextCard = document.getElementById('yt-next-chord');
    const frame = document.getElementById('yt-player-frame');

    if (frame) {
      frame.classList.remove('func-tonic', 'func-predominant', 'func-dominant');
      frame.classList.add(`func-${hydratedSeg.func}`, 'is-synced');
    }

    this.paintNowChord(hydratedSeg, 'NOW');
    if (nextCard) {
      if (nextSeg) {
        const hydratedNext = this.hydrateChord(nextSeg) || nextSeg;
        nextCard.className = `yt-chord-display yt-next func-${hydratedNext.func || 'tonic'}`;
        nextCard.textContent = '';
        const lblEl = document.createElement('span');
        lblEl.className = 'yt-cd-label';
        lblEl.textContent = 'NEXT';
        const countdownEl = document.createElement('span');
        countdownEl.className = 'yt-cd-countdown';
        countdownEl.hidden = true;
        this.lastCountdownText = '';
        const symEl = document.createElement('strong');
        symEl.className = 'yt-cd-sym';
        symEl.textContent = hydratedNext.symbol || '—';
        const timeEl = document.createElement('span');
        timeEl.className = 'yt-cd-tones';
        timeEl.textContent = formatTime(nextSeg.start);
        const nextDiagramMount = document.createElement('div');
        nextDiagramMount.className = 'yt-cd-diagram';
        nextCard.append(lblEl, countdownEl, symEl, timeEl, nextDiagramMount);
        this.applyUncertainCardUI(nextCard, lblEl, hydratedNext, false);
        if (hydratedNext.isPiano || (Array.isArray(hydratedNext.frets) && (hydratedNext.frets.length === 6 || hydratedNext.frets.length === 4))) {
          try {
            nextDiagramMount.appendChild(renderMiniChordSVG(hydratedNext));
          } catch {
            /* ignore diagram failures */
          }
        }
      } else {
        nextCard.className = 'yt-chord-display yt-next';
        this.applyUncertainCardUI(nextCard, null, null, false);
        nextCard.textContent = '';
        const lblEl = document.createElement('span');
        lblEl.className = 'yt-cd-label';
        lblEl.textContent = 'NEXT';
        const symEl = document.createElement('strong');
        symEl.className = 'yt-cd-sym';
        symEl.textContent = '—';
        nextCard.append(lblEl, symEl);
      }
    }

    document.querySelectorAll('.yt-seg-pill').forEach((el) => {
      const isCur = Number(el.dataset.segIdx) === idx;
      el.classList.toggle('is-current', isCur);
    });

    this.onChordChange?.(hydratedSeg);
  }

  syncPlayheadUI() {
    const audioEl = document.getElementById('yt-fallback-audio');
    const hasMedia = Boolean(this.ytPlayer || (audioEl && audioEl.src) || this.analysis?.segments?.length);
    if (!hasMedia) return { playing: false, buffering: false };

    const { time, playing, buffering } = this.getInterpolatedPlaybackTime();
    const duration = this.getEffectiveDuration();
    const timeEl = document.getElementById('yt-playhead-time');
    const playBtn = document.getElementById('btn-deck-play');
    const seekInput = document.getElementById('input-deck-seek');
    if (timeEl && !this.isSeeking) {
      timeEl.textContent = `${formatTime(time)} / ${formatTime(duration)}`;
    }
    if (playBtn) {
      if (this.pendingPlay || buffering) {
        playBtn.textContent = '⏳';
      } else {
        playBtn.textContent = playing ? '⏸' : '▶';
      }
    }
    const stagePlayBtn = document.getElementById('btn-stage-play');
    if (stagePlayBtn) {
      if (this.pendingPlay || buffering) {
        stagePlayBtn.textContent = '⏳ Loading…';
      } else {
        stagePlayBtn.textContent = playing ? '⏸ Pause' : '▶ Play';
      }
    }
    const stageMeta = document.getElementById('yt-stage-meta');
    if (stageMeta && this.isChordsFullscreen) {
      const keyPart = this.analysis?.keyLabel ? `${this.analysis.keyLabel} · ` : '';
      stageMeta.textContent = `${keyPart}${formatTime(time)} / ${formatTime(duration)}`;
    }
    if (seekInput && !this.isSeeking && duration > 0) {
      seekInput.max = String(Number(duration.toFixed(2)));
      seekInput.value = String(Math.min(duration, time).toFixed(2));
    }

    // A-B Loop works even on songs without a saved JSON chord timeline
    if (playing && this.loopA !== null && this.loopB !== null && time >= this.loopB) {
      const nowPerf = performance.now();
      if (nowPerf - this.lastLoopSeekAt >= 400) {
        this.lastLoopSeekAt = nowPerf;
        this.seekTo(this.loopA);
      }
    }

    if (!this.analysis || !this.analysis.segments.length) {
      this.emitUpcomingChord(null);
      return { playing, buffering };
    }

    // Drive smooth ribbon scroll & active block draining fill
    if (!this.isSeeking) {
      this.updateRibbonPosition(time);
    }

    if (playing) {
      const segs = this.analysis.segments;
      let curIdx = -1;
      for (let i = 0; i < segs.length; i += 1) {
        if (time >= segs[i].start && time < segs[i].end) {
          curIdx = i;
          this.activateSegment(i);
          break;
        }
      }
      if (curIdx === -1 && segs.length) {
        const firstSeg = segs[0];
        const lastSeg = segs[segs.length - 1];
        if (time < firstSeg.start - 0.1 && firstSeg.start >= 1.5) {
          this.activateNoChord(firstSeg, `Music at ${formatTime(firstSeg.start)}`);
        } else if (time >= lastSeg.end + 0.5) {
          this.activateNoChord(null, 'Outro / No Chord');
        } else {
          const nextIdx = segs.findIndex((s) => s.start > time);
          if (nextIdx > 0) {
            const gap = segs[nextIdx].start - segs[nextIdx - 1].end;
            if (gap >= 2.0) {
              this.activateNoChord(segs[nextIdx], `Next at ${formatTime(segs[nextIdx].start)}`);
            }
          }
        }
      }

      // Modulation Auto-Sync across analysis.keyChanges regions
      if (Array.isArray(this.analysis.keyChanges) && this.analysis.keyChanges.length) {
        const kcIdx = this.findKeyChangeIndex(time);
        if (kcIdx >= 0 && kcIdx !== this.activeKeyChangeIdx) {
          const prevIdx = this.activeKeyChangeIdx;
          this.activeKeyChangeIdx = kcIdx;
          const kc = this.analysis.keyChanges[kcIdx];
          const autoSync = document.getElementById('chk-yt-autosync');
          if ((!autoSync || autoSync.checked) && kc?.keyId) {
            this.lastUpcomingKey = null;
    this.lastCountdownText = '';
            this.analysis.baseKeyId = kc.keyId;
            this.analysis.baseFocusMode = kc.focusMode || 'major';
            this.analysis.baseKeyLabel = kc.keyLabel || kc.keyId;
            const modNeighborhood = buildKeyNeighborhood(kc.keyId, kc.focusMode || 'major');
            this.analysis.activeModalOffset = modNeighborhood.initialOffset;
            this.onKeyDetected?.(kc.keyId, kc.focusMode || 'major', { modalOffset: modNeighborhood.initialOffset });
            this.renderAnalysisSummary();
            if (prevIdx !== -1) {
              this.showModulationToast(`Modulation → ${kc.keyLabel || kc.keyId}`);
            }
          } else if (kc?.keyId) {
            this.analysis.baseKeyId = kc.keyId;
            this.analysis.baseFocusMode = kc.focusMode || 'major';
            this.analysis.baseKeyLabel = kc.keyLabel || kc.keyId;
            this.updateSyncKeyButton();
          }
        }
      }

      // 1s Lookahead Ghost Preview emission (1.0 wall-clock second ahead at any playback speed)
      const ghostRate = Number.isFinite(this.effectiveYtRate) && this.effectiveYtRate > 0
        ? this.effectiveYtRate
        : this.playbackRate;
      const ghostWindowSec = 1.0 * ghostRate;
      const nextSeg = curIdx >= 0
        ? segs[curIdx + 1] || null
        : segs.find((s) => s.start >= time) || null;
      if (nextSeg && nextSeg.start - time <= ghostWindowSec && nextSeg.start - time >= 0) {
        const hydratedNext = this.hydrateChord(nextSeg) || nextSeg;
        this.emitUpcomingChord({ ...nextSeg, ...hydratedNext, start: nextSeg.start, end: nextSeg.end });
      } else {
        this.emitUpcomingChord(null);
      }
      this.updateNextChordCountdown(nextSeg, time);
    } else {
      this.emitUpcomingChord(null);
      this.updateNextChordCountdown(null, 0);
    }
    return { playing, buffering };
  }

  updateNextChordCountdown(nextSeg, timeSec) {
    const nextCard = document.getElementById('yt-next-chord');
    const el = nextCard?.querySelector?.('.yt-cd-countdown')
      || nextCard?.children?.find?.((c) => String(c.className || '').includes('yt-cd-countdown'))
      || null;
    if (!el) return;
    if (!nextSeg || !Number.isFinite(nextSeg.start) || !Number.isFinite(timeSec)) {
      if (!el.hidden || el.textContent) {
        el.hidden = true;
        el.textContent = '';
        this.lastCountdownText = '';
      }
      return;
    }
    const remainingSec = nextSeg.start - timeSec;
    if (remainingSec <= 0.04) {
      if (!el.hidden || el.textContent) {
        el.hidden = true;
        el.textContent = '';
        this.lastCountdownText = '';
      }
      return;
    }
    const bpm = (Number.isFinite(this.analysis?.bpm) && this.analysis.bpm >= 40 && this.analysis.bpm <= 240)
      ? this.analysis.bpm
      : 120;
    const beatsLeft = Math.max(1, Math.ceil(remainingSec * (bpm / 60)));
    const text = beatsLeft === 1 ? 'in 1 beat' : `in ${beatsLeft} beats`;
    if (text !== this.lastCountdownText || el.hidden) {
      el.hidden = false;
      el.textContent = text;
      this.lastCountdownText = text;
      el.classList?.toggle?.('is-imminent', beatsLeft <= 4);
      el.classList?.toggle?.('is-last-beat', beatsLeft === 1);
    }
  }

  startSyncLoop() {
    if (this.rafId) return;
    let idleSincePerf = null;
    const step = () => {
      const audioEl = document.getElementById('yt-fallback-audio');
      const hasMedia = Boolean(this.ytPlayer || (audioEl && audioEl.src) || this.analysis?.segments?.length || this.pendingPlay);
      if (!hasMedia) {
        this.rafId = null;
        return;
      }
      const { playing, buffering } = this.syncPlayheadUI();
      if (playing || buffering || this.pendingPlay || this.isSeeking) {
        idleSincePerf = null;
      } else {
        const now = performance.now();
        if (idleSincePerf === null) idleSincePerf = now;
        // Use wall-clock 2.5s (rather than 90 frames, which is only 0.75s on 120Hz displays) before parking the loop
        if (now - idleSincePerf > 2500) {
          this.rafId = null;
          return;
        }
      }
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
  }

  /**
   * Show a clear pre-flight reminder before getDisplayMedia so users don't miss
   * the OS/browser "Also share tab audio" toggle (TODO #12).
   */
  confirmTabAudioDialog() {
    const SKIP_KEY = '12keys_skip_tab_audio_tip';
    try {
      if (localStorage.getItem(SKIP_KEY) === 'true') return Promise.resolve(true);
    } catch { /* ignore */ }
    const dlg = document.getElementById('tab-audio-dialog');
    if (!dlg || typeof dlg.showModal !== 'function') return Promise.resolve(true);

    return new Promise((resolve) => {
      const skipChk = document.getElementById('chk-skip-tab-audio-tip');
      const okBtn = document.getElementById('btn-confirm-tab-audio');
      const cancelBtn = document.getElementById('btn-cancel-tab-audio');
      const closeBtn = document.getElementById('btn-close-tab-audio-dialog');
      let settled = false;

      const finish = (accepted) => {
        if (settled) return;
        settled = true;
        if (accepted && skipChk?.checked) {
          try { localStorage.setItem(SKIP_KEY, 'true'); } catch { /* ignore */ }
        }
        okBtn?.removeEventListener('click', onOk);
        cancelBtn?.removeEventListener('click', onCancel);
        closeBtn?.removeEventListener('click', onCancel);
        dlg.removeEventListener('cancel', onCancel);
        if (dlg.open) dlg.close();
        resolve(accepted);
      };
      const onOk = () => finish(true);
      const onCancel = () => finish(false);

      okBtn?.addEventListener('click', onOk);
      cancelBtn?.addEventListener('click', onCancel);
      closeBtn?.addEventListener('click', onCancel);
      dlg.addEventListener('cancel', onCancel);
      dlg.showModal();
    });
  }

  wireLookaheadToggle() {
    if (typeof document === 'undefined') return;
    const chk = document.getElementById('chk-yt-lookahead-4s');
    this.syncLookaheadToggleUI();
    chk?.addEventListener('change', () => {
      this.lookaheadUserPref = Boolean(chk.checked);
      try {
        localStorage.setItem('12keys_yt_lookahead_4s', String(this.lookaheadUserPref));
      } catch { /* ignore storage errors */ }
      if (this.lookaheadAutoOffForCache && this.lookaheadUserPref) {
        this.lookaheadAutoOffForCache = false;
      }
      this.syncLookaheadToggleUI();
      this.applyLiveLookaheadState({ userInitiated: true });
    });
  }

  wireQuantizeToggle() {
    if (typeof document === 'undefined') return;
    const chk = document.getElementById('chk-yt-quantize');
    if (!chk) return;
    chk.checked = Boolean(this.quantizeChordsEnabled);
    chk.addEventListener('change', () => {
      this.quantizeChordsEnabled = Boolean(chk.checked);
      try {
        localStorage.setItem('12keys_yt_quantize_v1', String(this.quantizeChordsEnabled));
      } catch { /* ignore storage errors */ }
      this.applyBeatAlignmentAndQuantization({ rerender: true });
    });
  }

  applyBeatAlignmentAndQuantization({ rerender = true } = {}) {
    if (!this.analysis || !Array.isArray(this.analysis.segments)) return;
    if (!Array.isArray(this.analysis.rawSegments)) {
      this.analysis.rawSegments = this.analysis.segments.map((s) => ({ ...s }));
    }
    const bpm = Number(this.analysis.bpm);
    if (Number.isFinite(bpm) && bpm >= 40) {
      if (!Number.isFinite(this.analysis.rawFirstBeatSec)) {
        this.analysis.rawFirstBeatSec = Math.max(0, Number(this.analysis.firstBeatSec) || 0);
      }
      const aligned = alignDownbeatPhase(
        {
          bpm,
          firstBeatSec: this.analysis.rawFirstBeatSec,
          beatsPerBar: this.analysis.beatsPerBar || 4,
        },
        this.analysis.rawSegments,
        this.liveRmsSamples,
      );
      this.analysis.firstBeatSec = aligned.firstBeatSec;
      if (this.quantizeChordsEnabled) {
        const lagComp = this.analysis.source === 'live-tab' ? 0.35 : 0;
        this.analysis.segments = quantizeSegmentsToBeatGrid(
          this.analysis.rawSegments,
          aligned,
          { lagCompensationSec: lagComp },
        );
      } else {
        this.analysis.segments = this.analysis.rawSegments.map((s) => ({ ...s }));
      }
    }
    if (rerender) {
      this.renderTimeline();
      this.renderBarRails();
      this.syncPlayheadUI();
    }
  }

  shouldUseLookahead4s() {
    return !this.lookaheadAutoOffForCache && Boolean(this.lookaheadUserPref);
  }

  evaluateLivePlaybackGuard(isAudible = false) {
    if (!this.ytPlayer) {
      return { allowRecord: true, reason: null, label: null, isAd: false, isEnded: false, ytTime: null };
    }
    let playerState = null;
    let actualVideoId = '';
    let currentTime = null;
    let duration = 0;
    try {
      if (typeof this.ytPlayer.getPlayerState === 'function') playerState = this.ytPlayer.getPlayerState();
      if (typeof this.ytPlayer.getVideoData === 'function') actualVideoId = this.ytPlayer.getVideoData()?.video_id || '';
      if (typeof this.ytPlayer.getCurrentTime === 'function') {
        const ct = Number(this.ytPlayer.getCurrentTime());
        if (Number.isFinite(ct) && ct >= 0) currentTime = ct;
      }
      if (typeof this.ytPlayer.getDuration === 'function') {
        const d = Number(this.ytPlayer.getDuration());
        if (Number.isFinite(d) && d > 0) duration = d;
      }
    } catch { /* ignore transient IFrame errors */ }

    if (playerState === 1 && isAudible && currentTime !== null) {
      if (this.liveLastYtTime >= 0 && Math.abs(currentTime - this.liveLastYtTime) < 0.02) {
        this.liveFrozenClockTicks += 1;
      } else {
        this.liveFrozenClockTicks = 0;
      }
      this.liveLastYtTime = currentTime;
    } else if (playerState !== 1) {
      this.liveFrozenClockTicks = 0;
    }

    const expectedVideoId = this.videoMeta?.id || '';
    if (
      playerState === 1
      && (!actualVideoId || !expectedVideoId || actualVideoId === expectedVideoId)
      && duration >= 45
      && this.liveFrozenClockTicks === 0
      && currentTime !== null
      && currentTime > 0.5
    ) {
      this.liveKnownSongDuration = Math.max(this.liveKnownSongDuration, duration);
    }

    const guard = detectYouTubeAdOrEnd({
      playerState,
      expectedVideoId,
      actualVideoId,
      currentTime,
      duration,
      knownSongDuration: this.liveKnownSongDuration,
      frozenTicks: this.liveFrozenClockTicks,
      songEnded: this.liveScanEndedForVideo,
    });
    return { ...guard, ytTime: currentTime };
  }

  syncLookaheadToggleUI() {
    if (typeof document === 'undefined') return;
    const chk = document.getElementById('chk-yt-lookahead-4s');
    const wrap = document.getElementById('wrap-yt-lookahead');
    const lbl = wrap?.querySelector?.('.yt-lookahead-text');
    if (chk) chk.checked = this.shouldUseLookahead4s();
    if (wrap) {
      wrap.classList?.toggle?.('is-auto-off', Boolean(this.lookaheadAutoOffForCache));
      wrap.title = this.lookaheadAutoOffForCache
        ? 'Auto-turned off because chords are already cached (full-song lookahead with 0s delay).'
        : 'Buffer 4s of YouTube audio before your speakers so NOW/NEXT chords and beat countdown appear 4 seconds ahead on uncached songs. Turn OFF if exact video/lyric lip-sync matters.';
    }
    if (lbl) lbl.textContent = this.lookaheadAutoOffForCache ? '4s Lookahead (Cached)' : '4s Lookahead';
  }

  setLookaheadAutoOff(isCached) {
    this.lookaheadAutoOffForCache = Boolean(isCached);
    this.syncLookaheadToggleUI();
    this.applyLiveLookaheadState({ userInitiated: false });
  }

  applyLiveLookaheadState({ userInitiated = false } = {}) {
    if (!this.tabCtx || !this.tabDelayNode || !this.tabOutGain) {
      if (userInitiated && this.hasActiveTabCapture() && this.shouldUseLookahead4s() && !this.tabStreamSuppressedLocal) {
        this.setStatus(
          '4s Lookahead enabled — click Live Tab Audio twice to restart capture with the 4s buffer.',
          'idle'
        );
      }
      return;
    }
    const wantDelay = this.shouldUseLookahead4s();
    this.liveLookaheadActive = wantDelay;
    const now = this.tabCtx.currentTime;
    this.tabDelayNode.delayTime.setTargetAtTime(wantDelay ? 4.0 : 0, now, 0.025);
    this.setStatus(
      wantDelay
        ? '4s Lookahead Buffer active — chords & countdown lead speaker audio by 4 seconds.'
        : '4s Lookahead OFF — 0s live video/lyric sync active.',
      'ready'
    );
  }

  /**
   * Optional Live Tab Audio Capture (getDisplayMedia) for real-time chord detection on any browser tab.
   */
  async toggleTabCapture() {
    if (this.tabStream) {
      this.stopTabCapture();
      return false;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      this.setStatus('Tab audio capture is not supported in this browser.', 'error');
      return false;
    }
    const proceed = await this.confirmTabAudioDialog();
    if (!proceed) {
      this.setStatus('Live Tab Audio cancelled.', 'idle');
      return false;
    }
    const wantLookahead = this.shouldUseLookahead4s();
    try {
      this.setStatus('Pick THIS tab & toggle ON “Also share tab audio” (bottom-left switch)...', 'loading');
      try {
        this.tabStream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: {
            suppressLocalAudioPlayback: wantLookahead,
            echoCancellation: false,
            noiseSuppression: false,
            autoGainControl: false,
          },
        });
      } catch (constraintErr) {
        if (constraintErr?.name === 'OverconstrainedError' || constraintErr?.name === 'TypeError') {
          this.tabStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        } else {
          throw constraintErr;
        }
      }
      const audioTracks = this.tabStream.getAudioTracks();
      if (!audioTracks.length) {
        this.stopTabCapture();
        this.setStatus('No audio received — the “Also share tab audio” switch was left OFF. Click Live Tab Audio and turn it ON before clicking Share.', 'error');
        return false;
      }
      // Sync YouTube player volume to studio setting (default 100%) for optimal FFT headroom
      if (!this.muted && this.volume > 0) this.applyVolume?.();
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.tabCtx = new AudioCtx();
      if (this.tabCtx.state === 'suspended') {
        await this.tabCtx.resume().catch(() => {});
      }
      const src = this.tabCtx.createMediaStreamSource(new MediaStream(audioTracks));
      this.tabAnalyser = this.tabCtx.createAnalyser();
      this.tabAnalyser.fftSize = 8192;
      this.tabAnalyser.smoothingTimeConstant = 0.55;
      src.connect(this.tabAnalyser);

      // Zero-echo 4s Lookahead Buffer: only route delayed audio to speakers when the browser
      // confirms local tab playback is muted (suppressLocalAudioPlayback === true).
      const suppressed = Boolean(wantLookahead && audioTracks[0]?.getSettings?.().suppressLocalAudioPlayback);
      this.tabStreamSuppressedLocal = suppressed;
      if (suppressed && typeof this.tabCtx.createDelay === 'function' && typeof this.tabCtx.createGain === 'function') {
        this.tabDelayNode = this.tabCtx.createDelay(5.0);
        this.tabDelayNode.delayTime.value = 4.0;
        this.tabOutGain = this.tabCtx.createGain();
        this.tabOutGain.gain.value = 1.0;
        src.connect(this.tabDelayNode);
        this.tabDelayNode.connect(this.tabOutGain);
        this.tabOutGain.connect(this.tabCtx.destination);
        this.liveLookaheadActive = true;
      } else {
        this.tabDelayNode = null;
        this.tabOutGain = null;
        this.liveLookaheadActive = false;
      }
      this.liveLookaheadRenderedIdx = -1;

      // Parallel Stereo Side (L - R)/2 branch cancels dead-center vocals/lyrics in time domain before FFT
      // while tabAnalyser keeps full Mid mix intact for LUFS metering, mono fallback & Melody Hints (Beta Pro).
      this.tabSideAnalyser = null;
      if (typeof this.tabCtx.createChannelSplitter === 'function' && typeof this.tabCtx.createGain === 'function') {
        try {
          const splitter = this.tabCtx.createChannelSplitter(2);
          const lGain = this.tabCtx.createGain();
          const rGain = this.tabCtx.createGain();
          lGain.gain.value = 0.5;
          rGain.gain.value = -0.5;
          const sideAnalyser = this.tabCtx.createAnalyser();
          sideAnalyser.fftSize = 8192;
          sideAnalyser.smoothingTimeConstant = 0.55;
          src.connect(splitter);
          splitter.connect(lGain, 0);
          splitter.connect(rGain, 1);
          lGain.connect(sideAnalyser);
          rGain.connect(sideAnalyser);
          this.tabSideAnalyser = sideAnalyser;
        } catch {
          this.tabSideAnalyser = null;
        }
      }

      // Clean up automatically if the user clicks the browser's native "Stop sharing" button
      audioTracks[0].addEventListener('ended', () => {
        this.stopTabCapture();
        document.getElementById('btn-yt-tab-capture')?.classList.remove('is-active');
        this.setStatus('Live Tab Audio sharing ended.', 'idle');
      });

      this.showLiveAudioPrompt(false);
      this.setStatus(
        this.liveLookaheadActive
          ? '4s Lookahead Buffer active — buffering 4 seconds of lookahead before audio starts…'
          : (wantLookahead && !suppressed
            ? 'Live Tab Audio active (0s live mode — browser did not mute tab audio for 4s buffer).'
            : 'Live Tab Audio active — play the YouTube video and chords will scan automatically.'),
        'ready'
      );
      this.liveChordId = null;
      this.liveCandidateId = null;
      this.liveCandidateCount = 0;
      this.liveChordChangedAt = 0;
      this.liveSmoothedChroma = null;
      this.liveSilentFrames = 0;
      this.liveChromaAccum = new Float64Array(12);
      this.liveTuningAccum = { cosSum: 0, sinSum: 0, weightSum: 0, peakCount: 0 };
      this.liveChromaFrames = 0;
      this.liveAutoKeyCandidate = null;
      this.liveAutoKeyLocked = false;
      this.liveCapturePausedForSaved = false;
      this.liveRmsSamples = [];
      this.liveCaptureStartedAt = this.tabCtx.currentTime;
      // Fresh live timeline so Save Timeline JSON can work after a Live Tab session
      this.analysis = null;
      this.activeSegIdx = -1;
      this.activeNoChordKey = null;
      this.activeKeyChangeIdx = -1;
      this.emitUpcomingChord(null);
      const liveTimeBuf = new Float32Array(this.tabAnalyser.fftSize);
      let lastEnvSampleAt = 0;
      let lastBpmEstimateAt = 0;
      let lastUpdate = 0;
      let lastMeterStatusAt = 0;
      let deadAudioFrames = 0;
      const tick = () => {
        if (!this.tabAnalyser) return;
        if (this.liveCapturePausedForSaved) {
          this.tabRafId = requestAnimationFrame(tick);
          return;
        }
        const now = performance.now();
        const liveSec = Math.max(0, (this.tabCtx?.currentTime || 0) - (this.liveCaptureStartedAt || 0));

        // Kill 4s delay tail immediately on pause or mute
        if (this.tabOutGain && this.tabCtx) {
          const ytState = this.ytPlayer?.getPlayerState?.();
          const ytPaused = typeof ytState === 'number' && ytState !== 1 && ytState !== 3;
          const shouldMuteOut = Boolean(this.muted || ytPaused);
          this.tabOutGain.gain.setTargetAtTime(shouldMuteOut ? 0 : 1, this.tabCtx.currentTime, 0.02);
        }

        // Delayed playback display for 4s Lookahead mode
        if (this.liveLookaheadActive && this.liveLastGuardReason !== 'ad-video-id' && this.liveLastGuardReason !== 'ad-duration' && this.liveLastGuardReason !== 'ad-frozen-clock' && this.liveLastGuardReason !== 'ended') {
          let displayBaseSec = liveSec;
          if (this.ytPlayer && typeof this.ytPlayer.getCurrentTime === 'function') {
            const ct = Number(this.ytPlayer.getCurrentTime());
            if (Number.isFinite(ct) && ct >= 0) displayBaseSec = ct;
          }
          const heardSec = displayBaseSec - 4.0;
          const segs = this.analysis?.segments || [];
          if (heardSec < 0) {
            const secsLeft = Math.max(1, Math.ceil(-heardSec));
            const firstSeg = segs[0] || null;
            this.paintNoChord(firstSeg, 'BUFFERING', `Lookahead ${secsLeft}s…`);
            this.updateNextChordCountdown(firstSeg, Math.max(0, heardSec));
          } else {
            let curIdx = -1;
            for (let i = 0; i < segs.length; i += 1) {
              if (segs[i].start <= heardSec && heardSec < segs[i].end) {
                curIdx = i;
                break;
              }
            }
            if (curIdx >= 0 && curIdx !== this.liveLookaheadRenderedIdx) {
              this.liveLookaheadRenderedIdx = curIdx;
              this.activateSegment(curIdx);
            }
            const nextSeg = curIdx >= 0
              ? segs[curIdx + 1] || null
              : segs.find((s) => s.start > heardSec) || null;
            this.updateRibbonPosition(heardSec);
            this.updateNextChordCountdown(nextSeg, heardSec);
            if (nextSeg && nextSeg.start - heardSec <= 1.0 && nextSeg.start - heardSec >= 0) {
              const hydratedNext = this.hydrateChord(nextSeg) || nextSeg;
              this.emitUpcomingChord({ ...nextSeg, ...hydratedNext, start: nextSeg.start, end: nextSeg.end });
            } else {
              this.emitUpcomingChord(null);
            }
          }
        }

        // Capture ~50 Hz RMS onset envelope for Live Tab BPM auto-estimation (TODO #20)
        if (now - lastEnvSampleAt >= 18 && typeof this.tabAnalyser.getFloatTimeDomainData === 'function') {
          lastEnvSampleAt = now;
          this.tabAnalyser.getFloatTimeDomainData(liveTimeBuf);
          const sliceLen = Math.min(1024, liveTimeBuf.length);
          const start = liveTimeBuf.length - sliceLen;
          let sumSq = 0;
          for (let i = start; i < liveTimeBuf.length; i += 1) {
            const s = liveTimeBuf[i];
            sumSq += s * s;
          }
          this.liveRmsSamples.push({ t: liveSec, rms: Math.sqrt(sumSq / sliceLen) });
          if (this.liveRmsSamples.length > 12000) {
            this.liveRmsSamples.splice(0, this.liveRmsSamples.length - 12000);
          }
          if (this.analysis && now - lastBpmEstimateAt >= 4500 && this.liveRmsSamples.length >= 250) {
            lastBpmEstimateAt = now;
            const liveGrid = estimateLiveBeatGrid(this.liveRmsSamples, 50);
            if (liveGrid?.bpm) {
              this.analysis.bpm = liveGrid.bpm;
              this.analysis.firstBeatSec = liveGrid.firstBeatSec ?? 0;
              this.analysis.beatsPerBar = liveGrid.beatsPerBar || 4;
              this.renderAnalysisSummary();
              this.renderBarRails();
            }
          }
        }

        if (now - lastUpdate > 160) {
          lastUpdate = now;
          const keyCtx = this.getCurrentKeyContext();
          const volumeGain = this.muted ? 1 : Math.max(0.15, (Number(this.volume) || 100) / 100);
          // Lower Live Tab floor (-45.0 LUFS, twilight -34.0 LUFS) because YouTube tab audio often arrives
          // around -28..-36 LUFS (e.g. quiet verses / lower player volume); wind & noise still fail flatness/contrast.
          const wantMelody = Boolean(this.isMelodyHintsEnabled?.());
          const { chord, chroma, smoothedChroma, silent, lufs, melodyHint, vocalMetrics } = analyzeLiveAnalyser(
            this.tabAnalyser,
            this.tabCtx.sampleRate,
            keyCtx,
            {
              prevChroma: this.liveSmoothedChroma,
              smooth: 0.64,
              volumeGain,
              floorLufs: -45.0,
              twilightCeilLufs: -34.0,
              detectMelody: wantMelody,
              sideAnalyserNode: this.tabSideAnalyser,
              vocalSuppression: this.vocalSuppressionEnabled,
              instrumentProfile: this.getScannerProfile(),
              displayMode: this.getDisplayMode(),
              genreProfile: this.getGenreProfile(),
              keyConfidence: Number(this.analysis?.keyConfidence) || 0,
              refA4Hz: Number(this.analysis?.tuning?.refA4Hz) || 440,
              tuningAccum: this.liveTuningAccum,
            }
          );
          if (vocalMetrics && this.updateVocalBadge && now - lastMeterStatusAt >= 1800) {
            const label = !this.vocalSuppressionEnabled
              ? 'Composition Focus: OFF (Full Mix)'
              : vocalMetrics.isSoloVocal
                ? 'Solo Vocal / Lyrics Detected — Holding Composition'
                : vocalMetrics.mode === 'stereo-composition'
                  ? `Stereo Composition Focus · Side/Mid ${Math.round(vocalMetrics.sideRatio * 100)}% (Vocals Masked)`
                  : 'Mono Composition Focus (Overtone Guard Active)';
            this.updateVocalBadge(label);
          }
          if (wantMelody && this.onMelodyHint) {
            if (silent) {
              if (this.liveSilentFrames >= LIVE_SILENCE_RELEASE_FRAMES) this.onMelodyHint(null);
            } else if (melodyHint) {
              this.onMelodyHint(melodyHint);
            }
          }
          if (!Number.isFinite(lufs) || lufs <= -75) {
            deadAudioFrames += 1;
            if (deadAudioFrames === 20) {
              this.setStatus(
                'Live Tab Audio is receiving silence (-∞ dB) — make sure the YouTube video is playing & unmuted, and “Also share tab audio” was turned ON.',
                'idle'
              );
            }
          } else {
            deadAudioFrames = 0;
            if (now - lastMeterStatusAt >= 1800) {
              lastMeterStatusAt = now;
              const segCount = this.analysis?.segments?.length || 0;
              this.setStatus(
                `Live Tab Audio listening (${lufs.toFixed(1)} LUFS · ${segCount} chord${segCount === 1 ? '' : 's'} captured).`,
                'ready'
              );
            }
          }
          // Guard against YouTube commercials / ads & past-end song audio polluting the timeline JSON
          const guard = this.evaluateLivePlaybackGuard(Number.isFinite(lufs) && lufs > -48);
          if (!guard.allowRecord) {
            this.liveCandidateId = null;
            this.liveCandidateCount = 0;
            if (guard.label && guard.reason !== this.liveLastGuardReason) {
              this.liveLastGuardReason = guard.reason;
              this.setStatus(guard.label, 'idle');
              if (guard.isAd) {
                this.paintNoChord(null, 'AD PAUSED', 'Commercial detected — waiting for song');
              }
            }
            this.tabRafId = requestAnimationFrame(tick);
            return;
          }
          this.liveLastGuardReason = null;
          const recordTimeSec = (guard.ytTime !== null && Number.isFinite(guard.ytTime)) ? guard.ytTime : liveSec;

          if (smoothedChroma) this.liveSmoothedChroma = smoothedChroma;
          if (!silent && chroma && chroma.length === 12 && this.liveChromaAccum) {
            for (let i = 0; i < 12; i += 1) {
              this.liveChromaAccum[i] += Number(chroma[i]) || 0;
            }
            this.liveChromaFrames += 1;
            // Periodically refine live keyConfidence once enough frames accrue so the diatonic
            // prior ramps up cleanly when the live key matches the active studio key (TODO #56).
            if (this.liveChromaFrames >= 12 && this.liveChromaFrames % 12 === 0) {
              if (this.analysis) {
                const liveTuning = estimateTuningFromPeaks(this.liveTuningAccum);
                if (liveTuning.confidence >= TUNING_CONFIG.minConfidence) {
                  this.analysis.tuning = liveTuning;
                  this.renderTuningBadge();
                }
              }
              this.evaluateLiveKeyUpdate(keyCtx);
            }
          }
          this.updateChromaBars(chroma);

          if (silent) {
            this.liveSilentFrames += 1;
            this.liveCandidateId = null;
            this.liveCandidateCount = 0;
            // Release active chord to N.C. after ~1s of < -30.5 LUFS silence / wind / dialogue
            // instead of stretching the previous chord across intros, breaks, or end credits.
            if (this.liveSilentFrames >= LIVE_SILENCE_RELEASE_FRAMES) {
              if (this.liveChordId !== null || this.liveSilentFrames === LIVE_SILENCE_RELEASE_FRAMES) {
                this.liveChordId = null;
                this.paintNoChord(null, 'LIVE TAB', 'Quiet / No Chord');
                this.onChordChange?.(null);
              }
            }
          } else if (!chord) {
            this.liveSilentFrames = 0;
            // Melody-only / sparse musical frame: hold the last committed chord; extend its segment
            if (this.liveChordId && this.analysis?.segments?.length) {
              const last = this.analysis.segments[this.analysis.segments.length - 1];
              if (last && last.id === this.liveChordId) {
                last.end = Math.max(last.end, recordTimeSec + 0.05);
                this.analysis.duration = Math.max(this.analysis.duration || 0, last.end);
              }
            }
          } else if (chord.id === this.liveChordId) {
            this.liveSilentFrames = 0;
            this.liveCandidateId = null;
            this.liveCandidateCount = 0;
            if (this.analysis?.segments?.length) {
              const last = this.analysis.segments[this.analysis.segments.length - 1];
              if (last && last.id === chord.id) {
                last.end = Math.max(last.end, recordTimeSec + 0.05);
                this.analysis.duration = Math.max(this.analysis.duration || 0, last.end);
              }
            }
          } else {
            // Hysteresis: same new candidate must win several frames + min hold
            if (chord.id === this.liveCandidateId) {
              this.liveCandidateCount += 1;
            } else {
              this.liveSilentFrames = 0;
              this.liveCandidateId = chord.id;
              this.liveCandidateCount = 1;
            }
            const heldLongEnough = !this.liveChordId
              || (now - this.liveChordChangedAt) >= LIVE_MIN_HOLD_MS;
            const confirmed = this.liveCandidateCount >= LIVE_CONFIRM_FRAMES;
            if (heldLongEnough && confirmed) {
              const playable = this.hydrateChord(chord) || chord;
              this.liveChordId = chord.id;
              this.liveChordChangedAt = now;
              this.liveCandidateId = null;
              this.liveCandidateCount = 0;
              if (this.liveLookaheadActive) {
                this.recordLiveChordSegment(playable, recordTimeSec, { deferDisplay: true });
              } else {
                const frame = document.getElementById('yt-player-frame');
                if (frame) {
                  frame.classList.remove('func-tonic', 'func-predominant', 'func-dominant');
                  frame.classList.add(`func-${playable.func}`, 'is-synced');
                }
                this.paintNowChord(playable, 'LIVE TAB');
                this.recordLiveChordSegment(playable, recordTimeSec);
                this.onChordChange?.(playable);
              }
            }
          }
        }
        this.tabRafId = requestAnimationFrame(tick);
      };
      tick();
      return true;
    } catch (err) {
      this.stopTabCapture();
      this.setStatus(`Tab capture cancelled: ${err?.message || ''}`, 'idle');
      return false;
    }
  }

  async getOrRequestTabAudioStream({ wantLookahead = false } = {}) {
    const getYtTime = () => {
      if (typeof this.getCurrentTime === 'function') {
        const t = Number(this.getCurrentTime());
        return Number.isFinite(t) ? t : null;
      }
      if (typeof this.ytPlayer?.getCurrentTime === 'function') {
        const t = Number(this.ytPlayer.getCurrentTime());
        return Number.isFinite(t) ? t : null;
      }
      return null;
    };
    if (this.hasActiveTabCapture()) {
      return {
        stream: this.tabStream,
        ownsStream: false,
        videoId: this.videoId || '',
        videoTitle: this.videoMeta?.title || '',
        bpmHint: Number(this.analysis?.bpm) || null,
        suppressedLocal: Boolean(this.tabStreamSuppressedLocal),
        alreadyRoutedToSpeakers: Boolean(this.tabOutGain),
        getYtTime,
      };
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('Tab audio capture is not supported in this browser.');
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          suppressLocalAudioPlayback: Boolean(wantLookahead),
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        preferCurrentTab: true,
      });
    } catch (constraintErr) {
      if (constraintErr?.name === 'OverconstrainedError' || constraintErr?.name === 'TypeError') {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: true,
          audio: true,
          preferCurrentTab: true,
        });
      } else {
        throw constraintErr;
      }
    }
    const audioTracks = typeof stream.getAudioTracks === 'function'
      ? stream.getAudioTracks().filter((t) => t && t.readyState === 'live')
      : [];
    if (!audioTracks.length) {
      stream.getTracks?.().forEach((t) => t.stop());
      throw new Error('No audio track received — turn ON “Also share tab audio” before clicking Share.');
    }
    const settings = audioTracks[0]?.getSettings?.() || {};
    const suppressedLocal = settings.suppressLocalAudioPlayback === true
      || (Boolean(wantLookahead) && settings.suppressLocalAudioPlayback !== false);
    return {
      stream,
      ownsStream: true,
      videoId: this.videoId || '',
      videoTitle: this.videoMeta?.title || '',
      bpmHint: Number(this.analysis?.bpm) || null,
      suppressedLocal,
      alreadyRoutedToSpeakers: false,
      getYtTime,
    };
  }

  stopTabCapture({ autoShare = true } = {}) {
    const shouldAutoShare = autoShare && this.liveScanDirty;
    if (this.tabRafId) {
      cancelAnimationFrame(this.tabRafId);
      this.tabRafId = null;
    }
    if (this.tabStream) {
      this.tabStream.getTracks().forEach((t) => t.stop());
      this.tabStream = null;
    }
    if (this.tabCtx) {
      this.tabCtx.close().catch(() => {});
      this.tabCtx = null;
    }
    this.tabAnalyser = null;
    this.tabSideAnalyser = null;
    this.tabDelayNode = null;
    this.tabOutGain = null;
    this.liveLookaheadActive = false;
    this.tabStreamSuppressedLocal = false;
    this.liveLookaheadRenderedIdx = -1;
    this.liveChordId = null;
    this.liveCandidateId = null;
    this.liveCandidateCount = 0;
    this.liveChordChangedAt = 0;
    this.liveSmoothedChroma = null;
    this.liveSilentFrames = 0;
    this.liveCaptureStartedAt = 0;
    this.liveCapturePausedForSaved = false;
    this.liveAutoKeyCandidate = null;
    this.liveAutoKeyLocked = false;
    this.emitUpcomingChord(null);
    this.onMelodyHint?.(null);
    if (shouldAutoShare) {
      this.autoShareSuccessfulScan().catch(() => {});
    }
  }
}
