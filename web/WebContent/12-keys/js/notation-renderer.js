/**
 * Interactive SVG renderer for Treble Clef Staff + 6-String Guitar TAB.
 * Synchronizes 1:1 with the fretboard and functional harmony color tokens.
 */

import { SHARP_SIG_STEPS, FLAT_SIG_STEPS } from './music-theory.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Mode-accurate movable-Do solfege & scale degrees shared by Treble Staff & Fretboard
export const MODE_SOLFEGE_DEGREES = {
  major: {
    solfege: ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Ti', 'Do'],
    degrees: ['1', '2', '3', '4', '5', '6', '7', '8'],
  },
  minor: {
    solfege: ['Do', 'Re', 'Mey', 'Fa', 'Sol', 'Ley', 'Tey', 'Do'],
    degrees: ['1', '2', '♭3', '4', '5', '♭6', '♭7', '8'],
  },
  harmonicMinor: {
    solfege: ['Do', 'Re', 'Mey', 'Fa', 'Sol', 'Ley', 'Ti', 'Do'],
    degrees: ['1', '2', '♭3', '4', '5', '♭6', '7', '8'],
  },
  dorian: {
    solfege: ['Do', 'Re', 'Mey', 'Fa', 'Sol', 'La', 'Tey', 'Do'],
    degrees: ['1', '2', '♭3', '4', '5', '6', '♭7', '8'],
  },
  phrygian: {
    solfege: ['Do', 'Ra', 'Mey', 'Fa', 'Sol', 'Ley', 'Tey', 'Do'],
    degrees: ['1', '♭2', '♭3', '4', '5', '♭6', '♭7', '8'],
  },
  lydian: {
    solfege: ['Do', 'Re', 'Mi', 'Fi', 'Sol', 'La', 'Ti', 'Do'],
    degrees: ['1', '2', '3', '♯4', '5', '6', '7', '8'],
  },
  mixolydian: {
    solfege: ['Do', 'Re', 'Mi', 'Fa', 'Sol', 'La', 'Tey', 'Do'],
    degrees: ['1', '2', '3', '4', '5', '6', '♭7', '8'],
  },
  locrian: {
    solfege: ['Do', 'Ra', 'Mey', 'Fa', 'Se', 'Ley', 'Tey', 'Do'],
    degrees: ['1', '♭2', '♭3', '4', '♭5', '♭6', '♭7', '8'],
  },
};

function el(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

export function renderNotationSVG(ctx, options = {}) {
  const {
    labelMode = 'notes',
    interactive = true,
    onNoteClick = null,
  } = options;

  const width = 1120;
  const height = 286;
  const solfegeY = 21;
  const degreeY = 43;
  const staffTop = 80;
  const lineGap = 14;
  const stepY = lineGap / 2; // 7px per diatonic step
  const e4Y = staffTop + lineGap * 4; // 136 (bottom staff line)

  const staffY = (step) => e4Y - step * stepY;

  const tabTop = 198;
  const tabGap = 13;
  const tabY = (stringNumber) => tabTop + (stringNumber - 1) * tabGap;

  const modeLabels = MODE_SOLFEGE_DEGREES[ctx.focusMode] || MODE_SOLFEGE_DEGREES.major;

  const svg = el('svg', {
    class: 'notation-svg',
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': `${ctx.headline} treble staff and guitar tablature`,
  });

  // Staff 5 lines
  const staffGroup = el('g', { class: 'staff-lines' });
  for (let i = 0; i < 5; i += 1) {
    const y = staffTop + i * lineGap;
    staffGroup.appendChild(el('line', { x1: 24, y1: y, x2: width - 24, y2: y }));
  }
  // Left & right barlines for staff
  staffGroup.appendChild(el('line', { x1: 24, y1: staffTop, x2: 24, y2: e4Y, class: 'barline' }));
  staffGroup.appendChild(el('line', { x1: width - 24, y1: staffTop, x2: width - 24, y2: e4Y, class: 'barline' }));
  svg.appendChild(staffGroup);

  // Vector SVG Treble Clef (anchored cleanly to G4 line at y = e4Y - 14)
  const clefGroup = el('g', {
    class: 'treble-clef-group',
    transform: `translate(33, ${staffTop - 11}) scale(0.92)`,
  });
  clefGroup.appendChild(el('path', {
    class: 'treble-clef-path',
    d: 'M18 76 C12 76 8 72 8 66 C8 60 13 56 18 57 C22 58 24 62 23 66 C22 70 18 72 15 71 C18 74 24 72 25 65 L20 14 C19 6 22 1 25 1 C29 1 32 7 30 15 C28 24 19 32 13 40 C8 47 7 56 13 62 C19 67 28 65 31 58 C34 51 30 43 22 42 C15 41 11 46 12 52 C13 56 17 58 20 57 C17 55 16 51 18 48 C20 46 24 47 26 51 C28 55 25 61 19 61 C12 61 9 53 12 45 C16 36 27 28 31 18 C34 10 31 2 25 2 C19 2 17 10 18 18 L24 67 C25 74 20 79 14 78',
  }));
  svg.appendChild(clefGroup);

  // Key Signature sharps / flats (centered directly on each exact staff line/space)
  const sigGroup = el('g', { class: 'key-sig-group' });
  const { sigType, sigCount } = ctx.key;
  if (sigType !== 'none' && sigCount > 0) {
    const steps = sigType === 'sharp' ? SHARP_SIG_STEPS : FLAT_SIG_STEPS;
    const glyph = sigType === 'sharp' ? '♯' : '♭';
    for (let i = 0; i < sigCount; i += 1) {
      const sx = 76 + i * 13;
      const sy = staffY(steps[i]) + (sigType === 'flat' ? -1.5 : 0.5);
      sigGroup.appendChild(el('text', {
        x: sx,
        y: sy,
        class: `sig-accidental sig-${sigType}`,
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
      }, glyph));
    }
  }
  svg.appendChild(sigGroup);

  // TAB 6 lines
  const tabGroup = el('g', { class: 'tab-lines' });
  for (let s = 1; s <= 6; s += 1) {
    const y = tabY(s);
    tabGroup.appendChild(el('line', { x1: 24, y1: y, x2: width - 24, y2: y }));
  }
  tabGroup.appendChild(el('line', { x1: 24, y1: tabTop, x2: 24, y2: tabY(6), class: 'barline' }));
  tabGroup.appendChild(el('line', { x1: width - 24, y1: tabTop, x2: width - 24, y2: tabY(6), class: 'barline' }));

  // Vertical T A B label
  ['T', 'A', 'B'].forEach((ch, idx) => {
    tabGroup.appendChild(el('text', {
      x: 42,
      y: tabTop + 18 + idx * 19,
      class: 'tab-header-letter',
      'text-anchor': 'middle',
    }, ch));
  });
  svg.appendChild(tabGroup);

  // Scale notes on Staff + TAB aligned vertically
  const startX = Math.max(198, 96 + sigCount * 14 + 44);
  const endX = width - 64;
  const count = ctx.scaleSequence.length;
  const dx = (endX - startX) / Math.max(1, count - 1);

  const notesLayer = el('g', { class: 'notation-notes-layer' });

  // Left-margin row labels for Solfege & Scale Degrees above the treble staff
  const headerLabelsGroup = el('g', { class: 'staff-theory-headers' });
  headerLabelsGroup.appendChild(el('text', {
    x: 28,
    y: solfegeY,
    class: 'staff-row-caption',
  }, 'SOLFÈGE'));
  headerLabelsGroup.appendChild(el('text', {
    x: 28,
    y: degreeY,
    class: 'staff-row-caption',
  }, 'DEGREE'));
  svg.appendChild(headerLabelsGroup);

  ctx.scaleSequence.forEach((n, idx) => {
    const x = startX + idx * dx;
    const ny = staffY(n.staffStep);
    const ty = tabY(n.stringNumber);
    const solfegeText = modeLabels.solfege[idx] ?? '';
    const degreeText = modeLabels.degrees[idx] ?? n.degreeLabel;

    const g = el('g', {
      class: `notation-item func-${n.func}${n.isActiveRoot ? ' is-root' : ''}${n.isRelativeRoot ? ' is-rel-root' : ''}`,
      'data-seq-idx': idx,
      'data-midi': n.midi,
      'data-pc': n.pc,
      'data-string': n.stringNumber,
      'data-fret': n.fret,
      'data-func': n.func,
      tabindex: interactive ? '0' : null,
      role: interactive ? 'button' : null,
      'aria-label': interactive ? `${n.display}, ${solfegeText}, degree ${degreeText}, string ${n.stringNumber} fret ${n.fret}` : null,
    });

    // Solfege & Scale Degree labels aligned cleanly above the treble staff
    if (solfegeText) {
      g.appendChild(el('text', {
        x,
        y: solfegeY,
        class: `staff-solfege-text func-${n.func}`,
        'text-anchor': 'middle',
      }, solfegeText));
    }
    if (degreeText) {
      g.appendChild(el('text', {
        x,
        y: degreeY,
        class: `staff-degree-text func-${n.func}`,
        'text-anchor': 'middle',
      }, degreeText));
    }

    // Subtle vertical guide connecting staff note to TAB fret
    g.appendChild(el('line', {
      x1: x,
      y1: ny + 11,
      x2: x,
      y2: ty - 11,
      class: 'note-tab-guide',
    }));

    // Ledger lines below E4 (step <= -2)
    if (n.staffStep <= -2) {
      for (let st = -2; st >= n.staffStep; st -= 2) {
        const ly = staffY(st);
        g.appendChild(el('line', { x1: x - 16, y1: ly, x2: x + 16, y2: ly, class: 'ledger-line' }));
      }
    }
    // Ledger lines above F5 (step >= 10)
    if (n.staffStep >= 10) {
      for (let st = 10; st <= n.staffStep; st += 2) {
        const ly = staffY(st);
        g.appendChild(el('line', { x1: x - 16, y1: ly, x2: x + 16, y2: ly, class: 'ledger-line' }));
      }
    }

    // Active root halo ring on staff
    if (n.isActiveRoot) {
      g.appendChild(el('ellipse', {
        cx: x,
        cy: ny,
        rx: 13.5,
        ry: 9.5,
        class: 'staff-root-halo',
      }));
    }

    // Explicit accidental (e.g., raised 7th in Harmonic Minor) left of notehead
    if (n.needsExplicitAccidental && n.explicitAccidental) {
      g.appendChild(el('text', {
        x: x - 18,
        y: ny + 1,
        class: 'staff-note-accidental',
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
      }, n.explicitAccidental));
    }

    // Staff notehead (whole-note style matching the PDF, color-coded by harmonic function)
    g.appendChild(el('ellipse', {
      cx: x,
      cy: ny,
      rx: 9.5,
      ry: 6.4,
      class: 'staff-notehead',
    }));
    g.appendChild(el('ellipse', {
      cx: x,
      cy: ny,
      rx: 4.1,
      ry: 2.8,
      class: 'staff-notehead-inner',
    }));

    // Label above/below staff notehead with clean backdrop pill so it never clashes with staff lines
    let badgeText = n.display;
    if (labelMode === 'degrees') badgeText = n.degreeLabel;
    else if (labelMode === 'functions') badgeText = `${n.funcShort} · ${n.display}`;

    const labelY = ny <= staffTop + 10 ? ny + 21 : ny - 15;
    const labelW = Math.max(22, badgeText.length * 8.2 + 10);
    g.appendChild(el('rect', {
      x: x - labelW / 2,
      y: labelY - 11.5,
      width: labelW,
      height: 15.5,
      rx: 5,
      class: 'staff-label-bg',
    }));
    g.appendChild(el('text', {
      x,
      y: labelY,
      class: 'staff-note-label',
      'text-anchor': 'middle',
    }, badgeText));

    // TAB pill with subtle functional shape parity (tonic capsule, context rounded square, tendency crisp box)
    const tabRx = n.func === 'tonic' ? 10.5 : n.func === 'predominant' ? 5 : 2;
    g.appendChild(el('rect', {
      x: x - 15,
      y: ty - 10.5,
      width: 30,
      height: 21,
      rx: tabRx,
      class: 'tab-pill',
    }));
    g.appendChild(el('text', {
      x,
      y: ty + 4.5,
      class: 'tab-fret-text',
      'text-anchor': 'middle',
    }, String(n.fret)));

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

    notesLayer.appendChild(g);
  });

  svg.appendChild(notesLayer);
  return svg;
}
