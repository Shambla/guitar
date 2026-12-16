/**
 * Main controller for 12 Keys Interactive Guitar Studio — Improvisation & Chordify Edition.
 */

import { KEYS, FUNCTION_META, MODE_META, getKeyContext, getPentatonicPitchClasses } from './music-theory.js';
import { getDiatonicChords, getProgressionPresets, renderMiniChordSVG } from './chord-engine.js';
import { GuitarAudioEngine } from './audio-engine.js';
import { renderNotationSVG } from './notation-renderer.js';
import { renderFretboardSVG } from './fretboard-renderer.js';
import { FlowAssetManager, FLOW_SLOTS } from './flow-assets.js';
import { triggerSingleKeyPrint, triggerPacketPrint } from './print-export.js';
import { MicPitchDetector } from './mic-tuner.js';
import { YouTubeChordStudio } from './youtube-sync.js';

const state = {
  keyId: 'C',
  focusMode: 'major', // 'major' | 'minor' | 'harmonicMinor'
  theme: 'neon', // 'neon' | 'print'
  inkMode: 'color', // 'color' | 'bw'
  labelMode: 'notes', // 'notes' | 'degrees' | 'functions'
  tone: 'electric', // 'acoustic' | 'electric' | 'neon'
  bpm: 96,
  direction: 'up', // 'up' | 'down' | 'updown'
  loop: false,
  isPlaying: false,
  seqTimer: null,
  seqStep: 0,
  lastActiveNote: null,

  // Chordify-style Chord Progression & Improv state
  voicingStyle: 'triads', // 'triads' | 'jazz7'
  selectedChordIndex: null, // 0..6 or null
  progressionPresetId: 'pop',
  loopDegrees: [0, 4, 5, 3], // active 4-bar (or custom) progression degree indices
  isJamming: false,
  jamTimer: null,
  jamBar: 0,
  jamBeat: 0,

  // Improv Box & Pentatonic filters
  scaleFilter: 'full', // 'full' | 'pentatonic'
  boxFilter: 'all', // 'all' | 'open' | 'pos2' | 'pos3' | 'pos4' | 'pos5'

  // Live YouTube chord target & Mic pitch state
  ytActiveChord: null,
  micPitch: null,
};

const audio = new GuitarAudioEngine();
let flowManager = null;
let micDetector = null;
let ytStudio = null;

function getCurrentContext() {
  return getKeyContext(state.keyId, state.focusMode);
}

function getCurrentChords(ctx = getCurrentContext()) {
  return getDiatonicChords(ctx, state.voicingStyle);
}

function getActiveChord(chords = getCurrentChords()) {
  if (state.isJamming && state.loopDegrees.length) {
    const deg = state.loopDegrees[state.jamBar % state.loopDegrees.length];
    return chords[deg] || null;
  }
  if (state.ytActiveChord) {
    return state.ytActiveChord;
  }
  if (state.selectedChordIndex !== null && chords[state.selectedChordIndex]) {
    return chords[state.selectedChordIndex];
  }
  return null;
}

function updateReadout(note) {
  const readout = document.getElementById('note-readout');
  if (!readout) return;
  if (!note) {
    const ctx = getCurrentContext();
    const modeLabel = ctx.focusMode === 'harmonicMinor'
      ? ctx.key.minorName.replace('minor', 'Harmonic minor')
      : ctx.focusMode === 'minor'
        ? ctx.key.minorName
        : ctx.key.majorName;
    readout.innerHTML = `<span class="readout-muted">Click any fret, chord, staff note, or TAB — press <kbd>Space</kbd> to play ${modeLabel}</span>`;
    return;
  }
  const meta = FUNCTION_META[note.func] || FUNCTION_META.tonic;
  const fnLabel = `${meta.label} (${meta.colorName})`;
  readout.innerHTML = `
    <span class="readout-pill func-${note.func}">${note.display}</span>
    <span>Degree <strong>${note.degreeLabel}</strong></span>
    <span class="readout-sep">·</span>
    <span><strong>${fnLabel}</strong></span>
    <span class="readout-sep">·</span>
    <span>String ${note.stringNumber}, Fret ${note.fret}</span>
    ${note.tendency ? `<span class="readout-sep">·</span><span class="readout-tendency">${note.tendency}</span>` : ''}
  `;
}

function clearHighlights() {
  document.querySelectorAll('.is-active-note, .is-unison-pulse, .is-vibrating').forEach((el) => {
    el.classList.remove('is-active-note', 'is-unison-pulse', 'is-vibrating');
  });
}

function highlightNote(note, durationMs = 750) {
  clearHighlights();

  document
    .querySelectorAll(`.notation-item[data-midi="${note.midi}"]`)
    .forEach((el) => el.classList.add('is-active-note'));

  const exactFret = document.querySelector(
    `.fret-note[data-string="${note.stringNumber}"][data-fret="${note.fret}"]`
  );
  if (exactFret) exactFret.classList.add('is-active-note');

  document
    .querySelectorAll(`.fret-note[data-pc="${note.pc}"]`)
    .forEach((el) => el.classList.add('is-unison-pulse'));

  // Only vibrate procedural SVG strings when NOT using the custom Nano Banana 3 neck image
  const fbSvg = document.querySelector('.fretboard-svg');
  if (fbSvg && !fbSvg.classList.contains('has-flow-neck')) {
    const stringLine = fbSvg.querySelector(`[data-string-line="${note.stringNumber}"]`);
    if (stringLine) {
      stringLine.classList.remove('is-vibrating');
      void stringLine.getBoundingClientRect();
      stringLine.classList.add('is-vibrating');
    }
  }

  updateReadout(note);

  if (highlightNote._clearTimer) clearTimeout(highlightNote._clearTimer);
  if (!state.isPlaying) {
    highlightNote._clearTimer = setTimeout(() => {
      clearHighlights();
    }, durationMs);
  }
}

function playInteractiveNote(note) {
  audio.playNote(note.midi, {
    stringNumber: note.stringNumber,
    fret: note.fret,
    tone: state.tone,
  });
  state.lastActiveNote = note;
  highlightNote(note, 900);
}

function stopSequence() {
  state.isPlaying = false;
  if (state.seqTimer) {
    clearTimeout(state.seqTimer);
    state.seqTimer = null;
  }
  clearHighlights();
  const btn = document.getElementById('btn-play-scale');
  if (btn) {
    btn.classList.remove('is-playing');
    btn.textContent = '▶ Play Scale';
  }
}

function stopJamLoop() {
  state.isJamming = false;
  if (state.jamTimer) {
    clearTimeout(state.jamTimer);
    state.jamTimer = null;
  }
  state.jamBeat = 0;
  const btn = document.getElementById('btn-jam-loop');
  if (btn) {
    btn.classList.remove('is-playing');
    btn.textContent = '▶ Jam Loop';
  }
  document.querySelectorAll('.beat-dot').forEach((d) => d.classList.remove('is-active'));
  renderChordStudio();
  renderFretboardOnly();
}

function startJamLoop() {
  stopSequence();
  stopJamLoop();
  if (!state.loopDegrees.length) return;

  state.isJamming = true;
  state.jamBar = 0;
  state.jamBeat = 0;

  const btn = document.getElementById('btn-jam-loop');
  if (btn) {
    btn.classList.add('is-playing');
    btn.textContent = '■ Stop Jam';
  }

  const tick = () => {
    if (!state.isJamming) return;
    const ctx = getCurrentContext();
    const chords = getCurrentChords(ctx);
    const deg = state.loopDegrees[state.jamBar % state.loopDegrees.length];
    const chord = chords[deg];
    const beatMs = Math.round((60 / state.bpm) * 1000);

    // Update beat cursor dots
    document.querySelectorAll('.beat-dot').forEach((d) => {
      d.classList.toggle('is-active', Number(d.dataset.beat) === state.jamBeat);
    });

    if (state.jamBeat === 0 && chord) {
      // Bar downbeat: strum full chord + live-shift fretboard chord targets!
      audio.playBeatPulse(true);
      audio.playChord(chord.midis, {
        tone: state.tone,
        strumMs: 24,
        duration: Math.max(1.5, (beatMs * 3.6) / 1000),
        velocity: 0.95,
      });
      renderChordStudio(ctx, chords);
      renderFretboardOnly(ctx, chords);
    } else if (state.jamBeat === 2 && chord) {
      // Beat 3: light rhythmic re-strum to keep improv pocket grooving
      audio.playBeatPulse(false);
      audio.playChord(chord.midis.slice(-4), {
        tone: state.tone,
        strumMs: 18,
        duration: Math.max(0.9, (beatMs * 1.8) / 1000),
        velocity: 0.52,
      });
    } else {
      audio.playBeatPulse(false);
    }

    state.jamBeat += 1;
    if (state.jamBeat >= 4) {
      state.jamBeat = 0;
      state.jamBar = (state.jamBar + 1) % state.loopDegrees.length;
    }

    state.jamTimer = setTimeout(tick, beatMs);
  };

  tick();
}

function buildSequenceOrder(seq) {
  if (state.direction === 'down') return [...seq].reverse();
  if (state.direction === 'updown') return [...seq, ...seq.slice(0, -1).reverse()];
  return [...seq];
}

function startSequence() {
  stopJamLoop();
  stopSequence();
  const ctx = getCurrentContext();
  const notes = buildSequenceOrder(ctx.scaleSequence);
  if (!notes.length) return;

  state.isPlaying = true;
  state.seqStep = 0;

  const btn = document.getElementById('btn-play-scale');
  if (btn) {
    btn.classList.add('is-playing');
    btn.textContent = '■ Stop Scale';
  }

  const stepTick = () => {
    if (!state.isPlaying) return;
    const note = notes[state.seqStep];
    const intervalMs = Math.round((60 / state.bpm) * 1000);
    audio.playNote(note.midi, {
      stringNumber: note.stringNumber,
      fret: note.fret,
      tone: state.tone,
      duration: Math.max(0.85, (intervalMs / 1000) * 1.9),
    });
    highlightNote(note, intervalMs);

    state.seqStep += 1;
    if (state.seqStep >= notes.length) {
      if (state.loop) {
        state.seqStep = 0;
        state.seqTimer = setTimeout(stepTick, intervalMs);
      } else {
        state.seqTimer = setTimeout(() => {
          stopSequence();
        }, intervalMs);
      }
    } else {
      state.seqTimer = setTimeout(stepTick, intervalMs);
    }
  };

  stepTick();
}

function syncPresetForMode() {
  const presets = getProgressionPresets(state.focusMode);
  const sel = document.getElementById('select-progression');
  if (sel) {
    sel.innerHTML = '';
    presets.forEach((p) => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.label;
      sel.appendChild(opt);
    });
  }
  const match = presets.find((p) => p.id === state.progressionPresetId) || presets[0];
  state.progressionPresetId = match.id;
  state.loopDegrees = [...match.degrees];
  if (sel) sel.value = match.id;
}

function renderKeyRail() {
  const rail = document.getElementById('key-rail');
  if (!rail) return;
  rail.innerHTML = '';
  const isMinorFamily = state.focusMode === 'minor' || state.focusMode === 'harmonicMinor';

  KEYS.forEach((k) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `key-chip${k.id === state.keyId ? ' is-active' : ''}`;
    btn.dataset.keyId = k.id;
    btn.innerHTML = `
      <span class="key-chip-main">${isMinorFamily ? k.minorName.replace(' minor', 'm') : k.majorName.replace(' Major', '')}</span>
      <span class="key-chip-sub">${k.sigLabel}</span>
    `;
    btn.title = `${k.majorName} / ${k.minorName} (${k.sigDescription})`;
    btn.addEventListener('click', () => {
      stopSequence();
      stopJamLoop();
      state.keyId = k.id;
      renderAll();
    });
    rail.appendChild(btn);
  });
}

function renderHeaderAndLegend(ctx) {
  const titleEl = document.getElementById('active-key-title');
  const sigEl = document.getElementById('active-key-sig');
  const enhEl = document.getElementById('active-key-enharmonic');
  const legendEl = document.getElementById('tendency-legend');

  if (titleEl) {
    if (state.focusMode === 'major') {
      titleEl.innerHTML = `<span class="title-focus">${ctx.key.majorName}</span> <span class="title-slash">/</span> <span class="title-secondary">${ctx.key.minorName}</span>`;
    } else if (state.focusMode === 'minor') {
      titleEl.innerHTML = `<span class="title-focus">${ctx.key.minorName}</span> <span class="title-slash">/</span> <span class="title-secondary">${ctx.key.majorName}</span>`;
    } else if (state.focusMode === 'harmonicMinor') {
      titleEl.innerHTML = `<span class="title-focus">${ctx.key.minorName.replace('minor', 'Harmonic minor')}</span> <span class="title-slash">/</span> <span class="title-secondary">${ctx.key.majorName}</span>`;
    } else {
      const m = MODE_META[state.focusMode] || MODE_META.major;
      titleEl.innerHTML = `<span class="title-focus">${ctx.modalRootDisplay} ${m.shortLabel}</span> <span class="title-slash">·</span> <span class="title-secondary">${ctx.key.majorName} Parent</span>`;
    }
  }
  if (sigEl) sigEl.textContent = ctx.key.sigDescription;
  if (enhEl) {
    enhEl.textContent = ctx.key.enharmonicSubtitle || '';
    enhEl.hidden = !ctx.key.enharmonicSubtitle;
  }

  if (legendEl) {
    const mode = MODE_META[state.focusMode] || MODE_META.major;
    const lg = mode.legend;
    legendEl.innerHTML = `
      <div class="legend-item leg-tonic">
        <span class="legend-swatch swatch-tonic"></span>
        <span><strong>${FUNCTION_META.tonic.label}</strong> (${lg.tonic.deg}) — ${lg.tonic.tend}</span>
      </div>
      <div class="legend-item leg-predominant">
        <span class="legend-swatch swatch-predominant"></span>
        <span><strong>${FUNCTION_META.predominant.label}</strong> (${lg.predominant.deg}) — ${lg.predominant.tend}</span>
      </div>
      <div class="legend-item leg-dominant">
        <span class="legend-swatch swatch-dominant"></span>
        <span><strong>${FUNCTION_META.dominant.label}</strong> (${lg.dominant.deg}) — ${lg.dominant.tend}</span>
      </div>
    `;
  }
}

function renderChordStudio(ctx = getCurrentContext(), chords = getCurrentChords(ctx)) {
  const strip = document.getElementById('chord-strip');
  const barsStrip = document.getElementById('jam-bars-strip');
  const clearBtn = document.getElementById('btn-clear-target');
  const activeChord = getActiveChord(chords);

  if (clearBtn) {
    clearBtn.hidden = !activeChord || state.isJamming;
  }

  // Render Jam Loop Bar Pills
  if (barsStrip) {
    barsStrip.innerHTML = '';
    state.loopDegrees.forEach((deg, barIdx) => {
      const ch = chords[deg];
      if (!ch) return;
      const pill = document.createElement('button');
      pill.type = 'button';
      const isLiveBar = state.isJamming && state.jamBar === barIdx;
      pill.className = `jam-bar-pill func-${ch.func}${isLiveBar ? ' is-live-bar' : ''}`;
      pill.innerHTML = `<span class="jb-roman">${ch.roman}</span> <span class="jb-sym">${ch.symbol}</span>`;
      pill.title = 'Click to remove this bar from loop (keeps at least 1 bar)';
      pill.addEventListener('click', () => {
        if (state.loopDegrees.length > 1) {
          state.loopDegrees.splice(barIdx, 1);
          if (state.jamBar >= state.loopDegrees.length) state.jamBar = 0;
          renderChordStudio();
        }
      });
      barsStrip.appendChild(pill);
    });
  }

  // Render 7 Interactive Diatonic Chord Cards
  if (strip) {
    strip.innerHTML = '';
    chords.forEach((ch, idx) => {
      const isSelected = Boolean(activeChord && activeChord.degreeIndex === idx);
      const card = document.createElement('div');
      card.className = `chord-card func-${ch.func}${isSelected ? ' is-selected' : ''}`;
      card.setAttribute('role', 'listitem');
      card.dataset.chordIndex = String(idx);
      card.dataset.chordFunc = ch.func;

      const header = document.createElement('div');
      header.className = 'chord-card-head';
      header.innerHTML = `
        <span class="chord-roman">${ch.roman}</span>
        <button type="button" class="chord-add-btn" title="Add ${ch.symbol} to Jam Loop" aria-label="Add ${ch.symbol} to Jam Loop">+</button>
      `;

      const sym = document.createElement('div');
      sym.className = 'chord-symbol';
      sym.textContent = ch.symbol;

      const diagramWrap = document.createElement('div');
      diagramWrap.className = 'chord-diagram-wrap';
      diagramWrap.appendChild(renderMiniChordSVG(ch));

      card.appendChild(header);
      card.appendChild(sym);
      card.appendChild(diagramWrap);

      // Clicking the card strums the chord and targets its chord tones on the fretboard
      card.addEventListener('click', (ev) => {
        if (ev.target.closest('.chord-add-btn')) return;
        stopSequence();
        if (state.isJamming) stopJamLoop();
        state.ytActiveChord = null;
        state.selectedChordIndex = idx;
        audio.playChord(ch.midis, { tone: state.tone, strumMs: 24, duration: 2.1 });
        renderChordStudio();
        renderFretboardOnly();
      });

      header.querySelector('.chord-add-btn')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (state.loopDegrees.length < 8) {
          state.loopDegrees.push(idx);
          renderChordStudio();
        }
      });

      strip.appendChild(card);
    });
  }
}

function renderFretboardOnly(ctx = getCurrentContext(), chords = getCurrentChords(ctx)) {
  const fretboardMount = document.getElementById('fretboard-mount');
  const targetPill = document.getElementById('active-target-pill');
  const activeChord = getActiveChord(chords);
  const pentatonicPcs = getPentatonicPitchClasses(ctx);

  if (targetPill) {
    if (activeChord) {
      targetPill.hidden = false;
      targetPill.className = `active-target-pill func-${activeChord.func}`;
      targetPill.innerHTML = `<strong>${activeChord.roman} · ${activeChord.symbol}</strong> <span>(${activeChord.chordToneNames.join(' · ')})</span>`;
    } else {
      targetPill.hidden = true;
    }
  }

  if (fretboardMount) {
    fretboardMount.innerHTML = '';
    fretboardMount.appendChild(
      renderFretboardSVG(ctx, {
        labelMode: state.labelMode,
        interactive: true,
        hasFlowNeck: flowManager ? flowManager.hasActiveNeck(state.theme) : false,
        activeChord,
        scaleFilter: state.scaleFilter,
        pentatonicPcs,
        boxFilter: state.boxFilter,
        onNoteClick: (n) => {
          stopSequence();
          playInteractiveNote(n);
        },
      })
    );
  }
}

function renderStudioViews(ctx) {
  const notationMount = document.getElementById('notation-mount');
  const chords = getCurrentChords(ctx);

  if (notationMount) {
    notationMount.innerHTML = '';
    notationMount.appendChild(
      renderNotationSVG(ctx, {
        labelMode: state.labelMode,
        interactive: true,
        onNoteClick: (n) => {
          stopSequence();
          playInteractiveNote(n);
        },
      })
    );
  }

  renderChordStudio(ctx, chords);
  renderFretboardOnly(ctx, chords);
}

function syncControlStates() {
  document.documentElement.setAttribute('data-theme', state.theme);
  document.documentElement.setAttribute('data-ink', state.inkMode);

  document.querySelectorAll('[data-theme-btn]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.themeBtn === state.theme);
  });
  document.querySelectorAll('[data-focus-btn]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.focusBtn === state.focusMode);
  });
  const modeSelect = document.getElementById('select-mode');
  if (modeSelect) modeSelect.value = state.focusMode;
  document.querySelectorAll('[data-label-btn]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.labelBtn === state.labelMode);
  });
  document.querySelectorAll('[data-voicing-btn]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.voicingBtn === state.voicingStyle);
  });
  document.querySelectorAll('[data-scale-filter]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.scaleFilter === state.scaleFilter);
  });
  document.querySelectorAll('[data-box-filter]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.boxFilter === state.boxFilter);
  });

  const bwToggle = document.getElementById('btn-bw-ink');
  if (bwToggle) {
    bwToggle.classList.toggle('is-active', state.inkMode === 'bw');
    bwToggle.setAttribute('aria-pressed', String(state.inkMode === 'bw'));
  }

  const toneSwitcher = document.getElementById('tone-switcher');
  if (toneSwitcher) toneSwitcher.setAttribute('data-active-tone', state.tone);
  document.querySelectorAll('[data-tone-btn]').forEach((b) => {
    const active = b.dataset.toneBtn === state.tone;
    b.classList.toggle('is-active', active);
    b.setAttribute('aria-pressed', String(active));
  });

  const bpmInput = document.getElementById('input-bpm');
  const bpmOut = document.getElementById('bpm-value');
  if (bpmInput) bpmInput.value = String(state.bpm);
  if (bpmOut) bpmOut.textContent = `${state.bpm} BPM`;

  const loopBtn = document.getElementById('btn-loop');
  if (loopBtn) {
    loopBtn.classList.toggle('is-active', state.loop);
    loopBtn.setAttribute('aria-pressed', String(state.loop));
  }
}

function renderFlowModalContent() {
  const list = document.getElementById('flow-slots-list');
  if (!list || !flowManager) return;
  list.innerHTML = '';

  FLOW_SLOTS.forEach((slot) => {
    const isLoaded = Boolean(flowManager.loadedUrls[slot.id]);
    const card = document.createElement('div');
    card.className = 'flow-slot-card';
    card.innerHTML = `
      <div class="flow-slot-head">
        <div>
          <strong>${slot.title}</strong>
          <code class="flow-filename">assets/flow/${slot.filename}</code>
        </div>
        <span class="flow-status ${isLoaded ? 'is-ready' : ''}">${isLoaded ? 'Loaded' : 'Fallback Active'}</span>
      </div>
      <p class="flow-prompt-text">${slot.prompt}</p>
      <div class="flow-slot-actions">
        <button type="button" class="btn-mini" data-copy-prompt="${slot.id}">Copy Prompt</button>
        <label class="btn-mini btn-file-label">
          Preview Local PNG
          <input type="file" accept="image/png,image/webp" data-upload-slot="${slot.id}" hidden />
        </label>
      </div>
    `;
    list.appendChild(card);
  });

  list.querySelectorAll('[data-copy-prompt]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const slot = FLOW_SLOTS.find((s) => s.id === btn.dataset.copyPrompt);
      if (!slot) return;
      try {
        await navigator.clipboard.writeText(slot.prompt);
        const orig = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => { btn.textContent = orig; }, 1400);
      } catch {
        btn.textContent = 'See FLOW_PROMPTS.md';
      }
    });
  });

  list.querySelectorAll('[data-upload-slot]').forEach((input) => {
    input.addEventListener('change', (ev) => {
      const file = ev.target.files?.[0];
      if (file) flowManager.setLocalPreviewFile(input.dataset.uploadSlot, file);
    });
  });

  const cal = flowManager.calibration;
  ['offsetX', 'offsetY', 'scaleX', 'scaleY', 'opacity'].forEach((prop) => {
    const el = document.getElementById(`cal-${prop}`);
    const out = document.getElementById(`cal-${prop}-val`);
    if (el) el.value = String(cal[prop]);
    if (out) out.textContent = prop.startsWith('offset') ? `${cal[prop]}px` : `${cal[prop]}%`;
  });
}

function renderAll() {
  const ctx = getCurrentContext();
  syncControlStates();
  renderKeyRail();
  renderHeaderAndLegend(ctx);
  renderStudioViews(ctx);
  updateReadout(null);
}

function wireEvents() {
  // Theme toggle
  document.querySelectorAll('[data-theme-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.theme = btn.dataset.themeBtn;
      if (state.theme === 'print' && state.tone === 'neon') {
        state.tone = 'acoustic';
        audio.setTone('acoustic');
      }
      renderAll();
    });
  });

  // Major / Natural Minor / Harmonic Minor focus toggle
  document.querySelectorAll('[data-focus-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopSequence();
      stopJamLoop();
      state.focusMode = btn.dataset.focusBtn;
      state.selectedChordIndex = null;
      state.ytActiveChord = null;
      syncPresetForMode();
      renderAll();
    });
  });

  // All 8 Modes selector (Ionian, Dorian, Phrygian, Lydian, Mixolydian, Aeolian, Locrian, Harmonic Minor)
  document.getElementById('select-mode')?.addEventListener('change', (ev) => {
    stopSequence();
    stopJamLoop();
    state.focusMode = ev.target.value;
    state.selectedChordIndex = null;
    state.ytActiveChord = null;
    syncPresetForMode();
    renderAll();
  });

  // Live Guitar Mic Pitch Detector toggle
  document.getElementById('btn-mic-tuner')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-mic-tuner');
    const strip = document.getElementById('mic-tuner-strip');
    if (micDetector?.active) {
      micDetector.stop();
      btn?.classList.remove('is-active');
      btn?.setAttribute('aria-pressed', 'false');
      if (strip) strip.hidden = true;
    } else {
      if (strip) strip.hidden = false;
      btn?.classList.add('is-active');
      btn?.setAttribute('aria-pressed', 'true');
      await micDetector?.start();
    }
  });

  // YouTube Play-Along & Chord Detector controls
  document.getElementById('btn-yt-load')?.addEventListener('click', () => {
    const q = document.getElementById('input-yt-query')?.value || '';
    ytStudio?.loadAndAnalyze(q);
  });
  document.getElementById('input-yt-query')?.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      ytStudio?.loadAndAnalyze(ev.target.value);
    }
  });
  document.querySelectorAll('.yt-preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.ytPreset;
      const inp = document.getElementById('input-yt-query');
      if (inp) inp.value = id;
      ytStudio?.loadAndAnalyze(id);
    });
  });
  document.getElementById('btn-yt-sync-key')?.addEventListener('click', () => {
    if (ytStudio?.analysis) {
      state.keyId = ytStudio.analysis.keyId;
      state.focusMode = ytStudio.analysis.focusMode;
      syncPresetForMode();
      renderAll();
    }
  });
  document.getElementById('btn-yt-tab-capture')?.addEventListener('click', async () => {
    const btn = document.getElementById('btn-yt-tab-capture');
    const on = await ytStudio?.toggleTabCapture();
    btn?.classList.toggle('is-active', Boolean(on));
  });

  // Label mode toggle
  document.querySelectorAll('[data-label-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.labelMode = btn.dataset.labelBtn;
      renderAll();
    });
  });

  // Voicing style toggle (Triads vs Jazz 7ths)
  document.querySelectorAll('[data-voicing-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.voicingStyle = btn.dataset.voicingBtn;
      syncControlStates();
      renderChordStudio();
      renderFretboardOnly();
    });
  });

  // Jam Progression preset selector
  document.getElementById('select-progression')?.addEventListener('change', (ev) => {
    const presets = getProgressionPresets(state.focusMode);
    const chosen = presets.find((p) => p.id === ev.target.value);
    if (chosen) {
      state.progressionPresetId = chosen.id;
      state.loopDegrees = [...chosen.degrees];
      state.jamBar = 0;
      renderChordStudio();
      if (state.isJamming) startJamLoop();
    }
  });

  // Jam Loop play/stop
  document.getElementById('btn-jam-loop')?.addEventListener('click', () => {
    if (state.isJamming) stopJamLoop();
    else startJamLoop();
  });

  // Reset Jam Loop to active preset
  document.getElementById('btn-reset-loop')?.addEventListener('click', () => {
    syncPresetForMode();
    state.jamBar = 0;
    renderChordStudio();
  });

  // Clear pinned chord target
  document.getElementById('btn-clear-target')?.addEventListener('click', () => {
    state.selectedChordIndex = null;
    state.ytActiveChord = null;
    renderChordStudio();
    renderFretboardOnly();
  });

  // Scale Filter (Full vs Pentatonic)
  document.querySelectorAll('[data-scale-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.scaleFilter = btn.dataset.scaleFilter;
      syncControlStates();
      renderFretboardOnly();
    });
  });

  // CAGED / Position Box Filter
  document.querySelectorAll('[data-box-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.boxFilter = btn.dataset.boxFilter;
      syncControlStates();
      renderFretboardOnly();
    });
  });

  // B&W ink-saver toggle
  document.getElementById('btn-bw-ink')?.addEventListener('click', () => {
    state.inkMode = state.inkMode === 'bw' ? 'color' : 'bw';
    syncControlStates();
  });

  // Play / Stop scale
  document.getElementById('btn-play-scale')?.addEventListener('click', () => {
    if (state.isPlaying) stopSequence();
    else startSequence();
  });

  // Direction & Loop
  document.getElementById('select-direction')?.addEventListener('change', (ev) => {
    state.direction = ev.target.value;
    if (state.isPlaying) startSequence();
  });

  document.getElementById('btn-loop')?.addEventListener('click', () => {
    state.loop = !state.loop;
    syncControlStates();
  });

  // BPM slider
  document.getElementById('input-bpm')?.addEventListener('input', (ev) => {
    state.bpm = Number(ev.target.value);
    const out = document.getElementById('bpm-value');
    if (out) out.textContent = `${state.bpm} BPM`;
  });

  // Instant tone switcher pills with live audition preview
  document.querySelectorAll('[data-tone-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.tone = btn.dataset.toneBtn;
      audio.setTone(state.tone);
      syncControlStates();
      const ctx = getCurrentContext();
      if (ctx.scaleSequence[0]) {
        audio.previewTone(ctx.scaleSequence[0].midi);
      }
    });
  });

  // Print buttons
  document.getElementById('btn-print-one')?.addEventListener('click', () => {
    stopSequence();
    stopJamLoop();
    triggerSingleKeyPrint();
  });

  document.getElementById('btn-print-packet')?.addEventListener('click', () => {
    stopSequence();
    stopJamLoop();
    triggerPacketPrint(state.focusMode, state.labelMode, state.voicingStyle);
  });

  // Google Flow Assets & Calibrator modal
  const flowDialog = document.getElementById('flow-dialog');
  document.getElementById('btn-flow-assets')?.addEventListener('click', () => {
    renderFlowModalContent();
    flowDialog?.showModal();
  });
  document.getElementById('btn-close-flow')?.addEventListener('click', () => {
    flowDialog?.close();
  });
  document.getElementById('btn-rescan-flow')?.addEventListener('click', () => {
    flowManager?.detectDiskAssets(true);
  });
  document.getElementById('btn-reset-cal')?.addEventListener('click', () => {
    flowManager?.resetCalibration();
    renderFlowModalContent();
  });

  ['offsetX', 'offsetY', 'scaleX', 'scaleY', 'opacity'].forEach((prop) => {
    document.getElementById(`cal-${prop}`)?.addEventListener('input', (ev) => {
      const val = Number(ev.target.value);
      flowManager?.updateCalibration({ [prop]: val });
      const out = document.getElementById(`cal-${prop}-val`);
      if (out) out.textContent = prop.startsWith('offset') ? `${val}px` : `${val}%`;
    });
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (ev) => {
    if (ev.target && ['INPUT', 'SELECT', 'TEXTAREA'].includes(ev.target.tagName)) return;
    if (flowDialog?.open) return;

    if (ev.code === 'Space') {
      ev.preventDefault();
      if (state.isJamming) stopJamLoop();
      else if (state.isPlaying) stopSequence();
      else startSequence();
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      stopSequence();
      stopJamLoop();
      const idx = KEYS.findIndex((k) => k.id === state.keyId);
      state.keyId = KEYS[(idx + 1) % KEYS.length].id;
      renderAll();
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      stopSequence();
      stopJamLoop();
      const idx = KEYS.findIndex((k) => k.id === state.keyId);
      state.keyId = KEYS[(idx - 1 + KEYS.length) % KEYS.length].id;
      renderAll();
    } else if (ev.key.toLowerCase() === 'm') {
      stopSequence();
      stopJamLoop();
      const order = ['major', 'minor', 'harmonicMinor'];
      state.focusMode = order[(order.indexOf(state.focusMode) + 1) % order.length];
      state.selectedChordIndex = null;
      syncPresetForMode();
      renderAll();
    } else if (ev.key.toLowerCase() === 'p') {
      state.theme = state.theme === 'neon' ? 'print' : 'neon';
      renderAll();
    }
  });
}

function applyMicPitchToUI(pitch) {
  state.micPitch = pitch;
  document.querySelectorAll('.fret-note.is-mic-live, .fret-note.is-mic-exact').forEach((el) => {
    el.classList.remove('is-mic-live', 'is-mic-exact');
  });

  const strip = document.getElementById('mic-tuner-strip');
  const noteBadge = document.getElementById('mic-note-badge');
  const needle = document.getElementById('mic-cents-needle');
  const keyStatus = document.getElementById('mic-key-status');

  if (!pitch) {
    if (noteBadge) noteBadge.textContent = '—';
    if (needle) needle.style.left = '50%';
    return;
  }

  if (strip) strip.hidden = false;
  const ctx = getCurrentContext();
  const inKey = ctx.pcMap.get(pitch.pc);
  if (noteBadge) {
    noteBadge.textContent = pitch.display;
    noteBadge.className = `mic-note-badge ${inKey ? `func-${inKey.func}` : 'is-out-of-key'}`;
  }
  if (needle) {
    const pct = Math.max(4, Math.min(96, 50 + (pitch.cents / 50) * 46));
    needle.style.left = `${pct}%`;
    needle.classList.toggle('is-in-tune', Math.abs(pitch.cents) <= 8);
  }
  if (keyStatus) {
    keyStatus.textContent = inKey
      ? `In Key (${inKey.degreeLabel} · ${inKey.funcLabel})`
      : 'Outside Scale';
    keyStatus.className = `mic-key-status ${inKey ? 'is-in-key' : 'is-out-of-key'}`;
  }

  // Light up matching notes across the fretboard
  document.querySelectorAll(`.fret-note[data-pc="${pitch.pc}"]`).forEach((el) => {
    el.classList.add('is-mic-live');
  });
  document.querySelectorAll(`.fret-note[data-midi="${pitch.midi}"]`).forEach((el) => {
    el.classList.add('is-mic-exact');
  });
}

function init() {
  flowManager = new FlowAssetManager(() => {
    renderFlowModalContent();
    renderStudioViews(getCurrentContext());
  });

  micDetector = new MicPitchDetector(
    (pitch) => applyMicPitchToUI(pitch),
    (msg, status) => {
      const keyStatus = document.getElementById('mic-key-status');
      if (keyStatus && status !== 'idle') keyStatus.textContent = msg;
    }
  );
  window.__STUDIO_SIMULATE_MIC_PITCH__ = (midi, cents = 0) => micDetector.simulateMidi(midi, cents);

  ytStudio = new YouTubeChordStudio({
    getCurrentKeyContext: () => getCurrentContext(),
    onKeyDetected: (keyId, focusMode) => {
      stopSequence();
      stopJamLoop();
      state.keyId = keyId;
      state.focusMode = focusMode;
      state.selectedChordIndex = null;
      syncPresetForMode();
      renderAll();
    },
    onChordChange: (chord) => {
      state.ytActiveChord = chord;
      renderFretboardOnly();
    },
  });

  syncPresetForMode();
  wireEvents();
  renderAll();
  flowManager.detectDiskAssets();
}

init();
