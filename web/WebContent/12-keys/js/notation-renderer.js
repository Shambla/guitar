/**
 * Interactive SVG renderer for Treble Clef Staff + 6-String Guitar TAB.
 * Synchronizes 1:1 with the fretboard and functional harmony color tokens.
 */

import {
  SHARP_SIG_STEPS,
  FLAT_SIG_STEPS,
  spellPitch,
  getWrittenStaffStep,
} from './music-theory.js?v=82';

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
  doubleHarmonicMajor: {
    solfege: ['Do', 'Ra', 'Mi', 'Fa', 'Sol', 'Ley', 'Ti', 'Do'],
    degrees: ['1', '♭2', '3', '4', '5', '♭6', '7', '8'],
  },
  pelog: {
    solfege: ['Do', 'Ra', 'Mey', 'Sol', 'Ley', 'Do'],
    degrees: ['1', '♭2', '♭3', '5', '♭6', '8'],
  },
  hirajoshi: {
    solfege: ['Do', 'Re', 'Mey', 'Sol', 'Ley', 'Do'],
    degrees: ['1', '2', '♭3', '5', '♭6', '8'],
  },
  sakura: {
    solfege: ['Do', 'Ra', 'Fa', 'Sol', 'Ley', 'Do'],
    degrees: ['1', '♭2', '4', '5', '♭6', '8'],
  },
  insen: {
    solfege: ['Do', 'Ra', 'Fa', 'Sol', 'Tey', 'Do'],
    degrees: ['1', '♭2', '4', '5', '♭7', '8'],
  },
  iwato: {
    solfege: ['Do', 'Ra', 'Fa', 'Se', 'Tey', 'Do'],
    degrees: ['1', '♭2', '4', '♭5', '♭7', '8'],
  },
  yo: {
    solfege: ['Do', 'Re', 'Fa', 'Sol', 'La', 'Do'],
    degrees: ['1', '2', '4', '5', '6', '8'],
  },
  ragaZeelaf: {
    solfege: ['Do', 'Mi', 'Fa', 'Sol', 'Ley', 'Do'],
    degrees: ['1', '3', '4', '5', '♭6', '8'],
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
    modalColorHalo = false,
  } = options;

  const isPiano = ctx?.instrument === 'piano';
  const width = 1120;
  const height = isPiano ? 182 : 286;
  const solfegeY = 21;
  const degreeY = 43;
  const staffTop = 80;
  const lineGap = 14;
  const stepY = lineGap / 2; // 7px per diatonic step
  const e4Y = staffTop + lineGap * 4; // 136 (bottom staff line)

  const staffY = (step) => e4Y - step * stepY;

  const tabStringCount = ctx.strings?.length || ((ctx.instrument === 'bass' || ctx.instrument === 'mandolin' || ctx.instrument === 'ukulele') ? 4 : (ctx.instrument === 'banjo' ? 5 : 6));
  const tabTop = tabStringCount === 4 ? 202 : (tabStringCount === 5 ? 200 : 198);
  const tabGap = tabStringCount === 4 ? 19 : (tabStringCount === 5 ? 15.5 : 13);
  const tabY = (stringNumber) => tabTop + (stringNumber - 1) * tabGap;

  const modeLabels = MODE_SOLFEGE_DEGREES[ctx.focusMode] || MODE_SOLFEGE_DEGREES.major;

  const svg = el('svg', {
    class: `notation-svg${isPiano ? ' is-piano-notation' : ''}`,
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': `${ctx.headline} treble staff${isPiano ? ' for piano' : ' and guitar tablature'}`,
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

  // TAB lines (6 for guitar, 4 for bass, omitted for piano)
  if (!isPiano) {
    const tabGroup = el('g', { class: 'tab-lines' });
    for (let s = 1; s <= tabStringCount; s += 1) {
      const y = tabY(s);
      tabGroup.appendChild(el('line', { x1: 24, y1: y, x2: width - 24, y2: y }));
    }
    tabGroup.appendChild(el('line', { x1: 24, y1: tabTop, x2: 24, y2: tabY(tabStringCount), class: 'barline' }));
    tabGroup.appendChild(el('line', { x1: width - 24, y1: tabTop, x2: width - 24, y2: tabY(tabStringCount), class: 'barline' }));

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
  }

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

    const showModalHalo = Boolean(modalColorHalo && n.isModalColorTone);
    const g = el('g', {
      class: `notation-item func-${n.func}${n.isActiveRoot ? ' is-root' : ''}${n.isRelativeRoot ? ' is-rel-root' : ''}${showModalHalo ? ' is-modal-color-tone' : ''}`,
      'data-seq-idx': idx,
      'data-midi': n.midi,
      'data-pc': n.pc,
      'data-string': n.stringNumber,
      'data-fret': n.fret,
      'data-func': n.func,
      'data-modal-color': showModalHalo ? 'true' : null,
      tabindex: interactive ? '0' : null,
      role: interactive ? 'button' : null,
      'aria-label': interactive ? `${n.display}, ${solfegeText}, degree ${degreeText}${showModalHalo ? ', signature modal color tone' : ''}, string ${n.stringNumber} fret ${n.fret}` : null,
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

    // Subtle vertical guide connecting staff note to TAB fret (fretted instruments only)
    if (!isPiano) {
      g.appendChild(el('line', {
        x1: x,
        y1: ny + 11,
        x2: x,
        y2: ty - 11,
        class: 'note-tab-guide',
      }));
    }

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
    } else if (showModalHalo) {
      g.appendChild(el('ellipse', {
        cx: x,
        cy: ny,
        rx: 14,
        ry: 10,
        class: 'staff-modal-color-halo',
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
    else if (labelMode === 'solfege') badgeText = modeLabels.solfege[idx] ?? n.display;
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

    // TAB pill with subtle functional shape parity (fretted instruments only)
    if (!isPiano) {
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
    }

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

// ============================================================================
// Rhythmic Multi-Bar ClipV1 Notation (Elaine Gould 4/4 Half-Bar Engraving Rules)
// ============================================================================

const STANDARD_DURATIONS = [4, 3, 2, 1.5, 1, 0.75, 0.5, 0.25];
const SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
const FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

function quantize16th(beats) {
  return Math.round(Number(beats) * 4) / 4;
}

function durationToNoteType(dur) {
  if (Math.abs(dur - 4) < 1e-4) return 'whole';
  if (Math.abs(dur - 3) < 1e-4) return 'dotted-half';
  if (Math.abs(dur - 2) < 1e-4) return 'half';
  if (Math.abs(dur - 1.5) < 1e-4) return 'dotted-quarter';
  if (Math.abs(dur - 1) < 1e-4) return 'quarter';
  if (Math.abs(dur - 0.75) < 1e-4) return 'dotted-eighth';
  if (Math.abs(dur - 0.5) < 1e-4) return 'eighth';
  return 'sixteenth';
}

function splitToStandardDurations(startBeat, dur) {
  const parts = [];
  let cursor = startBeat;
  let rem = dur;
  let guard = 0;
  while (rem > 1e-4 && guard < 32) {
    guard += 1;
    let chosen = 0.25;
    for (const candidate of STANDARD_DURATIONS) {
      if (candidate <= rem + 1e-4) {
        chosen = candidate;
        break;
      }
    }
    parts.push({ startBeat: Number(cursor.toFixed(4)), durationBeats: chosen });
    cursor += chosen;
    rem = quantize16th(rem - chosen);
  }
  return parts;
}

/**
 * Decompose ClipV1 notes into engravable rhythmic segments obeying:
 *   1. 16th-note (0.25 beat) quantization
 *   2. Automatic tied splits across barlines
 *   3. Elaine Gould 4/4 half-bar rule: never obscure beat 3 (localBeat === 2.0)
 *      with an untied note crossing 2.0 (except whole notes 0..4 and beat-1 dotted halves 0..3)
 *   4. Half-bar beam grouping (<= 0.5 beat notes beamed strictly within [0, 2) or [2, 4))
 *
 * @param {Array<{ id?: string, pitch: number, velocity?: number, startBeat: number, durationBeats: number, channel?: number }>} notes
 * @param {number} [beatsPerBar=4]
 * @returns {Array<object>}
 */
export function decomposeRhythmicNotes(notes, beatsPerBar = 4) {
  const bpb = Math.max(1, Math.min(16, Math.round(Number(beatsPerBar) || 4)));
  if (!Array.isArray(notes) || !notes.length) return [];

  const rawPieces = [];

  notes.forEach((src, srcIdx) => {
    if (!src || typeof src !== 'object') return;
    const qStart = Math.max(0, quantize16th(src.startBeat ?? 0));
    const qDur = Math.max(0.25, quantize16th(src.durationBeats ?? 1));
    const sourceId = src.id || `n${srcIdx + 1}`;

    // Step 1: Split across barlines
    const barSlices = [];
    let cursor = qStart;
    let remaining = qDur;
    let guard = 0;
    while (remaining > 1e-4 && guard < 128) {
      guard += 1;
      const barIndex = Math.floor(cursor / bpb);
      const barEnd = (barIndex + 1) * bpb;
      const take = quantize16th(Math.min(remaining, barEnd - cursor));
      if (take <= 0) break;
      barSlices.push({ barIndex, startBeat: cursor, durationBeats: take });
      cursor = quantize16th(cursor + take);
      remaining = quantize16th(remaining - take);
    }

    // Step 2: Inside each bar, enforce 4/4 half-bar rule & standard note values
    const finalSlices = [];
    for (const slice of barSlices) {
      const barStart = slice.barIndex * bpb;
      const localStart = quantize16th(slice.startBeat - barStart);
      const localEnd = quantize16th(localStart + slice.durationBeats);

      const isWholeException = bpb === 4 && localStart === 0 && Math.abs(slice.durationBeats - 4) < 1e-4;
      const isDottedHalfException = bpb === 4 && localStart === 0 && Math.abs(slice.durationBeats - 3) < 1e-4;
      const crossesHalfBar = bpb === 4 && localStart < 2 && localEnd > 2 && !isWholeException && !isDottedHalfException;

      if (crossesHalfBar) {
        const firstDur = quantize16th(2 - localStart);
        const secondDur = quantize16th(localEnd - 2);
        splitToStandardDurations(slice.startBeat, firstDur).forEach((p) => {
          finalSlices.push({ barIndex: slice.barIndex, ...p });
        });
        splitToStandardDurations(barStart + 2, secondDur).forEach((p) => {
          finalSlices.push({ barIndex: slice.barIndex, ...p });
        });
      } else {
        splitToStandardDurations(slice.startBeat, slice.durationBeats).forEach((p) => {
          finalSlices.push({ barIndex: slice.barIndex, ...p });
        });
      }
    }

    // Step 3: Annotate ties & half-bar metadata
    finalSlices.forEach((seg, idx) => {
      const barStart = seg.barIndex * bpb;
      const localBeat = Number(quantize16th(seg.startBeat - barStart).toFixed(4));
      const halfBar = bpb === 4 ? (localBeat < 2 ? 0 : 1) : Math.floor(localBeat);
      const noteType = durationToNoteType(seg.durationBeats);
      rawPieces.push({
        sourceId,
        segmentId: `${sourceId}_s${idx}`,
        pitch: Math.max(0, Math.min(127, Math.round(Number(src.pitch) || 60))),
        velocity: Math.max(1, Math.min(127, Math.round(Number(src.velocity) || 88))),
        channel: Number.isInteger(src.channel) ? src.channel : 0,
        startBeat: Number(seg.startBeat.toFixed(4)),
        durationBeats: seg.durationBeats,
        endBeat: Number((seg.startBeat + seg.durationBeats).toFixed(4)),
        barIndex: seg.barIndex,
        localBeat,
        halfBar,
        noteType,
        dotted: noteType.startsWith('dotted-'),
        beamable: seg.durationBeats <= 0.5 + 1e-4,
        tiedFromPrev: idx > 0,
        tiedToNext: idx < finalSlices.length - 1,
        beamGroupId: null,
      });
    });
  });

  // Sort chronologically then by pitch ascending
  rawPieces.sort((a, b) => (a.startBeat !== b.startBeat ? a.startBeat - b.startBeat : a.pitch - b.pitch));

  // Step 4: Group contiguous beamable onsets strictly within each (barIndex, halfBar)
  const onsetMap = new Map();
  for (const seg of rawPieces) {
    const key = `${seg.barIndex}:${seg.halfBar}:${seg.startBeat}`;
    if (!onsetMap.has(key)) {
      onsetMap.set(key, {
        barIndex: seg.barIndex,
        halfBar: seg.halfBar,
        startBeat: seg.startBeat,
        minDur: seg.durationBeats,
        allBeamable: seg.beamable,
        items: [],
      });
    }
    const bucket = onsetMap.get(key);
    bucket.items.push(seg);
    bucket.minDur = Math.min(bucket.minDur, seg.durationBeats);
    bucket.allBeamable = bucket.allBeamable && seg.beamable;
  }

  const onsets = [...onsetMap.values()].sort((a, b) => a.startBeat - b.startBeat);
  let beamCounter = 0;
  let run = [];

  const flushRun = () => {
    if (run.length >= 2) {
      beamCounter += 1;
      const groupId = `beam_${beamCounter}`;
      for (const onset of run) {
        for (const item of onset.items) {
          item.beamGroupId = groupId;
        }
      }
    }
    run = [];
  };

  for (const onset of onsets) {
    if (!onset.allBeamable) {
      flushRun();
      continue;
    }
    if (!run.length) {
      run.push(onset);
      continue;
    }
    const prev = run[run.length - 1];
    const sameHalfBar = prev.barIndex === onset.barIndex && prev.halfBar === onset.halfBar;
    const contiguous = Math.abs((prev.startBeat + prev.minDur) - onset.startBeat) <= 0.001;
    if (sameHalfBar && contiguous) {
      run.push(onset);
    } else {
      flushRun();
      run.push(onset);
    }
  }
  flushRun();

  return rawPieces;
}

function getKeySigAccidentalMap(keyInfo) {
  const map = new Map();
  const count = Math.max(0, Math.min(7, Number(keyInfo?.sigCount) || 0));
  if (keyInfo?.sigType === 'sharp') {
    for (let i = 0; i < count; i += 1) map.set(SHARP_ORDER[i], '♯');
  } else if (keyInfo?.sigType === 'flat') {
    for (let i = 0; i < count; i += 1) map.set(FLAT_ORDER[i], '♭');
  }
  return map;
}

function extractAccidentalGlyph(displayNote) {
  if (!displayNote || displayNote.length < 2) return '';
  const tail = displayNote.slice(1);
  if (tail.includes('𝄪')) return '𝄪';
  if (tail.includes('𝄫')) return '𝄫';
  if (tail.includes('♯') || tail.includes('#')) return '♯';
  if (tail.includes('♭') || tail.includes('b')) return '♭';
  return '';
}

/**
 * Render a multi-bar rhythmic treble-clef SVG for any ClipV1 object.
 * Stamps data-start-beat and data-end-beat on every engraved note group so playback
 * highlighting runs in-place without re-engraving per frame.
 *
 * @param {object} clip - ClipV1 object ({ notes, bpm, timeSignature, name })
 * @param {object} ctx - getKeyContext() object
 * @param {object} [options]
 */
export function renderClipNotationSVG(clip, ctx, options = {}) {
  const {
    interactive = true,
    onNoteClick = null,
    chordLabelsByBar = null,
    activeBeat = null,
    barsPerSystem = 4,
    doc = typeof document !== 'undefined' ? document : null,
  } = options;

  const makeEl = (tag, attrs = {}, text = null) => {
    const node = doc.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v !== undefined && v !== null) node.setAttribute(k, String(v));
    }
    if (text !== null) node.textContent = text;
    return node;
  };

  const ts = Array.isArray(clip?.timeSignature) ? clip.timeSignature : [4, 4];
  const beatsPerBar = Math.max(1, Math.min(16, Number(ts[0]) || 4));
  const beatUnit = Number(ts[1]) || 4;
  const segments = decomposeRhythmicNotes(clip?.notes || [], beatsPerBar);

  const maxBarIdx = segments.length
    ? Math.max(...segments.map((s) => s.barIndex))
    : 3;
  const totalBars = Math.max(1, maxBarIdx + 1);
  const perSystem = Math.max(1, Math.min(4, barsPerSystem));
  const systemCount = Math.ceil(totalBars / perSystem);

  const width = 1120;
  const systemHeight = 182;
  const topPad = 20;
  const height = topPad + systemCount * systemHeight + 16;
  const lineGap = 13;
  const stepY = lineGap / 2;

  const svg = makeEl('svg', {
    class: 'notation-svg clip-notation-svg',
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': `${clip?.name || ctx?.headline || 'Clip'} rhythmic treble staff notation`,
  });

  const { sigType = 'none', sigCount = 0 } = ctx?.key || {};
  const keySigMap = getKeySigAccidentalMap(ctx?.key);

  // Track coordinates of every segment by segmentId so we can draw curved ties accurately
  const segmentCoords = new Map();

  for (let sysIdx = 0; sysIdx < systemCount; sysIdx += 1) {
    const firstBar = sysIdx * perSystem;
    const barsInSys = Math.min(perSystem, totalBars - firstBar);
    const staffTop = topPad + sysIdx * systemHeight + 64;
    const e4Y = staffTop + lineGap * 4;
    const staffY = (step) => e4Y - step * stepY;

    // 5 staff lines
    const staffGroup = makeEl('g', { class: 'staff-lines' });
    for (let i = 0; i < 5; i += 1) {
      const y = staffTop + i * lineGap;
      staffGroup.appendChild(makeEl('line', { x1: 24, y1: y, x2: width - 24, y2: y }));
    }
    staffGroup.appendChild(makeEl('line', { x1: 24, y1: staffTop, x2: 24, y2: e4Y, class: 'barline' }));
    svg.appendChild(staffGroup);

    // Treble clef
    const clefGroup = makeEl('g', {
      class: 'treble-clef-group',
      transform: `translate(32, ${staffTop - 10}) scale(0.85)`,
    });
    clefGroup.appendChild(makeEl('path', {
      class: 'treble-clef-path',
      d: 'M18 76 C12 76 8 72 8 66 C8 60 13 56 18 57 C22 58 24 62 23 66 C22 70 18 72 15 71 C18 74 24 72 25 65 L20 14 C19 6 22 1 25 1 C29 1 32 7 30 15 C28 24 19 32 13 40 C8 47 7 56 13 62 C19 67 28 65 31 58 C34 51 30 43 22 42 C15 41 11 46 12 52 C13 56 17 58 20 57 C17 55 16 51 18 48 C20 46 24 47 26 51 C28 55 25 61 19 61 C12 61 9 53 12 45 C16 36 27 28 31 18 C34 10 31 2 25 2 C19 2 17 10 18 18 L24 67 C25 74 20 79 14 78',
    }));
    svg.appendChild(clefGroup);

    // Key signature
    let cursorLeft = 72;
    if (sigType !== 'none' && sigCount > 0) {
      const sigGroup = makeEl('g', { class: 'key-sig-group' });
      const steps = sigType === 'sharp' ? SHARP_SIG_STEPS : FLAT_SIG_STEPS;
      const glyph = sigType === 'sharp' ? '♯' : '♭';
      for (let i = 0; i < sigCount; i += 1) {
        const sx = cursorLeft + i * 11.5;
        const sy = staffY(steps[i]) + (sigType === 'flat' ? -1.5 : 0.5);
        sigGroup.appendChild(makeEl('text', {
          x: sx,
          y: sy,
          class: `sig-accidental sig-${sigType}`,
          'text-anchor': 'middle',
          'dominant-baseline': 'central',
        }, glyph));
      }
      svg.appendChild(sigGroup);
      cursorLeft += sigCount * 11.5 + 10;
    }

    // Time signature on first system
    if (sysIdx === 0) {
      const tsX = cursorLeft + 10;
      const tsGroup = makeEl('g', { class: 'clip-time-sig' });
      tsGroup.appendChild(makeEl('text', {
        x: tsX,
        y: staffTop + lineGap * 1.15,
        class: 'clip-time-sig-num',
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
      }, String(beatsPerBar)));
      tsGroup.appendChild(makeEl('text', {
        x: tsX,
        y: staffTop + lineGap * 3.05,
        class: 'clip-time-sig-num',
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
      }, String(beatUnit)));
      svg.appendChild(tsGroup);
      cursorLeft += 28;
    }

    const contentStartX = Math.max(118, cursorLeft + 10);
    const contentEndX = width - 24;
    const barWidth = (contentEndX - contentStartX) / barsInSys;

    const notesLayer = makeEl('g', { class: 'clip-notes-layer' });
    const beamsLayer = makeEl('g', { class: 'clip-beams-layer' });
    const tiesLayer = makeEl('g', { class: 'clip-ties-layer' });

    for (let localBar = 0; localBar < barsInSys; localBar += 1) {
      const barIdx = firstBar + localBar;
      const barLeft = contentStartX + localBar * barWidth;
      const barRight = barLeft + barWidth;
      const padLeft = 22;
      const padRight = 18;
      const usableW = Math.max(40, barWidth - padLeft - padRight);

      // Barline at right edge of bar (double barline on final bar)
      const isFinalBar = barIdx === totalBars - 1;
      if (isFinalBar) {
        staffGroup.appendChild(makeEl('line', {
          x1: barRight - 6, y1: staffTop, x2: barRight - 6, y2: e4Y, class: 'barline',
        }));
        staffGroup.appendChild(makeEl('line', {
          x1: barRight, y1: staffTop, x2: barRight, y2: e4Y, class: 'barline barline-final',
        }));
      } else {
        staffGroup.appendChild(makeEl('line', {
          x1: barRight, y1: staffTop, x2: barRight, y2: e4Y, class: 'barline',
        }));
      }

      // Measure number & optional chord label above bar (cleared above ledger lines)
      const barMetaGroup = makeEl('g', { class: 'clip-bar-header' });
      barMetaGroup.appendChild(makeEl('text', {
        x: barLeft + 8,
        y: staffTop - 38,
        class: 'clip-bar-num',
      }, String(barIdx + 1)));

      const barChordInfo = Array.isArray(chordLabelsByBar) ? chordLabelsByBar[barIdx] : null;
      if (barChordInfo) {
        const label = typeof barChordInfo === 'string'
          ? barChordInfo
          : `${barChordInfo.roman ? `${barChordInfo.roman} · ` : ''}${barChordInfo.symbol || ''}`;
        const funcCls = typeof barChordInfo === 'object' && barChordInfo?.func ? ` func-${barChordInfo.func}` : '';
        barMetaGroup.appendChild(makeEl('text', {
          x: barLeft + 28,
          y: staffTop - 36,
          class: `clip-bar-chord${funcCls}`,
        }, label));
      }
      svg.appendChild(barMetaGroup);

      // Gather segments in this bar & group by simultaneous onset (startBeat)
      const barSegs = segments.filter((s) => s.barIndex === barIdx);
      const colMap = new Map();
      for (const seg of barSegs) {
        const key = seg.startBeat;
        if (!colMap.has(key)) colMap.set(key, []);
        colMap.get(key).push(seg);
      }
      const columns = [...colMap.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([startBeat, items]) => ({ startBeat, items }));

      // Track accidentals active inside this measure (letter+octave -> accidental glyph)
      const measureAccidentals = new Map();
      const beamGeometry = new Map(); // beamGroupId -> [{ x, stemTipY, stemUp, isSixteenth }]

      // Precompute unified stem direction per beam group so beamed notes never clash up/down
      const beamStemUpMap = new Map();
      const beamStepAccum = new Map();
      for (const col of columns) {
        const bgId = col.items[0]?.beamGroupId;
        if (!bgId) continue;
        if (!beamStepAccum.has(bgId)) beamStepAccum.set(bgId, { sum: 0, count: 0 });
        const acc = beamStepAccum.get(bgId);
        for (const seg of col.items) {
          const sp = spellPitch(seg.pitch, ctx);
          acc.sum += getWrittenStaffStep(seg.pitch, sp.display);
          acc.count += 1;
        }
      }
      for (const [bgId, acc] of beamStepAccum.entries()) {
        beamStemUpMap.set(bgId, (acc.sum / Math.max(1, acc.count)) < 4);
      }

      for (const col of columns) {
        const localBeat = col.startBeat - barIdx * beatsPerBar;
        const cx = barLeft + padLeft + (localBeat / beatsPerBar) * usableW;
        const colDuration = Math.min(...col.items.map((i) => i.durationBeats));
        const colEndBeat = Number((col.startBeat + colDuration).toFixed(4));
        const colType = durationToNoteType(colDuration);
        const isWhole = colType === 'whole';
        const isOpenHead = colType === 'whole' || colType === 'half' || colType === 'dotted-half';
        const isDotted = colType.startsWith('dotted-');
        const beamGroupId = col.items[0]?.beamGroupId || null;

        // Spell each pitch & compute staff step
        const pitched = col.items.map((seg) => {
          const spelled = spellPitch(seg.pitch, ctx);
          const step = getWrittenStaffStep(seg.pitch, spelled.display);
          const pcInfo = ctx?.pcMap?.get(spelled.pc);
          const func = pcInfo?.func || 'predominant';
          return { seg, spelled, step, func };
        }).sort((a, b) => a.step - b.step);

        const avgStep = pitched.reduce((acc, p) => acc + p.step, 0) / Math.max(1, pitched.length);
        const stemUp = beamGroupId && beamStemUpMap.has(beamGroupId)
          ? beamStemUpMap.get(beamGroupId)
          : avgStep < 4;
        const minStep = pitched[0].step;
        const maxStep = pitched[pitched.length - 1].step;
        const isActiveNow = activeBeat !== null && activeBeat >= col.startBeat && activeBeat < colEndBeat;

        const g = makeEl('g', {
          class: `clip-note-group func-${pitched[0].func}${isActiveNow ? ' is-playing-beat' : ''}`,
          'data-start-beat': col.startBeat,
          'data-end-beat': colEndBeat,
          'data-bar': barIdx,
          'data-beam-group': beamGroupId || null,
          tabindex: interactive ? '0' : null,
          role: interactive ? 'button' : null,
        });

        // Ledger lines for lowest & highest note in the chord column
        if (minStep <= -2) {
          for (let st = -2; st >= minStep; st -= 2) {
            const ly = staffY(st);
            g.appendChild(makeEl('line', { x1: cx - 12, y1: ly, x2: cx + 12, y2: ly, class: 'ledger-line' }));
          }
        }
        if (maxStep >= 10) {
          for (let st = 10; st <= maxStep; st += 2) {
            const ly = staffY(st);
            g.appendChild(makeEl('line', { x1: cx - 12, y1: ly, x2: cx + 12, y2: ly, class: 'ledger-line' }));
          }
        }

        // Draw noteheads (offset by 11px if adjacent diatonic 2nd)
        let prevStep = -999;
        let prevShifted = false;
        pitched.forEach((p) => {
          const ny = staffY(p.step);
          const needsShift = (p.step - prevStep === 1) && !prevShifted;
          const nx = needsShift ? (stemUp ? cx + 10.5 : cx - 10.5) : cx;
          prevStep = p.step;
          prevShifted = needsShift;

          // Explicit accidental check against key signature & measure state
          const letter = p.spelled.display[0].toUpperCase();
          const curAcc = extractAccidentalGlyph(p.spelled.display);
          const stateKey = `${letter}${p.spelled.octave}`;
          const expectedAcc = measureAccidentals.has(stateKey)
            ? measureAccidentals.get(stateKey)
            : (keySigMap.get(letter) || '');
          if (curAcc !== expectedAcc) {
            const drawGlyph = curAcc || '♮';
            g.appendChild(makeEl('text', {
              x: nx - 14,
              y: ny + 0.5,
              class: 'staff-note-accidental clip-accidental',
              'text-anchor': 'middle',
              'dominant-baseline': 'central',
            }, drawGlyph));
            measureAccidentals.set(stateKey, curAcc);
          }

          g.appendChild(makeEl('ellipse', {
            cx: nx,
            cy: ny,
            rx: isWhole ? 7.8 : 6.4,
            ry: isWhole ? 5.2 : 4.7,
            transform: isWhole ? null : `rotate(-18 ${nx} ${ny})`,
            class: `clip-notehead func-${p.func}${isOpenHead ? ' is-open' : ' is-filled'}`,
          }));
          if (isOpenHead) {
            g.appendChild(makeEl('ellipse', {
              cx: nx,
              cy: ny,
              rx: isWhole ? 3.5 : 3.0,
              ry: isWhole ? 2.2 : 2.0,
              transform: isWhole ? null : `rotate(-18 ${nx} ${ny})`,
              class: 'staff-notehead-inner',
            }));
          }

          if (isDotted) {
            const dotY = p.step % 2 === 0 ? ny - 3.5 : ny;
            g.appendChild(makeEl('circle', {
              cx: nx + 11,
              cy: dotY,
              r: 2.1,
              class: 'clip-aug-dot',
            }));
          }

          segmentCoords.set(p.seg.segmentId, {
            x: nx,
            y: ny,
            stemUp,
            seg: p.seg,
          });
        });

        // Stems & flags (for everything shorter than whole note)
        if (!isWhole) {
          const stemX = stemUp ? cx + 5.8 : cx - 5.8;
          const anchorY = stemUp ? staffY(minStep) : staffY(maxStep);
          const furthestY = stemUp ? staffY(maxStep) : staffY(minStep);
          const stemLen = 32;
          const stemTipY = stemUp ? furthestY - stemLen : furthestY + stemLen;

          g.appendChild(makeEl('line', {
            x1: stemX,
            y1: anchorY,
            x2: stemX,
            y2: stemTipY,
            class: 'clip-stem',
          }));

          if (beamGroupId) {
            if (!beamGeometry.has(beamGroupId)) beamGeometry.set(beamGroupId, []);
            beamGeometry.get(beamGroupId).push({
              x: stemX,
              stemTipY,
              stemUp,
              isSixteenth: colType === 'sixteenth',
            });
          } else if (colType === 'eighth' || colType === 'sixteenth') {
            const dir = stemUp ? 1 : -1;
            g.appendChild(makeEl('path', {
              d: `M ${stemX} ${stemTipY} Q ${stemX + 10} ${stemTipY + dir * 7} ${stemX + 8} ${stemTipY + dir * 16}`,
              class: 'clip-flag',
            }));
            if (colType === 'sixteenth') {
              g.appendChild(makeEl('path', {
                d: `M ${stemX} ${stemTipY + dir * 6} Q ${stemX + 10} ${stemTipY + dir * 13} ${stemX + 8} ${stemTipY + dir * 22}`,
                class: 'clip-flag',
              }));
            }
          }
        }

        if (interactive && onNoteClick) {
          const trigger = () => onNoteClick({
            midis: pitched.map((p) => p.seg.pitch),
            startBeat: col.startBeat,
            durationBeats: colDuration,
            barIndex: barIdx,
          });
          g.addEventListener('click', trigger);
          g.addEventListener('keydown', (ev) => {
            if (ev.key === 'Enter' || ev.key === ' ') {
              ev.preventDefault();
              trigger();
            }
          });
        }

        notesLayer.appendChild(g);
      }

      // Draw horizontal beams strictly per half-bar beamGroupId
      for (const [groupId, pts] of beamGeometry.entries()) {
        if (pts.length < 2) continue;
        const firstPt = pts[0];
        const lastPt = pts[pts.length - 1];
        const stemUp = firstPt.stemUp;
        const beamY = stemUp
          ? Math.min(...pts.map((p) => p.stemTipY))
          : Math.max(...pts.map((p) => p.stemTipY));

        // Extend stems cleanly to the unified beam rail
        for (const pt of pts) {
          if (Math.abs(pt.stemTipY - beamY) > 0.5) {
            beamsLayer.appendChild(makeEl('line', {
              x1: pt.x, y1: pt.stemTipY, x2: pt.x, y2: beamY, class: 'clip-stem',
            }));
          }
        }
        beamsLayer.appendChild(makeEl('line', {
          x1: firstPt.x,
          y1: beamY,
          x2: lastPt.x,
          y2: beamY,
          class: 'clip-beam',
          'data-beam-group': groupId,
        }));

        // Secondary 16th beam for adjacent sixteenth notes
        const offsetY = stemUp ? 6 : -6;
        for (let i = 0; i < pts.length; i += 1) {
          if (!pts[i].isSixteenth) continue;
          const nextPt = pts[i + 1];
          if (nextPt && nextPt.isSixteenth) {
            beamsLayer.appendChild(makeEl('line', {
              x1: pts[i].x, y1: beamY + offsetY, x2: nextPt.x, y2: beamY + offsetY, class: 'clip-beam clip-beam-sub',
            }));
          } else if (i > 0 && !pts[i - 1].isSixteenth) {
            const stubX = i === pts.length - 1 ? pts[i].x - 9 : pts[i].x + 9;
            beamsLayer.appendChild(makeEl('line', {
              x1: pts[i].x, y1: beamY + offsetY, x2: stubX, y2: beamY + offsetY, class: 'clip-beam clip-beam-sub',
            }));
          }
        }
      }
    }

    svg.appendChild(notesLayer);
    svg.appendChild(beamsLayer);
    svg.appendChild(tiesLayer);

    // Draw curved ties for segments whose next tied piece is on this same system
    for (const seg of segments) {
      if (!seg.tiedToNext) continue;
      const fromCoord = segmentCoords.get(seg.segmentId);
      if (!fromCoord) continue;
      if (Math.floor(seg.barIndex / perSystem) !== sysIdx) continue;
      const nextIdx = Number(seg.segmentId.split('_s')[1]) + 1;
      const toCoord = segmentCoords.get(`${seg.sourceId}_s${nextIdx}`);
      if (!toCoord || Math.floor(toCoord.seg.barIndex / perSystem) !== sysIdx) continue;

      const curveDir = fromCoord.stemUp ? 1 : -1;
      const x1 = fromCoord.x + 6;
      const x2 = toCoord.x - 6;
      const y = fromCoord.y + curveDir * 5;
      const midX = (x1 + x2) / 2;
      const ctrlY = y + curveDir * 11;
      tiesLayer.appendChild(makeEl('path', {
        d: `M ${x1} ${y} Q ${midX} ${ctrlY} ${x2} ${y}`,
        class: 'clip-tie-arc',
      }));
    }
  }

  return svg;
}

/**
 * In-place SVG playhead highlight updater (zero SVG re-engraving per frame).
 */
export function updateClipNotationPlayhead(containerEl, currentBeat) {
  if (!containerEl) return;
  const active = Number.isFinite(currentBeat) && currentBeat >= 0;
  containerEl.querySelectorAll('.clip-note-group[data-start-beat]').forEach((el) => {
    if (!active) {
      el.classList.remove('is-playing-beat');
      return;
    }
    const start = Number(el.dataset.startBeat);
    const end = Number(el.dataset.endBeat);
    const hit = currentBeat >= start - 1e-4 && currentBeat < end - 1e-4;
    el.classList.toggle('is-playing-beat', hit);
  });
}
