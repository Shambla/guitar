/**
 * Main controller for 12 Keys Interactive Guitar Studio — Improvisation & Chordify Edition.
 */

import { KEYS, FUNCTION_META, MODE_META, getKeyContext, getPentatonicPitchClasses } from './music-theory.js';
import { getDiatonicChords, getProgressionPresets, renderMiniChordSVG, DIFFICULTY_TIERS } from './chord-engine.js?v=10';
import { GuitarAudioEngine } from './audio-engine.js?v=9';
import { DrumEngine, DRUM_GROOVES } from './drum-engine.js?v=8';
import { renderNotationSVG } from './notation-renderer.js?v=8';
import { renderFretboardSVG } from './fretboard-renderer.js?v=15';
import { FlowAssetManager, FLOW_SLOTS } from './flow-assets.js?v=16';
import { triggerSingleKeyPrint, triggerPacketPrint } from './print-export.js?v=8';
import { MicPitchDetector } from './mic-tuner.js';
import { YouTubeChordStudio } from './youtube-sync.js?v=15';
import { downloadJamLoopMidi } from './midi-export.js?v=9';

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

  // Improv Box & Pentatonic filters + 5-Tier Difficulty + Layout & Drum preferences
  difficulty: 'intermediate', // 'beginner' | 'intermediate' | 'advanced' | 'fusion' | 'poly_pro'
  keyRailStyle: 'piano', // 'piano' | 'fifths'
  capo: 0, // 0..7 semitones
  guitarVolume: 85, // 0..100
  chordPosOverrides: {}, // { [degreeIdx]: posIdx }
  voiceLeadCenter: 5, // rolling fret center for Poly Pro minimal voice-leading
  scaleFilter: 'full', // 'full' | 'pentatonic'
  boxFilter: 'all', // 'all' | 'open' | 'pos2' | 'pos3' | 'pos4' | 'pos5'
  panels: {
    notation: false, // Sheet Music OFF by default (Neck + YouTube standalone)
    chords: false,   // Chords OFF by default
    youtube: true,   // YouTube ON by default
  },

  // Percussion Engine state
  drumGroove: 'rock',
  drumKit: 'acoustic', // 'acoustic' | 'lofi'
  drumVolume: 72, // 0..100
  isDrumsPlaying: false, // standalone Drums Only mode

  // Live YouTube chord target & Mic pitch state
  ytActiveChord: null,
  ytNextChord: null,
  micPitch: null,
};

const PREFS_STORAGE_KEY = '12keys_studio_prefs_v2';

function loadStudioPrefs() {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return;
    const prefs = JSON.parse(raw);
    if (prefs.difficulty && DIFFICULTY_TIERS[prefs.difficulty]) {
      state.difficulty = prefs.difficulty;
    }
    if (prefs.keyRailStyle === 'piano' || prefs.keyRailStyle === 'fifths') {
      state.keyRailStyle = prefs.keyRailStyle;
    }
    if (prefs.theme === 'neon' || prefs.theme === 'print') {
      state.theme = prefs.theme;
    }
    if (['notes', 'degrees', 'solfege', 'functions'].includes(prefs.labelMode)) {
      state.labelMode = prefs.labelMode;
    }
    if (typeof prefs.capo === 'number' && !Number.isNaN(prefs.capo)) {
      state.capo = Math.max(0, Math.min(7, Math.round(prefs.capo)));
    }
    if (typeof prefs.guitarVolume === 'number' && !Number.isNaN(prefs.guitarVolume)) {
      state.guitarVolume = Math.max(0, Math.min(100, prefs.guitarVolume));
    }
    if (prefs.panels && typeof prefs.panels === 'object') {
      if (typeof prefs.panels.notation === 'boolean') state.panels.notation = prefs.panels.notation;
      if (typeof prefs.panels.chords === 'boolean') state.panels.chords = prefs.panels.chords;
      if (typeof prefs.panels.youtube === 'boolean') state.panels.youtube = prefs.panels.youtube;
    }
    if (prefs.drumGroove && DRUM_GROOVES[prefs.drumGroove]) {
      state.drumGroove = prefs.drumGroove;
    }
    if (prefs.drumKit === 'acoustic' || prefs.drumKit === 'lofi') {
      state.drumKit = prefs.drumKit;
    }
    if (typeof prefs.drumVolume === 'number' && !Number.isNaN(prefs.drumVolume)) {
      state.drumVolume = Math.max(0, Math.min(100, prefs.drumVolume));
    }
  } catch {
    // ignore storage errors
  }
}

function saveStudioPrefs() {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({
      difficulty: state.difficulty,
      keyRailStyle: state.keyRailStyle,
      theme: state.theme,
      labelMode: state.labelMode,
      capo: state.capo,
      guitarVolume: state.guitarVolume,
      panels: state.panels,
      drumGroove: state.drumGroove,
      drumKit: state.drumKit,
      drumVolume: state.drumVolume,
    }));
  } catch {
    // ignore storage quota errors
  }
}

const audio = new GuitarAudioEngine();
const drums = new DrumEngine(audio);
let flowManager = null;
let micDetector = null;
let ytStudio = null;

function getCurrentContext() {
  return getKeyContext(state.keyId, state.focusMode);
}

function getCurrentChords(ctx = getCurrentContext()) {
  return getDiatonicChords(ctx, state.voicingStyle, {
    difficulty: state.difficulty,
    positionOverrides: state.chordPosOverrides,
    voiceLeadCenter: state.difficulty === 'poly_pro' ? state.voiceLeadCenter : null,
  });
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
    const modeLabel = (ctx.headline || ctx.key.majorName).split('·')[0].trim();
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

function updateDrumPlayButton() {
  const btn = document.getElementById('btn-drums-play');
  if (!btn) return;
  const active = state.isDrumsPlaying;
  btn.classList.toggle('is-playing', active);
  btn.setAttribute('aria-pressed', String(active));
  btn.textContent = active ? '■ Drums' : '🥁 Drums';
}

function stopStandaloneDrums() {
  if (!state.isDrumsPlaying) return;
  state.isDrumsPlaying = false;
  drums.stop();
  updateDrumPlayButton();
  document.querySelectorAll('.beat-dot').forEach((d) => d.classList.remove('is-active'));
}

function startStandaloneDrums() {
  stopSequence();
  stopJamLoop();
  if (state.drumGroove === 'off') {
    state.drumGroove = 'rock';
    saveStudioPrefs();
  }
  drums.setGroove(state.drumGroove);
  drums.setKit(state.drumKit);
  drums.setVolume(state.drumVolume / 100);
  state.isDrumsPlaying = true;
  syncControlStates();

  drums.start({
    bpm: state.bpm,
    onBeat: ({ beat, delayMs }) => {
      setTimeout(() => {
        if (!state.isDrumsPlaying) return;
        document.querySelectorAll('.beat-dot').forEach((d) => {
          d.classList.toggle('is-active', Number(d.dataset.beat) === beat);
        });
      }, delayMs);
    },
  });
}

function stopJamLoop() {
  const wasJamming = state.isJamming;
  state.isJamming = false;
  if (state.jamTimer) {
    clearTimeout(state.jamTimer);
    state.jamTimer = null;
  }
  if (wasJamming && !state.isDrumsPlaying) {
    drums.stop();
  }
  state.jamBeat = 0;
  const btn = document.getElementById('btn-jam-loop');
  if (btn) {
    btn.classList.remove('is-playing');
    btn.textContent = '▶ Jam Loop';
  }
  document.querySelectorAll('.beat-dot').forEach((d) => d.classList.remove('is-active'));
  if (wasJamming) {
    renderChordStudio();
    renderFretboardOnly();
  }
}

function startJamLoop() {
  stopSequence();
  stopStandaloneDrums();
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

  drums.setGroove(state.drumGroove);
  drums.setKit(state.drumKit);
  drums.setVolume(state.drumVolume / 100);

  drums.start({
    bpm: state.bpm,
    onBeat: ({ bar, beat, scheduledTime, delayMs }) => {
      if (!state.isJamming) return;
      const ctx = getCurrentContext();
      const chords = getCurrentChords(ctx);
      const barIdx = bar % state.loopDegrees.length;
      const deg = state.loopDegrees[barIdx];
      const chord = chords[deg];
      const beatSec = 60 / state.bpm;
      const startOffset = audio.ctx ? Math.max(0, scheduledTime - audio.ctx.currentTime) : 0;

      if (beat === 0 && chord) {
        if (state.difficulty === 'poly_pro' && typeof chord.centerFret === 'number') {
          state.voiceLeadCenter = chord.centerFret;
        }
        audio.playChord(chord.midis, {
          tone: state.tone,
          strumMs: 24,
          startOffset,
          duration: Math.max(1.5, beatSec * 3.6),
          velocity: 0.95,
        });
      } else if (beat === 2 && chord) {
        audio.playChord(chord.midis.slice(-4), {
          tone: state.tone,
          strumMs: 18,
          startOffset,
          duration: Math.max(0.9, beatSec * 1.8),
          velocity: 0.52,
        });
      }

      setTimeout(() => {
        if (!state.isJamming) return;
        state.jamBar = barIdx;
        state.jamBeat = beat;
        document.querySelectorAll('.beat-dot').forEach((d) => {
          d.classList.toggle('is-active', Number(d.dataset.beat) === beat);
        });
        if (beat === 0) {
          renderChordStudio(ctx, chords);
          renderFretboardOnly(ctx, chords);
        }
      }, delayMs);
    },
  });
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

const PIANO_WHITE_KEYS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
const PIANO_BLACK_KEYS = [
  { id: 'Db', slot: 1, enhLabel: 'C♯/D♭' },
  { id: 'Eb', slot: 2, enhLabel: 'E♭' },
  { id: 'Fs', slot: 4, enhLabel: 'F♯/G♭' },
  { id: 'Ab', slot: 5, enhLabel: 'A♭' },
  { id: 'Bb', slot: 6, enhLabel: 'B♭' },
];

function selectKeyWithAudio(keyId) {
  stopSequence();
  stopJamLoop();
  state.keyId = keyId;
  state.ytNextChord = null;
  renderAll();
  const ctx = getCurrentContext();
  if (ctx?.scaleSequence?.[0]) {
    audio.playNote(ctx.scaleSequence[0].midi, {
      tone: state.tone,
      duration: 1.15,
    });
  }
}

function renderKeyRail() {
  const rail = document.getElementById('key-rail');
  if (!rail) return;
  rail.innerHTML = '';
  const isMinorFamily = state.focusMode === 'minor' || state.focusMode === 'harmonicMinor';

  if (state.keyRailStyle === 'fifths') {
    rail.className = 'key-rail';
    KEYS.forEach((k) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `key-chip${k.id === state.keyId ? ' is-active' : ''}`;
      btn.dataset.keyId = k.id;
      btn.setAttribute('aria-pressed', String(k.id === state.keyId));
      btn.innerHTML = `
        <span class="key-chip-main">${isMinorFamily ? k.minorName.replace(' minor', 'm') : k.majorName.replace(' Major', '')}</span>
        <span class="key-chip-sub">${k.sigLabel}</span>
      `;
      btn.title = `${k.majorName} / ${k.minorName} (${k.sigDescription}) — Click to switch & hear tonic`;
      btn.addEventListener('click', () => selectKeyWithAudio(k.id));
      rail.appendChild(btn);
    });
    return;
  }

  rail.className = 'piano-keyboard';
  const keyById = new Map(KEYS.map((k) => [k.id, k]));

  const makeKeyButton = (k, isBlack, extra = {}) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `piano-key ${isBlack ? 'piano-key-black' : 'piano-key-white'}${k.id === state.keyId ? ' is-active' : ''}`;
    btn.dataset.keyId = k.id;
    btn.setAttribute('aria-pressed', String(k.id === state.keyId));

    const mainLabel = isMinorFamily
      ? k.minorName.replace(' minor', 'm')
      : (isBlack && extra.enhLabel ? extra.enhLabel : k.majorName.replace(' Major', ''));

    btn.innerHTML = `
      <span class="piano-key-main">${mainLabel}</span>
      <span class="piano-key-sub">${k.sigLabel}</span>
    `;
    btn.title = `${k.majorName} / ${k.minorName} (${k.sigDescription}) — Click to switch & hear tonic`;
    if (isBlack && typeof extra.slot === 'number') {
      btn.style.left = `${(extra.slot / 7) * 100}%`;
    }
    btn.addEventListener('click', () => selectKeyWithAudio(k.id));
    return btn;
  };

  // Render 7 White Keys side-by-side
  const whiteRow = document.createElement('div');
  whiteRow.className = 'piano-white-row';
  PIANO_WHITE_KEYS.forEach((id) => {
    const k = keyById.get(id);
    if (k) whiteRow.appendChild(makeKeyButton(k, false));
  });
  rail.appendChild(whiteRow);

  // Render 5 Black Keys positioned over the exact C-D, D-E, F-G, G-A, A-B gaps
  const blackLayer = document.createElement('div');
  blackLayer.className = 'piano-black-layer';
  PIANO_BLACK_KEYS.forEach((spec) => {
    const k = keyById.get(spec.id);
    if (k) blackLayer.appendChild(makeKeyButton(k, true, spec));
  });
  rail.appendChild(blackLayer);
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
  const capoPill = document.getElementById('capo-sounding-pill');
  if (capoPill) {
    if (state.capo > 0 && ctx.scaleSequence?.[0]) {
      const pcNames = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
      const soundingPc = (ctx.scaleSequence[0].pc + state.capo) % 12;
      capoPill.textContent = `Capo ${state.capo} → Sounds in ${pcNames[soundingPc]}`;
      capoPill.hidden = false;
    } else {
      capoPill.hidden = true;
    }
  }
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
      const isSelected = Boolean(
        activeChord
        && (
          activeChord.degreeIndex === idx
          || (Number.isFinite(activeChord.rootPc)
            && activeChord.rootPc === ch.rootPc
            && (!activeChord.quality || activeChord.quality === ch.quality))
          || (activeChord.symbol && activeChord.symbol === ch.symbol)
        )
      );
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

      const posBtn = document.createElement('button');
      posBtn.type = 'button';
      posBtn.className = 'chord-pos-btn';
      const totalPos = ch.voicings ? ch.voicings.length : 1;
      const curPos = (ch.activePosIdx ?? 0) + 1;
      posBtn.textContent = `${ch.positionLabel || 'Std'}${totalPos > 1 ? ` · ${curPos}/${totalPos} ▸` : ''}`;
      posBtn.title = totalPos > 1
        ? `Click to cycle through ${totalPos} neck positions for ${ch.symbol}`
        : `${ch.positionLabel || 'Standard'} voicing`;
      posBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (totalPos <= 1) return;
        const nextIdx = ((ch.activePosIdx ?? 0) + 1) % totalPos;
        state.chordPosOverrides[idx] = nextIdx;
        state.selectedChordIndex = idx;
        state.ytActiveChord = null;
        state.ytNextChord = null;
        const updatedChords = getCurrentChords(ctx);
        const nextChord = updatedChords[idx];
        if (nextChord) {
          audio.playChord(nextChord.midis, { tone: state.tone, strumMs: 24, duration: 2.1 });
        }
        renderChordStudio(ctx, updatedChords);
        renderFretboardOnly(ctx, updatedChords);
      });

      card.appendChild(header);
      card.appendChild(sym);
      card.appendChild(diagramWrap);
      card.appendChild(posBtn);

      // Clicking the card strums the chord and targets its chord tones on the fretboard
      card.addEventListener('click', (ev) => {
        if (ev.target.closest('.chord-add-btn') || ev.target.closest('.chord-pos-btn')) return;
        stopSequence();
        if (state.isJamming) stopJamLoop();
        state.ytActiveChord = null;
        state.ytNextChord = null;
        state.selectedChordIndex = idx;
        audio.playChord(ch.midis, { tone: state.tone, strumMs: 24, duration: 2.1 });
        renderChordStudio();
        renderFretboardOnly();
      });

      header.querySelector('.chord-add-btn')?.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (state.loopDegrees.length < 16) {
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
        nextChord: state.ytNextChord,
        scaleFilter: state.scaleFilter,
        pentatonicPcs,
        boxFilter: state.boxFilter,
        difficulty: state.difficulty,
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
  document.documentElement.setAttribute('data-show-notation', String(state.panels.notation));
  document.documentElement.setAttribute('data-show-chords', String(state.panels.chords));
  document.documentElement.setAttribute('data-show-youtube', String(state.panels.youtube));

  const notationBtn = document.getElementById('btn-toggle-notation');
  if (notationBtn) {
    notationBtn.classList.toggle('is-active', state.panels.notation);
    notationBtn.setAttribute('aria-pressed', String(state.panels.notation));
  }
  const chordsBtn = document.getElementById('btn-toggle-chords');
  if (chordsBtn) {
    chordsBtn.classList.toggle('is-active', state.panels.chords);
    chordsBtn.setAttribute('aria-pressed', String(state.panels.chords));
  }
  const ytBtn = document.getElementById('btn-toggle-youtube');
  if (ytBtn) {
    ytBtn.classList.toggle('is-active', state.panels.youtube);
    ytBtn.setAttribute('aria-pressed', String(state.panels.youtube));
  }

  const drumGrooveSel = document.getElementById('select-drum-groove');
  if (drumGrooveSel) drumGrooveSel.value = state.drumGroove;
  document.querySelectorAll('[data-drum-kit-btn]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.drumKitBtn === state.drumKit);
  });
  const drumVolInput = document.getElementById('input-drum-vol');
  if (drumVolInput) drumVolInput.value = String(state.drumVolume);
  const gtrVolInput = document.getElementById('input-guitar-vol');
  if (gtrVolInput) gtrVolInput.value = String(state.guitarVolume);
  const capoSel = document.getElementById('select-capo');
  if (capoSel) capoSel.value = String(state.capo);
  updateDrumPlayButton();

  document.querySelectorAll('[data-key-style-btn]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.keyStyleBtn === state.keyRailStyle);
  });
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
  document.querySelectorAll('[data-difficulty-btn]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.difficultyBtn === state.difficulty);
  });

  // Dynamically label position buttons per active tier (Open vs CAGED vs 3NPS)
  const posLabelsByTier = {
    beginner: { all: 'All Frets', open: 'Open 0–4', pos2: 'Pos 2', pos3: 'Pos 3', pos4: 'Pos 4', pos5: 'Pos 5' },
    intermediate: { all: 'All Frets', open: 'E-Shape', pos2: 'D-Shape', pos3: 'C-Shape', pos4: 'A-Shape', pos5: 'G-Shape' },
    advanced: { all: 'All Frets', open: '3NPS 1', pos2: '3NPS 2', pos3: '3NPS 3', pos4: '3NPS 4', pos5: '3NPS 5' },
    fusion: { all: 'All Frets', open: '3NPS 1', pos2: '3NPS 2', pos3: '3NPS 3', pos4: '3NPS 4', pos5: '3NPS 5' },
    poly_pro: { all: 'All Neck', open: 'Zone 1', pos2: 'Zone 2', pos3: 'Zone 3', pos4: 'Zone 4', pos5: 'Zone 5' },
  };
  const posLabels = posLabelsByTier[state.difficulty] || posLabelsByTier.intermediate;
  document.querySelectorAll('[data-box-filter]').forEach((b) => {
    const key = b.dataset.boxFilter;
    if (posLabels[key]) b.textContent = posLabels[key];
    b.classList.toggle('is-active', key === state.boxFilter);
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
  // Independent panel toggles (Sheet Music, Chords, YouTube)
  document.getElementById('btn-toggle-notation')?.addEventListener('click', () => {
    state.panels.notation = !state.panels.notation;
    saveStudioPrefs();
    syncControlStates();
  });
  document.getElementById('btn-toggle-chords')?.addEventListener('click', () => {
    state.panels.chords = !state.panels.chords;
    saveStudioPrefs();
    syncControlStates();
  });
  document.getElementById('btn-toggle-youtube')?.addEventListener('click', () => {
    state.panels.youtube = !state.panels.youtube;
    if (!state.panels.youtube) {
      ytStudio?.pauseYouTube();
      state.ytNextChord = null;
    }
    saveStudioPrefs();
    syncControlStates();
  });

  // Compact Drum Strip controls (standalone Drums Only + Jam Loop groove selection)
  document.getElementById('btn-drums-play')?.addEventListener('click', () => {
    if (state.isDrumsPlaying) stopStandaloneDrums();
    else startStandaloneDrums();
  });
  document.getElementById('select-drum-groove')?.addEventListener('change', (ev) => {
    state.drumGroove = ev.target.value;
    drums.setGroove(state.drumGroove);
    saveStudioPrefs();
    if (state.drumGroove === 'off' && state.isDrumsPlaying) {
      stopStandaloneDrums();
    }
  });
  document.querySelectorAll('[data-drum-kit-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.drumKit = btn.dataset.drumKitBtn;
      drums.setKit(state.drumKit);
      saveStudioPrefs();
      syncControlStates();
    });
  });
  document.getElementById('input-drum-vol')?.addEventListener('input', (ev) => {
    state.drumVolume = Number(ev.target.value);
    drums.setVolume(state.drumVolume / 100);
    saveStudioPrefs();
  });

  // Piano Keyboard <-> Circle of Fifths style toggle
  document.querySelectorAll('[data-key-style-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.keyRailStyle = btn.dataset.keyStyleBtn;
      saveStudioPrefs();
      syncControlStates();
      renderKeyRail();
    });
  });

  // Theme toggle
  document.querySelectorAll('[data-theme-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.theme = btn.dataset.themeBtn;
      if (state.theme === 'print' && state.tone === 'neon') {
        state.tone = 'acoustic';
        audio.setTone('acoustic');
      }
      saveStudioPrefs();
      renderAll();
    });
  });

  // Capo selector (0..7 semitones)
  document.getElementById('select-capo')?.addEventListener('change', (ev) => {
    state.capo = Math.max(0, Math.min(7, Number(ev.target.value) || 0));
    audio.setCapo(state.capo);
    saveStudioPrefs();
    renderHeaderAndLegend(getCurrentContext());
  });

  // Guitar synth volume slider
  document.getElementById('input-guitar-vol')?.addEventListener('input', (ev) => {
    state.guitarVolume = Number(ev.target.value);
    audio.setVolume(state.guitarVolume / 100);
    saveStudioPrefs();
  });

  // Major / Natural Minor / Harmonic Minor focus toggle
  document.querySelectorAll('[data-focus-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      stopSequence();
      stopJamLoop();
      state.focusMode = btn.dataset.focusBtn;
      state.selectedChordIndex = null;
      state.ytActiveChord = null;
      state.ytNextChord = null;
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
    state.ytNextChord = null;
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
  document.getElementById('input-local-audio')?.addEventListener('change', (ev) => {
    const file = ev.target.files?.[0];
    if (file) {
      ytStudio?.loadLocalAudioFile(file);
      ev.target.value = '';
    }
  });
  document.getElementById('btn-yt-save-timeline')?.addEventListener('click', () => {
    ytStudio?.saveCurrentTimeline();
  });

  // Label mode toggle (Notes / Degrees / Solfege / Functions)
  document.querySelectorAll('[data-label-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.labelMode = btn.dataset.labelBtn;
      saveStudioPrefs();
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

  // Export Jam Loop to Standard MIDI (.mid)
  document.getElementById('btn-export-midi')?.addEventListener('click', () => {
    const ctx = getCurrentContext();
    const chords = getCurrentChords(ctx);
    if (!state.loopDegrees.length) return;
    downloadJamLoopMidi({
      chords,
      loopDegrees: state.loopDegrees,
      bpm: state.bpm,
      keyLabel: ctx.headline || ctx.key.majorName,
      capo: state.capo,
    });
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
    state.ytNextChord = null;
    renderChordStudio();
    renderFretboardOnly();
  });

  // 5-Tier Skill Difficulty selector (Beginner -> Poly Pro)
  document.querySelectorAll('[data-difficulty-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTier = btn.dataset.difficultyBtn;
      if (!DIFFICULTY_TIERS[nextTier]) return;
      state.difficulty = nextTier;
      state.chordPosOverrides = {};
      state.voiceLeadCenter = 5;
      const tierMeta = DIFFICULTY_TIERS[nextTier];
      state.voicingStyle = tierMeta.defaultVoicing;
      state.scaleFilter = tierMeta.defaultScaleFilter;
      if (nextTier === 'beginner') {
        state.boxFilter = 'open';
      } else if (state.boxFilter === 'open' && nextTier === 'poly_pro') {
        state.boxFilter = 'all';
      }
      saveStudioPrefs();
      syncControlStates();
      renderChordStudio();
      renderFretboardOnly();
    });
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

  // BPM slider (updates scale playback, Jam Loop, and Drum Engine live)
  document.getElementById('input-bpm')?.addEventListener('input', (ev) => {
    state.bpm = Number(ev.target.value);
    drums.setBpm(state.bpm);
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
    stopStandaloneDrums();
    triggerPacketPrint(state.focusMode, state.labelMode, state.voicingStyle, state.difficulty);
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
      else if (state.isDrumsPlaying) stopStandaloneDrums();
      else if (state.isPlaying) stopSequence();
      else startSequence();
    } else if (ev.key.toLowerCase() === 'd') {
      ev.preventDefault();
      if (state.isDrumsPlaying) stopStandaloneDrums();
      else startStandaloneDrums();
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      stopSequence();
      stopJamLoop();
      const idx = KEYS.findIndex((k) => k.id === state.keyId);
      state.keyId = KEYS[(idx + 1) % KEYS.length].id;
      state.ytNextChord = null;
      renderAll();
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      stopSequence();
      stopJamLoop();
      const idx = KEYS.findIndex((k) => k.id === state.keyId);
      state.keyId = KEYS[(idx - 1 + KEYS.length) % KEYS.length].id;
      state.ytNextChord = null;
      renderAll();
    } else if (ev.key.toLowerCase() === 'm') {
      stopSequence();
      stopJamLoop();
      const order = ['major', 'minor', 'harmonicMinor'];
      state.focusMode = order[(order.indexOf(state.focusMode) + 1) % order.length];
      state.selectedChordIndex = null;
      state.ytNextChord = null;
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

  ytStudio = new YouTubeChordStudio({
    getCurrentKeyContext: () => getCurrentContext(),
    getChordOptions: () => ({
      difficulty: state.difficulty,
      voicingStyle: state.voicingStyle,
    }),
    onKeyDetected: (keyId, focusMode) => {
      stopSequence();
      stopJamLoop();
      state.keyId = keyId;
      state.focusMode = focusMode;
      state.selectedChordIndex = null;
      state.ytNextChord = null;
      syncPresetForMode();
      renderAll();
    },
    onChordChange: (chord) => {
      state.ytActiveChord = chord;
      renderChordStudio();
      renderFretboardOnly();
    },
    onUpcomingChord: (chord) => {
      state.ytNextChord = chord;
      renderFretboardOnly();
    },
  });

  loadStudioPrefs();
  audio.setVolume(state.guitarVolume / 100);
  audio.setCapo(state.capo);
  drums.setGroove(state.drumGroove);
  drums.setKit(state.drumKit);
  drums.setVolume(state.drumVolume / 100);
  drums.setBpm(state.bpm);
  syncPresetForMode();
  wireEvents();
  renderAll();
  flowManager.detectDiskAssets();
}

init();
