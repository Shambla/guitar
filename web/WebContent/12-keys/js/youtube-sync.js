/**
 * YouTube Play-Along & Real-Time Audio Chord Detector Studio.
 * Combines:
 *   1. Embedded YouTube IFrame Player + synced same-origin audio player
 *   2. Real audio decoding & FFT Chromagram Chord/Key timeline analysis (/api/yt-resolve + /api/yt-stream)
 *   3. Optional Live Tab Audio Capture (getDisplayMedia) for real-time streaming analysis
 */

import { analyzeAudioBuffer, analyzeLiveAnalyser } from './chord-detector.js';

const PC_LABELS = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YT_URL_RE = /(?:v=|\/embed\/|\/shorts\/|youtu\.be\/)([A-Za-z0-9_-]{11})/;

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
  constructor({ onChordChange, onKeyDetected, getCurrentKeyContext }) {
    this.onChordChange = onChordChange;
    this.onKeyDetected = onKeyDetected;
    this.getCurrentKeyContext = getCurrentKeyContext;

    this.analysis = null;
    this.videoMeta = null;
    this.activeSegIdx = -1;
    this.ytPlayer = null;
    this.ytApiReady = false;
    this.rafId = null;
    this.localAudioObjectUrl = null;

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

    if (window.YT && window.YT.Player) {
      mount.innerHTML = '<div id="yt-iframe-slot"></div>';
      this.ytPlayer = new window.YT.Player('yt-iframe-slot', {
        videoId,
        width: '100%',
        height: '100%',
        playerVars: {
          rel: 0,
          modestbranding: 1,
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

  async loadAndAnalyze(query) {
    const q = (query || '').trim();
    if (!q) return;

    this.stopTabCapture();
    this.setStatus('Resolving YouTube track & fetching audio...', 'loading');

    const directId = extractClientVideoId(q);

    try {
      const res = await fetch(`/api/yt-resolve?q=${encodeURIComponent(q)}`);
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        // Static host (e.g. Vercel / brianstreckfus.com) without local server.py
        if (directId) {
          this.videoMeta = { id: directId, title: `YouTube (${directId})`, uploader: 'YouTube Embed' };
          this.mountYouTubePlayer(directId);
          const titleEl = document.getElementById('yt-track-title');
          if (titleEl) titleEl.textContent = `YouTube Embed (${directId})`;
          this.setStatus(
            'Static host mode: YouTube video loaded! Click "Live Tab Audio" or "Local Audio" to detect chords without a local server.',
            'ready'
          );
          return;
        }
        throw new Error('Static host mode: paste a direct YouTube URL/ID to embed, or click "Local Audio" / "Live Tab Audio" to detect chords.');
      }

      const meta = await res.json();
      if (!res.ok || meta.error) {
        if (directId) {
          this.videoMeta = { id: directId, title: `YouTube (${directId})`, uploader: 'YouTube Embed' };
          this.mountYouTubePlayer(directId);
          const titleEl = document.getElementById('yt-track-title');
          if (titleEl) titleEl.textContent = `YouTube Embed (${directId})`;
          this.setStatus(
            `YouTube video loaded (audio download unavailable: ${meta.error || 'yt-dlp missing'}). Use "Live Tab Audio" or "Local Audio" for chords.`,
            'ready'
          );
          return;
        }
        throw new Error(meta.error || 'Failed to resolve YouTube video.');
      }

      this.videoMeta = meta;
      this.mountYouTubePlayer(meta.id);

      const audioEl = document.getElementById('yt-fallback-audio');
      if (audioEl) {
        if (this.localAudioObjectUrl) {
          URL.revokeObjectURL(this.localAudioObjectUrl);
          this.localAudioObjectUrl = null;
        }
        audioEl.src = meta.streamUrl;
        audioEl.onplay = () => {
          if (this.ytPlayer && typeof this.ytPlayer.pauseVideo === 'function') {
            try { this.ytPlayer.pauseVideo(); } catch { /* ignore */ }
          }
          this.applyVolumeToPlayers();
          this.startSyncLoop();
        };
      }
      this.applyVolumeToPlayers();

      const titleEl = document.getElementById('yt-track-title');
      if (titleEl) {
        titleEl.textContent = `${meta.title} — ${meta.uploader}`;
      }

      this.setStatus('Decoding audio & detecting key + chords (FFT Chromagram)...', 'loading');

      const audioRes = await fetch(meta.streamUrl);
      if (!audioRes.ok) throw new Error('Could not stream cached track audio.');
      const arrBuf = await audioRes.arrayBuffer();
      await this.decodeAndApplyAudio(arrBuf);
    } catch (err) {
      this.setStatus(`Error: ${err?.message || 'Could not analyze track.'}`, 'error');
    }
  }

  /**
   * 100% client-side chord analysis for any local MP3/WAV/M4A/OGG file (works on Vercel / offline).
   */
  async loadLocalAudioFile(file) {
    if (!file) return;
    this.stopTabCapture();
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

    this.setStatus(`Decoding "${file.name}" & detecting chords in-browser...`, 'loading');

    try {
      if (this.localAudioObjectUrl) {
        URL.revokeObjectURL(this.localAudioObjectUrl);
      }
      this.localAudioObjectUrl = URL.createObjectURL(file);

      const audioEl = document.getElementById('yt-fallback-audio');
      if (audioEl) {
        audioEl.src = this.localAudioObjectUrl;
        audioEl.onplay = () => {
          this.applyVolumeToPlayers();
          this.startSyncLoop();
        };
      }
      this.applyVolumeToPlayers();

      const arrBuf = await file.arrayBuffer();
      await this.decodeAndApplyAudio(arrBuf);
    } catch (err) {
      this.setStatus(`Error decoding audio file: ${err?.message || 'Unsupported format.'}`, 'error');
    }
  }

  async decodeAndApplyAudio(arrBuf) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const decodeCtx = new AudioCtx();
    const audioBuffer = await decodeCtx.decodeAudioData(arrBuf);
    decodeCtx.close().catch(() => {});

    this.analysis = analyzeAudioBuffer(audioBuffer);
    this.activeSegIdx = -1;

    this.renderAnalysisSummary();
    this.renderTimeline();
    this.updateChromaBars(this.analysis.chromaSummary);
    this.setStatus(
      `Analyzed ${this.analysis.segments.length} chord changes (${formatTime(this.analysis.duration)}) · Click play or any chord below!`,
      'ready'
    );

    const autoSync = document.getElementById('chk-yt-autosync');
    if (!autoSync || autoSync.checked) {
      this.onKeyDetected?.(this.analysis.keyId, this.analysis.focusMode);
    }

    if (this.analysis.segments.length) {
      this.activateSegment(0, false);
    }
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
    if (!mount || !this.analysis) return;
    mount.innerHTML = '';

    this.analysis.segments.forEach((seg, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `yt-seg-pill func-${seg.func}`;
      btn.dataset.segIdx = String(idx);
      btn.innerHTML = `
        <span class="yt-seg-sym">${seg.symbol}</span>
        <span class="yt-seg-meta">${seg.roman !== 'chr' ? seg.roman : ''} ${formatTime(seg.start)}</span>
      `;
      btn.title = `${seg.symbol} (${formatTime(seg.start)} – ${formatTime(seg.end)}) — Click to seek & target on fretboard`;
      btn.addEventListener('click', () => {
        this.seekTo(seg.start);
        this.activateSegment(idx, true);
      });
      mount.appendChild(btn);
    });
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

  activateSegment(idx, scrollIntoView = true) {
    if (!this.analysis || !this.analysis.segments[idx]) return;
    if (this.activeSegIdx === idx) return;
    this.activeSegIdx = idx;

    const seg = this.analysis.segments[idx];
    const nextSeg = this.analysis.segments[idx + 1] || null;

    const nowCard = document.getElementById('yt-now-chord');
    const nextCard = document.getElementById('yt-next-chord');
    const frame = document.getElementById('yt-player-frame');

    if (frame) {
      frame.classList.remove('func-tonic', 'func-predominant', 'func-dominant');
      frame.classList.add(`func-${seg.func}`, 'is-synced');
    }

    if (nowCard) {
      nowCard.className = `yt-chord-display func-${seg.func}`;
      nowCard.innerHTML = `
        <span class="yt-cd-label">NOW</span>
        <strong class="yt-cd-sym">${seg.symbol}</strong>
        <span class="yt-cd-tones">${seg.chordToneNames.join(' · ')}</span>
      `;
    }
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
      if (isCur && scrollIntoView) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
      }
    });

    this.onChordChange?.(seg);
  }

  syncPlayheadUI() {
    if (!this.analysis || !this.analysis.segments.length) return { playing: false };
    const { time, playing } = this.getCurrentPlaybackTime();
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
    if (playing) {
      if (this.loopA !== null && this.loopB !== null && time >= this.loopB) {
        this.seekTo(this.loopA);
      }
      const segs = this.analysis.segments;
      for (let i = 0; i < segs.length; i += 1) {
        if (time >= segs[i].start && time < segs[i].end) {
          this.activateSegment(i, true);
          break;
        }
      }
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

      this.setStatus('Live Tab Audio active — detecting chords in real time!', 'ready');
      let lastUpdate = 0;
      const tick = () => {
        if (!this.tabAnalyser) return;
        const now = performance.now();
        if (now - lastUpdate > 160) {
          lastUpdate = now;
          const keyCtx = this.getCurrentKeyContext();
          const { chord, chroma } = analyzeLiveAnalyser(this.tabAnalyser, this.tabCtx.sampleRate, keyCtx);
          this.updateChromaBars(chroma);
          if (chord) {
            const nowCard = document.getElementById('yt-now-chord');
            const frame = document.getElementById('yt-player-frame');
            if (frame) {
              frame.classList.remove('func-tonic', 'func-predominant', 'func-dominant');
              frame.classList.add(`func-${chord.func}`, 'is-synced');
            }
            if (nowCard) {
              nowCard.className = `yt-chord-display func-${chord.func}`;
              nowCard.innerHTML = `
                <span class="yt-cd-label">LIVE TAB</span>
                <strong class="yt-cd-sym">${chord.symbol}</strong>
                <span class="yt-cd-tones">${chord.chordToneNames.join(' · ')}</span>
              `;
            }
            this.onChordChange?.(chord);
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
  }
}
