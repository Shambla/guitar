/**
 * Interactive 12-Fret Guitar Fretboard SVG Renderer.
 * Aligns mathematically accurate strings, frets, inlays, and functional-harmony note badges
 * cleanly on top of either Google Flow Nano Banana 3 transparent guitar neck layers or
 * the built-in high-craft Neon / Wood neck visuals.
 */

import { STRINGS, FRET_COUNT } from './music-theory.js';
import { MODE_SOLFEGE_DEGREES } from './notation-renderer.js?v=8';

const SVG_NS = 'http://www.w3.org/2000/svg';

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

function getStringYAtX(sIdx, x, useFlowGeom, fallbackStringYs, yScale = 1) {
  if (!useFlowGeom) return fallbackStringYs[sIdx];
  const { fretXs, nutTopY, nutBotY, fret12TopY, fret12BotY } = FLOW_NEON_GEOMETRY;
  const t = Math.max(0, Math.min(1, (x - fretXs[0]) / (fretXs[12] - fretXs[0])));
  const topY = (nutTopY + (fret12TopY - nutTopY) * t) * yScale;
  const botY = (nutBotY + (fret12BotY - nutBotY) * t) * yScale;
  return topY + (sIdx / (STRINGS.length - 1)) * (botY - topY);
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
export function getPositionWindow(boxFilter, difficulty, ctx) {
  if (!boxFilter || boxFilter === 'all') return null;

  // Beginner uses classic open / fixed fret zones
  if (difficulty === 'beginner' || !ctx) {
    return BOX_WINDOWS[boxFilter] || null;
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
    const minF = Math.min(8, start);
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
  const minF = Math.min(7, start);
  return [minF, Math.min(12, minF + 5)];
}

export function renderFretboardSVG(ctx, options = {}) {
  const {
    labelMode = 'notes',
    interactive = true,
    hasFlowNeck = false,
    onNoteClick = null,
    activeChord = null,
    scaleFilter = 'full',
    pentatonicPcs = null,
    boxFilter = 'all',
    difficulty = 'intermediate',
  } = options;

  const yScale = 1.42;
  const width = 1200;
  const height = Math.round(310 * yScale);
  const nutX = hasFlowNeck ? FLOW_NEON_GEOMETRY.fretXs[0] : 114;
  const fret12X = hasFlowNeck ? FLOW_NEON_GEOMETRY.fretXs[12] : 1152;
  const neckTop = 36;
  const neckBottom = 374;
  const neckHeight = neckBottom - neckTop;

  const fretXs = hasFlowNeck
    ? FLOW_NEON_GEOMETRY.fretXs
    : computeFretPositions(nutX, fret12X, FRET_COUNT);
  const stringYs = STRINGS.map((_, idx) => {
    const pad = 28;
    return neckTop + pad + (idx / (STRINGS.length - 1)) * (neckHeight - pad * 2);
  });
  const fretNumY = hasFlowNeck ? Math.round(FLOW_NEON_GEOMETRY.fretNumY * yScale) : neckBottom + 44;
  const openX = hasFlowNeck ? FLOW_NEON_GEOMETRY.openX : nutX - 36;
  const r = hasFlowNeck ? FLOW_NEON_GEOMETRY.badgeRadius * 1.24 : 18.5;

  const svg = el('svg', {
    class: `fretboard-svg is-tall-neck${hasFlowNeck ? ' has-flow-neck' : ''}`,
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': `${ctx.headline} 12-fret interactive guitar fretboard`,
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
    fretsGroup.appendChild(el('text', {
      x: midX,
      y: fretNumY,
      class: `fret-number${inlayFrets.includes(f) ? ' is-marker' : ''}`,
      'text-anchor': 'middle',
    }, String(f)));

    // Vivid tall ornate Mother-of-Pearl inlays ON the fretboard + classic marker dots at frets 3, 5, 7, 9, 12
    if (inlayFrets.includes(f)) {
      const topS = getStringYAtX(0, midX, hasFlowNeck, stringYs, yScale);
      const botS = getStringYAtX(STRINGS.length - 1, midX, hasFlowNeck, stringYs, yScale);
      const spanY = botS - topS;
      const midY = (topS + botS) / 2;
      const fretW = x - fretXs[f - 1];
      const dotY = hasFlowNeck ? botS + 34 : neckBottom + 18;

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
  // Open string "0" label
  fretsGroup.appendChild(el('text', {
    x: openX,
    y: fretNumY,
    class: 'fret-number',
    'text-anchor': 'middle',
  }, 'Open'));
  svg.appendChild(fretsGroup);

  // 6 Strings (graduated thickness, vibratable on pluck)
  const stringsGroup = el('g', { class: 'guitar-strings' });
  STRINGS.forEach((s, idx) => {
    const yStart = getStringYAtX(idx, nutX, hasFlowNeck, stringYs, yScale);
    const yEnd = getStringYAtX(idx, fret12X, hasFlowNeck, stringYs, yScale);
    stringsGroup.appendChild(el('line', {
      x1: hasFlowNeck ? nutX : 24,
      y1: yStart,
      x2: hasFlowNeck ? fret12X : fret12X + 18,
      y2: yEnd,
      class: 'guitar-string',
      'data-string-line': s.number,
      'stroke-width': s.gauge,
    }));

    // Subtle open string letter on headstock far left
    stringsGroup.appendChild(el('text', {
      x: 34,
      y: yStart + 4.5,
      class: 'open-string-label',
      'text-anchor': 'middle',
    }, s.name));
  });
  svg.appendChild(stringsGroup);

  // Active Key-Anchored CAGED / 3NPS Position Highlight Band
  const boxRange = getPositionWindow(boxFilter, difficulty, ctx);
  if (boxRange) {
    const [fMin, fMax] = boxRange;
    const xStart = fMin === 0 ? openX - 24 : fretXs[fMin - 1];
    const xEnd = fretXs[fMax];
    const yTop = hasFlowNeck ? FLOW_NEON_GEOMETRY.fret12TopY * yScale - 14 : neckTop - 6;
    const yBot = hasFlowNeck ? FLOW_NEON_GEOMETRY.fret12BotY * yScale + 14 : neckBottom + 6;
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
  (ctx.scaleSequence || []).slice(0, 7).forEach((sn, i) => {
    if (!pcToSolfege.has(sn.pc)) pcToSolfege.set(sn.pc, solfegeList[i] || sn.display);
  });

  ctx.fretboardNotes.forEach((n) => {
    const sIdx = n.stringNumber - 1;
    const x = n.fret === 0
      ? openX
      : (fretXs[n.fret - 1] + fretXs[n.fret]) / 2;
    const y = getStringYAtX(sIdx, x, hasFlowNeck, stringYs, yScale);
    // Taper badge radius smoothly along the Flow neck so Open strings have crisp breathing room
    // while Frets 3..12 grow even larger and easier to read
    const neckT = hasFlowNeck
      ? Math.max(0, Math.min(1, (x - fretXs[0]) / (fretXs[12] - fretXs[0])))
      : 0;
    const noteR = hasFlowNeck
      ? 12.8 + 2.6 * neckT
      : r;

    const outsideBox = Boolean(boxRange && (n.fret < boxRange[0] || n.fret > boxRange[1]));
    const outsidePent = scaleFilter === 'pentatonic' && pentatonicPcs && !pentatonicPcs.has(n.pc);
    const isDimmed = outsideBox || outsidePent;

    const isChordTarget = Boolean(activeChord && activeChord.chordPcs && activeChord.chordPcs.has(n.pc));
    const isChordRoot = Boolean(activeChord && activeChord.rootPc === n.pc);
    const isScalePassing = Boolean(activeChord && !isChordTarget);

    const classes = [
      'fret-note',
      `func-${n.func}`,
      n.isActiveRoot ? 'is-root' : '',
      n.isRelativeRoot ? 'is-rel-root' : '',
      n.fret === 0 ? 'is-open' : '',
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
      tabindex: interactive ? '0' : null,
      role: interactive ? 'button' : null,
      'aria-label': interactive
        ? `${n.display} (${n.funcLabel}, degree ${n.degreeLabel}) on string ${n.stringNumber} fret ${n.fret}`
        : null,
    });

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
      const dBox = noteR * (hasFlowNeck ? 1.62 : 1.82);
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
      y: y + (hasFlowNeck ? 4.4 : 4.8),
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

  svg.appendChild(notesGroup);
  return svg;
}
