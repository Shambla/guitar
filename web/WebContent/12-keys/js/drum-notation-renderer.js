/**
 * Pure SVG 5-Line Percussion Staff Renderer (TODO #57 Beta).
 * Zero external dependencies and zero image credits required.
 *
 * Standard Drum Set Staff Mapping (4/4):
 *   - Kick (`kick`):         solid oval notehead in bottom space (space 1), stem down
 *   - Snare (`snare`/`rim`): solid oval notehead in 3rd space, stem up
 *   - Hi-Hat / Ride (`hh`/`ride`): `×` notehead above top line (line 5), stem up
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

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
 * Render an array of `{ bar, steps: [{ s, v, g }] }` measures as a multi-system SVG percussion score.
 * Works both in the browser (returns an `<svg>` element) and in Node (returns an SVG markup string when `asString: true` or no `document` exists).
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
    asString = false,
  } = options;
  const stepCount = Number(stepsPerBar) === 12 ? 12 : 16;
  const [tsTop, tsBot] = String(timeSig || '4/4').split('/');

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
  const topPad = title || bpm || hasSticking ? 54 : 34;
  const systemGap = 112;
  const viewH = topPad + systemCount * systemGap + 18;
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
    const hasBpm = Number.isFinite(Number(bpm)) && Number(bpm) > 0;
    const lx = hasBpm && title ? viewW - rightMargin - 196 : viewW - rightMargin - 122;
    addRaw('rect', { x: lx, y: 12, width: 16, height: 14, rx: 4, class: 'drum-sticking-pill', 'data-hand': 'R' });
    addRaw('text', { x: lx + 8, y: 23, 'text-anchor': 'middle', 'data-hand': 'R', class: 'drum-hand-legend-text' }, 'R');
    addRaw('text', { x: lx + 21, y: 23, class: 'drum-hand-legend-label' }, 'Right');
    addRaw('rect', { x: lx + 60, y: 12, width: 16, height: 14, rx: 4, class: 'drum-sticking-pill', 'data-hand': 'L' });
    addRaw('text', { x: lx + 68, y: 23, 'text-anchor': 'middle', 'data-hand': 'L', class: 'drum-hand-legend-text' }, 'L');
    addRaw('text', { x: lx + 81, y: 23, class: 'drum-hand-legend-label' }, 'Left');
  }

  for (let sys = 0; sys < systemCount; sys += 1) {
    const yTop = topPad + sys * systemGap;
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

    // Time signature on system 1 (4/4 or 6/8)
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
        const slotW = (barW - 18) / stepCount;
        const padLeft = 10;

        // Measure number
        addRaw('text', { x: bx + 4, y: yTop - 11, class: 'drum-bar-num' }, String(barNum));

        // Subtle beat guide ticks (4 beats for 16-step, 4 triplet groups for 12-step)
        const groupSize = stepCount === 12 ? 3 : 4;
        for (let beat = 0; beat < 4; beat += 1) {
          const gx = bx + padLeft + beat * groupSize * slotW;
          addRaw('line', {
            x1: gx,
            y1: yTop,
            x2: gx,
            y2: yTop + staffHeight,
            class: 'drum-beat-guide',
          });
          if (stepCount === 12) {
            addRaw('text', {
              x: gx + 1.5 * slotW,
              y: yTop - 22,
              'text-anchor': 'middle',
              class: 'drum-tuplet',
            }, '3');
          }
        }

        // Active audition step highlight
        if (activeBar === barNum && activeStep >= 0 && activeStep < stepCount) {
          const hx = bx + padLeft + activeStep * slotW;
          addRaw('rect', {
            x: hx - 3,
            y: yTop - 18,
            width: Math.max(8, slotW),
            height: staffHeight + 40,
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
          // Group by step slot so simultaneous voices share clean x alignment
          for (const hit of steps) {
            const s = Math.max(0, Math.min(stepCount - 1, Number(hit.s) || 0));
            const cx = bx + padLeft + (s + 0.5) * slotW;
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
              addRaw('line', {
                x1: cx - 4.2,
                y1: cy,
                x2: cx - 4.2,
                y2: cy + 20,
                class: 'drum-stem drum-stem-kick',
              });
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
                class: 'drum-notehead drum-note-snare',
              };
              if (snareHand) snareAttrs['data-hand'] = snareHand;
              addRaw('ellipse', snareAttrs);
              addRaw('line', {
                x1: cx + 4.1,
                y1: cy,
                x2: cx + 4.1,
                y2: cy - 22,
                class: 'drum-stem drum-stem-snare',
              });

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
                  x: cx + 4.1,
                  y: cy - 10,
                  'text-anchor': 'middle',
                  class: 'drum-buzz-mark',
                }, 'z');
              }
              if (hit.accent) {
                addRaw('text', {
                  x: cx + 1,
                  y: yTop - 10,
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
                    y: yTop + staffHeight + 17,
                    width: pillW,
                    height: 14,
                    rx: 4,
                    'data-hand': handKey,
                    class: 'drum-sticking-pill',
                  });
                }
                const stickingAttrs = {
                  x: cx,
                  y: yTop + staffHeight + 28,
                  'text-anchor': 'middle',
                  class: 'drum-sticking',
                };
                if (handKey) {
                  // Keep data-hand before class so existing regex assertions match class="drum-sticking">R</text>
                  addRaw('text', {
                    x: cx,
                    y: yTop + staffHeight + 28,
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
              addRaw('line', {
                x1: cx + 3.6,
                y1: cy,
                x2: cx + 3.6,
                y2: cy - 16,
                class: 'drum-stem drum-stem-hh',
              });
            }
          }
        }

        // Optional legacy rudiment sticking array (R / L)
        if (Array.isArray(sticking) && sticking.length >= stepCount) {
          for (let s = 0; s < stepCount; s += 1) {
            const ch = sticking[s];
            if (!ch) continue;
            const cx = bx + padLeft + (s + 0.5) * slotW;
            const handKey = String(ch).endsWith('L') ? 'L' : (String(ch).endsWith('R') ? 'R' : '');
            if (handKey) {
              const pillW = String(ch).length >= 2 ? 22 : 16;
              addRaw('rect', {
                x: cx - pillW / 2,
                y: yTop + staffHeight + 17,
                width: pillW,
                height: 14,
                rx: 4,
                'data-hand': handKey,
                class: 'drum-sticking-pill',
              });
              addRaw('text', {
                x: cx,
                y: yTop + staffHeight + 28,
                'text-anchor': 'middle',
                'data-hand': handKey,
                class: 'drum-sticking',
              }, ch);
            } else {
              addRaw('text', {
                x: cx,
                y: yTop + staffHeight + 28,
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
  // Fallback for ultra-minimal DOM mocks
  return makeEl(document, 'svg', { class: 'drums-sheet-svg', viewBox: `0 0 ${viewW} ${viewH}` });
}
