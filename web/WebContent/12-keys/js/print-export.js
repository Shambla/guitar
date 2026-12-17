/**
 * Print-Friendly single-key and full 12-key landscape PDF packet builder.
 */

import { KEYS, FUNCTION_META, MODE_META, getKeyContext } from './music-theory.js';
import { getDiatonicChords, renderMiniChordSVG } from './chord-engine.js?v=8';
import { renderNotationSVG } from './notation-renderer.js?v=8';
import { renderFretboardSVG } from './fretboard-renderer.js?v=8';

function buildPrintPacket(focusMode = 'major', labelMode = 'notes', voicingStyle = 'triads', difficulty = 'intermediate') {
  const mount = document.getElementById('print-packet');
  if (!mount) return;
  mount.innerHTML = '';

  const modeLegend = (MODE_META[focusMode] || MODE_META.major).legend;

  KEYS.forEach((k, idx) => {
    const ctx = getKeyContext(k.id, focusMode);
    const page = document.createElement('section');
    page.className = 'print-page';

    const header = document.createElement('div');
    header.className = 'print-page-header';
    const chords = getDiatonicChords(ctx, voicingStyle, { difficulty });
    header.innerHTML = `
      <div>
        <h2>${ctx.headline} <span class="print-sig">(${k.sigLabel})</span></h2>
        ${k.enharmonicSubtitle ? `<p class="print-enharmonic">${k.enharmonicSubtitle}</p>` : ''}
      </div>
      <div class="print-legend-inline">
        <span class="leg-chip leg-tonic">● ${FUNCTION_META.tonic.label} (${modeLegend.tonic.deg})</span>
        <span class="leg-chip leg-predominant">■ ${FUNCTION_META.predominant.label} (${modeLegend.predominant.deg})</span>
        <span class="leg-chip leg-dominant">◆ ${FUNCTION_META.dominant.label} (${modeLegend.dominant.deg})</span>
        <span class="print-page-num">${idx + 1} / 12</span>
      </div>
    `;
    page.appendChild(header);

    const notationWrap = document.createElement('div');
    notationWrap.className = 'print-notation-wrap';
    notationWrap.appendChild(renderNotationSVG(ctx, { labelMode, interactive: false }));
    page.appendChild(notationWrap);

    const chordRow = document.createElement('div');
    chordRow.className = 'print-chord-row';
    chords.forEach((ch) => {
      const chip = document.createElement('div');
      chip.className = `print-chord-chip func-${ch.func}`;
      chip.innerHTML = `<div class="print-chord-title"><strong>${ch.roman}</strong> ${ch.symbol}</div>`;
      const mini = document.createElement('div');
      mini.className = 'print-mini-diagram';
      mini.appendChild(renderMiniChordSVG(ch));
      chip.appendChild(mini);
      chordRow.appendChild(chip);
    });
    page.appendChild(chordRow);

    const fretWrap = document.createElement('div');
    fretWrap.className = 'print-fret-wrap';
    fretWrap.appendChild(renderFretboardSVG(ctx, { labelMode, interactive: false, hasFlowNeck: false }));
    page.appendChild(fretWrap);

    const footer = document.createElement('div');
    footer.className = 'print-page-footer';
    footer.innerHTML = `
      <span>Key Signature: <strong>${k.sigDescription}</strong></span>
      <span>12 Keys Interactive Guitar Studio — Verified Functional Harmony Edition</span>
    `;
    page.appendChild(footer);

    mount.appendChild(page);
  });
}

export function triggerSingleKeyPrint() {
  document.body.classList.remove('print-mode-packet');
  document.body.classList.add('print-mode-single');
  const prevTheme = document.documentElement.getAttribute('data-theme');
  document.documentElement.setAttribute('data-theme', 'print');

  const cleanup = () => {
    document.body.classList.remove('print-mode-single');
    if (prevTheme) document.documentElement.setAttribute('data-theme', prevTheme);
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}

export function triggerPacketPrint(focusMode, labelMode, voicingStyle = 'triads', difficulty = 'intermediate') {
  buildPrintPacket(focusMode, labelMode, voicingStyle, difficulty);
  document.body.classList.remove('print-mode-single');
  document.body.classList.add('print-mode-packet');
  const prevTheme = document.documentElement.getAttribute('data-theme');
  document.documentElement.setAttribute('data-theme', 'print');

  const cleanup = () => {
    document.body.classList.remove('print-mode-packet');
    if (prevTheme) document.documentElement.setAttribute('data-theme', prevTheme);
    window.removeEventListener('afterprint', cleanup);
  };
  window.addEventListener('afterprint', cleanup);
  window.print();
}
