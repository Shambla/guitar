/**
 * Pure SVG 5-Line Percussion Staff Renderer (TODO #57 Beta).
 * Zero external dependencies and zero image credits required.
 *
 * Supports:
 *   - Multi-meter beat groupings (4/4, 3/4, 5/4, 6/8, 7/8, 5/8, 12/8, plus triplet rudiments)
 *   - True rhythmic engraving: quarter, eighth, dotted-eighth, sixteenth, rests, beams & flags
 *   - Two-layer stem orientation: upper (hi-hat/ride/snare/rim, stem up) & lower (kick, stem down)
 *   - Accents (`>`) on kick, snare, and hi-hat; conservative ghost-note parentheses `(o)` on snare
 *   - Rudiment ornamentations: flams, drags, diddles, buzz rolls, and R/L sticking pills
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const DEFAULT_BEAT_GROUPS = {
  '4/4': [4, 4, 4, 4],
  '3/4': [4, 4, 4],
  '5/4': [4, 4, 4, 4, 4],
  '6/8': [6, 6],
  '7/8': [4, 4, 6],
  '5/8': [6, 4],
  '12/8': [6, 6, 6, 6],
};

function resolveBeatGroups(stepCount, timeSig, explicitGroups) {
  if (Array.isArray(explicitGroups) && explicitGroups.length) {
    return explicitGroups;
  }
  const ts = String(timeSig || '4/4');
  // Preserve triplet rudiment rendering (12 steps inside 4/4)
  if (stepCount === 12 && ts === '4/4') {
    return [3, 3, 3, 3];
  }
  const mapped = DEFAULT_BEAT_GROUPS[ts];
  if (mapped && mapped.reduce((a, b) => a + b, 0) === stepCount) {
    return mapped;
  }
  if (stepCount % 4 === 0) return Array(stepCount / 4).fill(4);
  if (stepCount % 3 === 0) return Array(stepCount / 3).fill(3);
  return [stepCount];
}

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function makeEl(doc, tag, attrs = {}, text = null) {
  const el = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (text !== null) el.textContent = String(text);
  return el;
}

/**
 * Draw a clean compact SVG rest glyph for an upper-voice gap (`dur` in 16th-note slots).
 */
function drawRestGlyph(addRaw, x, yCenter, dur) {
  if (dur >= 4) {
    // Stylized quarter rest squiggle
    addRaw('path', {
      d: `M ${x - 2} ${yCenter - 8} L ${x + 3} ${yCenter - 3} L ${x - 2} ${yCenter + 2} L ${x + 3} ${yCenter + 7} Q ${x - 1} ${yCenter + 5} ${x - 2} ${yCenter + 9}`,
      class: 'drum-rest-glyph drum-rest-quarter',
      fill: 'none',
    });
  } else if (dur >= 2) {
    // Eighth rest
    addRaw('circle', { cx: x - 2, cy: yCenter - 3, r: 1.9, class: 'drum-rest-glyph' });
    addRaw('path', {
      d: `M ${x - 0.5} ${yCenter - 2} Q ${x + 2.5} ${yCenter - 2} ${x + 3} ${yCenter - 5} L ${x - 1} ${yCenter + 7}`,
      class: 'drum-rest-glyph',
      fill: 'none',
    });
  } else {
    // Sixteenth rest (double hook)
    addRaw('circle', { cx: x - 2, cy: yCenter - 5, r: 1.6, class: 'drum-rest-glyph' });
    addRaw('circle', { cx: x - 3, cy: yCenter + 1, r: 1.6, class: 'drum-rest-glyph' });
    addRaw('path', {
      d: `M ${x - 0.8} ${yCenter - 4} Q ${x + 2} ${yCenter - 4} ${x + 3} ${yCenter - 7} L ${x - 0.5} ${yCenter + 8}`,
      class: 'drum-rest-glyph',
      fill: 'none',
    });
  }
}

/**
 * Draw curved flag(s) for an isolated short note (`dur <= 3`).
 */
function drawStemFlags(addRaw, x, yTip, dir, count) {
  for (let i = 0; i < count; i += 1) {
    const oy = yTip + (dir === 'up' ? i * 5.2 : -i * 5.2);
    if (dir === 'up') {
      addRaw('path', {
        d: `M ${x} ${oy} Q ${x + 6} ${oy + 3} ${x + 6.5} ${oy + 9}`,
        class: 'drum-flag',
        fill: 'none',
      });
    } else {
      addRaw('path', {
        d: `M ${x} ${oy} Q ${x + 6} ${oy - 3} ${x + 6.5} ${oy - 9}`,
        class: 'drum-flag',
        fill: 'none',
      });
    }
  }
}

/**
 * Render an array of `{ bar, steps: [{ s, v, g, accent?, ghost? }] }` measures
 * as a multi-system SVG percussion score.
 * Works both in the browser (returns an `<svg>` element) and in Node (`asString: true`).
 */
export function renderDrumSheetSVG(bars, options = {}) {
  const {
    title = '',
    bpm = null,
    barsPerLine = 4,
    activeBar = -1,
    activeStep = -1,
    maxBars = 16,
    sticking = [],
    stepsPerBar = 16,
    timeSig = '4/4',
    beatGroups = null,
    asString = false,
  } = options;
  const parsedSteps = Math.round(Number(stepsPerBar) || 16);
  const stepCount = Math.max(4, Math.min(32, parsedSteps));
  const [tsTop, tsBot] = String(timeSig || '4/4').split('/');
  const isTripletBar = stepCount === 12 && String(timeSig || '4/4') === '4/4';
  const groups = resolveBeatGroups(stepCount, timeSig, beatGroups);

  const safeBars = Array.isArray(bars) ? bars.slice(0, maxBars) : [];
  const hasSticking = (Array.isArray(sticking) && sticking.some(Boolean))
    || safeBars.some((b) => Array.isArray(b.steps) && b.steps.some((h) => h && (h.hand === 'R' || h.hand === 'L')));
  const perLine = Math.max(1, Math.min(4, Math.floor(barsPerLine) || 4));
  const systemCount = Math.max(1, Math.ceil(Math.max(1, safeBars.length) / perLine));

  const viewW = 920;
  const leftMargin = 26;
  const rightMargin = 22;
  const clefWidth = 62;
  const staffHeight = 40; // 5 lines, 10px spacing
  const lineGap = 10;
  const topPad = (title || bpm) && hasSticking ? 74 : (title || bpm || hasSticking ? 60 : 42);
  const systemGap = 122;
  const viewH = topPad + systemCount * systemGap + 20;
  const usableW = viewW - leftMargin - rightMargin - clefWidth;
  const barW = usableW / Math.min(perLine, Math.max(1, Math.min(safeBars.length || 1, perLine)));

  const parts = [];
  const addRaw = (tag, attrs = {}, text = null) => {
    const attrStr = Object.entries(attrs)
      .map(([k, v]) => ` ${k}="${escapeXml(v)}"`)
      .join('');
    if (text === null) {
      parts.push(`<${tag}${attrStr}/>`);
    } else {
      parts.push(`<${tag}${attrStr}>${escapeXml(text)}</${tag}>`);
    }
  };

  parts.push(`<svg xmlns="${SVG_NS}" class="drums-sheet-svg" viewBox="0 0 ${viewW} ${viewH}" role="img" aria-label="${escapeXml(title || 'Drum sheet music')}">`);

  // Header title / tempo marking
  if (title) {
    addRaw('text', {
      x: leftMargin,
      y: 24,
      class: 'drum-sheet-title',
    }, title);
  }
  if (Number.isFinite(Number(bpm)) && Number(bpm) > 0) {
    addRaw('text', {
      x: title ? viewW - rightMargin : leftMargin,
      y: 24,
      'text-anchor': title ? 'end' : 'start',
      class: 'drum-sheet-tempo',
    }, `♩ = ${Math.round(Number(bpm))}`);
  }
  if (hasSticking) {
    const hasTitleOrBpm = Boolean(title) || (Number.isFinite(Number(bpm)) && Number(bpm) > 0);
    const legendY = hasTitleOrBpm ? 34 : 12;
    const lx = hasTitleOrBpm ? leftMargin : viewW - rightMargin - 122;
    addRaw('rect', { x: lx, y: legendY, width: 16, height: 14, rx: 4, class: 'drum-sticking-pill', 'data-hand': 'R' });
    addRaw('text', { x: lx + 8, y: legendY + 11, 'text-anchor': 'middle', 'data-hand': 'R', class: 'drum-hand-legend-text' }, 'R');
    addRaw('text', { x: lx + 21, y: legendY + 11, class: 'drum-hand-legend-label' }, 'Right');
    addRaw('rect', { x: lx + 60, y: legendY, width: 16, height: 14, rx: 4, class: 'drum-sticking-pill', 'data-hand': 'L' });
    addRaw('text', { x: lx + 68, y: legendY + 11, 'text-anchor': 'middle', 'data-hand': 'L', class: 'drum-hand-legend-text' }, 'L');
    addRaw('text', { x: lx + 81, y: legendY + 11, class: 'drum-hand-legend-label' }, 'Left');
  }

  for (let sys = 0; sys < systemCount; sys += 1) {
    const yTop = topPad + sys * systemGap;
    const upperBeamY = yTop - 24;
    const lowerBeamY = yTop + staffHeight + 18;
    const sysBars = safeBars.slice(sys * perLine, sys * perLine + perLine);
    const cols = Math.max(1, sysBars.length || 1);
    const sysWidth = clefWidth + cols * barW;
    const xStart = leftMargin;
    const xEnd = xStart + sysWidth;

    // 5 staff lines
    for (let ln = 0; ln < 5; ln += 1) {
      const y = yTop + ln * lineGap;
      addRaw('line', {
        x1: xStart,
        y1: y,
        x2: xEnd,
        y2: y,
        class: 'drum-staff-line',
      });
    }

    // Left barline
    addRaw('line', { x1: xStart, y1: yTop, x2: xStart, y2: yTop + staffHeight, class: 'drum-barline' });

    // Percussion clef (neutral twin vertical bars)
    const clefX = xStart + 16;
    addRaw('rect', { x: clefX, y: yTop + 10, width: 4, height: 20, rx: 1, class: 'drum-clef' });
    addRaw('rect', { x: clefX + 8, y: yTop + 10, width: 4, height: 20, rx: 1, class: 'drum-clef' });

    // Time signature on system 1
    if (sys === 0) {
      addRaw('text', { x: xStart + 44, y: yTop + 17, 'text-anchor': 'middle', class: 'drum-timesig' }, tsTop || '4');
      addRaw('text', { x: xStart + 44, y: yTop + 37, 'text-anchor': 'middle', class: 'drum-timesig' }, tsBot || '4');
    }

    // Measures
    if (!sysBars.length) {
      const bx = xStart + clefWidth;
      addRaw('rect', { x: bx + barW * 0.5 - 8, y: yTop + lineGap + 1, width: 16, height: 5, class: 'drum-rest' });
      addRaw('line', { x1: bx + barW, y1: yTop, x2: bx + barW, y2: yTop + staffHeight, class: 'drum-barline' });
    } else {
      sysBars.forEach((barObj, colIdx) => {
        const bx = xStart + clefWidth + colIdx * barW;
        const barNum = barObj.bar ?? (sys * perLine + colIdx + 1);
        const padLeft = 10;
        const slotW = (barW - 18) / stepCount;
        const slotX = (s) => bx + padLeft + (s + 0.5) * slotW;

        // Measure number
        addRaw('text', { x: bx + 4, y: yTop - 34, class: 'drum-bar-num' }, String(barNum));

        // Beat group guide lines & optional triplet tuplet labels
        let gStart = 0;
        for (const gLen of groups) {
          const gx = bx + padLeft + gStart * slotW;
          addRaw('line', {
            x1: gx,
            y1: yTop,
            x2: gx,
            y2: yTop + staffHeight,
            class: 'drum-beat-guide',
          });
          if (isTripletBar) {
            addRaw('text', {
              x: gx + (gLen * 0.5) * slotW,
              y: yTop - 32,
              'text-anchor': 'middle',
              class: 'drum-tuplet',
            }, '3');
          }
          gStart += gLen;
        }

        // Active audition step highlight
        if (activeBar === barNum && activeStep >= 0 && activeStep < stepCount) {
          const hx = bx + padLeft + activeStep * slotW;
          addRaw('rect', {
            x: hx - 3,
            y: yTop - 32,
            width: Math.max(8, slotW),
            height: staffHeight + 60,
            rx: 4,
            class: 'drum-active-step',
          });
        }

        const steps = Array.isArray(barObj.steps) ? barObj.steps : [];
        if (!steps.length) {
          // Whole rest hanging beneath line 2
          addRaw('rect', {
            x: bx + barW * 0.5 - 8,
            y: yTop + lineGap + 1,
            width: 16,
            height: 5,
            class: 'drum-rest',
          });
        } else {
          // Separate hits into upper layer (hh/ride/snare/rim) and lower layer (kick)
          const upperBySlot = new Map();
          const lowerBySlot = new Map();
          for (const hit of steps) {
            if (!hit) continue;
            const s = Math.max(0, Math.min(stepCount - 1, Number(hit.s) || 0));
            if (hit.v === 'kick') {
              if (!lowerBySlot.has(s)) lowerBySlot.set(s, []);
              lowerBySlot.get(s).push(hit);
            } else if (hit.v === 'snare' || hit.v === 'rim' || hit.v === 'hh' || hit.v === 'ride') {
              if (!upperBySlot.has(s)) upperBySlot.set(s, []);
              upperBySlot.get(s).push(hit);
            }
          }

          const renderLayerRhythm = (layerMap, dir, beamY, stemClass) => {
            let groupOffset = 0;
            const secondaryOffset = dir === 'up' ? 4.5 : -4.5;
            const dotOffsetX = 9.0;

            for (const gLen of groups) {
              const gEnd = groupOffset + gLen;
              const slots = [];
              for (let s = groupOffset; s < gEnd; s += 1) {
                if (layerMap.has(s)) slots.push(s);
              }

              // Render leading/full-beat rests for upper layer only (so drum scores stay clean)
              if (dir === 'up') {
                if (!slots.length) {
                  const midX = bx + padLeft + (groupOffset + gLen * 0.5) * slotW;
                  drawRestGlyph(addRaw, midX, yTop + 1.8 * lineGap, gLen);
                } else if (slots[0] > groupOffset) {
                  const gap = slots[0] - groupOffset;
                  const rx = bx + padLeft + (groupOffset + gap * 0.5) * slotW;
                  drawRestGlyph(addRaw, rx, yTop + 1.8 * lineGap, gap);
                }
              }

              const events = slots.map((s, idx) => {
                const nextS = idx + 1 < slots.length ? slots[idx + 1] : gEnd;
                const dur = nextS - s;
                const cx = slotX(s);
                const sx = dir === 'up' ? cx + 4.0 : cx - 4.2;
                const isDotted = dur === 3 || dur === 6;
                const hits = layerMap.get(s) || [];
                const hasHH = hits.some((h) => h.v === 'hh' || h.v === 'ride');
                const hasSnare = hits.some((h) => h.v === 'snare' || h.v === 'rim');
                const stemStartY = dir === 'up'
                  ? (hasSnare ? yTop + 1.5 * lineGap : yTop - 5)
                  : yTop + 3.5 * lineGap;
                return { s, dur, cx, sx, isDotted, hits, hasHH, hasSnare, stemStartY };
              });

              // Draw stems, dots, noteheads
              for (const ev of events) {
                addRaw('line', {
                  x1: ev.sx,
                  y1: ev.stemStartY,
                  x2: ev.sx,
                  y2: beamY,
                  class: stemClass,
                });

                if (ev.isDotted) {
                  const dotY = dir === 'up'
                    ? (ev.hasHH ? yTop - 6 : yTop + 1.3 * lineGap)
                    : yTop + 3.3 * lineGap;
                  addRaw('circle', {
                    cx: ev.cx + dotOffsetX,
                    cy: dotY,
                    r: 1.9,
                    class: 'drum-aug-dot',
                  });
                }
              }

              // Beaming runs of consecutive short notes (dur <= 3) inside this beat group
              let i = 0;
              while (i < events.length) {
                if (events[i].dur > 3) {
                  i += 1;
                  continue;
                }
                let j = i;
                while (j + 1 < events.length && events[j + 1].dur <= 3) {
                  j += 1;
                }
                const run = events.slice(i, j + 1);
                if (run.length === 1) {
                  const flagCount = run[0].dur === 1 ? 2 : 1;
                  drawStemFlags(addRaw, run[0].sx, beamY, dir, flagCount);
                } else {
                  // Primary 8th-note beam across entire run
                  const x1 = run[0].sx;
                  const x2 = run[run.length - 1].sx;
                  addRaw('line', {
                    x1,
                    y1: beamY,
                    x2,
                    y2: beamY,
                    class: 'drum-beam drum-beam-primary',
                  });

                  // Secondary 16th-note beams & inward partial beamlets
                  const beam2Y = beamY + secondaryOffset;
                  for (let k = 0; k < run.length; k += 1) {
                    if (run[k].dur !== 1) continue;
                    const cur = run[k];
                    const next = k + 1 < run.length ? run[k + 1] : null;
                    const prev = k > 0 ? run[k - 1] : null;
                    if (next && next.dur === 1) {
                      addRaw('line', {
                        x1: cur.sx,
                        y1: beam2Y,
                        x2: next.sx,
                        y2: beam2Y,
                        class: 'drum-beam drum-beam-secondary',
                      });
                    } else if (!prev || prev.dur !== 1) {
                      // Isolated 16th (e.g. dotted-8th + 16th): crisp inward beamlet
                      const stubLen = Math.max(5.5, slotW * 0.45);
                      const dirSign = next ? 1 : -1;
                      addRaw('line', {
                        x1: cur.sx,
                        y1: beam2Y,
                        x2: cur.sx + dirSign * stubLen,
                        y2: beam2Y,
                        class: 'drum-beam drum-beam-secondary',
                      });
                    }
                  }
                }
                i = j + 1;
              }

              groupOffset = gEnd;
            }
          };

          renderLayerRhythm(upperBySlot, 'up', upperBeamY, 'drum-stem drum-stem-upper');
          renderLayerRhythm(lowerBySlot, 'down', lowerBeamY, 'drum-stem drum-stem-kick');

          // Draw noteheads, ornaments, accents, ghost parentheses, and sticking labels
          for (const hit of steps) {
            if (!hit) continue;
            const s = Math.max(0, Math.min(stepCount - 1, Number(hit.s) || 0));
            const cx = slotX(s);
            const v = hit.v;

            if (v === 'kick') {
              const cy = yTop + 3.5 * lineGap; // bottom space (space 1)
              addRaw('ellipse', {
                cx,
                cy,
                rx: 4.9,
                ry: 3.6,
                transform: `rotate(-18 ${cx} ${cy})`,
                class: 'drum-notehead drum-note-kick',
              });
              if (hit.accent) {
                addRaw('text', {
                  x: cx,
                  y: lowerBeamY + 13,
                  'text-anchor': 'middle',
                  class: 'drum-accent drum-accent-kick',
                }, '>');
              }
            } else if (v === 'snare' || v === 'rim') {
              const cy = yTop + 1.5 * lineGap; // 3rd space
              // Grace notes: flam (single slashed) or drag (double beamed)
              if (hit.grace === 'flam') {
                const gx = cx - 11;
                const gy = cy + 1;
                addRaw('ellipse', { cx: gx, cy: gy, rx: 2.7, ry: 2.0, class: 'drum-grace-note' });
                addRaw('line', { x1: gx + 2.4, y1: gy, x2: gx + 2.4, y2: gy - 11, class: 'drum-grace-stem' });
                addRaw('line', { x1: gx - 0.5, y1: gy - 5, x2: gx + 5.5, y2: gy - 10, class: 'drum-grace-stem' });
              } else if (hit.grace === 'drag') {
                const g1 = cx - 14;
                const g2 = cx - 9;
                const gy = cy + 1.5;
                addRaw('ellipse', { cx: g1, cy: gy, rx: 2.3, ry: 1.7, class: 'drum-grace-note' });
                addRaw('ellipse', { cx: g2, cy: gy, rx: 2.3, ry: 1.7, class: 'drum-grace-note' });
                addRaw('line', { x1: g1 + 2.1, y1: gy, x2: g1 + 2.1, y2: gy - 10, class: 'drum-grace-stem' });
                addRaw('line', { x1: g2 + 2.1, y1: gy, x2: g2 + 2.1, y2: gy - 10, class: 'drum-grace-stem' });
                addRaw('line', { x1: g1 + 2.1, y1: gy - 10, x2: g2 + 2.1, y2: gy - 10, class: 'drum-grace-beam' });
              }

              const snareHand = hit.hand === 'L' ? 'L' : (hit.hand === 'R' ? 'R' : '');
              const snareAttrs = {
                cx,
                cy,
                rx: 4.8,
                ry: 3.5,
                transform: `rotate(-18 ${cx} ${cy})`,
                class: hit.ghost ? 'drum-notehead drum-note-snare drum-note-ghost' : 'drum-notehead drum-note-snare',
              };
              if (snareHand) snareAttrs['data-hand'] = snareHand;
              addRaw('ellipse', snareAttrs);

              if (hit.ghost) {
                addRaw('text', { x: cx - 7.5, y: cy + 4, 'text-anchor': 'middle', class: 'drum-ghost-paren' }, '(');
                addRaw('text', { x: cx + 7.5, y: cy + 4, 'text-anchor': 'middle', class: 'drum-ghost-paren' }, ')');
              }

              // Diddle slash or buzz roll mark across stem
              if (hit.diddle) {
                addRaw('line', {
                  x1: cx + 0.5,
                  y1: cy - 10,
                  x2: cx + 7.7,
                  y2: cy - 15,
                  class: 'drum-diddle-slash',
                });
              }
              if (hit.buzz) {
                addRaw('text', {
                  x: cx + 4.0,
                  y: cy - 10,
                  'text-anchor': 'middle',
                  class: 'drum-buzz-mark',
                }, 'z');
              }
              if (hit.accent) {
                addRaw('text', {
                  x: cx + 1,
                  y: upperBeamY - 5,
                  'text-anchor': 'middle',
                  class: 'drum-accent',
                }, '>');
              }
              if (hit.hand) {
                const handLbl = hit.graceHand ? `${hit.graceHand}${hit.hand}` : hit.hand;
                const handKey = hit.hand === 'L' ? 'L' : (hit.hand === 'R' ? 'R' : '');
                if (handKey) {
                  const pillW = String(handLbl).length >= 2 ? 22 : 16;
                  addRaw('rect', {
                    x: cx - pillW / 2,
                    y: yTop + staffHeight + 24,
                    width: pillW,
                    height: 14,
                    rx: 4,
                    'data-hand': handKey,
                    class: 'drum-sticking-pill',
                  });
                }
                const stickingAttrs = {
                  x: cx,
                  y: yTop + staffHeight + 35,
                  'text-anchor': 'middle',
                  class: 'drum-sticking',
                };
                if (handKey) {
                  addRaw('text', {
                    x: cx,
                    y: yTop + staffHeight + 35,
                    'text-anchor': 'middle',
                    'data-hand': handKey,
                    class: 'drum-sticking',
                  }, handLbl);
                } else {
                  addRaw('text', stickingAttrs, handLbl);
                }
              }
            } else if (v === 'hh' || v === 'ride') {
              const cy = yTop - 5; // above top line
              addRaw('line', { x1: cx - 3.6, y1: cy - 3.6, x2: cx + 3.6, y2: cy + 3.6, class: 'drum-notehead-x' });
              addRaw('line', { x1: cx - 3.6, y1: cy + 3.6, x2: cx + 3.6, y2: cy - 3.6, class: 'drum-notehead-x' });
              if (hit.accent) {
                addRaw('text', {
                  x: cx + 1,
                  y: upperBeamY - 5,
                  'text-anchor': 'middle',
                  class: 'drum-accent drum-accent-hh',
                }, '>');
              }
            }
          }
        }

        // Optional legacy rudiment sticking array (R / L)
        if (Array.isArray(sticking) && sticking.length >= stepCount) {
          for (let s = 0; s < stepCount; s += 1) {
            const ch = sticking[s];
            if (!ch) continue;
            const cx = slotX(s);
            const handKey = String(ch).endsWith('L') ? 'L' : (String(ch).endsWith('R') ? 'R' : '');
            if (handKey) {
              const pillW = String(ch).length >= 2 ? 22 : 16;
              addRaw('rect', {
                x: cx - pillW / 2,
                y: yTop + staffHeight + 24,
                width: pillW,
                height: 14,
                rx: 4,
                'data-hand': handKey,
                class: 'drum-sticking-pill',
              });
              addRaw('text', {
                x: cx,
                y: yTop + staffHeight + 35,
                'text-anchor': 'middle',
                'data-hand': handKey,
                class: 'drum-sticking',
              }, ch);
            } else {
              addRaw('text', {
                x: cx,
                y: yTop + staffHeight + 35,
                'text-anchor': 'middle',
                class: 'drum-sticking',
              }, ch);
            }
          }
        }

        // Right measure barline
        const rightX = bx + barW;
        const isLastBar = sys * perLine + colIdx === safeBars.length - 1;
        addRaw('line', {
          x1: rightX,
          y1: yTop,
          x2: rightX,
          y2: yTop + staffHeight,
          class: isLastBar ? 'drum-barline drum-barline-final' : 'drum-barline',
        });
      });
    }
  }

  parts.push('</svg>');
  const markup = parts.join('');

  if (asString || typeof document === 'undefined' || !document.createElement) {
    return markup;
  }

  const wrap = document.createElement('div');
  wrap.innerHTML = markup;
  const svgEl = wrap.firstElementChild;
  if (svgEl) return svgEl;
  return makeEl(document, 'svg', { class: 'drums-sheet-svg', viewBox: `0 0 ${viewW} ${viewH}` });
}
