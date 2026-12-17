/**
 * Print-Friendly single-key and full 12-key landscape PDF packet builder.
 */

import { KEYS, FUNCTION_META, getKeyContext } from './music-theory.js';
import { getDiatonicChords } from './chord-engine.js';
import { renderNotationSVG } from './notation-renderer.js';
import { renderFretboardSVG } from './fretboard-renderer.js';

export function buildPrintPacket(focusMode = 'major', labelMode = 'notes', voicingStyle = 'triads') {
  const mount = document.getElementById('print-packet');
  if (!mount) return;
  mount.innerHTML = '';

  KEYS.forEach((k, idx) => {
    const ctx = getKeyContext(k.id, focusMode);
    const page = document.createElement('section');
    page.className = 'print-page';

    const header = document.createElement('div');
    header.className = 'print-page-header';
    const degKey = focusMode === 'harmonicMinor'
      ? 'harmonicMinorDegrees'
      : focusMode === 'minor'
        ? 'minorDegrees'
        : 'majorDegrees';
    const chords = getDiatonicChords(ctx, voicingStyle);
    header.innerHTML = `
      <div>
        <h2>${ctx.headline} <span class="print-sig">(${k.sigLabel})</span></h2>
        ${k.enharmonicSubtitle ? `<p class="print-enharmonic">${k.enharmonicSubtitle}</p>` : ''}
      </div>
      <div class="print-legend-inline">
        <span class="leg-chip leg-tonic">● ${FUNCTION_META.tonic.label} (${FUNCTION_META.tonic[degKey]})</span>
        <span class="leg-chip leg-predominant">■ ${FUNCTION_META.predominant.label} (${FUNCTION_META.predominant[degKey]})</span>
        <span class="leg-chip leg-dominant">◆ ${FUNCTION_META.dominant.label} (${FUNCTION_META.dominant[degKey]})</span>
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
    chordRow.innerHTML = chords
      .map((ch) => `<span class="print-chord-chip func-${ch.func}"><strong>${ch.roman}</strong> ${ch.symbol}</span>`)
      .join('');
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

export function triggerPacketPrint(focusMode, labelMode, voicingStyle = 'triads') {
  buildPrintPacket(focusMode, labelMode, voicingStyle);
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
