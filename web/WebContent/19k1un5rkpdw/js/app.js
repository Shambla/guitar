/**
 * Main controller for 12 Keys Interactive Guitar Studio — Improvisation & Chordify Edition.
 */

import {
  KEYS,
  FUNCTION_META,
  MODE_META,
  SHARP_NAMES,
  FLAT_NAMES,
  findParentKeyForModalTonic,
  getBluesScaleInfo,
  getCapoKeyContext,
  getKeyContext,
  getPentatonicPitchClasses,
  noteNameToPitchClass,
} from './music-theory.js?v=83';
import {
  getDiatonicChords,
  getProgressionPresets,
  renderMiniChordSVG,
  DIFFICULTY_TIERS,
  CHORD_INTERVALS,
  QUALITY_SUFFIX,
} from './chord-engine.js?v=83';
import { GuitarAudioEngine } from './audio-engine.js?v=83';
import { DrumEngine, DRUM_GROOVES } from './drum-engine.js?v=83';
import {
  renderNotationSVG,
  renderClipNotationSVG,
  updateClipNotationPlayhead,
} from './notation-renderer.js?v=83';
import { renderFretboardSVG } from './fretboard-renderer.js?v=83';
import { FlowAssetManager, FLOW_SLOTS } from './flow-assets.js?v=83';
import { triggerSingleKeyPrint, triggerPacketPrint } from './print-export.js?v=83';
import { MicPitchDetector } from './mic-tuner.js?v=83';
import { YouTubeChordStudio } from './youtube-sync.js?v=83';
import { downloadJamLoopMidi } from './midi-export.js?v=83';
import { ImprovCoach } from './improv-coach.js?v=83';
import { CLIP_SCHEMA_ID } from './clip-contract.js?v=83';
import { StudioTutorial } from './studio-tutorial.js?v=83';
import { LibraryStudio } from './library-studio.js?v=83';
import {
  DRUM_RUDIMENTS,
  PAS_40_RUDIMENTS,
  PAS_RUDIMENT_FAMILIES,
  buildAudioBufferFromChunks,
  rebarDrumHits,
  transcribeDrumsFromAudioBuffer,
} from './drum-transcriber.js?v=83';
import { renderDrumSheetSVG } from './drum-notation-renderer.js?v=83';
import { renderDrumKitSVG, flashDrumKitPiece } from './drum-kit-svg.js?v=83';
import { recordDrumPractice, renderDrumAchievements } from './drum-achievements.js?v=83';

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

  // Chordify-style Chord Progression & Improv state
  voicingStyle: 'triads', // 'triads' | 'jazz7'
  selectedChordIndex: null, // 0..6 or null
  progressionPresetId: 'pop',
  loopDegrees: [0, 4, 5, 3], // active 4-bar (or custom) progression degree indices
  isJamming: false,
  jamBar: 0,
  jamBeat: 0,
  uiTimeouts: [],

  // Improv Box & Pentatonic filters + 5-Tier Difficulty + Layout & Drum preferences
  difficulty: 'beginner', // 'beginner' | 'intermediate' | 'advanced' | 'fusion' | 'poly_pro'
  keyRailStyle: 'piano', // 'piano' | 'fifths'
  uiLayout: 'modern', // 'modern' (feat/ui-dev) | 'classic' (testing)
  instrument: 'guitar', // 'guitar' (6-string) | 'bass' (4-string)
  modalColorRule: 'classic', // 'classic' | 'halfstep' (Half-Step = Red / Whole-Step = Yellow)
  modalColorHalo: false, // highlight mode's signature color tone (♮6, ♯4, ♭7, ♭2, ♭5)
  countIn: false, // opt-in 4-beat / 3-2-1 count-off before Jam Loop, Play Scale, or A-B Loop
  isCountingIn: false,
  capo: 0, // 0..7 semitones
  guitarVolume: 85, // 0..100
  chordPosOverrides: {}, // { [degreeIdx]: posIdx }
  voiceLeadCenter: 5, // rolling fret center for Poly Pro minimal voice-leading
  scaleFilter: 'pentatonic', // 'full' | 'pentatonic' | 'blues'
  boxFilter: 'open', // 'all' | 'open' | 'pos2' | 'pos3' | 'pos4' | 'pos5'
  panels: {
    notation: false, // Sheet Music OFF by default (Neck + YouTube standalone)
    chords: false,   // Chords OFF by default
    library: false,  // Interactive Chord & Scale Library OFF by default
    youtube: true,   // YouTube ON by default
  },

  // Percussion Engine state
  drumGroove: 'rock',
  drumKit: 'acoustic', // 'acoustic' | 'lofi'
  drumVolume: 72, // 0..100
  isDrumsPlaying: false, // standalone Drums Only mode

  // Live YouTube chord target, Library chord target & Mic pitch state
  ytActiveChord: null,
  ytNextChord: null,
  libraryChordTarget: null,
  micPitch: null,
  coachEnabled: false,
  melodyHintsEnabled: false,
  melodyTrail: [],
  lastJamBeatTimeSec: null,
  notationView: 'scale', // 'scale' | 'rhythm'
};

const PREFS_STORAGE_KEY = '12keys_studio_prefs_v3';
const LEGACY_PREFS_STORAGE_KEY = '12keys_studio_prefs_v2';

function loadStudioPrefs() {
  try {
    let raw = localStorage.getItem(PREFS_STORAGE_KEY);
    let isLegacyV2 = false;
    if (!raw) {
      raw = localStorage.getItem(LEGACY_PREFS_STORAGE_KEY);
      if (!raw) return;
      isLegacyV2 = true;
    }
    const prefs = JSON.parse(raw);
    if (prefs.keyRailStyle === 'piano' || prefs.keyRailStyle === 'fifths') {
      state.keyRailStyle = prefs.keyRailStyle;
    }
    if (prefs.uiLayout === 'modern' || prefs.uiLayout === 'classic') {
      state.uiLayout = prefs.uiLayout;
    }
    if (['guitar', 'bass', 'ukulele', 'mandolin', 'banjo', 'piano'].includes(prefs.instrument)) {
      state.instrument = prefs.instrument;
    }
    if (prefs.modalColorRule === 'classic' || prefs.modalColorRule === 'halfstep') {
      state.modalColorRule = prefs.modalColorRule;
    }
    if (typeof prefs.modalColorHalo === 'boolean') {
      state.modalColorHalo = prefs.modalColorHalo;
    }
    if (typeof prefs.countIn === 'boolean') {
      state.countIn = prefs.countIn;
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
      if (typeof prefs.panels.library === 'boolean') state.panels.library = prefs.panels.library;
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

    // TODO #15: Migrate legacy v2 prefs that auto-saved the old 'intermediate' startup default
    if (isLegacyV2 && (!prefs.difficulty || prefs.difficulty === 'intermediate')) {
      state.difficulty = 'beginner';
      state.voicingStyle = DIFFICULTY_TIERS.beginner.defaultVoicing;
      state.scaleFilter = DIFFICULTY_TIERS.beginner.defaultScaleFilter;
      state.boxFilter = 'open';
      saveStudioPrefs();
      return;
    }

    if (prefs.difficulty && DIFFICULTY_TIERS[prefs.difficulty]) {
      state.difficulty = prefs.difficulty;
      state.voicingStyle = DIFFICULTY_TIERS[prefs.difficulty].defaultVoicing;
      state.scaleFilter = DIFFICULTY_TIERS[prefs.difficulty].defaultScaleFilter;
    }
    if (prefs.voicingStyle === 'triads' || prefs.voicingStyle === 'jazz7' || prefs.voicingStyle === 'power5') {
      state.voicingStyle = prefs.voicingStyle;
    }
    if (prefs.scaleFilter === 'full' || prefs.scaleFilter === 'pentatonic' || prefs.scaleFilter === 'blues') {
      state.scaleFilter = prefs.scaleFilter;
    }
    if (['all', 'open', 'pos2', 'pos3', 'pos4', 'pos5'].includes(prefs.boxFilter)) {
      state.boxFilter = prefs.boxFilter;
    } else if (state.difficulty === 'beginner') {
      // TODO #13: Beginner defaults to a single neck position (Open 0–4)
      state.boxFilter = 'open';
    }
    if (isLegacyV2) {
      saveStudioPrefs();
    }
  } catch {
    // ignore storage errors
  }
  // Enforce Free-tier defaults if a non-Pro user had previously saved a Pro feature
  if (isProFeatureLocked('capo') && state.capo > 0) {
    state.capo = 0;
  }
  if (isProFeatureLocked('difficulty') && PRO_DIFFICULTIES.has(state.difficulty)) {
    state.difficulty = 'beginner';
    state.voicingStyle = DIFFICULTY_TIERS.beginner.defaultVoicing;
    state.scaleFilter = DIFFICULTY_TIERS.beginner.defaultScaleFilter;
    state.boxFilter = 'open';
  }
  if (isProFeatureLocked('advancedModes') && !FREE_MODES.has(state.focusMode)) {
    state.focusMode = 'major';
  }
}

function saveStudioPrefs() {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({
      difficulty: state.difficulty,
      voicingStyle: state.voicingStyle,
      scaleFilter: state.scaleFilter,
      boxFilter: state.boxFilter,
      keyRailStyle: state.keyRailStyle,
      uiLayout: state.uiLayout,
      instrument: state.instrument,
      modalColorRule: state.modalColorRule,
      modalColorHalo: state.modalColorHalo,
      countIn: state.countIn,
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

/**
 * TODO #13: Optional paywall hook for higher neck positions (Pos 3–5).
 * Returns false until STRIPE_12KEYS_MEMBERSHIP.gateHigherPositions is flipped to true.
 */
/**
 * Pro Membership & 7-Day Free Trial Paywall Helpers (Stripe-baked 7-day trial).
 * Free: Beginner, Intermediate, Major/Minor, Pentatonic/Blues/Full Scale, 1.00x YouTube.
 * Pro: Smart Capo (1..7), YouTube Slow-Motion (< 1.00x), Advanced/Fusion/Poly Pro, Advanced Modes.
 */
const PRO_DIFFICULTIES = new Set(['advanced', 'fusion', 'poly_pro']);
const FREE_MODES = new Set(['major', 'minor']);
const EXOTIC_MODES = new Set(['doubleHarmonicMajor', 'pelog', 'hirajoshi', 'sakura', 'insen', 'iwato', 'yo', 'ragaZeelaf']);

function isProMember() {
  const cfg = window.STRIPE_12KEYS_MEMBERSHIP;
  if (!cfg || cfg.enabled === false) return true;
  try {
    return localStorage.getItem(cfg.storageKey || 'bs_12keys_member') === 'true';
  } catch {
    return false;
  }
}

function isProFeatureLocked(feature) {
  const cfg = window.STRIPE_12KEYS_MEMBERSHIP;
  if (!cfg || cfg.gateProFeatures !== true) return false;
  if (isProMember()) return false;
  return ['capo', 'ytSpeed', 'difficulty', 'advancedModes', 'melodyHints', 'extendedChords'].includes(feature);
}

function openProPaywallModal(featureLabel = 'This Pro tool') {
  const dlg = document.getElementById('pro-paywall-dialog');
  const reasonEl = document.getElementById('pro-modal-reason');
  const cta = document.getElementById('btn-pro-modal-cta');
  const cfg = window.STRIPE_12KEYS_MEMBERSHIP || {};
  const trialDays = Number(cfg.trialDays) || 7;
  if (reasonEl) {
    reasonEl.textContent = `${featureLabel} is part of 12 Keys Studio Pro. Start your ${trialDays}-day free trial via Stripe — cancel anytime before day ${trialDays} ($4.99/mo after).`;
  }
  if (cta && cfg.paymentLink) {
    cta.href = cfg.paymentLink;
  }
  if (dlg && typeof dlg.showModal === 'function') {
    if (!dlg.open) dlg.showModal();
  } else if (cfg.paymentLink) {
    window.open(cfg.paymentLink, '_blank', 'noopener,noreferrer');
  }
}

function syncProLockUI() {
  const lockDiff = isProFeatureLocked('difficulty');
  const lockModes = isProFeatureLocked('advancedModes');
  const lockCapo = isProFeatureLocked('capo');
  const lockSpeed = isProFeatureLocked('ytSpeed');
  const lockMelody = isProFeatureLocked('melodyHints');

  const melodyBtn = document.getElementById('btn-melody-hints');
  if (melodyBtn) {
    melodyBtn.classList.toggle('is-pro-locked', lockMelody);
    melodyBtn.classList.toggle('is-active', !lockMelody && state.melodyHintsEnabled);
    melodyBtn.setAttribute('aria-pressed', String(!lockMelody && state.melodyHintsEnabled));
  }

  document.querySelectorAll('[data-difficulty-btn]').forEach((btn) => {
    const tier = btn.dataset.difficultyBtn;
    const isLocked = lockDiff && PRO_DIFFICULTIES.has(tier);
    btn.classList.toggle('is-pro-locked', isLocked);
  });

  document.querySelectorAll('[data-focus-btn="harmonicMinor"]').forEach((btn) => {
    btn.classList.toggle('is-pro-locked', lockModes);
  });

  const modeSel = document.getElementById('select-mode');
  if (modeSel) {
    Array.from(modeSel.options).forEach((opt) => {
      if (!opt.dataset.baseText) opt.dataset.baseText = opt.textContent;
      const isAdv = !FREE_MODES.has(opt.value);
      opt.textContent = (lockModes && isAdv) ? `🔒 ${opt.dataset.baseText}` : opt.dataset.baseText;
    });
  }

  const exoticSel = document.getElementById('select-exotic-scale');
  if (exoticSel) {
    Array.from(exoticSel.options).forEach((opt) => {
      if (!opt.dataset.baseText) opt.dataset.baseText = opt.textContent;
      opt.textContent = lockModes ? `🔒 ${opt.dataset.baseText}` : opt.dataset.baseText;
    });
    exoticSel.classList.toggle('is-exotic-active', EXOTIC_MODES.has(state.focusMode));
  }

  const capoSel = document.getElementById('select-capo');
  if (capoSel) {
    Array.from(capoSel.options).forEach((opt) => {
      if (!opt.dataset.baseText) opt.dataset.baseText = opt.textContent;
      const isProCapo = Number(opt.value) > 0;
      opt.textContent = (lockCapo && isProCapo) ? `🔒 ${opt.dataset.baseText}` : opt.dataset.baseText;
    });
  }

  const speedSel = document.getElementById('select-deck-speed');
  if (speedSel) {
    Array.from(speedSel.options).forEach((opt) => {
      const rate = Number(opt.value);
      const isSlow = Number.isFinite(rate) && Math.abs(rate - 1) > 0.01;
      const cleanText = opt.textContent.replace(/^🔒\s*/, '');
      opt.textContent = (lockSpeed && isSlow) ? `🔒 ${cleanText}` : cleanText;
    });
  }
  const detailSel = document.getElementById('select-chord-detail');
  if (detailSel) {
    const extOpt = Array.from(detailSel.options || []).find((o) => o.value === 'extended_pro');
    if (extOpt) {
      const lockExt = isProFeatureLocked('extendedChords');
      const cleanText = extOpt.textContent.replace(/^🔒\s*/, '');
      extOpt.textContent = lockExt ? `🔒 ${cleanText}` : cleanText;
    }
  }
}

function isPositionLocked(boxKey) {
  const cfg = window.STRIPE_12KEYS_MEMBERSHIP;
  if (!cfg || cfg.gateHigherPositions !== true) return false;
  if (!['pos3', 'pos4', 'pos5'].includes(boxKey)) return false;
  return !isProMember();
}

const audio = new GuitarAudioEngine();
const drums = new DrumEngine(audio);
const improvCoach = new ImprovCoach({ latencyMs: 85, timingWindowBeats: 0.35 });
let flowManager = null;
let micDetector = null;
let ytStudio = null;
let libraryStudio = null;

function getCurrentContext() {
  return getKeyContext(state.keyId, state.focusMode, state.instrument, {
    colorRule: state.modalColorRule,
  });
}

function getCurrentChords(ctx = getCurrentContext()) {
  return getDiatonicChords(ctx, state.voicingStyle, {
    difficulty: state.difficulty,
    positionOverrides: state.chordPosOverrides,
    voiceLeadCenter: state.difficulty === 'poly_pro' ? state.voiceLeadCenter : null,
    capo: state.capo,
    instrument: state.instrument,
    colorRule: state.modalColorRule,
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
  if (state.libraryChordTarget) {
    return state.libraryChordTarget;
  }
  if (state.selectedChordIndex !== null && chords[state.selectedChordIndex]) {
    return chords[state.selectedChordIndex];
  }
  return null;
}

function updateReadout(note) {
  const readout = document.getElementById('note-readout');
  if (!readout) return;
  readout.textContent = '';
  if (!note) {
    const ctx = getCurrentContext();
    const modeLabel = (ctx.headline || ctx.key.majorName).split('·')[0].trim();
    const muted = document.createElement('span');
    muted.className = 'readout-muted';
    muted.append('Click any fret, chord, staff note, or TAB — press ');
    const kbd = document.createElement('kbd');
    kbd.textContent = 'Space';
    muted.append(kbd, ` to play ${modeLabel}`);
    readout.appendChild(muted);
    return;
  }
  const meta = FUNCTION_META[note.func] || FUNCTION_META.tonic;
  const fnLabel = `${meta.label} (${meta.colorName})`;
  const makeSep = () => {
    const sep = document.createElement('span');
    sep.className = 'readout-sep';
    sep.textContent = '·';
    return sep;
  };
  const pill = document.createElement('span');
  pill.className = `readout-pill func-${note.func}`;
  pill.textContent = note.display;
  const deg = document.createElement('span');
  deg.append('Degree ');
  const degStrong = document.createElement('strong');
  degStrong.textContent = note.degreeLabel;
  deg.appendChild(degStrong);
  const fn = document.createElement('span');
  const fnStrong = document.createElement('strong');
  fnStrong.textContent = fnLabel;
  fn.appendChild(fnStrong);
  const pos = document.createElement('span');
  pos.textContent = `String ${note.stringNumber}, Fret ${note.fret}`;
  readout.append(pill, deg, makeSep(), fn, makeSep(), pos);
  if (note.tendency) {
    const tend = document.createElement('span');
    tend.className = 'readout-tendency';
    tend.textContent = note.tendency;
    readout.append(makeSep(), tend);
  }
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

function scheduleUiTimeout(fn, delayMs) {
  const id = setTimeout(() => {
    const idx = state.uiTimeouts.indexOf(id);
    if (idx !== -1) state.uiTimeouts.splice(idx, 1);
    fn();
  }, delayMs);
  state.uiTimeouts.push(id);
  return id;
}

function clearUiTimeouts() {
  for (const id of state.uiTimeouts) {
    clearTimeout(id);
  }
  state.uiTimeouts.length = 0;
}

function playInteractiveNote(note) {
  audio.playNote(note.midi, {
    stringNumber: note.stringNumber,
    fret: note.fret,
    tone: state.tone,
  });
  highlightNote(note, 900);
}

const countInCtrl = {
  token: 0,
  timers: [],
  audioHandles: [],
  onCancel: null,
};

function hideCountInOverlay() {
  const overlay = document.getElementById('count-in-overlay');
  if (overlay) {
    overlay.hidden = true;
    overlay.classList.remove('is-active');
  }
}

function cancelCountIn() {
  const wasActive = state.isCountingIn;
  countInCtrl.token += 1;
  state.isCountingIn = false;
  for (const id of countInCtrl.timers) clearTimeout(id);
  countInCtrl.timers.length = 0;
  for (const h of countInCtrl.audioHandles) {
    try { h?.stop?.(); } catch { /* ignore */ }
  }
  countInCtrl.audioHandles.length = 0;
  const cancelCb = countInCtrl.onCancel;
  countInCtrl.onCancel = null;
  hideCountInOverlay();
  document.querySelectorAll('.beat-dot').forEach((d) => d.classList.remove('is-active'));
  if (wasActive && typeof cancelCb === 'function') {
    cancelCb();
  }
}

function startCountIn({
  beats = 4,
  countdown = false,
  bpm = state.bpm,
  label = 'Count-In',
  onComplete = null,
  onCancel = null,
} = {}) {
  cancelCountIn();
  const safeBeats = Math.max(2, Math.min(8, Math.round(Number(beats) || 4)));
  const safeBpm = Math.max(40, Math.min(220, Number(bpm) || state.bpm || 96));
  const beatMs = Math.round((60 / safeBpm) * 1000);
  const myToken = countInCtrl.token;
  state.isCountingIn = true;
  countInCtrl.onCancel = onCancel;

  const overlay = document.getElementById('count-in-overlay');
  const numEl = document.getElementById('count-in-number');
  const labelEl = document.getElementById('count-in-label');
  const pipsEl = document.getElementById('count-in-pips');

  if (pipsEl) {
    pipsEl.textContent = '';
    for (let i = 0; i < safeBeats; i += 1) {
      const pip = document.createElement('span');
      pip.className = 'count-in-pip';
      pip.dataset.pip = String(i);
      pipsEl.appendChild(pip);
    }
  }
  if (labelEl) {
    labelEl.textContent = `${label} · ${Math.round(safeBpm)} BPM`;
  }
  if (overlay) {
    overlay.hidden = false;
    overlay.classList.add('is-active');
  }

  for (let i = 0; i < safeBeats; i += 1) {
    const tId = setTimeout(() => {
      if (countInCtrl.token !== myToken) return;
      const displayVal = countdown ? (safeBeats - i) : (i + 1);
      const isAccent = i === 0 || (countdown && displayVal === 1);
      const handle = drums.playCountInClick(null, isAccent, isAccent ? 0.92 : 0.72);
      if (handle) countInCtrl.audioHandles.push(handle);

      if (numEl) {
        numEl.textContent = String(displayVal);
        numEl.classList.remove('is-pop');
        void numEl.offsetWidth;
        numEl.classList.add('is-pop');
      }
      if (pipsEl) {
        pipsEl.querySelectorAll('.count-in-pip').forEach((pip) => {
          const idx = Number(pip.dataset.pip);
          pip.classList.toggle('is-lit', idx <= i);
          pip.classList.toggle('is-current', idx === i);
        });
      }
      document.querySelectorAll('.beat-dot').forEach((d) => {
        d.classList.toggle('is-active', Number(d.dataset.beat) === (i % 4));
      });
    }, i * beatMs);
    countInCtrl.timers.push(tId);
  }

  const finishId = setTimeout(() => {
    if (countInCtrl.token !== myToken) return;
    state.isCountingIn = false;
    countInCtrl.timers.length = 0;
    countInCtrl.audioHandles.length = 0;
    countInCtrl.onCancel = null;
    hideCountInOverlay();
    onComplete?.();
  }, safeBeats * beatMs);
  countInCtrl.timers.push(finishId);
}

function stopSequence() {
  cancelCountIn();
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
  clearUiTimeouts();
  drums.stop();
  updateDrumPlayButton();
  document.querySelectorAll('.beat-dot').forEach((d) => d.classList.remove('is-active'));
}

function startStandaloneDrums() {
  stopSequence();
  stopJamLoop();
  clearUiTimeouts();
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
      scheduleUiTimeout(() => {
        if (!state.isDrumsPlaying) return;
        document.querySelectorAll('.beat-dot').forEach((d) => {
          d.classList.toggle('is-active', Number(d.dataset.beat) === beat);
        });
      }, delayMs);
    },
  });
}

function stopJamLoop() {
  cancelCountIn();
  const wasJamming = state.isJamming;
  state.isJamming = false;
  clearUiTimeouts();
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
  updateClipNotationPlayhead(document.getElementById('notation-mount'), -1);
  if (wasJamming) {
    renderChordStudio();
    renderFretboardOnly();
  }
}

function launchJamLoopNow() {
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
      state.lastJamBeatTimeSec = scheduledTime;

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

      scheduleUiTimeout(() => {
        if (!state.isJamming) return;
        state.jamBar = barIdx;
        state.jamBeat = beat;
        document.querySelectorAll('.beat-dot').forEach((d) => {
          d.classList.toggle('is-active', Number(d.dataset.beat) === beat);
        });
        if (state.notationView === 'rhythm') {
          updateClipNotationPlayhead(document.getElementById('notation-mount'), barIdx * 4 + beat);
        }
        if (beat === 0) {
          renderChordStudio(ctx, chords);
          renderFretboardOnly(ctx, chords);
        }
      }, delayMs);
    },
  });
}

function startJamLoop({ skipCountIn = false } = {}) {
  stopSequence();
  stopStandaloneDrums();
  stopJamLoop();
  if (!state.loopDegrees.length) return;

  if (state.countIn && !skipCountIn) {
    const btn = document.getElementById('btn-jam-loop');
    if (btn) {
      btn.classList.add('is-playing');
      btn.textContent = '■ Stop Jam';
    }
    startCountIn({
      beats: 4,
      countdown: false,
      bpm: state.bpm,
      label: 'Jam Loop Count-In',
      onComplete: () => launchJamLoopNow(),
      onCancel: () => {
        if (btn) {
          btn.classList.remove('is-playing');
          btn.textContent = '▶ Jam Loop';
        }
      },
    });
    return;
  }

  launchJamLoopNow();
}

function buildSequenceOrder(seq) {
  if (state.direction === 'down') return [...seq].reverse();
  if (state.direction === 'updown') return [...seq, ...seq.slice(0, -1).reverse()];
  return [...seq];
}

function launchSequenceNow() {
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

function startSequence({ skipCountIn = false } = {}) {
  stopJamLoop();
  stopSequence();
  const ctx = getCurrentContext();
  if (!ctx.scaleSequence?.length) return;

  if (state.countIn && !skipCountIn) {
    const btn = document.getElementById('btn-play-scale');
    if (btn) {
      btn.classList.add('is-playing');
      btn.textContent = '■ Stop Scale';
    }
    startCountIn({
      beats: 4,
      countdown: false,
      bpm: state.bpm,
      label: 'Scale Count-In',
      onComplete: () => launchSequenceNow(),
      onCancel: () => {
        if (btn) {
          btn.classList.remove('is-playing');
          btn.textContent = '▶ Play Scale';
        }
      },
    });
    return;
  }

  launchSequenceNow();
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
  state.libraryChordTarget = null;
  renderAll();
  const ctx = getCurrentContext();
  if (ctx?.scaleSequence?.[0]) {
    audio.playNote(ctx.scaleSequence[0].midi, {
      tone: state.tone,
      duration: 1.15,
    });
  }
}

const MODE_SHORT_BADGE = {
  dorian: 'Dor',
  phrygian: 'Phr',
  lydian: 'Lyd',
  mixolydian: 'Mix',
  locrian: 'Loc',
};

function renderKeyRail() {
  const rail = document.getElementById('key-rail');
  if (!rail) return;
  rail.innerHTML = '';
  const isMinorFamily = state.focusMode === 'minor' || state.focusMode === 'harmonicMinor';
  const modalSuffix = MODE_SHORT_BADGE[state.focusMode] || '';

  if (state.keyRailStyle === 'fifths') {
    rail.className = 'key-rail';
    KEYS.forEach((k) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `key-chip${k.id === state.keyId ? ' is-active' : ''}`;
      btn.dataset.keyId = k.id;
      btn.setAttribute('aria-pressed', String(k.id === state.keyId));
      const modeCtx = modalSuffix ? getKeyContext(k.id, state.focusMode) : null;
      const chipMain = modalSuffix
        ? `${modeCtx.modalRootDisplay} ${modalSuffix}`
        : (isMinorFamily ? k.minorName.replace(' minor', 'm') : k.majorName.replace(' Major', ''));
      btn.innerHTML = `
        <span class="key-chip-main">${chipMain}</span>
        <span class="key-chip-sub">${k.sigLabel}</span>
      `;
      btn.title = modeCtx
        ? `${modeCtx.headline} (${k.sigDescription}) — Click to switch & hear tonic`
        : `${k.majorName} / ${k.minorName} (${k.sigDescription}) — Click to switch & hear tonic`;
      btn.addEventListener('click', () => selectKeyWithAudio(k.id));
      rail.appendChild(btn);
    });
    return;
  }

  rail.className = 'piano-keyboard';
  const keyById = new Map(KEYS.map((k) => [k.id, k]));

  // Map each physical piano key pitch (C..B) to the parent key signature whose active modal root IS that pitch,
  // so clicking physical F in Lydian selects F Lydian (0♯) instead of B♭ Lydian (1♭), and D in Minor selects Dm (1♭).
  const makeKeyButton = (physicalKey, isBlack, extra = {}) => {
    const physicalPc = noteNameToPitchClass(physicalKey.majorScale[0]);
    const targetKey = state.focusMode === 'major'
      ? physicalKey
      : findParentKeyForModalTonic(physicalPc, state.focusMode);
    const targetCtx = getKeyContext(targetKey.id, state.focusMode);
    const isActive = targetKey.id === state.keyId;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `piano-key ${isBlack ? 'piano-key-black' : 'piano-key-white'}${isActive ? ' is-active' : ''}`;
    btn.dataset.keyId = targetKey.id;
    btn.dataset.pianoKey = physicalKey.id;
    btn.setAttribute('aria-pressed', String(isActive));

    const basePitchLabel = isBlack && extra.enhLabel
      ? targetCtx.modalRootDisplay
      : targetCtx.modalRootDisplay;
    const mainLabel = isMinorFamily
      ? `${basePitchLabel}m`
      : (state.focusMode === 'major' && isBlack && extra.enhLabel ? extra.enhLabel : basePitchLabel);

    btn.innerHTML = `
      <span class="piano-key-main">${mainLabel}</span>
      <span class="piano-key-sub">${targetKey.sigLabel}</span>
    `;
    btn.title = `${targetCtx.headline} (${targetKey.sigDescription}) — Click to switch & hear tonic`;
    if (isBlack && typeof extra.slot === 'number') {
      btn.style.left = `${(extra.slot / 7) * 100}%`;
    }
    btn.addEventListener('click', () => selectKeyWithAudio(targetKey.id));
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
      titleEl.innerHTML = `<span class="title-focus">${ctx.modalRootDisplay} ${m.shortLabel}</span> <span class="title-slash">·</span> <span class="title-secondary">${ctx.key.majorName} / ${ctx.key.minorName}</span>`;
    }
  }
  if (sigEl) sigEl.textContent = ctx.key.sigDescription;
  const capoPill = document.getElementById('capo-sounding-pill');
  if (capoPill) {
    if (state.capo > 0 && ctx.key?.id) {
      const shapeCtx = getCapoKeyContext(ctx.key.id, ctx.focusMode, state.capo);
      const shapeLabel = state.focusMode === 'minor'
        ? shapeCtx.key.minorName
        : state.focusMode === 'major'
          ? shapeCtx.key.majorName
          : `${shapeCtx.modalRootDisplay} ${(MODE_META[state.focusMode] || MODE_META.major).shortLabel}`;
      const soundingLabel = state.focusMode === 'minor'
        ? ctx.key.minorName
        : state.focusMode === 'major'
          ? ctx.key.majorName
          : `${ctx.modalRootDisplay} ${(MODE_META[state.focusMode] || MODE_META.major).shortLabel}`;
      capoPill.textContent = `Capo ${state.capo} · Play ${shapeLabel} shapes (sounds ${soundingLabel})`;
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
    const lg = ctx.modeLegend || (MODE_META[state.focusMode] || MODE_META.major).legend;
    legendEl.textContent = '';

    const makeItem = (cls, swatchCls, label, deg, tend) => {
      const item = document.createElement('div');
      item.className = `legend-item ${cls}`;
      const swatch = document.createElement('span');
      swatch.className = `legend-swatch ${swatchCls}`;
      const span = document.createElement('span');
      const strong = document.createElement('strong');
      strong.textContent = label;
      span.append(strong, ` (${deg}) — ${tend}`);
      item.append(swatch, span);
      return item;
    };

    legendEl.append(
      makeItem('leg-tonic', 'swatch-tonic', FUNCTION_META.tonic.label, lg.tonic.deg, lg.tonic.tend),
      makeItem('leg-predominant', 'swatch-predominant', FUNCTION_META.predominant.label, lg.predominant.deg, lg.predominant.tend),
      makeItem('leg-dominant', 'swatch-dominant', FUNCTION_META.dominant.label, lg.dominant.deg, lg.dominant.tend),
    );

    if (state.modalColorRule === 'halfstep') {
      const ruleBadge = document.createElement('span');
      ruleBadge.className = 'legend-rule-badge';
      ruleBadge.textContent = 'Half-Step Rule';
      ruleBadge.title = 'Brian’s Half-Step = Red / Whole-Step = Yellow tendency-tone rule is active (switch back anytime in ⚙ Studio)';
      legendEl.appendChild(ruleBadge);
    }

    if (state.modalColorHalo && ctx.signatureDegree) {
      const haloItem = document.createElement('div');
      haloItem.className = 'legend-item leg-modal-color';
      const sw = document.createElement('span');
      sw.className = 'legend-swatch swatch-modal-color';
      const txt = document.createElement('span');
      const st = document.createElement('strong');
      st.textContent = `◈ Color Tone (${ctx.signatureDegree.label})`;
      txt.append(st, ` — ${ctx.signatureDegree.description}`);
      haloItem.append(sw, txt);
      legendEl.appendChild(haloItem);
    }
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
      const jbRoman = document.createElement('span');
      jbRoman.className = 'jb-roman';
      jbRoman.textContent = ch.roman;
      const jbSym = document.createElement('span');
      jbSym.className = 'jb-sym';
      jbSym.textContent = ch.symbol;
      pill.append(jbRoman, ' ', jbSym);
      pill.title = 'Click to remove this bar from loop (keeps at least 1 bar)';
      pill.addEventListener('click', () => {
        if (state.loopDegrees.length > 1) {
          state.loopDegrees.splice(barIdx, 1);
          if (state.jamBar >= state.loopDegrees.length) state.jamBar = 0;
          renderChordStudio();
          if (state.notationView === 'rhythm') renderNotationOnly();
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
      const hasSigTone = Boolean(state.modalColorHalo && ch.hasModalColorTone);
      const card = document.createElement('div');
      card.className = `chord-card func-${ch.func}${isSelected ? ' is-selected' : ''}${hasSigTone ? ' has-modal-color-tone' : ''}`;
      card.setAttribute('role', 'listitem');
      card.dataset.chordIndex = String(idx);
      card.dataset.chordFunc = ch.func;

      const header = document.createElement('div');
      header.className = 'chord-card-head';
      const romanSpan = document.createElement('span');
      romanSpan.className = 'chord-roman';
      romanSpan.textContent = ch.roman;
      const headRight = document.createElement('span');
      headRight.className = 'chord-head-actions';
      if (hasSigTone && ctx.signatureDegree) {
        const colorBadge = document.createElement('span');
        colorBadge.className = 'chord-modal-badge';
        colorBadge.textContent = `◈ ${ctx.signatureDegree.label}`;
        colorBadge.title = `Contains signature modal color tone ${ctx.signatureDegree.label}`;
        headRight.appendChild(colorBadge);
      }
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'chord-add-btn';
      addBtn.title = `Add ${ch.symbol} to Jam Loop`;
      addBtn.setAttribute('aria-label', `Add ${ch.symbol} to Jam Loop`);
      addBtn.textContent = '+';
      headRight.appendChild(addBtn);
      header.append(romanSpan, headRight);

      const sym = document.createElement('div');
      sym.className = 'chord-symbol';
      sym.textContent = ch.symbol;

      const capoSub = (ch.capo > 0 && ch.soundingSymbol && ch.soundingSymbol !== ch.symbol)
        ? (() => {
          const elSub = document.createElement('div');
          elSub.className = 'chord-capo-sounding';
          elSub.textContent = `sounds ${ch.soundingSymbol}`;
          return elSub;
        })()
        : null;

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
        state.libraryChordTarget = null;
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
      if (capoSub) card.appendChild(capoSub);
      card.appendChild(diagramWrap);
      card.appendChild(posBtn);

      // Clicking the card strums the chord and targets its chord tones on the fretboard
      card.addEventListener('click', (ev) => {
        if (ev.target.closest('.chord-add-btn') || ev.target.closest('.chord-pos-btn')) return;
        stopSequence();
        if (state.isJamming) stopJamLoop();
        state.ytActiveChord = null;
        state.ytNextChord = null;
        state.libraryChordTarget = null;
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
          if (state.notationView === 'rhythm') renderNotationOnly();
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
  const bluesInfo = state.scaleFilter === 'blues' ? getBluesScaleInfo(ctx) : null;

  if (targetPill) {
    if (activeChord) {
      targetPill.hidden = false;
      targetPill.className = `active-target-pill func-${activeChord.func}`;
      targetPill.textContent = '';
      const strong = document.createElement('strong');
      strong.textContent = `${activeChord.roman || ''} · ${activeChord.symbol || ''}`;
      const tones = document.createElement('span');
      const toneList = Array.isArray(activeChord.chordToneNames) ? activeChord.chordToneNames.join(' · ') : '';
      tones.textContent = `(${toneList})`;
      const clearSpan = document.createElement('button');
      clearSpan.type = 'button';
      clearSpan.className = 'active-target-clear';
      clearSpan.textContent = '✕';
      clearSpan.title = 'Clear highlighted chord from fretboard';
      clearSpan.setAttribute('aria-label', 'Clear highlighted chord');
      clearSpan.addEventListener('click', (ev) => {
        ev.stopPropagation();
        state.selectedChordIndex = null;
        state.ytActiveChord = null;
        state.ytNextChord = null;
        state.libraryChordTarget = null;
        renderChordStudio();
        renderFretboardOnly();
      });
      targetPill.append(strong, ' ', tones, ' ', clearSpan);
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
        bluesInfo,
        boxFilter: state.boxFilter,
        difficulty: state.difficulty,
        capo: state.capo,
        melodyHints: state.melodyHintsEnabled ? state.melodyTrail : null,
        modalColorHalo: state.modalColorHalo,
        onNoteClick: (n) => {
          stopSequence();
          playInteractiveNote(n);
        },
      })
    );
  }
}

function buildJamRhythmClip(ctx, chords) {
  const notes = [];
  const chordLabelsByBar = [];
  let nId = 1;
  // Guitar comping rhythm in 4/4:
  //   beat 0.0 (dur 1.5, dotted quarter)
  //   beat 1.5 (dur 1.0 -> auto-split & tied cleanly across beat 2.0 half-bar!)
  //   beat 2.5 (dur 0.5) + beat 3.0 (dur 0.5) + beat 3.5 (dur 0.5) -> beamed inside half-bar 2
  const compPattern = [
    { offset: 0.0, dur: 1.5, vel: 92, topOnly: false },
    { offset: 1.5, dur: 1.0, vel: 82, topOnly: true },
    { offset: 2.5, dur: 0.5, vel: 78, topOnly: true },
    { offset: 3.0, dur: 0.5, vel: 84, topOnly: false },
    { offset: 3.5, dur: 0.5, vel: 76, topOnly: true },
  ];

  const bars = state.loopDegrees.length ? state.loopDegrees : [0, 4, 5, 3];
  bars.forEach((deg, barIdx) => {
    const ch = chords[deg] || chords[0];
    if (!ch) return;
    chordLabelsByBar.push({ roman: ch.roman, symbol: ch.symbol, func: ch.func });
    const rawMidis = (ch.midis || []).slice().sort((a, b) => a - b);
    // Keep up to 3 core treble-friendly tones so rhythmic notation stays uncluttered
    const coreMidis = rawMidis.length > 3 ? rawMidis.slice(-3) : rawMidis;
    const upperMidis = coreMidis.length > 2 ? coreMidis.slice(-2) : coreMidis;
    const barStart = barIdx * 4;

    compPattern.forEach((hit) => {
      const pitches = hit.topOnly ? upperMidis : coreMidis;
      pitches.forEach((pitch) => {
        notes.push({
          id: `r${nId}`,
          pitch: Math.max(0, Math.min(127, Math.round(pitch))),
          velocity: hit.vel,
          startBeat: barStart + hit.offset,
          durationBeats: hit.dur,
          channel: 0,
        });
        nId += 1;
      });
    });
  });

  return {
    clip: {
      schema: CLIP_SCHEMA_ID,
      id: 'jam-rhythm-view',
      name: `${ctx.headline || ctx.key.majorName} — Jam Rhythm`,
      bpm: state.bpm,
      timeSignature: [4, 4],
      key: ctx.headline || ctx.key.majorName,
      notes,
    },
    chordLabelsByBar,
  };
}

function renderNotationOnly(ctx = getCurrentContext(), chords = getCurrentChords(ctx)) {
  const notationMount = document.getElementById('notation-mount');
  const rhythmHint = document.getElementById('notation-rhythm-hint');
  if (rhythmHint) rhythmHint.hidden = state.notationView !== 'rhythm';
  if (!notationMount) return;
  notationMount.innerHTML = '';

  if (state.notationView === 'rhythm') {
    const { clip, chordLabelsByBar } = buildJamRhythmClip(ctx, chords);
    const activeBeat = state.isJamming ? (state.jamBar * 4 + state.jamBeat) : null;
    notationMount.appendChild(
      renderClipNotationSVG(clip, ctx, {
        interactive: true,
        chordLabelsByBar,
        activeBeat,
        onNoteClick: ({ midis }) => {
          stopSequence();
          if (midis?.length) {
            audio.playChord(midis, { tone: state.tone, strumMs: 16, duration: 1.2 });
          }
        },
      })
    );
    return;
  }

  notationMount.appendChild(
    renderNotationSVG(ctx, {
      labelMode: state.labelMode,
      interactive: true,
      modalColorHalo: state.modalColorHalo,
      onNoteClick: (n) => {
        stopSequence();
        playInteractiveNote(n);
      },
    })
  );
}

function renderStudioViews(ctx) {
  const chords = getCurrentChords(ctx);
  renderNotationOnly(ctx, chords);
  renderChordStudio(ctx, chords);
  renderFretboardOnly(ctx, chords);
}

function syncControlStates() {
  document.documentElement.setAttribute('data-theme', state.theme);
  document.documentElement.setAttribute('data-ink', state.inkMode);
  document.documentElement.setAttribute('data-ui-layout', state.uiLayout);
  document.documentElement.setAttribute('data-instrument', state.instrument);
  document.documentElement.setAttribute('data-color-rule', state.modalColorRule);
  document.documentElement.setAttribute('data-modal-halo', String(state.modalColorHalo));
  document.documentElement.setAttribute('data-show-notation', String(state.panels.notation));
  document.documentElement.setAttribute('data-show-chords', String(state.panels.chords));
  document.documentElement.setAttribute('data-show-library', String(state.panels.library));
  document.documentElement.setAttribute('data-show-youtube', String(state.panels.youtube));

  document.querySelectorAll('[data-layout-btn]').forEach((b) => {
    const isAct = b.dataset.layoutBtn === state.uiLayout;
    b.classList.toggle('is-active', isAct);
    b.setAttribute('aria-pressed', String(isAct));
  });

  const instrumentSelect = document.getElementById('select-instrument');
  if (instrumentSelect && instrumentSelect.value !== state.instrument) {
    instrumentSelect.value = state.instrument;
  }
  document.querySelectorAll('[data-instrument-btn]').forEach((b) => {
    const isAct = b.dataset.instrumentBtn === state.instrument;
    b.classList.toggle('is-active', isAct);
    b.setAttribute('aria-pressed', String(isAct));
  });

  document.querySelectorAll('[data-color-rule-btn]').forEach((b) => {
    const isAct = b.dataset.colorRuleBtn === state.modalColorRule;
    b.classList.toggle('is-active', isAct);
    b.setAttribute('aria-pressed', String(isAct));
  });

  const modalHaloBtn = document.getElementById('btn-modal-color-halo');
  if (modalHaloBtn) {
    modalHaloBtn.classList.toggle('is-active', state.modalColorHalo);
    modalHaloBtn.setAttribute('aria-pressed', String(state.modalColorHalo));
  }

  const countInBtn = document.getElementById('btn-count-in');
  if (countInBtn) {
    countInBtn.classList.toggle('is-active', state.countIn);
    countInBtn.setAttribute('aria-pressed', String(state.countIn));
  }

  const keyDrawerEl = document.getElementById('key-rail-wrap');
  const keyTriggerEl = document.getElementById('btn-toggle-key-rail');
  if (keyDrawerEl && state.uiLayout === 'classic') {
    keyDrawerEl.classList.remove('is-collapsed');
    keyTriggerEl?.setAttribute('aria-expanded', 'true');
  }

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
  const libraryBtn = document.getElementById('btn-toggle-library');
  if (libraryBtn) {
    libraryBtn.classList.toggle('is-active', state.panels.library);
    libraryBtn.setAttribute('aria-pressed', String(state.panels.library));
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
  syncProLockUI();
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
  if (modeSelect) {
    modeSelect.value = EXOTIC_MODES.has(state.focusMode) ? 'major' : state.focusMode;
  }
  const exoticSelect = document.getElementById('select-exotic-scale');
  if (exoticSelect) {
    exoticSelect.value = EXOTIC_MODES.has(state.focusMode) ? state.focusMode : '';
    exoticSelect.classList.toggle('is-exotic-active', EXOTIC_MODES.has(state.focusMode));
  }
  document.querySelectorAll('[data-label-btn]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.labelBtn === state.labelMode);
  });
  document.querySelectorAll('[data-notation-view]').forEach((b) => {
    b.classList.toggle('is-active', b.dataset.notationView === state.notationView);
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
  const posLabels = posLabelsByTier[state.difficulty] || posLabelsByTier.beginner;
  document.querySelectorAll('[data-box-filter]').forEach((b) => {
    const key = b.dataset.boxFilter;
    const locked = isPositionLocked(key);
    if (posLabels[key]) b.textContent = posLabels[key];
    b.classList.toggle('is-active', key === state.boxFilter);
    b.classList.toggle('is-pro-locked', locked);
    if (locked) {
      b.title = 'Positions 3–5 require a 12 Keys Studio membership (Open & Pos 2 stay free).';
    }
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
  libraryStudio?.syncFromStudio();
  ytStudio?.updateSyncKeyButton?.(state.keyId, state.focusMode);
  ytStudio?.refreshTapInPads?.();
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
  document.getElementById('btn-toggle-library')?.addEventListener('click', () => {
    state.panels.library = !state.panels.library;
    saveStudioPrefs();
    syncControlStates();
    if (state.panels.library) {
      libraryStudio?.syncFromStudio();
    }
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

  // Instrument switcher inside ⚙ Studio cog: Guitar (default), Bass, Ukulele, Mandolin, Banjo, Piano
  const applyInstrumentChoice = (raw) => {
    const nextInstrument = ['bass', 'ukulele', 'mandolin', 'banjo', 'piano'].includes(raw) ? raw : 'guitar';
    if (state.instrument === nextInstrument) return;
    state.instrument = nextInstrument;
    state.chordPosOverrides = {};
    micDetector?.setInstrument?.(state.instrument);
    saveStudioPrefs();
    syncControlStates();
    renderAll();
    ytStudio?.refreshActiveChordForDifficulty?.();
  };
  document.getElementById('select-instrument')?.addEventListener('change', (ev) => {
    applyInstrumentChoice(ev.target.value);
  });
  document.querySelectorAll('[data-instrument-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyInstrumentChoice(btn.dataset.instrumentBtn);
    });
  });

  // Modal Tendency Color Rule switcher: Classic vs Half-Step Rule (Half-Step = Red / Whole-Step = Yellow)
  document.querySelectorAll('[data-color-rule-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextRule = btn.dataset.colorRuleBtn === 'halfstep' ? 'halfstep' : 'classic';
      if (state.modalColorRule === nextRule) return;
      state.modalColorRule = nextRule;
      saveStudioPrefs();
      renderAll();
      ytStudio?.refreshActiveChordForDifficulty?.();
    });
  });

  // Optional Modal Color Tone Halo toggle (highlights mode's signature note: ♮6, ♯4, ♭7, ♭2, ♭5)
  document.getElementById('btn-modal-color-halo')?.addEventListener('click', () => {
    state.modalColorHalo = !state.modalColorHalo;
    saveStudioPrefs();
    renderAll();
  });

  // Opt-in Count-In toggle (4-beat / 3-2-1 click before Jam Loop, Play Scale, or A-B Loop)
  document.getElementById('btn-count-in')?.addEventListener('click', () => {
    state.countIn = !state.countIn;
    if (!state.countIn && state.isCountingIn) {
      cancelCountIn();
    }
    saveStudioPrefs();
    syncControlStates();
  });

  document.getElementById('btn-count-in-cancel')?.addEventListener('click', () => {
    cancelCountIn();
  });

  // Layout switcher: Modern UI (feat/ui-dev) vs Classic (testing)
  document.querySelectorAll('[data-layout-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextLayout = btn.dataset.layoutBtn === 'classic' ? 'classic' : 'modern';
      state.uiLayout = nextLayout;
      const keyDrawerEl = document.getElementById('key-rail-wrap');
      const keyTriggerEl = document.getElementById('btn-toggle-key-rail');
      if (keyDrawerEl) {
        keyDrawerEl.classList.toggle('is-collapsed', nextLayout === 'modern');
        keyTriggerEl?.setAttribute('aria-expanded', String(nextLayout === 'classic'));
      }
      saveStudioPrefs();
      syncControlStates();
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

  // Capo selector (0..7 semitones): transposes chord shapes down by capo, masks frets < capo on neck
  document.getElementById('select-capo')?.addEventListener('change', (ev) => {
    const nextCapo = Math.max(0, Math.min(7, Number(ev.target.value) || 0));
    if (nextCapo > 0 && isProFeatureLocked('capo')) {
      ev.target.value = String(state.capo);
      openProPaywallModal('Smart Guitar Capo Transposition');
      return;
    }
    state.capo = nextCapo;
    // Chord midis & fretboard notes are already in concert sounding pitch; keep synth offset at 0
    audio.setCapo(0);
    saveStudioPrefs();
    renderAll();
    ytStudio?.refreshActiveChordForDifficulty?.();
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
      const nextFocus = btn.dataset.focusBtn;
      if (!FREE_MODES.has(nextFocus) && isProFeatureLocked('advancedModes')) {
        openProPaywallModal('Harmonic Minor & Advanced Modes');
        return;
      }
      stopSequence();
      stopJamLoop();
      state.focusMode = nextFocus;
      state.selectedChordIndex = null;
      state.ytActiveChord = null;
      state.ytNextChord = null;
      state.libraryChordTarget = null;
      syncPresetForMode();
      renderAll();
    });
  });

  // Exotic World Scales selector (Pro-gated: Double Harmonic Major, Pélog, Hirajoshi, Sakura, Insen, Iwato, Yo)
  document.getElementById('select-exotic-scale')?.addEventListener('change', (ev) => {
    const nextExotic = ev.target.value;
    if (!nextExotic) return;
    if (isProFeatureLocked('advancedModes')) {
      ev.target.value = EXOTIC_MODES.has(state.focusMode) ? state.focusMode : '';
      openProPaywallModal('Exotic World Scales (Double Harmonic Major, Pélog, Hirajoshi, Sakura, Insen, Iwato & Yo)');
      return;
    }
    stopSequence();
    stopJamLoop();
    const curCtx = getCurrentContext();
    const curTonicPc = noteNameToPitchClass(curCtx.activeScale[0]);
    const alignedParent = findParentKeyForModalTonic(curTonicPc, nextExotic);
    if (alignedParent) state.keyId = alignedParent.id;
    state.focusMode = nextExotic;
    if (state.scaleFilter === 'pentatonic' || state.scaleFilter === 'blues') {
      state.scaleFilter = 'full';
    }
    state.selectedChordIndex = null;
    state.ytActiveChord = null;
    state.ytNextChord = null;
    state.libraryChordTarget = null;
    syncPresetForMode();
    renderAll();
  });

  // All 8 Modes selector (Ionian, Dorian, Phrygian, Lydian, Mixolydian, Aeolian, Locrian, Harmonic Minor)
  document.getElementById('select-mode')?.addEventListener('change', (ev) => {
    const nextMode = ev.target.value;
    if (!FREE_MODES.has(nextMode) && isProFeatureLocked('advancedModes')) {
      ev.target.value = state.focusMode;
      openProPaywallModal('Advanced Guitar Modes (Dorian, Lydian, Mixolydian, Phrygian & Locrian)');
      return;
    }
    stopSequence();
    stopJamLoop();
    // Preserve the current active tonic root (e.g. F Major -> F Lydian [0♯] instead of B♭ Lydian [1♭])
    const curCtx = getCurrentContext();
    const curTonicPc = noteNameToPitchClass(curCtx.activeScale[0]);
    const nextParentKey = findParentKeyForModalTonic(curTonicPc, nextMode);
    state.keyId = nextParentKey.id;
    state.focusMode = nextMode;
    // Reveal all 7 notes when switching into a modal flavor so ♯4 / ♭7 / ♮6 / ♭2 isn't hidden by 5-note Pentatonic
    if (!['major', 'minor'].includes(nextMode) && state.scaleFilter === 'pentatonic') {
      state.scaleFilter = 'full';
    }
    state.selectedChordIndex = null;
    state.ytActiveChord = null;
    state.ytNextChord = null;
    state.libraryChordTarget = null;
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
    const songKey = ytStudio?.getSongActiveKey?.();
    if (!songKey?.keyId) return;
    stopSequence();
    stopJamLoop();
    state.keyId = songKey.keyId;
    state.focusMode = songKey.focusMode || 'major';
    state.selectedChordIndex = null;
    state.ytNextChord = null;
    state.libraryChordTarget = null;
    ytStudio.resetModalOffset?.();
    syncPresetForMode();
    renderAll();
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

  // Sheet Music view toggle (Scale & TAB vs Jam Rhythm 4/4)
  document.querySelectorAll('[data-notation-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.notationView = btn.dataset.notationView === 'rhythm' ? 'rhythm' : 'scale';
      syncControlStates();
      renderNotationOnly();
    });
  });

  // Voicing style toggle (Triads / Power 5ths / Jazz 7ths)
  document.querySelectorAll('[data-voicing-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.voicingStyle = btn.dataset.voicingBtn;
      saveStudioPrefs();
      syncControlStates();
      renderChordStudio();
      renderFretboardOnly();
      if (state.notationView === 'rhythm') renderNotationOnly();
      ytStudio?.refreshActiveChordForDifficulty?.();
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
      if (state.notationView === 'rhythm') renderNotationOnly();
      if (state.isJamming) startJamLoop({ skipCountIn: true });
    }
  });

  // Jam Loop play/stop
  document.getElementById('btn-jam-loop')?.addEventListener('click', () => {
    if (state.isJamming || state.isCountingIn) stopJamLoop();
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
      capo: 0,
    });
  });

  // Reset Jam Loop to active preset
  document.getElementById('btn-reset-loop')?.addEventListener('click', () => {
    syncPresetForMode();
    state.jamBar = 0;
    renderChordStudio();
    if (state.notationView === 'rhythm') renderNotationOnly();
  });

  // Clear pinned chord target
  document.getElementById('btn-clear-target')?.addEventListener('click', () => {
    state.selectedChordIndex = null;
    state.ytActiveChord = null;
    state.ytNextChord = null;
    state.libraryChordTarget = null;
    renderChordStudio();
    renderFretboardOnly();
  });

  // 5-Tier Skill Difficulty selector (Beginner -> Poly Pro)
  document.querySelectorAll('[data-difficulty-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextTier = btn.dataset.difficultyBtn;
      if (!DIFFICULTY_TIERS[nextTier]) return;
      if (PRO_DIFFICULTIES.has(nextTier) && isProFeatureLocked('difficulty')) {
        openProPaywallModal(`${DIFFICULTY_TIERS[nextTier].label} Difficulty & Extended Voicings`);
        return;
      }
      state.difficulty = nextTier;
      state.chordPosOverrides = {};
      state.voiceLeadCenter = 5;
      const tierMeta = DIFFICULTY_TIERS[nextTier];
      state.voicingStyle = tierMeta.defaultVoicing;
      if (nextTier === 'beginner') {
        state.boxFilter = 'open';
      } else if (state.boxFilter === 'open' && nextTier === 'poly_pro') {
        state.boxFilter = 'all';
      }
      saveStudioPrefs();
      syncControlStates();
      ytStudio?.refreshActiveChordForDifficulty?.();
      renderChordStudio();
      renderFretboardOnly();
      if (state.notationView === 'rhythm') renderNotationOnly();
      libraryStudio?.syncFromStudio();
    });
  });

  // Scale Filter (Full vs Pentatonic)
  document.querySelectorAll('[data-scale-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.scaleFilter = btn.dataset.scaleFilter;
      saveStudioPrefs();
      syncControlStates();
      renderFretboardOnly();
    });
  });

  // Melody Hints (Beta Pro) toggle switch
  document.getElementById('btn-melody-hints')?.addEventListener('click', () => {
    if (isProFeatureLocked('melodyHints')) {
      openProPaywallModal('Octave-Specific Melody Hints (Beta)');
      return;
    }
    state.melodyHintsEnabled = !state.melodyHintsEnabled;
    if (!state.melodyHintsEnabled) {
      state.melodyTrail = [];
      const pill = document.getElementById('melody-hint-pill');
      if (pill) {
        pill.hidden = true;
        pill.textContent = '';
      }
    } else {
      const pill = document.getElementById('melody-hint-pill');
      if (pill) {
        pill.textContent = '♪ Melody Hints (Beta): Start Live Tab Audio to highlight melody octave on neck';
        pill.hidden = false;
      }
    }
    syncProLockUI();
    renderFretboardOnly();
  });

  // Pro Paywall Modal close buttons
  const proDlg = document.getElementById('pro-paywall-dialog');
  document.getElementById('btn-pro-modal-close')?.addEventListener('click', () => proDlg?.close());
  document.getElementById('btn-pro-modal-later')?.addEventListener('click', () => proDlg?.close());
  proDlg?.addEventListener('click', (ev) => {
    if (ev.target === proDlg) proDlg.close();
  });

  // CAGED / Position Box Filter (TODO #13: honors optional gateHigherPositions hook)
  document.querySelectorAll('[data-box-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const boxKey = btn.dataset.boxFilter;
      if (isPositionLocked(boxKey)) {
        const cta = document.getElementById('btn-stripe-subscribe');
        if (cta) {
          cta.classList.remove('is-cta-pulse');
          void cta.offsetWidth;
          cta.classList.add('is-cta-pulse');
          cta.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
        return;
      }
      state.boxFilter = boxKey;
      saveStudioPrefs();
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
    if (state.isPlaying || state.isCountingIn) stopSequence();
    else startSequence();
  });

  // Direction & Loop
  document.getElementById('select-direction')?.addEventListener('change', (ev) => {
    state.direction = ev.target.value;
    if (state.isPlaying) startSequence({ skipCountIn: true });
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
    triggerPacketPrint(state.focusMode, state.labelMode, state.voicingStyle, state.difficulty, {
      capo: state.capo,
      instrument: state.instrument,
      colorRule: state.modalColorRule,
      modalColorHalo: state.modalColorHalo,
    });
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
    if (document.getElementById('drums-beta-dialog')?.open) return;

    if (ev.code === 'Space') {
      ev.preventDefault();
      if (state.isCountingIn) {
        cancelCountIn();
        stopJamLoop();
        stopSequence();
      } else if (state.isJamming) stopJamLoop();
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
      state.selectedChordIndex = null;
      state.libraryChordTarget = null;
      state.ytActiveChord = null;
      state.ytNextChord = null;
      renderAll();
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      stopSequence();
      stopJamLoop();
      const idx = KEYS.findIndex((k) => k.id === state.keyId);
      state.keyId = KEYS[(idx - 1 + KEYS.length) % KEYS.length].id;
      state.selectedChordIndex = null;
      state.libraryChordTarget = null;
      state.ytActiveChord = null;
      state.ytNextChord = null;
      renderAll();
    } else if (ev.key.toLowerCase() === 'm') {
      stopSequence();
      stopJamLoop();
      const order = isProFeatureLocked('advancedModes')
        ? ['major', 'minor']
        : ['major', 'minor', 'harmonicMinor'];
      const curIdx = order.indexOf(state.focusMode);
      state.focusMode = order[(curIdx + 1) % order.length];
      state.selectedChordIndex = null;
      state.libraryChordTarget = null;
      state.ytNextChord = null;
      syncPresetForMode();
      renderAll();
    } else if (ev.key.toLowerCase() === 'p') {
      state.theme = state.theme === 'neon' ? 'print' : 'neon';
      if (state.theme === 'print' && state.tone === 'neon') {
        state.tone = 'acoustic';
        audio.setTone('acoustic');
      }
      saveStudioPrefs();
      renderAll();
    }
  });
}

// TODO #14: Rolling 6s mic pitch-class buffer + optional Web MIDI In chord/scale matcher
const MIC_TRAIL_WINDOW_MS = 6000;
const micNoteTrail = []; // [{ pc, at }]
const activeMidiNotes = new Set(); // active MIDI note numbers
let midiAccessRef = null;
let midiInEnabled = false;

// Derived from shared CHORD_INTERVALS / QUALITY_SUFFIX (single source of truth)
const MATCH_CHORD_SPECS = ['maj', 'min', 'dim', 'maj7', 'm7', '7', 'm7b5'].map((quality) => ({
  quality,
  suffix: QUALITY_SUFFIX[quality],
  ivs: CHORD_INTERVALS[quality],
}));

function matchChordFromPcs(pcList, useFlats = false) {
  if (pcList.length < 3) return null;
  const names = useFlats ? FLAT_NAMES : SHARP_NAMES;
  const pcSet = new Set(pcList);
  let best = null;
  let bestScore = -Infinity;
  for (let root = 0; root < 12; root += 1) {
    for (const spec of MATCH_CHORD_SPECS) {
      let hits = 0;
      for (const iv of spec.ivs) {
        if (pcSet.has((root + iv) % 12)) hits += 1;
      }
      if (hits < 3) continue;
      const missing = spec.ivs.length - hits;
      const extra = pcSet.size - hits;
      const score = hits * 2 - missing * 1.4 - extra * 0.65 + (spec.ivs.length === 3 ? 0.15 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = `${names[root]}${spec.suffix}`;
      }
    }
  }
  return bestScore >= 3.2 ? best : null;
}

function updatePlayedChordHint(overridePcs = null, labelPrefix = 'Played') {
  const hintEl = document.getElementById('mic-chord-hint');
  const strip = document.getElementById('mic-tuner-strip');
  if (!hintEl) return;

  const now = performance.now();
  while (micNoteTrail.length && now - micNoteTrail[0].at > MIC_TRAIL_WINDOW_MS) {
    micNoteTrail.shift();
  }

  const rawPcs = overridePcs && overridePcs.length
    ? overridePcs
    : micNoteTrail.map((n) => n.pc);
  const uniquePcs = [...new Set(rawPcs)];
  if (uniquePcs.length < 3) {
    hintEl.hidden = true;
    hintEl.textContent = '';
    return;
  }

  const ctx = getCurrentContext();
  const useFlats = ctx.key.sigType === 'flat';
  const names = useFlats ? FLAT_NAMES : SHARP_NAMES;
  const chordName = matchChordFromPcs(uniquePcs, useFlats);
  const inKeyCount = uniquePcs.filter((pc) => ctx.pcMap.has(pc)).length;
  const scaleTag = inKeyCount === uniquePcs.length ? `in ${ctx.key.majorName}` : `${inKeyCount}/${uniquePcs.length} in key`;
  const noteStr = uniquePcs.slice(0, 5).map((pc) => names[pc]).join('·');

  hintEl.textContent = chordName
    ? `${labelPrefix}: ${noteStr} → ${chordName} (${scaleTag})`
    : `${labelPrefix}: ${noteStr} (${scaleTag})`;
  hintEl.hidden = false;
  if (strip) strip.hidden = false;
}

function recordPlayedPc(pc) {
  const now = performance.now();
  const last = micNoteTrail[micNoteTrail.length - 1];
  if (!last || last.pc !== pc || now - last.at > 450) {
    micNoteTrail.push({ pc, at: now });
  }
  updatePlayedChordHint();
}

function renderMidiNotesOnFretboard() {
  document.querySelectorAll('.fret-note.is-midi-live').forEach((el) => {
    el.classList.remove('is-midi-live');
  });
  if (!midiInEnabled || !activeMidiNotes.size) return;
  const pcs = [...new Set([...activeMidiNotes].map((m) => ((m % 12) + 12) % 12))];
  pcs.forEach((pc) => {
    document.querySelectorAll(`.fret-note[data-pc="${pc}"]`).forEach((el) => {
      el.classList.add('is-midi-live');
    });
  });
  updatePlayedChordHint(pcs, 'MIDI');
}

function scoreWithCoach(midi, pc) {
  if (!state.coachEnabled) return;
  const pill = document.getElementById('coach-stats-pill');
  const strip = document.getElementById('mic-tuner-strip');
  const ctx = getCurrentContext();
  const chord = getActiveChord();
  const mode = state.isJamming ? 'jam' : (state.ytActiveChord ? 'youtube' : 'free');
  let beatInfo = null;
  if (mode === 'jam' && audio.ctx && state.lastJamBeatTimeSec !== null) {
    beatInfo = { beatTimeSec: state.lastJamBeatTimeSec, eventTimeSec: audio.ctx.currentTime, bpm: state.bpm };
  } else if (mode === 'youtube') {
    const grid = ytStudio?.getBeatGrid?.();
    if (grid && grid.bpm > 0 && grid.playing) {
      beatInfo = { beatTimeSec: grid.firstBeatSec, eventTimeSec: grid.currentTimeSec, bpm: grid.bpm };
    }
  }
  const entry = improvCoach.evaluateNote({ midi, pc, chord, keyCtx: ctx, mode, beatInfo });
  if (!entry || !pill) return;
  const s = improvCoach.getSummary();
  const gradeLabel = entry.pitchGrade === 'guide'
    ? '★ Guide Tone'
    : (entry.pitchGrade === 'chord' ? '✓ Chord Tone' : (entry.pitchGrade === 'scale' ? 'Scale' : 'Outside'));
  const beatTag = entry.timingGrade === 'on-beat' ? ' · On Beat' : (entry.timingGrade === 'off-beat' ? ' · Off Beat' : '');
  pill.textContent = `${gradeLabel}${beatTag} · G:${s.guidePct}% · Streak:${s.streak}`;
  pill.className = `coach-stats-pill${entry.pitchGrade === 'guide' ? ' is-guide' : (entry.pitchGrade === 'outside' ? ' is-outside' : '')}`;
  pill.hidden = false;
  if (strip) strip.hidden = false;
}

function initImprovCoachToggle() {
  const btn = document.getElementById('btn-improv-coach');
  const pill = document.getElementById('coach-stats-pill');
  const strip = document.getElementById('mic-tuner-strip');
  if (!btn) return;
  btn.addEventListener('click', () => {
    state.coachEnabled = !state.coachEnabled;
    btn.classList.toggle('is-active', state.coachEnabled);
    btn.setAttribute('aria-pressed', String(state.coachEnabled));
    if (state.coachEnabled) {
      improvCoach.reset();
      if (strip) strip.hidden = false;
      if (pill) {
        const hasYtGrid = Boolean(state.ytActiveChord && ytStudio?.getBeatGrid?.()?.bpm > 0);
        pill.textContent = (state.isJamming || hasYtGrid)
          ? 'Coach Ready (Pitch + Beat)'
          : 'Coach Ready (Pitch · Guide Tones)';
        pill.className = 'coach-stats-pill';
        pill.hidden = false;
      }
    } else if (pill) {
      pill.hidden = true;
      pill.textContent = '';
    }
  });
}

function initOptionalWebMidi() {
  const btn = document.getElementById('btn-midi-in');
  if (!btn || typeof navigator.requestMIDIAccess !== 'function') return;
  btn.hidden = false;

  const handleMessage = (ev) => {
    if (!midiInEnabled || !ev.data || ev.data.length < 3) return;
    const status = ev.data[0] & 0xf0;
    const note = ev.data[1];
    const vel = ev.data[2];
    if (status === 0x90 && vel > 0) {
      activeMidiNotes.add(note);
      const pc = ((note % 12) + 12) % 12;
      recordPlayedPc(pc);
      scoreWithCoach(note, pc);
    } else if (status === 0x80 || (status === 0x90 && vel === 0)) {
      activeMidiNotes.delete(note);
    }
    renderMidiNotesOnFretboard();
  };

  btn.addEventListener('click', async () => {
    if (midiInEnabled) {
      midiInEnabled = false;
      activeMidiNotes.clear();
      if (midiAccessRef) {
        for (const input of midiAccessRef.inputs.values()) {
          input.onmidimessage = null;
        }
      }
      btn.classList.remove('is-active');
      btn.setAttribute('aria-pressed', 'false');
      renderMidiNotesOnFretboard();
      updatePlayedChordHint();
      return;
    }
    try {
      if (!midiAccessRef) {
        midiAccessRef = await navigator.requestMIDIAccess();
      }
      midiInEnabled = true;
      btn.classList.add('is-active');
      btn.setAttribute('aria-pressed', 'true');
      for (const input of midiAccessRef.inputs.values()) {
        input.onmidimessage = handleMessage;
      }
      midiAccessRef.onstatechange = () => {
        if (!midiInEnabled) return;
        for (const input of midiAccessRef.inputs.values()) {
          input.onmidimessage = handleMessage;
        }
      };
      const strip = document.getElementById('mic-tuner-strip');
      if (strip) strip.hidden = false;
      const keyStatus = document.getElementById('mic-key-status');
      if (keyStatus) keyStatus.textContent = 'MIDI listening...';
    } catch {
      btn.title = 'MIDI permission denied or unavailable';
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
  recordPlayedPc(pitch.pc);
  scoreWithCoach(pitch.midi, pitch.pc);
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

const WHATS_NEW_KEY = '12keys_seen_update_2026_12_25_composition';

function initStreamlinedChrome() {
  // 1. Collapsible 12-Key Piano / Circle of Fifths Drawer
  const keyDrawer = document.getElementById('key-rail-wrap');
  const keyToggleBtn = document.getElementById('btn-toggle-key-rail');
  const keyCloseBtn = document.getElementById('btn-close-key-rail');
  const setKeyDrawerOpen = (open) => {
    if (!keyDrawer) return;
    keyDrawer.classList.toggle('is-collapsed', !open);
    keyToggleBtn?.setAttribute('aria-expanded', String(open));
  };
  keyToggleBtn?.addEventListener('click', () => {
    const isOpen = keyDrawer && !keyDrawer.classList.contains('is-collapsed');
    setKeyDrawerOpen(!isOpen);
  });
  keyCloseBtn?.addEventListener('click', () => setKeyDrawerOpen(false));

  // 2. Topbar & YouTube Popover Menus (auto-close on outside click, Escape, or action click)
  const menus = Array.from(document.querySelectorAll('details.topbar-menu'));
  const closeMenusExcept = (keep = null) => {
    menus.forEach((m) => {
      if (m !== keep && m.open) m.open = false;
    });
  };
  menus.forEach((menu) => {
    menu.addEventListener('toggle', () => {
      if (menu.open) closeMenusExcept(menu);
    });
    menu.querySelectorAll('button.popover-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        // Keep live toggles responsive without closing the popover
        if (btn.id !== 'btn-toggle-tips' && btn.id !== 'btn-bw-ink' && btn.id !== 'btn-modal-color-halo') {
          menu.open = false;
        }
      });
    });
  });
  document.addEventListener('click', (ev) => {
    if (!menus.some((m) => m.contains(ev.target))) {
      closeMenusExcept(null);
    }
  });
  window.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') {
      closeMenusExcept(null);
    }
  });

  // 3. Mobile Quick-Jump Navigation Bar
  const mobileNav = document.getElementById('mobile-quick-nav');
  if (mobileNav) {
    const jumpBtns = Array.from(mobileNav.querySelectorAll('[data-mobile-jump]'));
    jumpBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = btn.dataset.mobileJump;
        jumpBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
        let el = null;
        if (target === 'chords') {
          if (!state.panels.youtube) {
            state.panels.youtube = true;
            saveStudioPrefs();
            syncControlStates();
          }
          el = document.getElementById('yt-chords-stage') || document.querySelector('.yt-studio-card');
        } else if (target === 'fretboard') {
          el = document.querySelector('.fretboard-card');
        } else if (target === 'jam') {
          if (!state.panels.chords && !state.panels.notation) {
            state.panels.chords = true;
            saveStudioPrefs();
            syncControlStates();
          }
          el = document.querySelector('.chord-studio-card') || document.querySelector('.notation-card');
        } else if (target === 'audio') {
          el = document.querySelector('.transport-bar');
        }
        if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    });
  }
}

function initWhatsNewBanner() {
  const banner = document.getElementById('whats-new-banner');
  const dismissBtn = document.getElementById('btn-dismiss-whats-new');
  if (!banner) return;
  let seen = false;
  try {
    seen = localStorage.getItem(WHATS_NEW_KEY) === 'true';
  } catch {
    seen = false;
  }
  banner.hidden = seen;
  dismissBtn?.addEventListener('click', () => {
    banner.hidden = true;
    try {
      localStorage.setItem(WHATS_NEW_KEY, 'true');
    } catch {
      // ignore storage errors
    }
  });

  // Dismissible mobile portrait rotate-phone tip (TODO #34)
  const rotateBanner = document.getElementById('mobile-rotate-banner');
  const dismissRotateBtn = document.getElementById('btn-dismiss-rotate-banner');
  if (rotateBanner) {
    try {
      if (sessionStorage.getItem('12keys_hide_rotate_tip') === 'true') {
        rotateBanner.hidden = true;
      }
    } catch { /* ignore */ }
    dismissRotateBtn?.addEventListener('click', () => {
      rotateBanner.hidden = true;
      try {
        sessionStorage.setItem('12keys_hide_rotate_tip', 'true');
      } catch { /* ignore */ }
    });
  }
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
      capo: state.capo,
      instrument: state.instrument,
    }),
    isProFeatureLocked: (feature) => isProFeatureLocked(feature),
    openProPaywallModal: (label) => openProPaywallModal(label),
    isMelodyHintsEnabled: () => state.melodyHintsEnabled && !isProFeatureLocked('melodyHints'),
    isCountInEnabled: () => state.countIn,
    runCountIn: (opts) => startCountIn(opts),
    cancelCountIn: () => cancelCountIn(),
    onMelodyHint: (hint) => {
      if (!state.melodyHintsEnabled) return;
      const pill = document.getElementById('melody-hint-pill');
      if (!hint) {
        if (state.melodyTrail.length) {
          state.melodyTrail = [];
          renderFretboardOnly();
        }
        if (pill) {
          pill.textContent = '♪ Melody Hints (Beta): Listening for vocal / lead melody…';
          pill.hidden = false;
        }
        return;
      }
      const now = Date.now();
      const filtered = state.melodyTrail
        .filter((h) => h.midi !== hint.midi && (now - h.ts) < 2800)
        .slice(0, 2)
        .map((h) => ({ ...h, isCurrent: false }));
      state.melodyTrail = [{ ...hint, isCurrent: true, ts: now }, ...filtered];
      if (pill) {
        const names = state.melodyTrail.map((h) => h.noteName).join(' · ');
        pill.textContent = `♪ Melody Zone (Beta): ${names}`;
        pill.hidden = false;
      }
      renderFretboardOnly();
    },
    onKeyDetected: (keyId, focusMode, meta = {}) => {
      stopSequence();
      stopJamLoop();
      state.keyId = keyId;
      state.focusMode = focusMode;
      // When auditioning -1 (Mixolydian/Phrygian) or +1 (Lydian/Dorian), show Full Scale so the modal note (e.g. E♭ / B♮) is visible
      if ((meta.modalOffset === -1 || meta.modalOffset === 1) && state.scaleFilter === 'pentatonic') {
        state.scaleFilter = 'full';
      }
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
  micDetector?.setInstrument?.(state.instrument);
  audio.setVolume(state.guitarVolume / 100);
  audio.setCapo(0);
  drums.setGroove(state.drumGroove);
  drums.setKit(state.drumKit);
  drums.setVolume(state.drumVolume / 100);
  drums.setBpm(state.bpm);
  syncPresetForMode();
  wireEvents();

  const libraryMount = document.getElementById('library-studio-mount');
  if (libraryMount) {
    libraryStudio = new LibraryStudio(libraryMount, {
      getState: () => ({
        keyId: state.keyId,
        focusMode: state.focusMode,
        instrument: state.instrument,
        capo: state.capo,
        difficulty: state.difficulty,
        tone: state.tone,
        theme: state.theme,
      }),
      getCurrentContext: () => getCurrentContext(),
      playChord: (midis) => {
        if (Array.isArray(midis) && midis.length) {
          audio.playChord(midis, { tone: state.tone, strumMs: 24, duration: 2.1 });
        }
      },
      playNote: (midi) => {
        if (Number.isFinite(midi)) {
          audio.playNote(midi, { tone: state.tone, duration: 1.15 });
        }
      },
      showChordOnNeck: (chord) => {
        stopSequence();
        stopJamLoop();
        state.selectedChordIndex = null;
        state.ytActiveChord = null;
        state.ytNextChord = null;
        state.libraryChordTarget = chord;
        renderChordStudio();
        renderFretboardOnly();
        document.querySelector('.fretboard-card')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      },
      loadScaleInStudio: (parentKeyId, scaleId) => {
        if (!FREE_MODES.has(scaleId) && isProFeatureLocked('advancedModes')) {
          openProPaywallModal('Advanced Modes & Exotic World Scales');
          return;
        }
        stopSequence();
        stopJamLoop();
        state.keyId = parentKeyId;
        state.focusMode = scaleId;
        if (!FREE_MODES.has(scaleId) && (state.scaleFilter === 'pentatonic' || state.scaleFilter === 'blues')) {
          state.scaleFilter = 'full';
        }
        state.selectedChordIndex = null;
        state.ytActiveChord = null;
        state.ytNextChord = null;
        state.libraryChordTarget = null;
        syncPresetForMode();
        renderAll();
        const nextCtx = getCurrentContext();
        if (nextCtx?.scaleSequence?.[0]) {
          audio.playNote(nextCtx.scaleSequence[0].midi, { tone: state.tone, duration: 1.15 });
        }
      },
      isProFeatureLocked: (feature) => isProFeatureLocked(feature),
      openProPaywallModal: (label) => openProPaywallModal(label),
    });
  }

  initOptionalWebMidi();
  initImprovCoachToggle();
  initStreamlinedChrome();
  initNoteSmithBridge();
  initDrumsBetaDialog();
  initWhatsNewBanner();
  renderAll();
  flowManager.detectDiskAssets();
  const studioTutorial = new StudioTutorial();
  studioTutorial.maybeAutoStart();
}

function initNoteSmithBridge() {
  const STORAGE_KEY = '12keys_notesmith_url';
  const DEFAULT_LOCAL_URL = 'http://127.0.0.1:5013';
  const dlg = document.getElementById('notesmith-bridge-dialog');
  const urlInput = document.getElementById('input-notesmith-url');
  const launchLink = document.getElementById('link-launch-notesmith');

  const resolveUrl = () => {
    let saved = '';
    try { saved = localStorage.getItem(STORAGE_KEY) || ''; } catch {}
    const winUrl = typeof window !== 'undefined' && typeof window.NOTESMITH_URL === 'string' ? window.NOTESMITH_URL : '';
    const candidate = String(saved || winUrl || DEFAULT_LOCAL_URL).trim();
    return /^https?:\/\//i.test(candidate) ? candidate : DEFAULT_LOCAL_URL;
  };

  const syncUrl = (nextUrl) => {
    const clean = /^https?:\/\//i.test(String(nextUrl || '').trim()) ? String(nextUrl).trim() : DEFAULT_LOCAL_URL;
    if (urlInput && urlInput.value !== clean) urlInput.value = clean;
    if (launchLink) launchLink.href = clean;
  };

  const openBridge = () => {
    const settingsMenu = document.getElementById('menu-settings');
    if (settingsMenu) settingsMenu.open = false;
    syncUrl(resolveUrl());
    if (dlg && typeof dlg.showModal === 'function') {
      if (!dlg.open) dlg.showModal();
    } else {
      window.open(resolveUrl(), '_blank', 'noopener,noreferrer');
    }
  };

  ['btn-chrome-notesmith', 'btn-open-notesmith', 'btn-footer-notesmith'].forEach((id) => {
    document.getElementById(id)?.addEventListener('click', openBridge);
  });
  document.getElementById('btn-close-notesmith-dialog')?.addEventListener('click', () => {
    if (dlg?.open) dlg.close();
  });
  dlg?.addEventListener('click', (ev) => {
    if (ev.target === dlg) dlg.close();
  });
  urlInput?.addEventListener('input', () => {
    const val = urlInput.value.trim();
    if (/^https?:\/\//i.test(val)) {
      if (launchLink) launchLink.href = val;
      try { localStorage.setItem(STORAGE_KEY, val); } catch {}
    }
  });
  document.getElementById('btn-notesmith-export-mid')?.addEventListener('click', () => {
    document.getElementById('btn-export-midi')?.click();
  });
  syncUrl(resolveUrl());
}

function initDrumsBetaDialog() {
  const dlg = document.getElementById('drums-beta-dialog');
  const openBtn = document.getElementById('btn-open-drums-beta');
  const closeBtn = document.getElementById('btn-close-drums-beta');
  const fileInput = document.getElementById('input-drums-audio-file');
  const scanBtn = document.getElementById('btn-drums-scan-file');
  const scanYtBtn = document.getElementById('btn-drums-scan-yt');
  const lookaheadChk = document.getElementById('chk-drums-lookahead-4s');
  const lookaheadWrap = document.getElementById('wrap-drums-lookahead');
  const syncYtBtn = document.getElementById('btn-drums-yt-sync');
  const rudimentSel = document.getElementById('select-drums-rudiment');
  const timeSigSel = document.getElementById('select-drums-timesig');
  const bpmInput = document.getElementById('input-drums-bpm');
  const bpmVal = document.getElementById('drums-bpm-val');
  const auditionBtn = document.getElementById('btn-drums-audition');
  const leftyBtn = document.getElementById('btn-drums-lefty');
  const statusEl = document.getElementById('drums-beta-status');
  const metaEl = document.getElementById('drums-rudiment-meta');
  const kitMount = document.getElementById('drums-kit-mount');
  const achMount = document.getElementById('drums-achievements-mount');
  const sheetMount = document.getElementById('drums-sheet-mount');
  if (!dlg || !openBtn || !sheetMount) return;

  const DRUM_LOOKAHEAD_PREF_KEY = '12keys_drums_lookahead_4s';
  const DRUM_YT_CACHE_PREFIX = '12keys_drum_yt_cache_v1_';
  let drumsLookaheadPref = true;
  try {
    const saved = localStorage.getItem(DRUM_LOOKAHEAD_PREF_KEY);
    if (saved === 'false') drumsLookaheadPref = false;
  } catch { /* ignore */ }
  let drumsLookaheadAutoOff = false;

  const updateLookaheadUI = () => {
    const active = !drumsLookaheadAutoOff && drumsLookaheadPref;
    if (lookaheadChk) lookaheadChk.checked = active;
    if (lookaheadWrap) {
      lookaheadWrap.classList?.toggle?.('is-auto-off', drumsLookaheadAutoOff);
      const lbl = lookaheadWrap.querySelector?.('.yt-lookahead-text');
      if (lbl) lbl.textContent = drumsLookaheadAutoOff ? '4s Lookahead (Cached · 0s)' : '4s Lookahead';
    }
  };
  updateLookaheadUI();

  const saveDrumYtCache = (videoId, payload) => {
    if (!videoId) return;
    try {
      localStorage.setItem(`${DRUM_YT_CACHE_PREFIX}${videoId}`, JSON.stringify({ ...payload, videoId, savedAt: Date.now() }));
    } catch { /* ignore quota errors */ }
  };
  const loadDrumYtCache = (videoId) => {
    if (!videoId) return null;
    try {
      const raw = localStorage.getItem(`${DRUM_YT_CACHE_PREFIX}${videoId}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed?.bars) && parsed.bars.length ? parsed : null;
    } catch {
      return null;
    }
  };

  let activeBars = DRUM_RUDIMENTS[0]?.bars || [];
  let activeTitle = DRUM_RUDIMENTS[0]?.label || 'Basic Rock 8th';
  let activeBpm = DRUM_RUDIMENTS[0]?.bpm || 112;
  let activeSticking = DRUM_RUDIMENTS[0]?.sticking || [];
  let activeStepsPerBar = DRUM_RUDIMENTS[0]?.stepsPerBar || 16;
  let activeTimeSig = DRUM_RUDIMENTS[0]?.timeSig || '4/4';
  let activeBeatGroups = null;
  let activeFirstBeatSec = 0;
  let activeSyncStartSec = 0;
  let lastScanData = null;
  let isAuditioning = false;
  let leftHanded = false;
  let kitSvgEl = null;
  let ytDrumRec = null;
  let ytDrumSyncRaf = null;
  let ytDrumSyncLastKey = '';

  const formatElapsed = (sec) => {
    const s = Math.max(0, Math.floor(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  const scrollActiveSheetBarIntoView = (barNum) => {
    if (!sheetMount || barNum < 0) return;
    const perLine = activeBars.length <= 2 ? Math.max(1, activeBars.length) : 4;
    const sysIdx = Math.floor(barNum / perLine);
    const totalSys = Math.max(1, Math.ceil(activeBars.length / perLine));
    if (totalSys <= 1) return;
    const maxScroll = Math.max(0, sheetMount.scrollHeight - sheetMount.clientHeight);
    if (maxScroll <= 0) return;
    const target = Math.max(0, Math.min(maxScroll, (sysIdx / totalSys) * sheetMount.scrollHeight - 40));
    sheetMount.scrollTop = target;
  };

  const flashHitsAtBarStep = (barNum, step) => {
    if (!kitSvgEl) return;
    const bar = activeBars[barNum];
    if (!bar) return;
    const hits = Array.isArray(bar)
      ? bar.filter((h) => h && h.step === step)
      : (Array.isArray(bar.hits) ? bar.hits.filter((h) => h && h.step === step) : []);
    hits.forEach((h) => {
      const voice = h.v || h.voice;
      if (!voice) return;
      const vel = h.accent ? 118 : (h.ghost ? 42 : 92);
      flashDrumKitPiece(kitSvgEl, voice, 180, vel);
    });
  };

  const stopYtDrumSync = () => {
    if (ytDrumSyncRaf) {
      cancelAnimationFrame(ytDrumSyncRaf);
      ytDrumSyncRaf = null;
    }
    ytDrumSyncLastKey = '';
    if (syncYtBtn) {
      syncYtBtn.classList.remove('is-syncing');
      syncYtBtn.textContent = '▶ Sync 2nd Listen';
    }
  };

  const startYtDrumSync = () => {
    stopAudition();
    stopYtDrumScan(false);
    const cachedVid = ytStudio?.videoId || '';
    const cached = cachedVid ? loadDrumYtCache(cachedVid) : null;
    if (cached && (!lastScanData || lastScanData.videoId !== cachedVid)) {
      activeBars = cached.bars;
      activeTitle = `${cached.videoTitle || 'YouTube Tab'} (Synced · ${cached.timeSig || '4/4'})`;
      activeSticking = [];
      activeStepsPerBar = cached.stepsPerBar || 16;
      activeTimeSig = cached.timeSig || '4/4';
      activeBeatGroups = cached.beatGroups || null;
      activeFirstBeatSec = Number(cached.firstBeatSec) || 0;
      activeSyncStartSec = Number(cached.startYtSec) || 0;
      setBpmUI(cached.bpm || 120);
      lastScanData = { ...cached, sourceLabel: cached.videoTitle || 'YouTube Tab' };
    }
    if (!activeBars.length) return;
    drumsLookaheadAutoOff = true;
    updateLookaheadUI();
    if (syncYtBtn) {
      syncYtBtn.classList.add('is-syncing');
      syncYtBtn.textContent = '⏹ Stop Sync';
    }
    if (statusEl) statusEl.textContent = 'Synced 2nd Listen (0s delay) — play the YouTube video to follow scrolling drum sheet music in sync!';
    const tick = () => {
      if (!syncYtBtn?.classList.contains('is-syncing')) return;
      const ytTime = typeof ytStudio?.getCurrentTime === 'function' ? Number(ytStudio.getCurrentTime()) : NaN;
      if (Number.isFinite(ytTime) && activeBars.length) {
        const barSec = (60 / activeBpm) * (activeStepsPerBar / 4);
        const stepSec = barSec / activeStepsPerBar;
        const elapsed = ytTime - (activeSyncStartSec || 0) - (activeFirstBeatSec || 0);
        if (elapsed >= 0 && stepSec > 0) {
          const totalStep = Math.floor(elapsed / stepSec);
          const barNum = Math.floor(totalStep / activeStepsPerBar);
          const step = totalStep % activeStepsPerBar;
          if (barNum >= 0 && barNum < activeBars.length) {
            const key = `${barNum}:${step}`;
            if (key !== ytDrumSyncLastKey) {
              ytDrumSyncLastKey = key;
              renderSheet(barNum, step);
              scrollActiveSheetBarIntoView(barNum);
              flashHitsAtBarStep(barNum, step);
            }
          }
        }
      }
      ytDrumSyncRaf = requestAnimationFrame(tick);
    };
    ytDrumSyncRaf = requestAnimationFrame(tick);
  };

  lookaheadChk?.addEventListener('change', () => {
    drumsLookaheadPref = Boolean(lookaheadChk.checked);
    drumsLookaheadAutoOff = false;
    try { localStorage.setItem(DRUM_LOOKAHEAD_PREF_KEY, String(drumsLookaheadPref)); } catch { /* ignore */ }
    updateLookaheadUI();
    if (ytDrumRec?.delayNode && ytDrumRec?.ctx) {
      ytDrumRec.lookaheadActive = drumsLookaheadPref;
      ytDrumRec.delayNode.delayTime.setTargetAtTime(drumsLookaheadPref ? 4.0 : 0.0, ytDrumRec.ctx.currentTime, 0.025);
    }
  });
  syncYtBtn?.addEventListener('click', () => {
    if (syncYtBtn.classList.contains('is-syncing')) stopYtDrumSync();
    else startYtDrumSync();
  });

  const stopYtDrumScan = (transcribe = false) => {
    if (!ytDrumRec) return;
    const rec = ytDrumRec;
    ytDrumRec = null;
    if (rec.timer) clearInterval(rec.timer);
    if (rec.transcribeTimer) clearInterval(rec.transcribeTimer);
    if (rec.autoStop) clearTimeout(rec.autoStop);
    if (rec.rafId) cancelAnimationFrame(rec.rafId);
    try { rec.proc?.disconnect?.(); } catch { /* ignore */ }
    try { rec.delayNode?.disconnect?.(); } catch { /* ignore */ }
    try { rec.outGain?.disconnect?.(); } catch { /* ignore */ }
    try { rec.src?.disconnect?.(); } catch { /* ignore */ }
    try { rec.sink?.disconnect?.(); } catch { /* ignore */ }
    rec.ctx?.close?.().catch?.(() => {});
    if (rec.ownsStream) {
      rec.stream?.getTracks?.().forEach((t) => t.stop());
    }
    if (scanYtBtn) {
      scanYtBtn.classList.remove('is-recording');
      scanYtBtn.textContent = '🎧 Live Drum Scan';
    }
    if (!transcribe) return;
    const audioBuf = buildAudioBufferFromChunks(rec.chunks, rec.sampleRate);
    if (!audioBuf || audioBuf.duration < 1.5) {
      if (statusEl) statusEl.textContent = 'Recording too short — play the YouTube video and capture at least 2 seconds.';
      return;
    }
    const res = transcribeDrumsFromAudioBuffer(audioBuf, {
      maxBars: 256,
      bpm: rec.bpmHint || undefined,
      timeSig: timeSigSel?.value || 'auto',
    });
    activeFirstBeatSec = res.firstBeatSec || 0;
    activeSyncStartSec = Number.isFinite(rec.startYtSec) ? rec.startYtSec : 0;
    lastScanData = {
      videoId: rec.videoId || '',
      sourceLabel: rec.videoTitle || 'YouTube Tab',
      rawHits: res.rawHits || [],
      bpm: res.bpm || rec.bpmHint || 120,
      firstBeatSec: activeFirstBeatSec,
      startYtSec: activeSyncStartSec,
      duration: res.duration || audioBuf.duration || 0,
      maxBars: 256,
      detectedTimeSig: res.detectedTimeSig || '4/4',
    };
    activeBars = res.bars || [];
    activeTitle = `${rec.videoTitle || 'YouTube Tab'} (Beta Scan · ${res.timeSig || '4/4'})`;
    activeSticking = [];
    activeStepsPerBar = res.stepsPerBar || 16;
    activeTimeSig = res.timeSig || '4/4';
    activeBeatGroups = res.beatGroups || null;
    renderRudimentMeta(null);
    setBpmUI(res.bpm || rec.bpmHint || 120);
    if (rec.videoId && activeBars.length) {
      saveDrumYtCache(rec.videoId, {
        videoTitle: rec.videoTitle || 'YouTube Tab',
        bars: activeBars,
        rawHits: res.rawHits || [],
        bpm: activeBpm,
        firstBeatSec: activeFirstBeatSec,
        startYtSec: activeSyncStartSec,
        timeSig: activeTimeSig,
        stepsPerBar: activeStepsPerBar,
        beatGroups: activeBeatGroups,
        duration: lastScanData.duration,
      });
      drumsLookaheadAutoOff = true;
      updateLookaheadUI();
      if (syncYtBtn) syncYtBtn.hidden = false;
    }
    const s = res.stats || {};
    const accentTag = (s.accentCount || 0) > 0 ? ` · Accents: ${s.accentCount}` : '';
    const ghostTag = (s.ghostCount || 0) > 0 ? ` · Ghosts: ${s.ghostCount}` : '';
    const sparseHint = (s.totalHits || 0) < 4
      ? ' — Few clear transients detected; try capturing a louder drum groove or switching to a rudiment sheet.'
      : (rec.videoId ? ' · Saved! Click ▶ Sync 2nd Listen for 0s-delay playback.' : ' · Click ▶ Audition to hear & watch the kit!');
    if (statusEl) {
      statusEl.textContent = `Transcribed ${s.barCount || 0} bar(s) in ${activeTimeSig} at ${activeBpm} BPM · Kick: ${s.kickCount || 0} · Snare: ${s.snareCount || 0} · Hi-Hat: ${s.hhCount || 0}${accentTag}${ghostTag}${sparseHint}`;
    }
    renderSheet();
  };

  const playPadVoice = (voice, vel = 0.85) => {
    const bus = drums?.ensureBus?.();
    if (!bus) return;
    if (bus.ctx?.state === 'suspended') {
      bus.ctx.resume().catch(() => {});
    }
    drums.triggerVoice?.(voice, Math.max(bus.ctx?.currentTime ?? 0, 0) + 0.004, vel);
  };

  const renderKit = () => {
    if (!kitMount) return;
    kitMount.innerHTML = '';
    const svg = renderDrumKitSVG({
      leftHanded,
      onHit: (voice) => playPadVoice(voice, 0.85),
    });
    if (svg && typeof svg === 'object') {
      kitSvgEl = svg;
      kitMount.appendChild(svg);
    } else if (typeof svg === 'string') {
      kitMount.innerHTML = svg;
      kitSvgEl = kitMount.querySelector?.('.drums-kit-svg') || null;
    }
  };

  if (rudimentSel && !rudimentSel.options.length) {
    PAS_RUDIMENT_FAMILIES.forEach((fam) => {
      const items = DRUM_RUDIMENTS.filter((r) => r.family === fam.id);
      if (!items.length) return;
      const grp = document.createElement('optgroup');
      grp.label = fam.label;
      items.forEach((r) => {
        const opt = document.createElement('option');
        opt.value = r.id;
        opt.textContent = r.label;
        grp.appendChild(opt);
      });
      rudimentSel.appendChild(grp);
    });
  }

  const renderRudimentMeta = (pattern) => {
    if (!metaEl) return;
    if (!pattern || (!pattern.tip && !pattern.tiers)) {
      metaEl.hidden = true;
      metaEl.innerHTML = '';
      return;
    }
    metaEl.hidden = false;
    metaEl.innerHTML = '';
    if (pattern.tip) {
      const tipSpan = document.createElement('span');
      tipSpan.textContent = pattern.tip;
      metaEl.appendChild(tipSpan);
    }
    if (pattern.tiers) {
      const chips = document.createElement('div');
      chips.className = 'drums-tier-chips';
      [
        ['bronze', 'Bronze'],
        ['silver', 'Silver'],
        ['gold', 'Gold'],
        ['platinum', 'Platinum'],
        ['diamond', 'Diamond'],
      ].forEach(([key, label]) => {
        const range = pattern.tiers[key];
        if (!Array.isArray(range) || range.length !== 2) return;
        const mid = Math.round((range[0] + range[1]) / 2);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `drums-tier-chip tier-${key}`;
        btn.textContent = `${label} ${range[0]}–${range[1]}`;
        btn.addEventListener('click', () => {
          setBpmUI(mid);
          if (isAuditioning) drums?.setBpm?.(activeBpm);
          else renderSheet();
        });
        chips.appendChild(btn);
      });
      metaEl.appendChild(chips);
    }
  };

  const renderSheet = (activeBar = -1, activeStep = -1) => {
    sheetMount.innerHTML = '';
    const svg = renderDrumSheetSVG(activeBars, {
      title: activeTitle,
      bpm: activeBpm,
      barsPerLine: activeBars.length <= 2 ? activeBars.length : 4,
      activeBar,
      activeStep,
      sticking: activeSticking,
      stepsPerBar: activeStepsPerBar,
      timeSig: activeTimeSig,
      beatGroups: activeBeatGroups,
    });
    if (svg && typeof svg === 'object') sheetMount.appendChild(svg);
    else if (typeof svg === 'string') sheetMount.innerHTML = svg;
  };

  const stopAudition = () => {
    isAuditioning = false;
    drums?.stop?.();
    if (auditionBtn) {
      auditionBtn.textContent = '▶ Audition';
      auditionBtn.classList.remove('is-playing');
    }
    renderSheet(-1, -1);
  };

  const setBpmUI = (bpm) => {
    const clean = Math.max(50, Math.min(180, Math.round(Number(bpm) || 112)));
    activeBpm = clean;
    if (bpmInput) bpmInput.value = String(clean);
    if (bpmVal) bpmVal.textContent = String(clean);
  };

  const loadRudiment = (id) => {
    const found = DRUM_RUDIMENTS.find((r) => r.id === id) || DRUM_RUDIMENTS[0];
    if (!found) return;
    stopAudition();
    activeBars = found.bars;
    activeTitle = found.label;
    activeSticking = found.sticking || [];
    activeStepsPerBar = found.stepsPerBar || 16;
    activeTimeSig = found.timeSig || '4/4';
    activeBeatGroups = null;
    lastScanData = null;
    setBpmUI(found.bpm || 112);
    renderRudimentMeta(found);
    if (statusEl) {
      statusEl.textContent = `${found.category === 'rudiment' ? 'PAS 40 Rudiment' : 'Common groove'} · ${found.label} (${activeTimeSig} · ${activeBpm} BPM). Click ▶ Audition to listen.`;
    }
    renderSheet();
  };

  openBtn.addEventListener('click', () => {
    const settingsMenu = document.getElementById('menu-settings');
    if (settingsMenu) settingsMenu.open = false;
    if (dlg.showModal && !dlg.open) dlg.showModal();
    if (!kitSvgEl) renderKit();
    if (!sheetMount.children.length) loadRudiment(rudimentSel?.value || DRUM_RUDIMENTS[0]?.id);
    else renderSheet();
    renderDrumAchievements(achMount, {
      totalExercises: DRUM_RUDIMENTS.length,
      totalRudiments: PAS_40_RUDIMENTS.length,
      activeBpm,
    });
    const cachedVid = ytStudio?.videoId || '';
    if (cachedVid && loadDrumYtCache(cachedVid)) {
      drumsLookaheadAutoOff = true;
      updateLookaheadUI();
      if (syncYtBtn) syncYtBtn.hidden = false;
    }
  });

  leftyBtn?.addEventListener('click', () => {
    leftHanded = !leftHanded;
    leftyBtn.classList.toggle('is-active', leftHanded);
    leftyBtn.setAttribute('aria-pressed', String(leftHanded));
    renderKit();
  });

  const PAD_KEYS = {
    ' ': 'kick',
    b: 'kick',
    v: 'kick',
    f: 'snare',
    j: 'snare',
    h: 'hh',
    r: 'ride',
    c: 'crash',
    t: 'tom1',
    y: 'tom2',
    g: 'floor',
  };
  document.addEventListener('keydown', (ev) => {
    if (!dlg.open) return;
    const tag = ev.target?.tagName?.toLowerCase?.() || '';
    if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
    const voice = PAD_KEYS[String(ev.key || '').toLowerCase()];
    if (!voice) return;
    ev.preventDefault();
    ev.stopPropagation();
    flashDrumKitPiece(kitSvgEl, voice);
    playPadVoice(voice, 0.85);
  });

  closeBtn?.addEventListener('click', () => {
    stopYtDrumScan(false);
    stopAudition();
    if (dlg.open) dlg.close();
  });
  dlg.addEventListener('close', () => {
    stopYtDrumScan(false);
    stopAudition();
  });
  dlg.addEventListener('click', (ev) => {
    if (ev.target === dlg) {
      stopYtDrumScan(false);
      stopAudition();
      dlg.close();
    }
  });

  rudimentSel?.addEventListener('change', () => loadRudiment(rudimentSel.value));
  timeSigSel?.addEventListener('change', () => {
    if (!lastScanData) return;
    stopAudition();
    const chosen = timeSigSel.value === 'auto'
      ? (lastScanData.detectedTimeSig || '4/4')
      : timeSigSel.value;
    const res = rebarDrumHits(lastScanData.rawHits, {
      bpm: lastScanData.bpm,
      firstBeatSec: lastScanData.firstBeatSec,
      duration: lastScanData.duration,
      timeSig: chosen,
      maxBars: lastScanData.maxBars || 16,
    });
    activeBars = res.bars || [];
    activeStepsPerBar = res.stepsPerBar || 16;
    activeTimeSig = res.timeSig || chosen;
    activeBeatGroups = res.beatGroups || null;
    activeTitle = `${lastScanData.sourceLabel} (Beta Scan · ${activeTimeSig})`;
    const s = res.stats || {};
    const accentTag = (s.accentCount || 0) > 0 ? ` · Accents: ${s.accentCount}` : '';
    const ghostTag = (s.ghostCount || 0) > 0 ? ` · Ghosts: ${s.ghostCount}` : '';
    if (statusEl) {
      statusEl.textContent = `Re-barred ${s.barCount || 0} bar(s) in ${activeTimeSig} at ${activeBpm} BPM · Kick: ${s.kickCount || 0} · Snare: ${s.snareCount || 0} · Hi-Hat: ${s.hhCount || 0}${accentTag}${ghostTag}`;
    }
    renderSheet();
  });
  bpmInput?.addEventListener('input', () => {
    setBpmUI(bpmInput.value);
    if (isAuditioning) drums?.setBpm?.(activeBpm);
    else renderSheet();
  });

  auditionBtn?.addEventListener('click', () => {
    if (isAuditioning) {
      stopAudition();
      return;
    }
    if (!activeBars.length) return;
    isAuditioning = true;
    auditionBtn.textContent = '⏹ Stop';
    auditionBtn.classList.add('is-playing');
    const started = drums?.startCustomBars?.(activeBars, {
      bpm: activeBpm,
      stepsPerBar: activeStepsPerBar,
      timeSig: activeTimeSig,
      onStep: ({ barNum, step, voices }) => {
        renderSheet(barNum, step);
        if (Array.isArray(voices) && kitSvgEl) {
          voices.forEach((v) => flashDrumKitPiece(kitSvgEl, v));
        }
      },
    });
    if (!started) {
      stopAudition();
      return;
    }
    const activePatternId = rudimentSel?.value || DRUM_RUDIMENTS[0]?.id;
    const activePattern = DRUM_RUDIMENTS.find((r) => r.id === activePatternId);
    const { newlyUnlocked } = recordDrumPractice({
      bpm: activeBpm,
      exerciseId: activePatternId,
      exerciseCategory: activePattern?.category || '',
      totalExercises: DRUM_RUDIMENTS.length,
      totalRudiments: PAS_40_RUDIMENTS.length,
    });
    renderDrumAchievements(achMount, {
      totalExercises: DRUM_RUDIMENTS.length,
      totalRudiments: PAS_40_RUDIMENTS.length,
      activeBpm,
      justUnlockedIds: newlyUnlocked.map((a) => a.id),
    });
    if (newlyUnlocked.length && statusEl) {
      statusEl.textContent = `Achievement unlocked: ${newlyUnlocked.map((a) => a.title).join(', ')}!`;
    }
  });

  scanYtBtn?.addEventListener('click', async () => {
    if (ytDrumRec) {
      stopYtDrumScan(true);
      return;
    }
    stopAudition();
    stopYtDrumSync();
    if (!ytStudio?.getOrRequestTabAudioStream) {
      if (statusEl) statusEl.textContent = 'YouTube Tab audio capture is unavailable right now.';
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      if (statusEl) statusEl.textContent = 'Web Audio API is unavailable in this browser.';
      return;
    }
    const wantLookahead = Boolean(lookaheadChk?.checked && !drumsLookaheadAutoOff);
    try {
      const {
        stream, ownsStream, videoId, videoTitle, bpmHint,
        suppressedLocal, alreadyRoutedToSpeakers, getYtTime,
      } = await ytStudio.getOrRequestTabAudioStream({ wantLookahead });
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
      const audioOnlyStream = new MediaStream(stream.getAudioTracks());
      const src = ctx.createMediaStreamSource(audioOnlyStream);
      const proc = ctx.createScriptProcessor(4096, 1, 1);
      const sink = ctx.createGain();
      sink.gain.value = 0;
      const chunks = [];
      proc.onaudioprocess = (ev) => {
        const input = ev.inputBuffer?.getChannelData?.(0);
        if (input && input.length) chunks.push(new Float32Array(input));
      };
      src.connect(proc);
      proc.connect(sink);
      sink.connect(ctx.destination);

      // Zero-silence audio routing: always attach speaker output when local tab audio
      // is suppressed (or when 4s lookahead requested and browser leaves state undefined).
      let delayNode = null;
      let outGain = null;
      let lookaheadActive = false;
      if (suppressedLocal && !alreadyRoutedToSpeakers && typeof ctx.createDelay === 'function') {
        delayNode = ctx.createDelay(5.0);
        delayNode.delayTime.value = wantLookahead ? 4.0 : 0.0;
        outGain = ctx.createGain();
        outGain.gain.value = 1.0;
        src.connect(delayNode);
        delayNode.connect(outGain);
        outGain.connect(ctx.destination);
        lookaheadActive = wantLookahead;
      }

      const startedAtMs = performance.now();
      const startYtSec = typeof getYtTime === 'function' ? (getYtTime() ?? 0) : 0;
      scanYtBtn.classList.add('is-recording');
      scanYtBtn.textContent = '⏹ Stop & Save (0:00)';
      if (statusEl) {
        statusEl.textContent = lookaheadActive
          ? 'Buffering 4s lookahead… audio resumes in 4s'
          : 'Live Drum Scan active (0s live mode) — scanning YouTube audio continuously until you stop.';
      }

      const timer = setInterval(() => {
        if (!ytDrumRec) return;
        const elapsed = (performance.now() - startedAtMs) / 1000;
        scanYtBtn.textContent = `⏹ Stop & Save (${formatElapsed(elapsed)})`;
        if (ytDrumRec.lookaheadActive && statusEl) {
          const left = Math.ceil(4 - elapsed);
          if (left > 0) {
            statusEl.textContent = `Buffering 4s lookahead… audio resumes in ${left}s`;
          } else {
            statusEl.textContent = 'Live Drum Scan active (4s Lookahead) — sheet music is scrolling 4s ahead!';
          }
        }
      }, 1000);

      let lastTranscribeMs = 0;
      let isTranscribing = false;
      const transcribeTimer = setInterval(() => {
        if (!ytDrumRec || isTranscribing) return;
        const totalSamples = chunks.reduce((s, c) => s + c.length, 0);
        const durSec = totalSamples / Math.max(1, ctx.sampleRate);
        if (durSec < 2.0) return;
        if (performance.now() - lastTranscribeMs < 1400) return;
        isTranscribing = true;
        const t0 = performance.now();
        try {
          const audioBuf = buildAudioBufferFromChunks(chunks, ctx.sampleRate);
          if (audioBuf && audioBuf.duration >= 2.0) {
            const res = transcribeDrumsFromAudioBuffer(audioBuf, {
              maxBars: 256,
              bpm: bpmHint || undefined,
              timeSig: timeSigSel?.value || 'auto',
            });
            activeBars = res.bars || [];
            activeTitle = `${videoTitle || 'YouTube Tab'} (Live Scan · ${res.timeSig || '4/4'})`;
            activeSticking = [];
            activeStepsPerBar = res.stepsPerBar || 16;
            activeTimeSig = res.timeSig || '4/4';
            activeBeatGroups = res.beatGroups || null;
            activeFirstBeatSec = res.firstBeatSec || 0;
            activeSyncStartSec = startYtSec;
            setBpmUI(res.bpm || bpmHint || 120);
          }
        } catch { /* ignore partial frame errors */ }
        const dt = performance.now() - t0;
        lastTranscribeMs = performance.now() + (dt > 250 ? 1500 : 0);
        isTranscribing = false;
      }, 1500);

      let lastPlayheadKey = '';
      const tick = () => {
        if (!ytDrumRec) return;
        const rec = ytDrumRec;
        const heardSec = Math.max(0, (performance.now() - rec.startedAtMs) / 1000 - (rec.lookaheadActive ? 4.0 : 0.0));
        if (activeBars.length) {
          const barSec = (60 / activeBpm) * (activeStepsPerBar / 4);
          const stepSec = barSec / activeStepsPerBar;
          const elapsed = heardSec - (activeFirstBeatSec || 0);
          if (elapsed >= 0 && stepSec > 0) {
            const totalStep = Math.floor(elapsed / stepSec);
            const barNum = Math.floor(totalStep / activeStepsPerBar);
            const step = totalStep % activeStepsPerBar;
            if (barNum >= 0 && barNum < activeBars.length) {
              const key = `${barNum}:${step}`;
              if (key !== lastPlayheadKey) {
                lastPlayheadKey = key;
                renderSheet(barNum, step);
                scrollActiveSheetBarIntoView(barNum);
                flashHitsAtBarStep(barNum, step);
              }
            }
          }
        }
        rec.rafId = requestAnimationFrame(tick);
      };

      const autoStop = setTimeout(() => stopYtDrumScan(true), 600000);
      ytDrumRec = {
        ctx, src, proc, sink, delayNode, outGain, stream, ownsStream,
        chunks, sampleRate: ctx.sampleRate, videoId, videoTitle, bpmHint,
        startYtSec, startedAtMs, lookaheadActive,
        timer, transcribeTimer, autoStop, rafId: null,
      };
      ytDrumRec.rafId = requestAnimationFrame(tick);
    } catch (err) {
      if (statusEl) statusEl.textContent = `YouTube Tab scan cancelled: ${err?.message || 'Unknown error'}`;
    }
  });

  scanBtn?.addEventListener('click', () => fileInput?.click());
  fileInput?.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    stopAudition();
    if (statusEl) statusEl.textContent = `Scanning “${file.name}” for Kick / Snare / Hi-Hat transients…`;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      if (statusEl) statusEl.textContent = 'Web Audio API is unavailable in this browser.';
      return;
    }
    const ctx = new AudioCtx();
    try {
      const arrBuf = await file.arrayBuffer();
      const audioBuf = await ctx.decodeAudioData(arrBuf);
      const res = transcribeDrumsFromAudioBuffer(audioBuf, {
        maxBars: 16,
        timeSig: timeSigSel?.value || 'auto',
      });
      lastScanData = {
        sourceLabel: file.name,
        rawHits: res.rawHits || [],
        bpm: res.bpm || 120,
        firstBeatSec: res.firstBeatSec || 0,
        duration: res.duration || audioBuf.duration || 0,
        maxBars: 16,
        detectedTimeSig: res.detectedTimeSig || '4/4',
      };
      activeBars = res.bars || [];
      activeTitle = `${file.name} (Beta Scan · ${res.timeSig || '4/4'})`;
      activeSticking = [];
      activeStepsPerBar = res.stepsPerBar || 16;
      activeTimeSig = res.timeSig || '4/4';
      activeBeatGroups = res.beatGroups || null;
      renderRudimentMeta(null);
      setBpmUI(res.bpm || 120);
      const s = res.stats || {};
      const accentTag = (s.accentCount || 0) > 0 ? ` · Accents: ${s.accentCount}` : '';
      const ghostTag = (s.ghostCount || 0) > 0 ? ` · Ghosts: ${s.ghostCount}` : '';
      const sparseHint = (s.totalHits || 0) < 4
        ? ' — Few clear transients detected; try switching to a rudiment/groove training sheet above.'
        : ' · Click ▶ Audition to hear the quantized transcription.';
      if (statusEl) {
        statusEl.textContent = `Transcribed ${s.barCount || 0} bar(s) in ${activeTimeSig} at ${activeBpm} BPM · Kick: ${s.kickCount || 0} · Snare: ${s.snareCount || 0} · Hi-Hat: ${s.hhCount || 0}${accentTag}${ghostTag}${sparseHint}`;
      }
      renderSheet();
    } catch (err) {
      if (statusEl) statusEl.textContent = `Could not decode audio: ${err?.message || 'Unknown error'}`;
    } finally {
      ctx.close?.().catch?.(() => {});
      fileInput.value = '';
    }
  });
}

init();
