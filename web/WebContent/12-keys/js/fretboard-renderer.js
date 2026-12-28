/**
 * Interactive 12-Fret Guitar Fretboard SVG Renderer.
 * Aligns mathematically accurate strings, frets, inlays, and functional-harmony note badges
 * cleanly on top of either Google Flow Nano Banana 3 transparent guitar neck layers or
 * the built-in high-craft Neon / Wood neck visuals.
 */

import {
  STRINGS,
  BASS_STRINGS,
  MANDOLIN_STRINGS,
  BANJO_STRINGS,
  UKULELE_STRINGS,
  getStringFretMidi,
  FRET_COUNT,
  SHARP_NAMES,
  FLAT_NAMES,
  formatDisplayNote,
  noteNameToPitchClass,
} from './music-theory.js?v=63';
import { MODE_SOLFEGE_DEGREES } from './notation-renderer.js?v=63';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CHROMATIC_DEGREES_FLAT = ['1', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♭6', '6', '♭7', '7'];
const CHROMATIC_DEGREES_SHARP = ['1', '♯1', '2', '♯2', '3', '4', '♯4', '5', '♯5', '6', '♯6', '7'];
const CHROMATIC_SOLFEGE_FLAT = ['Do', 'Ra', 'Re', 'Me', 'Mi', 'Fa', 'Se', 'Sol', 'Le', 'La', 'Te', 'Ti'];
const CHROMATIC_SOLFEGE_SHARP = ['Do', 'Di', 'Re', 'Ri', 'Mi', 'Fa', 'Fi', 'Sol', 'Si', 'La', 'Li', 'Ti'];
const CHORD_INTERVAL_LABELS = ['R', '♭2', '2', '♭3', '3', '4', '♭5', '5', '♯5', '6', '♭7', '7'];

function toPitchClassSet(chord) {
  const result = new Set();
  const pcs = chord?.chordPcs;
  if (!pcs) return result;
  const values = typeof pcs.forEach === 'function' ? pcs : (Array.isArray(pcs) ? pcs : []);
  values.forEach((raw) => {
    const n = Number(raw);
    if (Number.isFinite(n)) result.add(((Math.round(n) % 12) + 12) % 12);
  });
  return result;
}

function isDifferentChord(nextChord, activeChord) {
  if (!nextChord) return false;
  if (!activeChord) return true;
  const hasIds = nextChord.id !== undefined && nextChord.id !== null
    && activeChord.id !== undefined && activeChord.id !== null;
  if (hasIds && nextChord.id !== activeChord.id) return true;
  const hasSymbols = Boolean(nextChord.symbol) && Boolean(activeChord.symbol);
  if (hasSymbols && nextChord.symbol !== activeChord.symbol) return true;
  if (!hasIds && !hasSymbols) {
    return nextChord.rootPc !== activeChord.rootPc || nextChord.quality !== activeChord.quality;
  }
  return false;
}

function buildChordToneNameMap(chord) {
  const map = new Map();
  const names = chord?.chordToneNames;
  if (!Array.isArray(names)) return map;
  names.forEach((raw) => {
    if (typeof raw !== 'string') return;
    const trimmed = raw.trim();
    if (!trimmed || !/^[A-Ga-g]/.test(trimmed)) return;
    const pc = noteNameToPitchClass(trimmed);
    if (!map.has(pc)) map.set(pc, trimmed);
  });
  return map;
}

function getBorrowedSpelling(pc, toneNameMap, prefersFlats) {
  const mapped = toneNameMap.get(pc);
  if (mapped) return mapped;
  return (prefersFlats ? FLAT_NAMES : SHARP_NAMES)[pc];
}

function getChordIntervalLabel(pc, rootPc) {
  if (!Number.isFinite(rootPc)) return 'B';
  const normRoot = ((Math.round(rootPc) % 12) + 12) % 12;
  const diff = (pc - normRoot + 12) % 12;
  return CHORD_INTERVAL_LABELS[diff] || 'B';
}

function isGuideToneInterval(pc, rootPc) {
  if (!Number.isFinite(rootPc)) return false;
  const normRoot = ((Math.round(rootPc) % 12) + 12) % 12;
  const diff = (pc - normRoot + 12) % 12;
  // Minor/Major 3rd and dim/min/maj 7th
  return diff === 3 || diff === 4 || diff === 9 || diff === 10 || diff === 11;
}

function el(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

/**
 * Compute subtle realistic guitar fret X positions from nutX to fret12X.
 * Blends 38% logarithmic real guitar scale with 62% uniform readability so frets 9-12 stay spacious.
 */
function computeFretPositions(nutX, fret12X, count = FRET_COUNT) {
  const span = fret12X - nutX;
  const positions = [nutX];
  const logMax = 1 - Math.pow(2, -count / 12); // 0.5
  for (let f = 1; f <= count; f += 1) {
    const logNorm = (1 - Math.pow(2, -f / 12)) / logMax;
    const linNorm = f / count;
    const blended = logNorm * 0.35 + linNorm * 0.65;
    positions.push(nutX + span * blended);
  }
  return positions;
}

// Exact measured coordinates for cropped/enlarged assets/flow/neon-neck-layer.png (2400x620 -> 1200x310 viewBox)
const FLOW_NEON_GEOMETRY = {
  openX: 74,
  fretXs: [117, 240, 349, 451, 548, 642, 730, 815, 894, 967, 1036, 1102, 1165],
  nutTopY: 74,
  nutBotY: 190,
  fret12TopY: 58,
  fret12BotY: 207,
  fretNumY: 256,
  badgeRadius: 11.6,
};

function getStringYAtX(sIdx, x, useFlowGeom, fallbackStringYs, yScale = 1, stringCount = STRINGS.length) {
  if (!useFlowGeom) return fallbackStringYs[sIdx];
  const { fretXs, nutTopY, nutBotY, fret12TopY, fret12BotY } = FLOW_NEON_GEOMETRY;
  const t = Math.max(0, Math.min(1, (x - fretXs[0]) / (fretXs[12] - fretXs[0])));
  const topY = (nutTopY + (fret12TopY - nutTopY) * t) * yScale;
  const botY = (nutBotY + (fret12BotY - nutBotY) * t) * yScale;
  return topY + (sIdx / Math.max(1, stringCount - 1)) * (botY - topY);
}

const BOX_WINDOWS = {
  all: null,
  open: [0, 4],
  pos2: [3, 7],
  pos3: [5, 9],
  pos4: [7, 11],
  pos5: [9, 12],
};

/**
 * Compute key-anchored fret windows for CAGED (Intermediate) and 3NPS (Advanced/Fusion)
 * relative to the active key's tonic pitch class on String 6 (Low E = PC 4).
 */
export function getPositionWindow(boxFilter, difficulty, ctx, capo = 0) {
  if (!boxFilter || boxFilter === 'all') return null;
  const safeCapo = Math.max(0, Math.min(7, Math.round(Number(capo) || 0)));

  // Beginner uses classic open / fixed fret zones (shifted right above capo when active)
  if (difficulty === 'beginner' || !ctx) {
    if (safeCapo > 0 && boxFilter === 'open') {
      return [safeCapo, Math.min(FRET_COUNT, safeCapo + 4)];
    }
    const base = BOX_WINDOWS[boxFilter] || null;
    if (!base) return null;
    if (safeCapo > 0) {
      const fMin = Math.max(safeCapo, base[0]);
      const fMax = Math.min(FRET_COUNT, Math.max(fMin + 4, base[1]));
      return [fMin, fMax];
    }
    return base;
  }

  const rootNote = ctx.scaleSequence?.[0];
  const rootPc = rootNote ? rootNote.pc : 0;
  const rootS6 = (rootPc - 4 + 12) % 12; // 0..11 fret of tonic on Low E

  // Offset anchors from E-shape (0) -> D(+2) -> C(+5) -> A(+7) -> G(+9)
  const cagedOffsets = {
    open: 0,  // E-shape (or Open when root near nut)
    pos2: 2,  // D-shape
    pos3: 5,  // C-shape
    pos4: 7,  // A-shape
    pos5: 9,  // G-shape
  };

  if (difficulty === 'intermediate') {
    const start = (rootS6 + (cagedOffsets[boxFilter] ?? 0)) % 12;
    const minF = Math.max(safeCapo, Math.min(8, start));
    return [minF, Math.min(12, minF + 4)];
  }

  // Advanced / Fusion / Poly Pro: wider 5-fret diagonal 3-Notes-Per-String (3NPS) pockets
  const npsOffsets = {
    open: 0,
    pos2: 2,
    pos3: 4,
    pos4: 7,
    pos5: 9,
  };
  const start = (rootS6 + (npsOffsets[boxFilter] ?? 0)) % 12;
  const minF = Math.max(safeCapo, Math.min(7, start));
  return [minF, Math.min(12, minF + 5)];
}

export function renderFretboardSVG(ctx, options = {}) {
  if (ctx?.instrument === 'piano') {
    return renderPianoKeyboardSVG(ctx, options);
  }
  const {
    labelMode = 'notes',
    interactive = true,
    hasFlowNeck = false,
    onNoteClick = null,
    activeChord = null,
    nextChord = null,
    scaleFilter = 'full',
    pentatonicPcs = null,
    bluesInfo = null,
    boxFilter = 'all',
    difficulty = 'beginner',
    capo = 0,
    melodyHints = null,
    modalColorHalo = false,
  } = options;
  const safeCapo = Math.max(0, Math.min(7, Math.round(Number(capo) || 0)));

  const isBass = ctx?.instrument === 'bass';
  const isMandolin = ctx?.instrument === 'mandolin';
  const isBanjo = ctx?.instrument === 'banjo';
  const isUkulele = ctx?.instrument === 'ukulele';
  const isFourCourse = isBass || isMandolin || isUkulele;
  const activeStrings = Array.isArray(ctx?.strings) && ctx.strings.length
    ? ctx.strings
    : (isBass ? BASS_STRINGS : (isMandolin ? MANDOLIN_STRINGS : (isBanjo ? BANJO_STRINGS : (isUkulele ? UKULELE_STRINGS : STRINGS))));
  // In Bass, Mandolin, Banjo, or Ukulele mode, use the realistic procedural neck rather than the 6-string Flow PNG
  const useFlowGeom = hasFlowNeck && !isFourCourse && !isBanjo;

  const isPrintTheme = typeof document !== 'undefined'
    && document.documentElement?.getAttribute('data-theme') === 'print';

  const yScale = 1.42;
  const width = 1200;
  const height = Math.round(310 * yScale);
  const nutX = useFlowGeom ? FLOW_NEON_GEOMETRY.fretXs[0] : 114;
  const fret12X = useFlowGeom ? FLOW_NEON_GEOMETRY.fretXs[12] : 1152;
  const neckTop = 36;
  const neckBottom = 374;
  const neckHeight = neckBottom - neckTop;

  const fretXs = useFlowGeom
    ? FLOW_NEON_GEOMETRY.fretXs
    : computeFretPositions(nutX, fret12X, FRET_COUNT);
  const stringYs = activeStrings.map((_, idx) => {
    const pad = isFourCourse ? 44 : (isBanjo ? 34 : 28);
    return neckTop + pad + (idx / Math.max(1, activeStrings.length - 1)) * (neckHeight - pad * 2);
  });
  const fretNumY = useFlowGeom ? Math.round(FLOW_NEON_GEOMETRY.fretNumY * yScale) : neckBottom + 44;
  const openX = useFlowGeom ? FLOW_NEON_GEOMETRY.openX : nutX - 36;
  const r = useFlowGeom ? FLOW_NEON_GEOMETRY.badgeRadius * 1.24 : (isFourCourse ? 20.5 : (isBanjo ? 19.2 : 18.5));

  const svg = el('svg', {
    class: `fretboard-svg is-tall-neck${useFlowGeom ? ' has-flow-neck' : ''}${isBass ? ' is-bass-neck' : ''}${isMandolin ? ' is-mandolin-neck' : ''}${isBanjo ? ' is-banjo-neck' : ''}${isUkulele ? ' is-ukulele-neck' : ''}`,
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': `${ctx.headline} 12-fret interactive ${isBass ? '4-string bass' : (isMandolin ? '4-course mandolin' : (isBanjo ? '5-string banjo' : (isUkulele ? '4-string ukulele' : 'guitar')))} fretboard`,
  });

  // Defs for wood grain, neon edge sheen, and vivid iridescent Mother-of-Pearl inlays
  const defs = el('defs');
  defs.innerHTML = `
    <linearGradient id="neonNeckGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#11152b" stop-opacity="0.92" />
      <stop offset="50%" stop-color="#090c1a" stop-opacity="0.96" />
      <stop offset="100%" stop-color="#12162e" stop-opacity="0.92" />
    </linearGradient>
    <linearGradient id="woodNeckGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#c9844e" />
      <stop offset="35%" stop-color="#b9723d" />
      <stop offset="70%" stop-color="#a86332" />
      <stop offset="100%" stop-color="#965428" />
    </linearGradient>
    <linearGradient id="headstockNeonGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#0b1024" />
      <stop offset="100%" stop-color="#141a35" />
    </linearGradient>
    <linearGradient id="mopInlayGrad" x1="15%" y1="0%" x2="85%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.96" />
      <stop offset="22%" stop-color="#a5f3fc" stop-opacity="0.92" />
      <stop offset="48%" stop-color="#f5f3ff" stop-opacity="0.95" />
      <stop offset="72%" stop-color="#f0abfc" stop-opacity="0.88" />
      <stop offset="88%" stop-color="#fef08a" stop-opacity="0.9" />
      <stop offset="100%" stop-color="#e0f2fe" stop-opacity="0.96" />
    </linearGradient>
    <linearGradient id="mopInnerSheen" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.92" />
      <stop offset="50%" stop-color="#cffafe" stop-opacity="0.45" />
      <stop offset="100%" stop-color="#fae8ff" stop-opacity="0.82" />
    </linearGradient>
    <radialGradient id="mopDotGrad" cx="35%" cy="30%" r="70%">
      <stop offset="0%" stop-color="#ffffff" />
      <stop offset="48%" stop-color="#bae6fd" />
      <stop offset="82%" stop-color="#e9d5ff" />
      <stop offset="100%" stop-color="#94a3b8" />
    </radialGradient>
    <linearGradient id="bassStringGrad" gradientUnits="userSpaceOnUse" x1="24" y1="0" x2="1170" y2="0">
      <stop offset="0%" stop-color="#e2e8f0" />
      <stop offset="28%" stop-color="#f8fafc" />
      <stop offset="62%" stop-color="#94a3b8" />
      <stop offset="85%" stop-color="#cbd5e1" />
      <stop offset="100%" stop-color="#e2e8f0" />
    </linearGradient>
  `;
  svg.appendChild(defs);

  // Built-in procedural headstock & fretboard slab (auto-hides when Flow transparent PNG is active)
  const neckBg = el('g', { class: 'procedural-neck-layer' });

  // Stylized headstock silhouette on far left
  neckBg.appendChild(el('path', {
    d: `M 16 ${neckTop - 22} L ${nutX} ${neckTop} L ${nutX} ${neckBottom} L 16 ${neckBottom + 16} Q 6 ${neckBottom + 8} 6 ${neckTop + neckHeight / 2} Q 6 ${neckTop - 16} 16 ${neckTop - 22} Z`,
    class: 'neck-headstock',
  }));

  // Main fretboard slab
  neckBg.appendChild(el('rect', {
    x: nutX,
    y: neckTop,
    width: fret12X - nutX + 18,
    height: neckHeight,
    rx: 6,
    class: 'neck-slab',
  }));
  svg.appendChild(neckBg);

  // Nut bar
  svg.appendChild(el('rect', {
    x: nutX - 5,
    y: neckTop - 2,
    width: 10,
    height: neckHeight + 4,
    rx: 3,
    class: 'neck-nut',
  }));

  // Fret wires (1..12) + fret number labels below neck
  const fretsGroup = el('g', { class: 'fret-wires' });
  const inlayFrets = [3, 5, 7, 9, 12];

  for (let f = 1; f <= FRET_COUNT; f += 1) {
    const x = fretXs[f];
    fretsGroup.appendChild(el('line', {
      x1: x,
      y1: neckTop,
      x2: x,
      y2: neckBottom,
      class: f === 12 ? 'fret-wire fret-wire-12' : 'fret-wire',
    }));

    // Fret number below neck
    const midX = (fretXs[f - 1] + x) / 2;
    const numClasses = [
      'fret-number',
      inlayFrets.includes(f) ? 'is-marker' : '',
      safeCapo > 0 && f < safeCapo ? 'is-behind-capo' : '',
      safeCapo > 0 && f === safeCapo ? 'is-capo-fret' : '',
    ].filter(Boolean).join(' ');
    fretsGroup.appendChild(el('text', {
      x: midX,
      y: fretNumY,
      class: numClasses,
      'text-anchor': 'middle',
    }, safeCapo > 0 && f === safeCapo ? `${f} (Capo)` : String(f)));

    // Vivid tall ornate Mother-of-Pearl inlays ON the fretboard + classic marker dots at frets 3, 5, 7, 9, 12
    if (inlayFrets.includes(f)) {
      const topS = getStringYAtX(0, midX, useFlowGeom, stringYs, yScale, activeStrings.length);
      const botS = getStringYAtX(activeStrings.length - 1, midX, useFlowGeom, stringYs, yScale, activeStrings.length);
      const spanY = botS - topS;
      const midY = (topS + botS) / 2;
      const fretW = x - fretXs[f - 1];
      const dotY = useFlowGeom ? botS + 34 : neckBottom + 18;

      const drawOrnateMopInlay = (cx, cy, halfW, halfH) => {
        // Ornate crowned split-diamond mother-of-pearl silhouette
        const d = [
          `M ${cx} ${cy - halfH}`,
          `Q ${cx + halfW * 0.42} ${cy - halfH * 0.56}, ${cx + halfW} ${cy - halfH * 0.22}`,
          `L ${cx + halfW * 0.68} ${cy}`,
          `L ${cx + halfW} ${cy + halfH * 0.22}`,
          `Q ${cx + halfW * 0.42} ${cy + halfH * 0.56}, ${cx} ${cy + halfH}`,
          `Q ${cx - halfW * 0.42} ${cy + halfH * 0.56}, ${cx - halfW} ${cy + halfH * 0.22}`,
          `L ${cx - halfW * 0.68} ${cy}`,
          `L ${cx - halfW} ${cy - halfH * 0.22}`,
          `Q ${cx - halfW * 0.42} ${cy - halfH * 0.56}, ${cx} ${cy - halfH} Z`,
        ].join(' ');
        fretsGroup.appendChild(el('path', {
          d,
          class: 'fret-mop-inlay',
          fill: 'url(#mopInlayGrad)',
        }));

        // Inner iridescent pearl facet highlight
        const innerD = [
          `M ${cx} ${cy - halfH * 0.64}`,
          `L ${cx + halfW * 0.42} ${cy}`,
          `L ${cx} ${cy + halfH * 0.64}`,
          `L ${cx - halfW * 0.42} ${cy} Z`,
        ].join(' ');
        fretsGroup.appendChild(el('path', {
          d: innerD,
          class: 'fret-mop-facet',
          fill: 'url(#mopInnerSheen)',
        }));
      };

      if (f === 12) {
        // Double tall ornate MOP twin inlays at the 12th fret octave
        const halfW = Math.min(11.5, fretW * 0.2);
        const halfH = spanY * 0.24;
        drawOrnateMopInlay(midX, midY - spanY * 0.26, halfW, halfH);
        drawOrnateMopInlay(midX, midY + spanY * 0.26, halfW, halfH);
        // Classic double fret marker dots below neck
        fretsGroup.appendChild(el('circle', { cx: midX - 9, cy: dotY, r: 5.5, class: 'fret-inlay-dot', fill: 'url(#mopDotGrad)' }));
        fretsGroup.appendChild(el('circle', { cx: midX + 9, cy: dotY, r: 5.5, class: 'fret-inlay-dot', fill: 'url(#mopDotGrad)' }));
      } else {
        // Tall ornate single MOP centerpiece inlay spanning across the center strings
        const halfW = Math.min(15.5, fretW * 0.22);
        const halfH = spanY * 0.36;
        drawOrnateMopInlay(midX, midY, halfW, halfH);
        // Classic single fret marker dot below neck
        fretsGroup.appendChild(el('circle', { cx: midX, cy: dotY, r: 5.5, class: 'fret-inlay-dot', fill: 'url(#mopDotGrad)' }));
      }
    }
  }
  // Open string "0" label (hidden when capo blocks open strings)
  if (safeCapo === 0) {
    fretsGroup.appendChild(el('text', {
      x: openX,
      y: fretNumY,
      class: 'fret-number',
      'text-anchor': 'middle',
    }, 'Open'));
  }
  svg.appendChild(fretsGroup);

  // Strings (6 guitar, 4 roundwound bass, 4 paired mandolin courses, or 5-string banjo with 5th-fret drone peg)
  const stringsGroup = el('g', {
    class: isBass
      ? 'guitar-strings is-bass-strings'
      : (isMandolin ? 'guitar-strings is-mandolin-strings' : (isBanjo ? 'guitar-strings is-banjo-strings' : 'guitar-strings')),
  });
  activeStrings.forEach((s, idx) => {
    const startFret = s.startFret || 0;
    const yStart = getStringYAtX(idx, nutX, useFlowGeom, stringYs, yScale, activeStrings.length);
    const yEnd = getStringYAtX(idx, fret12X, useFlowGeom, stringYs, yScale, activeStrings.length);
    const x1 = startFret > 0 ? fretXs[startFret] : (useFlowGeom ? nutX : 24);
    const x2 = useFlowGeom ? fret12X : fret12X + 18;

    if (startFret > 0) {
      // Authentic 5th-string Banjo drone tuner peg & pip at fret 5
      stringsGroup.appendChild(el('circle', {
        cx: x1 - 5,
        cy: yStart,
        r: 7.5,
        class: 'banjo-drone-peg',
      }));
      stringsGroup.appendChild(el('rect', {
        x: x1 - 2,
        y: yStart - 4,
        width: 4,
        height: 8,
        rx: 1.5,
        class: 'banjo-drone-pip',
      }));
    }

    if (isBass) {
      // Soft physical drop shadow beneath the thick wound bass string
      stringsGroup.appendChild(el('line', {
        x1,
        y1: yStart + 2.4,
        x2,
        y2: yEnd + 2.4,
        class: 'bass-string-shadow',
        'stroke-width': (s.gauge + 1.1).toFixed(2),
      }));
    }

    if (isMandolin) {
      // Authentic paired double-strings (2 unison strings per course)
      const pairOffset = 2.05;
      [-pairOffset, pairOffset].forEach((dy, pIdx) => {
        stringsGroup.appendChild(el('line', {
          x1,
          y1: yStart + dy,
          x2,
          y2: yEnd + dy,
          class: `guitar-string mandolin-string-pair${idx >= 2 ? ' is-wound-course' : ''}`,
          'data-string-line': pIdx === 0 ? s.number : null,
          'stroke-width': s.gauge,
        }));
      });
    } else {
      stringsGroup.appendChild(el('line', {
        x1,
        y1: yStart,
        x2,
        y2: yEnd,
        class: isBass ? 'guitar-string bass-string-core' : (isUkulele ? 'guitar-string ukulele-string-nylon' : 'guitar-string'),
        'data-string-line': s.number,
        stroke: isBass ? (isPrintTheme ? '#475569' : 'url(#bassStringGrad)') : null,
        'stroke-width': s.gauge,
      }));
    }

    if (isBass) {
      // Subtle roundwound metallic coil texture sheen along the string
      stringsGroup.appendChild(el('line', {
        x1,
        y1: yStart - 0.35,
        x2,
        y2: yEnd - 0.35,
        class: 'bass-string-winding',
        'stroke-width': Math.max(1.2, s.gauge * 0.62).toFixed(2),
        'stroke-dasharray': `${(2.0 + idx * 0.45).toFixed(2)} ${(1.5 + idx * 0.3).toFixed(2)}`,
      }));
    }

    // Subtle open string letter on headstock far left (or beside 5th-fret drone peg for banjo string 5)
    stringsGroup.appendChild(el('text', {
      x: startFret > 0 ? x1 - 22 : 34,
      y: yStart + 4.5,
      class: 'open-string-label',
      'text-anchor': 'middle',
    }, s.name));
  });
  svg.appendChild(stringsGroup);

  // Capo Clamp Visual & Blocked Fretboard Zone (TODO #29)
  if (safeCapo > 0 && safeCapo <= FRET_COUNT) {
    const capoGroup = el('g', {
      class: 'capo-overlay-group',
      'data-capo-fret': safeCapo,
      'aria-label': `Capo clamped on fret ${safeCapo}; frets below ${safeCapo} are muted`,
    });
    const capoWireX = fretXs[safeCapo];
    const clampW = 14;
    const clampX = capoWireX - clampW + 2;
    const yTop = useFlowGeom ? FLOW_NEON_GEOMETRY.fret12TopY * yScale - 16 : neckTop - 10;
    const yBot = useFlowGeom ? FLOW_NEON_GEOMETRY.fret12BotY * yScale + 16 : neckBottom + 10;
    const maskLeft = useFlowGeom ? openX - 24 : nutX - 6;
    const maskWidth = Math.max(12, clampX - maskLeft);

    // Translucent dark mask over impossible frets below the capo
    capoGroup.appendChild(el('rect', {
      x: maskLeft,
      y: neckTop - 2,
      width: maskWidth,
      height: neckHeight + 4,
      rx: 4,
      class: 'capo-blocked-zone',
    }));

    // Subtle "BEHIND CAPO" muted label centered in the blocked zone if wide enough
    if (maskWidth >= 110) {
      capoGroup.appendChild(el('text', {
        x: maskLeft + maskWidth / 2,
        y: neckTop + neckHeight / 2 + 5,
        class: 'capo-blocked-label',
        'text-anchor': 'middle',
      }, 'BLOCKED BY CAPO'));
    }

    // Capo clamp spring lug protruding above top edge of neck
    capoGroup.appendChild(el('rect', {
      x: clampX - 4,
      y: Math.max(2, yTop - 12),
      width: clampW + 8,
      height: 16,
      rx: 5,
      class: 'capo-clamp-lug',
    }));

    // Main rubber/metallic Capo Clamp Bar spanning all 6 strings
    capoGroup.appendChild(el('rect', {
      x: clampX,
      y: yTop,
      width: clampW,
      height: yBot - yTop,
      rx: 6,
      class: 'capo-clamp-bar',
    }));

    // Inner bright highlight ridge along the clamp
    capoGroup.appendChild(el('rect', {
      x: clampX + 3,
      y: yTop + 6,
      width: 3,
      height: Math.max(10, (yBot - yTop) - 12),
      rx: 1.5,
      class: 'capo-clamp-sheen',
    }));

    // Unmistakable "CAPO N" pill badge right above the clamp
    const badgeW = 68;
    const badgeH = 20;
    const badgeX = Math.max(8, Math.min(width - badgeW - 8, clampX + clampW / 2 - badgeW / 2));
    const badgeY = Math.max(2, yTop - 22);
    capoGroup.appendChild(el('rect', {
      x: badgeX,
      y: badgeY,
      width: badgeW,
      height: badgeH,
      rx: 10,
      class: 'capo-badge-bg',
    }));
    capoGroup.appendChild(el('text', {
      x: badgeX + badgeW / 2,
      y: badgeY + 13.8,
      class: 'capo-badge-text',
      'text-anchor': 'middle',
    }, `CAPO ${safeCapo}`));

    svg.appendChild(capoGroup);
  }

  // Active Key-Anchored CAGED / 3NPS Position Highlight Band
  const boxRange = getPositionWindow(boxFilter, difficulty, ctx, safeCapo);
  if (boxRange) {
    const [fMin, fMax] = boxRange;
    const xStart = fMin === 0 ? openX - 24 : fretXs[fMin - 1];
    const xEnd = fretXs[fMax];
    const yTop = useFlowGeom ? FLOW_NEON_GEOMETRY.fret12TopY * yScale - 14 : neckTop - 6;
    const yBot = useFlowGeom ? FLOW_NEON_GEOMETRY.fret12BotY * yScale + 14 : neckBottom + 6;
    svg.appendChild(el('rect', {
      x: xStart,
      y: yTop,
      width: Math.max(20, xEnd - xStart),
      height: yBot - yTop,
      rx: 10,
      class: 'box-window-highlight',
    }));
  }

  // Interactive Note Markers across frets 0..12
  const notesGroup = el('g', { class: 'fretboard-notes' });
  const solfegeList = (MODE_SOLFEGE_DEGREES[ctx.focusMode] || MODE_SOLFEGE_DEGREES.major).solfege;
  const pcToSolfege = new Map();
  const scaleCount = ctx.activeScale?.length || 7;
  (ctx.scaleSequence || []).slice(0, scaleCount).forEach((sn, i) => {
    if (!pcToSolfege.has(sn.pc)) pcToSolfege.set(sn.pc, solfegeList[i] || sn.display);
  });

  const getNotePosition = (stringNumber, fret) => {
    const sIdx = stringNumber - 1;
    const x = fret === 0
      ? openX
      : (fretXs[fret - 1] + fretXs[fret]) / 2;
    const y = getStringYAtX(sIdx, x, useFlowGeom, stringYs, yScale, activeStrings.length);
    // Taper badge radius smoothly along the Flow neck so Open strings have crisp breathing room
    // while Frets 3..12 grow even larger and easier to read
    const neckT = useFlowGeom
      ? Math.max(0, Math.min(1, (x - fretXs[0]) / (fretXs[12] - fretXs[0])))
      : 0;
    const noteR = useFlowGeom
      ? 12.8 + 2.6 * neckT
      : r;
    return { x, y, noteR };
  };

  const activeChordPcs = toPitchClassSet(activeChord);
  const diatonicPcs = new Set();

  ctx.fretboardNotes.forEach((n) => {
    diatonicPcs.add(n.pc);
    // Frets strictly below the capo are physically impossible to play — hide their badges completely
    if (safeCapo > 0 && n.fret < safeCapo) return;
    const { x, y, noteR } = getNotePosition(n.stringNumber, n.fret);

    const outsideBox = Boolean(boxRange && (n.fret < boxRange[0] || n.fret > boxRange[1]));
    const activeFilterPcs = scaleFilter === 'blues' ? bluesInfo?.pcs : pentatonicPcs;
    const outsidePent = (scaleFilter === 'pentatonic' || scaleFilter === 'blues')
      && activeFilterPcs
      && !activeFilterPcs.has(n.pc);
    const isDimmed = outsideBox || outsidePent;

    const isChordTarget = Boolean(activeChord && activeChordPcs.has(n.pc));
    const isChordRoot = Boolean(activeChord && activeChord.rootPc === n.pc);
    const isScalePassing = Boolean(activeChord && !isChordTarget);
    const showModalHalo = Boolean(modalColorHalo && n.isModalColorTone && !isDimmed);

    const classes = [
      'fret-note',
      `func-${n.func}`,
      n.isActiveRoot ? 'is-root' : '',
      n.isRelativeRoot ? 'is-rel-root' : '',
      showModalHalo ? 'is-modal-color-tone' : '',
      n.fret === 0 ? 'is-open' : '',
      safeCapo > 0 && n.fret === safeCapo ? 'is-capo-open' : '',
      isDimmed ? 'is-dimmed' : '',
      isChordTarget ? 'is-chord-target' : '',
      isChordRoot ? 'is-chord-root' : '',
      isScalePassing ? 'is-scale-passing' : '',
    ].filter(Boolean).join(' ');

    const g = el('g', {
      class: classes,
      'data-string': n.stringNumber,
      'data-fret': n.fret,
      'data-midi': n.midi,
      'data-pc': n.pc,
      'data-func': n.func,
      'data-modal-color': showModalHalo ? 'true' : null,
      tabindex: interactive ? '0' : null,
      role: interactive ? 'button' : null,
      'aria-label': interactive
        ? `${n.display} (${n.funcLabel}, degree ${n.degreeLabel}${showModalHalo ? ', signature modal color tone' : ''}) on string ${n.stringNumber} fret ${n.fret}`
        : null,
    });

    // Optional Modal Color Tone signature halo (highlights ♮6 Dorian, ♯4 Lydian, ♭7 Mixolydian, ♭2 Phrygian, ♭5 Locrian)
    if (showModalHalo) {
      g.appendChild(el('circle', {
        cx: x,
        cy: y,
        r: noteR + 4.8,
        class: 'fret-modal-color-halo',
      }));
    }

    // Chord-target luminous outer halo (for live Chordify improv targeting)
    if (isChordTarget && !isDimmed) {
      g.appendChild(el('circle', {
        cx: x,
        cy: y,
        r: noteR + (isChordRoot ? 5.2 : 3.8),
        class: `fret-chord-halo${isChordRoot ? ' is-chord-root-halo' : ''}`,
      }));
    }

    // Unison pulse ring (animated via CSS when active)
    g.appendChild(el('circle', {
      cx: x,
      cy: y,
      r: noteR + 4.2,
      class: 'fret-pulse-ring',
    }));

    // Active root outer halo
    if (n.isActiveRoot) {
      g.appendChild(el('circle', {
        cx: x,
        cy: y,
        r: noteR + 3.0,
        class: 'fret-root-halo',
      }));
    } else if (n.isRelativeRoot) {
      g.appendChild(el('circle', {
        cx: x,
        cy: y,
        r: noteR + 2.2,
        class: 'fret-rel-halo',
      }));
    }

    // Distinct shape support for B&W ink-saver accessibility + clean circle in color mode
    const box = noteR * 1.88;
    const half = box / 2;
    if (n.func === 'predominant') {
      g.appendChild(el('rect', {
        x: x - half,
        y: y - half,
        width: box,
        height: box,
        rx: noteR * 0.52,
        class: 'fret-note-badge shape-predominant',
      }));
    } else if (n.func === 'dominant') {
      const dBox = noteR * (useFlowGeom ? 1.62 : 1.82);
      const dHalf = dBox / 2;
      g.appendChild(el('rect', {
        x: x - dHalf,
        y: y - dHalf,
        width: dBox,
        height: dBox,
        rx: noteR * 0.34,
        transform: `rotate(45 ${x} ${y})`,
        class: 'fret-note-badge shape-dominant',
      }));
    } else {
      g.appendChild(el('circle', {
        cx: x,
        cy: y,
        r: noteR,
        class: 'fret-note-badge shape-tonic',
      }));
    }

    let label = n.display;
    if (labelMode === 'degrees') label = n.degreeLabel;
    else if (labelMode === 'solfege') label = pcToSolfege.get(n.pc) || n.display;
    else if (labelMode === 'functions') label = n.funcShort;

    g.appendChild(el('text', {
      x,
      y: y + (useFlowGeom ? 4.4 : 4.8),
      class: `fret-note-text${label.length >= 2 ? ' is-compact' : ''}`,
      'text-anchor': 'middle',
    }, label));

    if (interactive && onNoteClick) {
      const trigger = () => onNoteClick(n);
      g.addEventListener('click', trigger);
      g.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          trigger();
        }
      });
    }

    notesGroup.appendChild(g);
  });

  // Blues Scale Chromatic Blue Note Overlay (♭3 in Major Blues, ♭5 in Minor Blues)
  if (scaleFilter === 'blues' && bluesInfo && Number.isFinite(bluesInfo.blueNotePc) && !diatonicPcs.has(bluesInfo.blueNotePc)) {
    const bluePc = bluesInfo.blueNotePc;
    activeStrings.forEach((s) => {
      const startFret = s.startFret || 0;
      for (let fret = Math.max(safeCapo, startFret); fret <= FRET_COUNT; fret += 1) {
        const midi = getStringFretMidi(s, fret);
        if ((midi % 12) !== bluePc) continue;
        const { x, y, noteR } = getNotePosition(s.number, fret);
        const outsideBox = Boolean(boxRange && (fret < boxRange[0] || fret > boxRange[1]));
        const isChordTarget = Boolean(activeChord && activeChordPcs.has(bluePc));
        const classes = [
          'fret-note',
          'is-blue-note',
          fret === 0 ? 'is-open' : '',
          safeCapo > 0 && fret === safeCapo ? 'is-capo-open' : '',
          outsideBox ? 'is-dimmed' : '',
          isChordTarget ? 'is-chord-target' : '',
        ].filter(Boolean).join(' ');

        const g = el('g', {
          class: classes,
          'data-string': s.number,
          'data-fret': fret,
          'data-midi': midi,
          'data-pc': bluePc,
          'data-func': 'blue-note',
          'data-blue-note': 'true',
          tabindex: interactive ? '0' : null,
          role: interactive ? 'button' : null,
          'aria-label': interactive
            ? `${bluesInfo.blueNoteDisplay} (${bluesInfo.blueNoteFuncLabel}) on string ${s.number} fret ${fret}`
            : null,
        });

        g.appendChild(el('circle', {
          cx: x,
          cy: y,
          r: noteR + 4.2,
          class: 'fret-pulse-ring',
        }));

        g.appendChild(el('circle', {
          cx: x,
          cy: y,
          r: noteR,
          class: 'fret-note-badge shape-blue-note',
        }));

        let label = bluesInfo.blueNoteDisplay;
        if (labelMode === 'degrees') label = bluesInfo.blueNoteDegree;
        else if (labelMode === 'solfege') label = bluesInfo.blueNoteSolfege;
        else if (labelMode === 'functions') label = '★';

        g.appendChild(el('text', {
          x,
          y: y + (useFlowGeom ? 4.4 : 4.8),
          class: `fret-note-text is-blue-note-text${label.length >= 2 ? ' is-compact' : ''}`,
          'text-anchor': 'middle',
        }, label));

        if (interactive && onNoteClick) {
          const noteObj = {
            stringNumber: s.number,
            fret,
            midi,
            pc: bluePc,
            spelling: bluesInfo.blueNoteSpelling,
            display: bluesInfo.blueNoteDisplay,
            degreeLabel: bluesInfo.blueNoteDegree,
            func: 'dominant',
            funcShort: bluesInfo.blueNoteDegree,
            funcLabel: bluesInfo.blueNoteFuncLabel,
            isActiveRoot: false,
            isRelativeRoot: false,
          };
          const trigger = () => onNoteClick(noteObj);
          g.addEventListener('click', trigger);
          g.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              trigger();
            }
          });
        }

        notesGroup.appendChild(g);
      }
    });
  }

  // Borrowed / Non-Diatonic Chord Tone Overlay (TODO #7)
  if (activeChord && activeChordPcs.size > 0) {
    const borrowedPcs = new Set();
    activeChordPcs.forEach((pc) => {
      if (!diatonicPcs.has(pc)) borrowedPcs.add(pc);
    });

    if (borrowedPcs.size > 0) {
      const toneNameMap = buildChordToneNameMap(activeChord);
      const prefersFlats = ctx?.key?.sigType === 'flat'
        || Boolean(activeChord.symbol && /[b♭]/.test(activeChord.symbol));
      const scaleRootPc = Number.isFinite(ctx?.scaleSequence?.[0]?.pc)
        ? ctx.scaleSequence[0].pc
        : (ctx?.activeScale?.[0] ? noteNameToPitchClass(ctx.activeScale[0]) : 0);
      const borrowedFill = isPrintTheme ? '#fef3c7' : '#f59e0b';
      const borrowedStroke = isPrintTheme ? '#92400e' : '#fef08a';
      const borrowedHaloStroke = isPrintTheme ? '#92400e' : '#fbbf24';
      const borrowedTextFill = isPrintTheme ? '#78350f' : '#111827';

      activeStrings.forEach((s) => {
        const startFret = s.startFret || 0;
        for (let fret = Math.max(safeCapo, startFret); fret <= FRET_COUNT; fret += 1) {
          const midi = getStringFretMidi(s, fret);
          const pc = midi % 12;
          if (!borrowedPcs.has(pc)) continue;

          const { x, y, noteR } = getNotePosition(s.number, fret);
          const outsideBox = Boolean(boxRange && (fret < boxRange[0] || fret > boxRange[1]));
          const isChordRoot = activeChord.rootPc === pc;
          const spelling = getBorrowedSpelling(pc, toneNameMap, prefersFlats);
          const display = formatDisplayNote(spelling);
          const relKey = (pc - scaleRootPc + 12) % 12;
          const degreeLabel = (prefersFlats ? CHROMATIC_DEGREES_FLAT : CHROMATIC_DEGREES_SHARP)[relKey];
          const solfegeLabel = (prefersFlats ? CHROMATIC_SOLFEGE_FLAT : CHROMATIC_SOLFEGE_SHARP)[relKey];
          const intervalLabel = getChordIntervalLabel(pc, activeChord.rootPc);

          const classes = [
            'fret-note',
            'is-chord-target',
            'is-borrowed-target',
            isChordRoot ? 'is-chord-root' : '',
            fret === 0 ? 'is-open' : '',
            outsideBox ? 'is-dimmed' : '',
          ].filter(Boolean).join(' ');

          const g = el('g', {
            class: classes,
            'data-string': s.number,
            'data-fret': fret,
            'data-midi': midi,
            'data-pc': pc,
            'data-func': 'borrowed',
            'data-borrowed': 'true',
            'data-interval': intervalLabel,
            tabindex: interactive ? '0' : null,
            role: interactive ? 'button' : null,
            'aria-label': interactive
              ? `${display} (borrowed chord tone, ${intervalLabel}, degree ${degreeLabel}) on string ${s.number} fret ${fret}`
              : null,
          });

          if (!outsideBox) {
            g.appendChild(el('circle', {
              cx: x,
              cy: y,
              r: noteR + (isChordRoot ? 5.2 : 3.8),
              class: `fret-chord-halo is-borrowed-halo${isChordRoot ? ' is-chord-root-halo' : ''}`,
              fill: 'none',
              stroke: borrowedHaloStroke,
              'stroke-width': isChordRoot ? '2.8' : '2.1',
              'stroke-dasharray': '3 2',
              opacity: '0.95',
            }));
          }

          g.appendChild(el('circle', {
            cx: x,
            cy: y,
            r: noteR + 4.2,
            class: 'fret-pulse-ring',
            fill: 'none',
            stroke: borrowedHaloStroke,
          }));

          g.appendChild(el('circle', {
            cx: x,
            cy: y,
            r: noteR,
            class: 'fret-note-badge shape-borrowed',
            fill: borrowedFill,
            'fill-opacity': isPrintTheme ? '1' : '0.92',
            stroke: borrowedStroke,
            'stroke-width': isChordRoot ? '2.6' : '2.2',
            'stroke-dasharray': '3 2',
          }));

          let label = display;
          if (labelMode === 'degrees') label = degreeLabel;
          else if (labelMode === 'solfege') label = solfegeLabel;
          else if (labelMode === 'functions') label = intervalLabel;

          g.appendChild(el('text', {
            x,
            y: y + (useFlowGeom ? 4.4 : 4.8),
            class: `fret-note-text is-borrowed-text${label.length >= 2 ? ' is-compact' : ''}`,
            'text-anchor': 'middle',
            fill: borrowedTextFill,
            'font-weight': '800',
          }, label));

          if (interactive && onNoteClick) {
            const noteObj = {
              stringNumber: s.number,
              fret,
              midi,
              pc,
              spelling,
              display,
              degreeLabel,
              func: 'borrowed',
              funcShort: intervalLabel,
              funcLabel: 'Borrowed chord tone',
              isBorrowed: true,
              isChordRoot,
              isActiveRoot: false,
              isRelativeRoot: false,
            };
            const trigger = () => onNoteClick(noteObj);
            g.addEventListener('click', trigger);
            g.addEventListener('keydown', (ev) => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                trigger();
              }
            });
          }

          notesGroup.appendChild(g);
        }
      });
    }
  }

  svg.appendChild(notesGroup);

  // 1s Lookahead Ghost Preview Rings (TODO #5)
  if (isDifferentChord(nextChord, activeChord)) {
    const nextChordPcs = toPitchClassSet(nextChord);
    if (nextChordPcs.size > 0) {
      const ghostGroup = el('g', {
        class: 'next-chord-ghost-layer',
        'pointer-events': 'none',
        'aria-hidden': 'true',
      });
      const nextRootPc = Number.isFinite(nextChord.rootPc)
        ? ((Math.round(nextChord.rootPc) % 12) + 12) % 12
        : null;
      const ghostStroke = isPrintTheme ? '#1e293b' : '#38bdf8';
      const ghostGuideStroke = isPrintTheme ? '#0f172a' : '#7dd3fc';

      activeStrings.forEach((s) => {
        const startFret = s.startFret || 0;
        for (let fret = Math.max(safeCapo, startFret); fret <= FRET_COUNT; fret += 1) {
          if (boxRange && (fret < boxRange[0] || fret > boxRange[1])) continue;
          const pc = getStringFretMidi(s, fret) % 12;
          if (!nextChordPcs.has(pc)) continue;

          const { x, y, noteR } = getNotePosition(s.number, fret);
          const isNextRoot = nextRootPc !== null && pc === nextRootPc;
          const isGuideTone = nextRootPc !== null && isGuideToneInterval(pc, nextRootPc);
          const isNonDiatonic = !diatonicPcs.has(pc);
          const ringClasses = [
            'next-chord-ghost-ring',
            isNextRoot ? 'is-next-root' : '',
            isGuideTone ? 'is-guide-tone' : '',
            isNonDiatonic ? 'is-borrowed-ghost' : '',
          ].filter(Boolean).join(' ');

          const ringR = noteR + (isNextRoot || isGuideTone ? 6.6 : 5.6);
          ghostGroup.appendChild(el('circle', {
            cx: x,
            cy: y,
            r: ringR,
            class: ringClasses,
            fill: 'none',
            stroke: isNextRoot || isGuideTone ? ghostGuideStroke : ghostStroke,
            'stroke-width': isNextRoot || isGuideTone ? '2.2' : '1.6',
            'stroke-dasharray': '4 3',
            opacity: isNextRoot || isGuideTone ? '0.9' : '0.62',
            'data-string': s.number,
            'data-fret': fret,
            'data-pc': pc,
            'data-next-chord': nextChord.symbol || nextChord.id || '',
          }));
        }
      });

      svg.appendChild(ghostGroup);
    }
  }

  // Octave-Specific Melody Hints Overlay (Beta Pro feature — ephemeral hot zone on exact MIDI frets)
  if (Array.isArray(melodyHints) && melodyHints.length > 0) {
    const melodyGroup = el('g', {
      class: 'melody-hint-layer',
      'pointer-events': 'none',
      'aria-hidden': 'true',
    });
    const seenPositions = new Set();
    let drewCurrentTag = false;

    melodyHints.forEach((hint, idx) => {
      if (!hint || !Number.isFinite(hint.midi)) return;
      const targetMidi = Math.round(hint.midi);
      const isCurrent = Boolean(hint.isCurrent || idx === 0);
      activeStrings.forEach((s) => {
        const startFret = s.startFret || 0;
        const fret = targetMidi - s.openMidi + startFret;
        if (fret < Math.max(safeCapo, startFret) || fret > FRET_COUNT) return;
        const posKey = `${s.number}:${fret}`;
        if (seenPositions.has(posKey)) return;
        seenPositions.add(posKey);

        const { x, y, noteR } = getNotePosition(s.number, fret);
        melodyGroup.appendChild(el('circle', {
          cx: x,
          cy: y,
          r: noteR + (isCurrent ? 8.2 : 6.0),
          class: `melody-hint-ring${isCurrent ? ' is-current' : ' is-trail'}`,
          'data-string': s.number,
          'data-fret': fret,
          'data-midi': targetMidi,
        }));

        if (isCurrent && !drewCurrentTag && hint.noteName) {
          drewCurrentTag = true;
          const tagText = `♪ ${hint.noteName}`;
          const tagW = Math.max(44, tagText.length * 7.4 + 14);
          const tagH = 18;
          const tagX = Math.max(6, Math.min(width - tagW - 6, x - tagW / 2));
          const tagY = Math.max(4, y - noteR - 26);
          melodyGroup.appendChild(el('rect', {
            x: tagX,
            y: tagY,
            width: tagW,
            height: tagH,
            rx: 9,
            class: 'melody-hint-tag-bg',
          }));
          melodyGroup.appendChild(el('text', {
            x: tagX + tagW / 2,
            y: tagY + 12.6,
            class: 'melody-hint-tag-text',
            'text-anchor': 'middle',
          }, tagText));
        }
      });
    });

    if (melodyGroup.children.length > 0) {
      svg.appendChild(melodyGroup);
    }
  }

  return svg;
}

const PIANO_WHITE_PCS = [0, 2, 4, 5, 7, 9, 11];
const PIANO_BLACK_SPEC = [
  { pc: 1, afterWhite: 0 },
  { pc: 3, afterWhite: 1 },
  { pc: 6, afterWhite: 3 },
  { pc: 8, afterWhite: 4 },
  { pc: 10, afterWhite: 5 },
];

/**
 * Render an interactive 2-Octave Piano Keyboard SVG (C3 MIDI 48 .. C5 MIDI 72, 25 keys)
 * with full functional harmony badges, active chord targets, borrowed-tone amber markers,
 * 1-second next-chord ghost rings, Modal Color Tone halo, and Melody Hints.
 */
export function renderPianoKeyboardSVG(ctx, options = {}) {
  const {
    labelMode = 'notes',
    interactive = true,
    onNoteClick = null,
    activeChord = null,
    nextChord = null,
    scaleFilter = 'full',
    pentatonicPcs = null,
    bluesInfo = null,
    melodyHints = null,
    modalColorHalo = false,
  } = options;

  const width = 1200;
  const height = 356;
  const padX = 28;
  const topRailY = 18;
  const keyTopY = 44;
  const whiteH = 278;
  const blackH = 172;
  const whiteCount = 15; // C3..C5 inclusive
  const whiteW = (width - padX * 2) / whiteCount;
  const blackW = whiteW * 0.62;

  const svg = el('svg', {
    class: 'fretboard-svg is-piano-keyboard',
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': `${ctx.headline} 2-octave interactive piano keyboard (C3 to C5)`,
  });

  const defs = el('defs');
  defs.innerHTML = `
    <linearGradient id="pianoKeybedGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1b2238" />
      <stop offset="100%" stop-color="#0b1020" />
    </linearGradient>
    <linearGradient id="pianoWhiteGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#f8fafc" />
      <stop offset="82%" stop-color="#e2e8f0" />
      <stop offset="100%" stop-color="#cbd5e1" />
    </linearGradient>
    <linearGradient id="pianoBlackGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#27314a" />
      <stop offset="35%" stop-color="#111827" />
      <stop offset="100%" stop-color="#050814" />
    </linearGradient>
  `;
  svg.appendChild(defs);

  // Keybed chassis + velvet strip
  svg.appendChild(el('rect', {
    x: padX - 8,
    y: topRailY,
    width: width - padX * 2 + 16,
    height: whiteH + (keyTopY - topRailY) + 12,
    rx: 14,
    class: 'piano-chassis',
  }));
  svg.appendChild(el('rect', {
    x: padX,
    y: keyTopY - 5,
    width: width - padX * 2,
    height: 6,
    rx: 2,
    class: 'piano-felt-rail',
  }));
  svg.appendChild(el('text', {
    x: padX + 8,
    y: topRailY + 18,
    class: 'piano-header-label',
  }, 'PIANO KEYBOARD · C3 – C5 (CONCERT PITCH)'));

  const modeLabels = MODE_SOLFEGE_DEGREES[ctx.focusMode] || MODE_SOLFEGE_DEGREES.major;
  const activeChordPcs = toPitchClassSet(activeChord);
  const nextChordPcs = isDifferentChord(nextChord, activeChord) ? toPitchClassSet(nextChord) : new Set();
  const activeRootPc = Number.isFinite(activeChord?.rootPc)
    ? ((Math.round(activeChord.rootPc) % 12) + 12) % 12
    : null;
  const nextRootPc = Number.isFinite(nextChord?.rootPc)
    ? ((Math.round(nextChord.rootPc) % 12) + 12) % 12
    : null;
  const borrowedToneMap = buildChordToneNameMap(activeChord);
  const prefersFlats = ctx?.key?.sigType === 'flat';
  const rootPc = ctx.scaleSequence?.[0]?.pc ?? 0;
  const activeBluesPc = (scaleFilter === 'blues' && bluesInfo && Number.isInteger(bluesInfo.blueNotePc))
    ? bluesInfo.blueNotePc
    : null;

  const whiteKeys = [];
  for (let i = 0; i < whiteCount; i += 1) {
    const oct = Math.floor(i / 7);
    const wi = i % 7;
    const pc = PIANO_WHITE_PCS[wi];
    const midi = 48 + oct * 12 + pc;
    const x = padX + i * whiteW;
    whiteKeys.push({
      midi,
      pc,
      x,
      w: whiteW,
      h: whiteH,
      cx: x + whiteW / 2,
      cy: keyTopY + whiteH - 46,
      isBlack: false,
      octaveLabel: pc === 0 ? `C${3 + oct}` : '',
    });
  }

  const blackKeys = [];
  for (let oct = 0; oct < 2; oct += 1) {
    for (const bk of PIANO_BLACK_SPEC) {
      const midi = 48 + oct * 12 + bk.pc;
      const boundaryX = padX + (oct * 7 + bk.afterWhite + 1) * whiteW;
      const x = boundaryX - blackW / 2;
      blackKeys.push({
        midi,
        pc: bk.pc,
        x,
        w: blackW,
        h: blackH,
        cx: x + blackW / 2,
        cy: keyTopY + blackH - 32,
        isBlack: true,
        octaveLabel: '',
      });
    }
  }

  const melodyMidiMap = new Map();
  if (Array.isArray(melodyHints)) {
    melodyHints.forEach((hint, idx) => {
      if (!hint || !Number.isFinite(hint.midi)) return;
      const m = Math.round(hint.midi);
      if (!melodyMidiMap.has(m)) {
        melodyMidiMap.set(m, { isCurrent: Boolean(hint.isCurrent || idx === 0), noteName: hint.noteName || '' });
      }
    });
  }

  const renderKey = (k, layer) => {
    const info = ctx.pcMap.get(k.pc) || null;
    const isBlueNote = activeBluesPc !== null && k.pc === activeBluesPc && !info;
    const isBorrowed = !info && activeChordPcs.has(k.pc);
    const inActiveChord = activeChordPcs.has(k.pc);
    const inNextChord = nextChordPcs.has(k.pc);
    const isChordRoot = inActiveChord && activeRootPc !== null && k.pc === activeRootPc;
    const isNextRoot = inNextChord && nextRootPc !== null && k.pc === nextRootPc;
    const isGuideTone = inActiveChord && activeRootPc !== null && isGuideToneInterval(k.pc, activeRootPc);

    let inScaleFilter = Boolean(info);
    if (info && scaleFilter === 'pentatonic' && pentatonicPcs) {
      inScaleFilter = pentatonicPcs.has(k.pc);
    } else if (info && scaleFilter === 'blues' && bluesInfo?.pcs) {
      inScaleFilter = bluesInfo.pcs.has(k.pc);
    }
    const isScaleDimmed = Boolean(info && !inScaleFilter && !inActiveChord);

    const funcClass = info ? `func-${info.func}` : (isBorrowed ? 'func-borrowed' : (isBlueNote ? 'func-blue' : 'func-chromatic'));
    const showModalHalo = Boolean(modalColorHalo && info?.isModalColorTone);
    const melodyHit = melodyMidiMap.get(k.midi) || null;

    const noteDisplay = info
      ? info.display
      : (isBorrowed
        ? getBorrowedSpelling(k.pc, borrowedToneMap, prefersFlats)
        : (isBlueNote ? bluesInfo.blueNoteDisplay : (prefersFlats ? FLAT_NAMES[k.pc] : SHARP_NAMES[k.pc])));

    const g = el('g', {
      class: [
        'fret-note',
        'piano-key-group',
        k.isBlack ? 'is-black-key' : 'is-white-key',
        funcClass,
        info ? 'is-in-scale' : 'is-out-scale',
        info?.isActiveRoot ? 'is-root' : '',
        isScaleDimmed ? 'is-dimmed-filter' : '',
        inActiveChord ? 'is-chord-target' : '',
        isChordRoot ? 'is-chord-root' : '',
        isGuideTone ? 'is-guide-tone' : '',
        isBorrowed ? 'is-borrowed-target' : '',
        isBlueNote ? 'is-blue-note' : '',
        showModalHalo ? 'is-modal-color-tone' : '',
        melodyHit ? 'has-melody-hit' : '',
      ].filter(Boolean).join(' '),
      'data-midi': k.midi,
      'data-pc': k.pc,
      'data-string': 1,
      'data-fret': k.midi - 48,
      'data-func': info ? info.func : (isBorrowed ? 'borrowed' : 'chromatic'),
      tabindex: interactive ? '0' : null,
      role: interactive ? 'button' : null,
      'aria-label': interactive ? `${noteDisplay}${Math.floor(k.midi / 12) - 1}${info ? `, degree ${info.degreeLabel}` : ''}` : null,
    });

    // Key surface rect
    g.appendChild(el('rect', {
      x: k.x + (k.isBlack ? 0 : 1),
      y: keyTopY,
      width: k.w - (k.isBlack ? 0 : 2),
      height: k.h,
      rx: k.isBlack ? 5 : 6,
      class: k.isBlack ? 'piano-key-rect piano-black-rect' : 'piano-key-rect piano-white-rect',
    }));

    // Octave caption at bottom of C keys
    if (k.octaveLabel) {
      g.appendChild(el('text', {
        x: k.cx,
        y: keyTopY + k.h - 10,
        class: 'piano-octave-label',
        'text-anchor': 'middle',
      }, k.octaveLabel));
    }

    // Next-chord 1-second ghost preview ring
    if (inNextChord) {
      g.appendChild(el('circle', {
        cx: k.cx,
        cy: k.cy,
        r: k.isBlack ? 18.5 : 23,
        class: `next-chord-ghost-ring${isNextRoot ? ' is-next-root' : ''}`,
      }));
    }

    // Note badge for in-scale, blue note, or borrowed chord target
    if (info || isBlueNote || isBorrowed) {
      const badgeR = k.isBlack ? 15.5 : 19.5;
      if (info?.isActiveRoot || isChordRoot) {
        g.appendChild(el('circle', {
          cx: k.cx,
          cy: k.cy,
          r: badgeR + 4.5,
          class: isChordRoot ? 'chord-root-ring' : 'root-halo-ring',
        }));
      } else if (showModalHalo) {
        g.appendChild(el('circle', {
          cx: k.cx,
          cy: k.cy,
          r: badgeR + 4.5,
          class: 'modal-color-halo-ring',
        }));
      }

      if (info?.func === 'predominant') {
        const s = badgeR * 1.82;
        g.appendChild(el('rect', {
          x: k.cx - s / 2,
          y: k.cy - s / 2,
          width: s,
          height: s,
          rx: 6,
          class: 'fret-note-badge shape-predominant',
        }));
      } else if (info?.func === 'dominant' || isBorrowed) {
        const d = badgeR * 1.15;
        g.appendChild(el('polygon', {
          points: `${k.cx},${k.cy - d} ${k.cx + d},${k.cy} ${k.cx},${k.cy + d} ${k.cx - d},${k.cy}`,
          class: isBorrowed ? 'fret-note-badge shape-borrowed' : 'fret-note-badge shape-dominant',
        }));
      } else {
        g.appendChild(el('circle', {
          cx: k.cx,
          cy: k.cy,
          r: badgeR,
          class: isBlueNote ? 'fret-note-badge shape-blue-note' : 'fret-note-badge shape-tonic',
        }));
      }

      let badgeLabel = noteDisplay;
      if (labelMode === 'degrees') {
        if (info) badgeLabel = modeLabels.degrees[info.degreeIndex] || info.degreeLabel;
        else if (isBlueNote) badgeLabel = bluesInfo.blueNoteDegree;
        else if (isBorrowed) badgeLabel = getChordIntervalLabel(k.pc, activeRootPc);
        else badgeLabel = (prefersFlats ? CHROMATIC_DEGREES_FLAT : CHROMATIC_DEGREES_SHARP)[(k.pc - rootPc + 12) % 12];
      } else if (labelMode === 'solfege') {
        if (info) badgeLabel = modeLabels.solfege[info.degreeIndex] || noteDisplay;
        else if (isBlueNote) badgeLabel = bluesInfo.blueNoteSolfege;
        else badgeLabel = (prefersFlats ? CHROMATIC_SOLFEGE_FLAT : CHROMATIC_SOLFEGE_SHARP)[(k.pc - rootPc + 12) % 12];
      } else if (labelMode === 'functions') {
        badgeLabel = info ? info.funcShort : (isBorrowed ? 'B' : '♭');
      }

      g.appendChild(el('text', {
        x: k.cx,
        y: k.cy + 1,
        class: `fret-note-text${isBorrowed ? ' is-borrowed-text' : (isBlueNote ? ' is-blue-note-text' : '')}${(k.isBlack || badgeLabel.length >= 2) ? ' is-compact' : ''}`,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
      }, badgeLabel));
    }

    // Melody Hint exact-MIDI ring
    if (melodyHit) {
      g.appendChild(el('circle', {
        cx: k.cx,
        cy: k.cy,
        r: (k.isBlack ? 15.5 : 19.5) + (melodyHit.isCurrent ? 7.5 : 5.5),
        class: `melody-hint-ring${melodyHit.isCurrent ? ' is-current' : ' is-trail'}`,
        'data-midi': k.midi,
      }));
    }

    if (interactive && onNoteClick) {
      const payload = {
        midi: k.midi,
        pc: k.pc,
        stringNumber: 1,
        fret: k.midi - 48,
        display: noteDisplay,
        spelling: info?.spelling || noteDisplay,
        degreeLabel: info?.degreeLabel || (isBlueNote ? bluesInfo.blueNoteDegree : '—'),
        func: info?.func || (isBorrowed ? 'dominant' : 'tonic'),
        funcShort: info?.funcShort || '•',
        isActiveRoot: Boolean(info?.isActiveRoot),
      };
      const trigger = () => onNoteClick(payload);
      g.addEventListener('click', trigger);
      g.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter' || ev.key === ' ') {
          ev.preventDefault();
          trigger();
        }
      });
    }

    layer.appendChild(g);
  };

  const whiteLayer = el('g', { class: 'piano-white-layer' });
  whiteKeys.forEach((k) => renderKey(k, whiteLayer));
  svg.appendChild(whiteLayer);

  const blackLayer = el('g', { class: 'piano-black-layer' });
  blackKeys.forEach((k) => renderKey(k, blackLayer));
  svg.appendChild(blackLayer);

  return svg;
}
