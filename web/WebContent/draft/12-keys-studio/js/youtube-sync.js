/**
 * YouTube Play-Along & Real-Time Audio Chord Detector Studio (ToS-compliant).
 * Combines:
 *   1. Official embedded YouTube IFrame Player (no audio downloading or background play)
 *   2. Pre-saved chord timelines (./timelines/{id}.json) & client-side Local Audio FFT analysis
 *   3. Optional Live Tab Audio Capture (getDisplayMedia) for real-time streaming analysis
 */

import {
  analyzeAudioBuffer,
  analyzeLiveAnalyser,
  cleanTimelineSegments,
  detectKeyFromChroma,
} from './chord-detector.js?v=15';
import { ensurePlayableChord, normalizeChordPcs, renderMiniChordSVG } from './chord-engine.js?v=10';

/** Live Tab: require this many agreeing frames (~160ms each) before flipping the chord. */
const LIVE_CONFIRM_FRAMES = 4;
/** Live Tab: hold the current chord at least this long before a switch is allowed. */
const LIVE_MIN_HOLD_MS = 750;

/** Lookahead ribbon geometry constants. */
const RIBBON_PX_PER_SEC = 64;
const RIBBON_MIN_BLOCK_PX = 46;
const RIBBON_GAP_PX = 2;
const RIBBON_PLAYHEAD_OFFSET_PX = 68;

/** 3-tier localStorage timeline cache (40-song LRU). */
const TL_STORAGE_PREFIX = 'yt_tl_';
const TL_LRU_KEY = 'yt_tl_lru_index';
const TL_LRU_MAX = 40;

const PC_LABELS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YT_URL_RE = /(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([A-Za-z0-9_-]{11})/;

function serializeSegment(seg) {
  if (!seg) return seg;
  const chordPcs = seg.chordPcs instanceof Set
    ? [...seg.chordPcs]
    : Array.isArray(seg.chordPcs)
      ? seg.chordPcs
      : [];
  return {
    start: seg.start,
    end: seg.end,
    id: seg.id,
    symbol: seg.symbol,
    roman: seg.roman,
    func: seg.func,
    rootPc: seg.rootPc,
    quality: seg.quality,
    chordToneNames: seg.chordToneNames || [],
    confidence: seg.confidence,
    chordPcs,
  };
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
  constructor({ onChordChange, onUpcomingChord, onKeyDetected, getCurrentKeyContext, getChordOptions }) {
    this.onChordChange = onChordChange;
    this.onUpcomingChord = onUpcomingChord || null;
    this.onKeyDetected = onKeyDetected;
    this.getCurrentKeyContext = getCurrentKeyContext;
    this.getChordOptions = getChordOptions || (() => ({ difficulty: 'intermediate', voicingStyle: 'triads' }));

    this.analysis = null;
    this.videoMeta = null;
    this.activeSegIdx = -1;
    this.lastUpcomingKey = null;
    this.activeKeyChangeIdx = -1;
    this.modToastTimer = null;
    this.ytPlayer = null;
    this.ytApiReady = false;
    this.rafId = null;
    this.localAudioObjectUrl = null;
    this.liveChordId = null;
    this.liveCaptureStartedAt = 0;
    this.liveCandidateId = null;
    this.liveCandidateCount = 0;
    this.liveChordChangedAt = 0;
    this.liveSmoothedChroma = null;
    this.liveChromaAccum = null;
    this.liveChromaFrames = 0;
    this.lastLoadedSource = null;

    // Lookahead ribbon layout & smooth interpolation between ~4 Hz YT ticks
    this.ribbonLayout = [];
    this.ribbonTrackEl = null;
    this.ribbonNeedleEl = null;
    this.lastFilledSegIdx = -1;
    this.lastReportedMediaTime = 0;
    this.lastReportedPerfNow = 0;
    this.lastMediaPlaying = false;

    // Unified volume, mute, playback speed, and A-B loop state
    this.volume = 85;
    this.muted = false;
    this.lastNonZeroVolume = 85;
    this.playbackRate = 1.0;
    this.loopA = null;
    this.loopB = null;
    this.isSeeking = false;

    // Live Tab Audio Capture state
    this.tabStream = null;
    this.tabCtx = null;
    this.tabAnalyser = null;
    this.tabRafId = null;

    this.initChromaBars();
    this.wireDeckControls();
    this.loadYouTubeIframeApi();
  }

  wireDeckControls() {
    const playBtn = document.getElementById('btn-deck-play');
    const seekInput = document.getElementById('input-deck-seek');
    const muteBtn = document.getElementById('btn-deck-mute');
    const volInput = document.getElementById('input-deck-volume');

    playBtn?.addEventListener('click', () => this.togglePlayPause());

    muteBtn?.addEventListener('click', () => {
      if (this.muted || this.volume === 0) {
        this.muted = false;
        if (this.volume === 0) this.volume = this.lastNonZeroVolume || 85;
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

    seekInput?.addEventListener('pointerdown', () => { this.isSeeking = true; });
    seekInput?.addEventListener('pointerup', () => { this.isSeeking = false; });
    seekInput?.addEventListener('change', (ev) => {
      this.isSeeking = false;
      const targetSec = Number(ev.target.value);
      this.seekTo(targetSec);
      if (this.analysis?.segments?.length) {
        const idx = this.analysis.segments.findIndex((s) => targetSec >= s.start && targetSec < s.end);
        if (idx >= 0) this.activateSegment(idx, true);
      }
    });

    // Playback Speed (0.5x / 0.75x / 0.9x / 1.0x)
    document.getElementById('select-deck-speed')?.addEventListener('change', (ev) => {
      this.playbackRate = Math.max(0.5, Math.min(1.5, Number(ev.target.value) || 1.0));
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
        this.seekTo(this.loopA);
      }
      this.updateABLoopUI();
    });
    document.getElementById('btn-deck-loop-clear')?.addEventListener('click', () => {
      this.loopA = null;
      this.loopB = null;
      this.updateABLoopUI();
    });

    this.applyVolumeToPlayers();
    this.updateABLoopUI();
  }

  applyPlaybackRateToPlayers() {
    const audioEl = document.getElementById('yt-fallback-audio');
    if (audioEl) {
      audioEl.playbackRate = this.playbackRate;
    }
    if (this.ytPlayer && typeof this.ytPlayer.setPlaybackRate === 'function') {
      try {
        this.ytPlayer.setPlaybackRate(this.playbackRate);
      } catch {
        // YT player may not be ready yet
      }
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

  togglePlayPause() {
    const audioEl = document.getElementById('yt-fallback-audio');
    const { playing } = this.getCurrentPlaybackTime();

    if (playing) {
      if (audioEl && !audioEl.paused) audioEl.pause();
      if (this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
        try { this.ytPlayer.pauseVideo(); } catch { /* ignore */ }
      }
      const playBtn = document.getElementById('btn-deck-play');
      if (playBtn) playBtn.textContent = '▶';
      return;
    }

    this.applyVolumeToPlayers();
    if (this.ytPlayer && typeof this.ytPlayer.playVideo === 'function') {
      try {
        if (audioEl && !audioEl.paused) audioEl.pause();
        this.ytPlayer.playVideo();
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
    PC_LABELS.forEach((lbl, idx) => {
      const col = document.createElement('div');
      col.className = 'chroma-col';
      col.innerHTML = `
        <div class="chroma-bar-track"><div class="chroma-bar-fill" data-chroma-pc="${idx}" style="height: 8%"></div></div>
        <span class="chroma-label">${lbl}</span>
      `;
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
      this.ytApiReady = true;
      return;
    }
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      this.ytApiReady = true;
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

    if (window.YT && window.YT.Player) {
      mount.innerHTML = '<div id="yt-iframe-slot"></div>';
      this.ytPlayer = new window.YT.Player('yt-iframe-slot', {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          rel: 0,
          enablejsapi: 1,
        },
        events: {
          onReady: () => {
            this.applyVolumeToPlayers();
            this.applyPlaybackRateToPlayers();
          },
          onStateChange: (ev) => {
            if (ev.data === 1) {
              const audioEl = document.getElementById('yt-fallback-audio');
              if (audioEl && !audioEl.paused) audioEl.pause();
              this.applyVolumeToPlayers();
              this.startSyncLoop();
            } else if (ev.data === 0 || ev.data === 2) {
              this.emitUpcomingChord(null);
            }
          },
          onError: (ev) => {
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
      mount.innerHTML = `<iframe class="yt-iframe-embed" src="https://www.youtube.com/embed/${videoId}?enablejsapi=1&rel=0" title="YouTube music player" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>`;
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
    const cached = this.loadTimelineFromLocalStorage(videoId);
    if (cached) {
      this.lastLoadedSource = 'localStorage';
      return cached;
    }
    return null;
  }

  showVideo(videoId, title, uploader) {
    this.videoMeta = { id: videoId, title: title || `YouTube (${videoId})`, uploader: uploader || 'YouTube' };
    this.mountYouTubePlayer(videoId);
    const titleEl = document.getElementById('yt-track-title');
    if (titleEl) {
      titleEl.textContent = uploader ? `${this.videoMeta.title} — ${uploader}` : this.videoMeta.title;
    }
  }

  applyTimeline(data, statusText) {
    const keyCtx = this.getCurrentKeyContext?.();
    const chordOpts = this.getChordOptions?.() || {};
    const segments = (data.segments || []).map((seg) => {
      const revived = reviveSegment(seg);
      return ensurePlayableChord(revived, keyCtx, chordOpts) || revived;
    });
    const lastEnd = segments.length ? Number(segments[segments.length - 1].end) || 0 : 0;
    const keyChanges = Array.isArray(data.keyChanges) ? data.keyChanges : [];
    this.analysis = {
      keyId: data.keyId || '',
      focusMode: data.focusMode || 'major',
      keyConfidence: Number(data.keyConfidence || 0),
      keyLabel: data.keyLabel || data.keyId || 'Unknown',
      duration: Number(data.duration) || lastEnd,
      segments,
      keyChanges,
      chromaSummary: Array.isArray(data.chromaSummary) ? data.chromaSummary : new Array(12).fill(0),
    };
    this.activeSegIdx = -1;
    this.activeKeyChangeIdx = this.findKeyChangeIndex(0);
    this.lastUpcomingKey = null;
    this.lastReportedMediaTime = 0;
    this.lastReportedPerfNow = performance.now();
    this.emitUpcomingChord(null);
    this.renderAnalysisSummary();
    this.renderTimeline();
    this.updateChromaBars(this.analysis.chromaSummary);
    this.setStatus(statusText, 'ready');
    const autoSync = document.getElementById('chk-yt-autosync');
    if (!autoSync || autoSync.checked) {
      this.onKeyDetected?.(this.analysis.keyId, this.analysis.focusMode);
    }
    if (segments.length) this.activateSegment(0, false);
    this.updateRibbonPosition(0, false);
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
    toast.textContent = message;
    toast.hidden = false;
    // Trigger CSS fade-in on next frame
    requestAnimationFrame(() => toast.classList.add('is-visible'));
    if (this.modToastTimer) clearTimeout(this.modToastTimer);
    this.modToastTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
      setTimeout(() => {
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

  timelinePayload(meta) {
    if (!this.analysis?.segments?.length) return null;
    return {
      id: meta?.id || this.videoMeta?.id || '',
      title: meta?.title || this.videoMeta?.title || '',
      uploader: meta?.uploader || this.videoMeta?.uploader || '',
      duration: this.analysis.duration,
      keyId: this.analysis.keyId,
      focusMode: this.analysis.focusMode,
      keyLabel: this.analysis.keyLabel,
      keyConfidence: this.analysis.keyConfidence,
      keyChanges: Array.isArray(this.analysis.keyChanges) ? this.analysis.keyChanges : [],
      chromaSummary: Array.isArray(this.analysis.chromaSummary)
        ? this.analysis.chromaSummary.map((v) => Math.round((Number(v) || 0) * 1000) / 1000)
        : undefined,
      segments: this.analysis.segments.map(serializeSegment),
    };
  }

  paintNowChord(chord, label = 'NOW') {
    const nowCard = document.getElementById('yt-now-chord');
    if (!nowCard || !chord) return;
    nowCard.className = `yt-chord-display func-${chord.func || 'tonic'}`;
    nowCard.innerHTML = `
      <span class="yt-cd-label">${label}</span>
      <strong class="yt-cd-sym">${chord.symbol || '—'}</strong>
      <span class="yt-cd-tones">${(chord.chordToneNames || []).join(' · ')}</span>
      <div class="yt-cd-diagram"></div>
    `;
    const diagramMount = nowCard.querySelector('.yt-cd-diagram');
    if (diagramMount && Array.isArray(chord.frets) && chord.frets.length === 6) {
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
    return ensurePlayableChord(chord, keyCtx, chordOpts) || {
      ...chord,
      chordPcs: normalizeChordPcs(chord.chordPcs, chord.rootPc, chord.quality),
    };
  }

  /**
   * Append / extend a Live Tab chord into analysis.segments so the timeline
   * pills and Save Timeline JSON work without Local Audio.
   */
  recordLiveChordSegment(chord, timeSec) {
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
      start: t,
      end: t + 0.25,
      ...chord,
    });
    this.activeSegIdx = segs.length - 1;
    this.analysis.duration = Math.max(this.analysis.duration || 0, t + 0.25);
    this.renderTimeline();
    document.querySelectorAll('.yt-seg-pill').forEach((el) => {
      const isCur = Number(el.dataset.segIdx) === this.activeSegIdx;
      el.classList.toggle('is-current', isCur);
    });
    this.updateRibbonPosition(t, false);
  }

  downloadTimelineJson(meta) {
    const body = this.timelinePayload(meta);
    if (!body?.segments?.length) return false;
    const id = body.id || 'timeline';
    const blob = new Blob([`${JSON.stringify(body, null, 2)}\n`], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${id}.json`;
    a.click();
    URL.revokeObjectURL(url);
    return true;
  }

  async persistTimeline(meta) {
    if (!this.analysis?.segments?.length) return { saved: null, localCached: false, downloaded: false };

    // Auto-clean transient <0.6s flickers and merge consecutive duplicate chords
    const cleaned = cleanTimelineSegments(this.analysis.segments.map(serializeSegment), { minDuration: 0.6 });
    if (Array.isArray(cleaned) && cleaned.length) {
      const keyCtx = this.getCurrentKeyContext?.();
      const chordOpts = this.getChordOptions?.() || {};
      this.analysis.segments = cleaned.map((seg) => {
        const revived = reviveSegment(seg);
        return ensurePlayableChord(revived, keyCtx, chordOpts) || revived;
      });
      this.analysis.duration = Math.max(
        this.analysis.duration || 0,
        Number(this.analysis.segments[this.analysis.segments.length - 1].end) || 0
      );
      this.activeSegIdx = Math.min(this.activeSegIdx, this.analysis.segments.length - 1);
      this.renderTimeline();
      if (this.activeSegIdx >= 0) this.updateRibbonPosition(this.analysis.segments[this.activeSegIdx].start, false);
    }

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
            ? `${PC_LABELS[detected.rootPc % 12]} ${detected.focusMode === 'minor' ? 'minor' : 'Major'}`
            : detected.keyId);
        this.analysis.keyId = detected.keyId;
        this.analysis.focusMode = detected.focusMode || 'major';
        this.analysis.keyLabel = inferredLabel;
        this.analysis.keyConfidence = inferredConf;
        this.analysis.chromaSummary = normChroma;
        this.renderAnalysisSummary();
        this.updateChromaBars(normChroma);
      }
    }

    const body = this.timelinePayload(meta);
    if (!body?.segments?.length) return { saved: null, localCached: false, downloaded: false };

    // Tier 2: Save immediately to localStorage (40-song LRU) for instant static-host replay
    const localCached = Boolean(body.id && VIDEO_ID_RE.test(body.id) && this.saveTimelineToLocalStorage(body.id, body));

    // Tier 1: Attempt local backend save (./api/chord-timeline)
    let savedPath = null;
    if (body.id && VIDEO_ID_RE.test(body.id)) {
      try {
        const res = await fetch('./api/chord-timeline', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        if (res.ok) {
          const saved = await res.json();
          savedPath = saved?.saved || null;
        }
      } catch {
        /* Static host cannot POST; fall through to download. */
      }
    }

    const downloaded = !savedPath ? this.downloadTimelineJson(body) : false;
    if (savedPath) {
      this.setStatus(
        `Cleaned & saved ${body.segments.length} chords → ${savedPath}${localCached ? ' (also cached in browser)' : ''}.`,
        'ready'
      );
    } else if (downloaded) {
      this.setStatus(
        `${localCached ? 'Cached in browser for instant replay & d' : 'D'}ownloaded ${body.id || 'timeline'}.json (${body.segments.length} clean chords) — commit it to timelines/ to share across devices.`,
        'ready'
      );
    } else if (localCached) {
      this.setStatus(
        `Cached ${body.segments.length} clean chords in browser storage for instant replay.`,
        'ready'
      );
    }
    return { saved: savedPath, localCached, downloaded };
  }

  /**
   * ToS-safe load: official YouTube embed + optional pre-saved chord JSON.
   * Does not download YouTube audio. Build JSON via Local Audio (file you provide)
   * or Live Tab Audio while watching the embed, then Save Timeline.
   */
  async loadAndAnalyze(query) {
    const q = (query || '').trim();
    if (!q) return;

    this.stopTabCapture();
    this.liveChromaAccum = null;
    this.liveChromaFrames = 0;
    this.emitUpcomingChord(null);
    this.setStatus('Loading YouTube embed…', 'loading');

    const directId = extractClientVideoId(q);
    if (!directId) {
      this.setStatus('Paste a full YouTube URL or 11-character video ID (search downloads are disabled).', 'error');
      return;
    }

    const saved = await this.fetchSavedTimeline(directId);
    if (saved) {
      const originLabel = this.lastLoadedSource === 'localStorage'
        ? 'browser cache'
        : 'saved chord timeline';
      this.showVideo(saved.id || directId, saved.title, saved.uploader);
      this.applyTimeline(
        saved,
        `Loaded ${originLabel} (${saved.segments.length} chords). Official embed only — no YouTube audio downloaded.`
      );
      return;
    }

    this.showVideo(directId, `YouTube (${directId})`, 'YouTube Embed');
    this.setStatus(
      'Video embedded via YouTube. No audio was downloaded. Use Local Audio (a file you own) or Live Tab Audio while the video plays, then Save Timeline JSON.',
      'ready'
    );
  }

  /**
   * Client-side chord analysis for a local audio file the user provides.
   * If a YouTube ID is already loaded, the timeline is saved under that ID.
   */
  async loadLocalAudioFile(file) {
    if (!file) return;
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
        mount.innerHTML = `<div class="yt-player-placeholder">Local Audio Loaded: ${file.name}</div>`;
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
      await this.persistTimeline(this.videoMeta);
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
    if (!this.videoMeta?.id || !VIDEO_ID_RE.test(this.videoMeta.id)) {
      this.setStatus('Paste/Load a YouTube URL first so the JSON can be named with that video ID.', 'error');
      return false;
    }
    const result = await this.persistTimeline(this.videoMeta);
    return Boolean(result.saved || result.localCached || result.downloaded);
  }

  async decodeAndApplyAudio(arrBuf) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const decodeCtx = new AudioCtx();
    const audioBuffer = await decodeCtx.decodeAudioData(arrBuf);
    decodeCtx.close().catch(() => {});

    this.analysis = analyzeAudioBuffer(audioBuffer);
    this.activeSegIdx = -1;
    this.activeKeyChangeIdx = this.findKeyChangeIndex(0);
    this.lastUpcomingKey = null;
    this.lastReportedMediaTime = 0;
    this.lastReportedPerfNow = performance.now();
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
      this.onKeyDetected?.(this.analysis.keyId, this.analysis.focusMode);
    }

    if (this.analysis.segments.length) {
      this.activateSegment(0, false);
    }
    this.updateRibbonPosition(0, false);
    this.syncPlayheadUI();
  }

  renderAnalysisSummary() {
    const badge = document.getElementById('yt-detected-key');
    const syncBtn = document.getElementById('btn-yt-sync-key');
    if (!this.analysis) return;

    if (badge) {
      const pct = Math.round(this.analysis.keyConfidence * 100);
      badge.textContent = `Detected Key: ${this.analysis.keyLabel} (${pct}%)`;
      badge.hidden = false;
    }
    if (syncBtn) syncBtn.hidden = false;
  }

  renderTimeline() {
    const mount = document.getElementById('yt-timeline');
    if (!mount) return;
    mount.innerHTML = '';
    this.ribbonLayout = [];
    this.ribbonTrackEl = null;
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
    this.analysis.segments.forEach((seg, idx) => {
      const start = Math.max(0, Number(seg.start) || 0);
      const end = Math.max(start + 0.05, Number(seg.end) || start + 0.05);
      const dur = end - start;
      const width = Math.max(RIBBON_MIN_BLOCK_PX, Math.round(dur * RIBBON_PX_PER_SEC));

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `yt-ribbon-block yt-seg-pill func-${seg.func || 'tonic'}`;
      btn.dataset.segIdx = String(idx);
      btn.style.width = `${width}px`;
      btn.innerHTML = `
        <span class="yt-ribbon-fill" aria-hidden="true"></span>
        <span class="yt-seg-sym">${seg.symbol}</span>
        <span class="yt-seg-meta">${seg.roman && seg.roman !== 'chr' ? `${seg.roman} ` : ''}${formatTime(start)}</span>
      `;
      btn.title = `${seg.symbol} (${formatTime(start)} – ${formatTime(end)}) — Click to seek & target on fretboard`;
      btn.addEventListener('click', () => {
        this.seekTo(start);
        this.lastReportedMediaTime = start;
        this.lastReportedPerfNow = performance.now();
        this.activateSegment(idx, false);
        this.updateRibbonPosition(start, false);
      });
      track.appendChild(btn);

      const fillEl = btn.querySelector('.yt-ribbon-fill');
      this.ribbonLayout.push({ start, end, x: cursorX, width, el: btn, fillEl });
      cursorX += width + RIBBON_GAP_PX;
    });

    const curSeg = this.analysis.segments[this.activeSegIdx];
    this.updateRibbonPosition(curSeg ? curSeg.start : 0, false);
  }

  updateRibbonPosition(timeSec) {
    if (!this.ribbonTrackEl || !this.ribbonLayout.length) return;
    const t = Math.max(0, Number(timeSec) || 0);
    let activeIdx = 0;
    let frac = 0;
    const first = this.ribbonLayout[0];
    const last = this.ribbonLayout[this.ribbonLayout.length - 1];

    if (t <= first.start) {
      activeIdx = 0;
      frac = 0;
    } else if (t >= last.end) {
      activeIdx = this.ribbonLayout.length - 1;
      frac = 1;
    } else {
      for (let i = 0; i < this.ribbonLayout.length; i += 1) {
        const item = this.ribbonLayout[i];
        if (t >= item.start && t < item.end) {
          activeIdx = i;
          frac = Math.max(0, Math.min(1, (t - item.start) / Math.max(0.05, item.end - item.start)));
          break;
        }
        if (i < this.ribbonLayout.length - 1 && t >= item.end && t < this.ribbonLayout[i + 1].start) {
          activeIdx = i;
          frac = 1;
          break;
        }
      }
    }

    const active = this.ribbonLayout[activeIdx];
    const playheadTrackX = active.x + frac * active.width;
    const needleOffset = this.ribbonNeedleEl?.offsetLeft || RIBBON_PLAYHEAD_OFFSET_PX;
    const tx = needleOffset - playheadTrackX;
    this.ribbonTrackEl.style.transform = `translate3d(${tx.toFixed(2)}px, 0, 0)`;

    if (this.lastFilledSegIdx >= 0 && this.lastFilledSegIdx !== activeIdx) {
      const prev = this.ribbonLayout[this.lastFilledSegIdx];
      if (prev?.fillEl) prev.fillEl.style.transform = 'scaleX(0)';
    }
    if (active?.fillEl) {
      const remaining = Math.max(0, Math.min(1, 1 - frac));
      active.fillEl.style.transform = `scaleX(${remaining.toFixed(3)})`;
    }
    this.lastFilledSegIdx = activeIdx;
  }

  seekTo(seconds) {
    const audioEl = document.getElementById('yt-fallback-audio');
    const ytPlaying = this.ytPlayer && typeof this.ytPlayer.getPlayerState === 'function' && this.ytPlayer.getPlayerState() === 1;

    if (audioEl && !audioEl.paused) {
      audioEl.currentTime = seconds;
    } else if (this.ytPlayer && typeof this.ytPlayer.seekTo === 'function') {
      try {
        this.ytPlayer.seekTo(seconds, true);
        if (!ytPlaying && typeof this.ytPlayer.playVideo === 'function') {
          this.ytPlayer.playVideo();
        }
      } catch {
        if (audioEl) audioEl.currentTime = seconds;
      }
    } else if (audioEl) {
      audioEl.currentTime = seconds;
    }
  }

  getCurrentPlaybackTime() {
    const audioEl = document.getElementById('yt-fallback-audio');
    if (audioEl && !audioEl.paused && !Number.isNaN(audioEl.currentTime)) {
      return { time: audioEl.currentTime, playing: true };
    }
    if (this.ytPlayer && typeof this.ytPlayer.getCurrentTime === 'function') {
      try {
        const st = typeof this.ytPlayer.getPlayerState === 'function' ? this.ytPlayer.getPlayerState() : -1;
        return { time: this.ytPlayer.getCurrentTime() || 0, playing: st === 1 };
      } catch {
        return { time: 0, playing: false };
      }
    }
    return { time: audioEl ? audioEl.currentTime || 0 : 0, playing: false };
  }

  getInterpolatedPlaybackTime() {
    const { time, playing } = this.getCurrentPlaybackTime();
    const now = performance.now();
    const audioEl = document.getElementById('yt-fallback-audio');
    if (audioEl && !audioEl.paused && !Number.isNaN(audioEl.currentTime)) {
      this.lastReportedMediaTime = time;
      this.lastReportedPerfNow = now;
      this.lastMediaPlaying = true;
      return { time, playing: true };
    }
    if (!playing) {
      this.lastReportedMediaTime = time;
      this.lastReportedPerfNow = now;
      this.lastMediaPlaying = false;
      return { time, playing: false };
    }
    if (!this.lastMediaPlaying || Math.abs(time - this.lastReportedMediaTime) > 0.005) {
      this.lastReportedMediaTime = time;
      this.lastReportedPerfNow = now;
      this.lastMediaPlaying = true;
      return { time, playing: true };
    }
    // Smoothly interpolate between YouTube's ~4 Hz getCurrentTime() ticks
    const elapsedSec = Math.min(0.35, Math.max(0, (now - this.lastReportedPerfNow) / 1000)) * this.playbackRate;
    const duration = this.analysis?.duration || Infinity;
    return { time: Math.min(duration, time + elapsedSec), playing: true };
  }

  activateSegment(idx, _scrollIntoView = true) {
    if (!this.analysis || !this.analysis.segments[idx]) return;
    if (this.activeSegIdx === idx) return;
    this.activeSegIdx = idx;

    const rawSeg = this.analysis.segments[idx];
    const seg = this.hydrateChord(rawSeg) || rawSeg;
    this.analysis.segments[idx] = { ...rawSeg, ...seg, start: rawSeg.start, end: rawSeg.end };
    const nextSeg = this.analysis.segments[idx + 1] || null;

    const nextCard = document.getElementById('yt-next-chord');
    const frame = document.getElementById('yt-player-frame');

    if (frame) {
      frame.classList.remove('func-tonic', 'func-predominant', 'func-dominant');
      frame.classList.add(`func-${seg.func}`, 'is-synced');
    }

    this.paintNowChord(seg, 'NOW');
    if (nextCard) {
      if (nextSeg) {
        nextCard.className = `yt-chord-display yt-next func-${nextSeg.func}`;
        nextCard.innerHTML = `
          <span class="yt-cd-label">NEXT</span>
          <strong class="yt-cd-sym">${nextSeg.symbol}</strong>
          <span class="yt-cd-tones">${formatTime(nextSeg.start)}</span>
        `;
      } else {
        nextCard.className = 'yt-chord-display yt-next';
        nextCard.innerHTML = `<span class="yt-cd-label">NEXT</span><strong class="yt-cd-sym">—</strong>`;
      }
    }

    document.querySelectorAll('.yt-seg-pill').forEach((el) => {
      const isCur = Number(el.dataset.segIdx) === idx;
      el.classList.toggle('is-current', isCur);
    });

    this.onChordChange?.(seg);
  }

  syncPlayheadUI() {
    if (!this.analysis || !this.analysis.segments.length) return { playing: false };
    const { time, playing } = this.getInterpolatedPlaybackTime();
    const timeEl = document.getElementById('yt-playhead-time');
    const playBtn = document.getElementById('btn-deck-play');
    const seekInput = document.getElementById('input-deck-seek');
    if (timeEl) {
      timeEl.textContent = `${formatTime(time)} / ${formatTime(this.analysis.duration)}`;
    }
    if (playBtn) {
      playBtn.textContent = playing ? '⏸' : '▶';
    }
    if (seekInput && !this.isSeeking && this.analysis.duration > 0) {
      seekInput.max = String(Math.floor(this.analysis.duration));
      seekInput.value = String(Math.min(this.analysis.duration, time));
    }

    // Drive smooth ribbon scroll & active block draining fill
    this.updateRibbonPosition(time);

    if (playing) {
      if (this.loopA !== null && this.loopB !== null && time >= this.loopB) {
        this.seekTo(this.loopA);
      }
      const segs = this.analysis.segments;
      let curIdx = -1;
      for (let i = 0; i < segs.length; i += 1) {
        if (time >= segs[i].start && time < segs[i].end) {
          curIdx = i;
          this.activateSegment(i, false);
          break;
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
            this.onKeyDetected?.(kc.keyId, kc.focusMode || 'major');
            if (prevIdx !== -1) {
              this.showModulationToast(`Modulation → ${kc.keyLabel || kc.keyId}`);
            }
          }
        }
      }

      // 1s Lookahead Ghost Preview emission
      const nextSeg = curIdx >= 0
        ? segs[curIdx + 1] || null
        : segs.find((s) => s.start >= time) || null;
      if (nextSeg && nextSeg.start - time <= 1.0 && nextSeg.start - time >= 0) {
        const hydratedNext = this.hydrateChord(nextSeg) || nextSeg;
        this.emitUpcomingChord({ ...nextSeg, ...hydratedNext, start: nextSeg.start, end: nextSeg.end });
      } else {
        this.emitUpcomingChord(null);
      }
    } else {
      this.emitUpcomingChord(null);
    }
    return { playing };
  }

  startSyncLoop() {
    if (this.rafId) return;
    let idleFrames = 0;
    const step = () => {
      if (!this.analysis || !this.analysis.segments.length) {
        this.rafId = null;
        return;
      }
      const { playing } = this.syncPlayheadUI();
      if (playing) {
        idleFrames = 0;
      } else {
        idleFrames += 1;
        // Stop polling after ~1.5s of paused state so we don't burn CPU at 60fps while idle
        if (idleFrames > 90) {
          this.rafId = null;
          return;
        }
      }
      this.rafId = requestAnimationFrame(step);
    };
    this.rafId = requestAnimationFrame(step);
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
    try {
      this.setStatus('Select this tab & check "Share tab audio" to detect chords live...', 'loading');
      this.tabStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const audioTracks = this.tabStream.getAudioTracks();
      if (!audioTracks.length) {
        this.stopTabCapture();
        this.setStatus('No tab audio track shared. Check "Share tab audio" and try again.', 'error');
        return false;
      }
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      this.tabCtx = new AudioCtx();
      const src = this.tabCtx.createMediaStreamSource(new MediaStream(audioTracks));
      this.tabAnalyser = this.tabCtx.createAnalyser();
      this.tabAnalyser.fftSize = 8192;
      src.connect(this.tabAnalyser);

      // Clean up automatically if the user clicks the browser's native "Stop sharing" button
      audioTracks[0].addEventListener('ended', () => {
        this.stopTabCapture();
        document.getElementById('btn-yt-tab-capture')?.classList.remove('is-active');
        this.setStatus('Live Tab Audio sharing ended.', 'idle');
      });

      this.setStatus(
        'Live Tab Audio active — chords calm down until a real block of notes shows (melody alone won’t flip them).',
        'ready'
      );
      this.liveChordId = null;
      this.liveCandidateId = null;
      this.liveCandidateCount = 0;
      this.liveChordChangedAt = 0;
      this.liveSmoothedChroma = null;
      this.liveChromaAccum = new Float64Array(12);
      this.liveChromaFrames = 0;
      this.liveCaptureStartedAt = this.tabCtx.currentTime;
      // Fresh live timeline so Save Timeline JSON can work after a Live Tab session
      this.analysis = null;
      this.activeSegIdx = -1;
      this.activeKeyChangeIdx = -1;
      this.emitUpcomingChord(null);
      let lastUpdate = 0;
      const tick = () => {
        if (!this.tabAnalyser) return;
        const now = performance.now();
        if (now - lastUpdate > 160) {
          lastUpdate = now;
          const keyCtx = this.getCurrentKeyContext();
          const { chord, chroma, smoothedChroma } = analyzeLiveAnalyser(
            this.tabAnalyser,
            this.tabCtx.sampleRate,
            keyCtx,
            { prevChroma: this.liveSmoothedChroma, smooth: 0.72 }
          );
          if (smoothedChroma) this.liveSmoothedChroma = smoothedChroma;
          if (chroma && chroma.length === 12 && this.liveChromaAccum) {
            for (let i = 0; i < 12; i += 1) {
              this.liveChromaAccum[i] += Number(chroma[i]) || 0;
            }
            this.liveChromaFrames += 1;
          }
          this.updateChromaBars(chroma);
          const liveSec = Math.max(0, (this.tabCtx?.currentTime || 0) - (this.liveCaptureStartedAt || 0));

          if (!chord) {
            // Melody-only / sparse frame: hold the last committed chord; extend its segment
            if (this.liveChordId && this.analysis?.segments?.length) {
              const last = this.analysis.segments[this.analysis.segments.length - 1];
              if (last && last.id === this.liveChordId) {
                last.end = Math.max(last.end, liveSec + 0.05);
                this.analysis.duration = Math.max(this.analysis.duration || 0, last.end);
              }
            }
          } else if (chord.id === this.liveChordId) {
            this.liveCandidateId = null;
            this.liveCandidateCount = 0;
            if (this.analysis?.segments?.length) {
              const last = this.analysis.segments[this.analysis.segments.length - 1];
              if (last && last.id === chord.id) {
                last.end = Math.max(last.end, liveSec + 0.05);
                this.analysis.duration = Math.max(this.analysis.duration || 0, last.end);
              }
            }
          } else {
            // Hysteresis: same new candidate must win several frames + min hold
            if (chord.id === this.liveCandidateId) {
              this.liveCandidateCount += 1;
            } else {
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
              const frame = document.getElementById('yt-player-frame');
              if (frame) {
                frame.classList.remove('func-tonic', 'func-predominant', 'func-dominant');
                frame.classList.add(`func-${playable.func}`, 'is-synced');
              }
              this.paintNowChord(playable, 'LIVE TAB');
              this.recordLiveChordSegment(playable, liveSec);
              this.onChordChange?.(playable);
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

  stopTabCapture() {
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
    this.liveChordId = null;
    this.liveCandidateId = null;
    this.liveCandidateCount = 0;
    this.liveChordChangedAt = 0;
    this.liveSmoothedChroma = null;
    this.liveCaptureStartedAt = 0;
    this.emitUpcomingChord(null);
  }
}
