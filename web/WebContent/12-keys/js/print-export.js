/**
 * Print-Friendly single-key and full 12-key landscape PDF packet builder.
 */

import { KEYS, FUNCTION_META, getModeLegend, getKeyContext } from './music-theory.js?v=67';
import { getDiatonicChords, renderMiniChordSVG } from './chord-engine.js?v=67';
import { renderNotationSVG } from './notation-renderer.js?v=67';
import { renderFretboardSVG } from './fretboard-renderer.js?v=67';

function normalizePacketOptions(optionsOrCapo = {}, instrumentArg = 'guitar') {
  if (optionsOrCapo && typeof optionsOrCapo === 'object') {
    return {
      capo: optionsOrCapo.capo ?? 0,
      instrument: optionsOrCapo.instrument ?? 'guitar',
      colorRule: optionsOrCapo.colorRule ?? 'classic',
      modalColorHalo: Boolean(optionsOrCapo.modalColorHalo),
    };
  }
  return {
    capo: optionsOrCapo ?? 0,
    instrument: instrumentArg ?? 'guitar',
    colorRule: 'classic',
    modalColorHalo: false,
  };
}

function buildPrintPacket(
  focusMode = 'major',
  labelMode = 'notes',
  voicingStyle = 'triads',
  difficulty = 'beginner',
  optionsOrCapo = {},
  instrumentArg = 'guitar',
) {
  const {
    capo = 0,
    instrument = 'guitar',
    colorRule = 'classic',
    modalColorHalo = false,
  } = normalizePacketOptions(optionsOrCapo, instrumentArg);
  const mount = document.getElementById('print-packet');
  if (!mount) return;
  mount.innerHTML = '';

  const activeInstrument = ['bass', 'ukulele', 'mandolin', 'banjo', 'piano'].includes(instrument) ? instrument : 'guitar';
  const isBass = activeInstrument === 'bass';
  const isMandolin = activeInstrument === 'mandolin';
  const isBanjo = activeInstrument === 'banjo';
  const isUkulele = activeInstrument === 'ukulele';
  const isPiano = activeInstrument === 'piano';
  const safeCapo = isPiano ? 0 : Math.max(0, Math.min(7, Math.round(Number(capo) || 0)));
  const modeLegend = getModeLegend(focusMode, colorRule);

  KEYS.forEach((k, idx) => {
    const ctx = getKeyContext(k.id, focusMode, activeInstrument, { colorRule });
    const page = document.createElement('section');
    page.className = 'print-page';

    const header = document.createElement('div');
    header.className = 'print-page-header';
    const chords = getDiatonicChords(ctx, voicingStyle, {
      difficulty,
      capo: safeCapo,
      instrument: activeInstrument,
      colorRule,
    });
    const metaBadges = [
      isPiano ? 'Piano (2-Octave)' : (isBass ? '4-String Bass' : (isUkulele ? '4-String Ukulele' : (isMandolin ? '4-Course Mandolin' : (isBanjo ? '5-String Banjo (Open G)' : '')))),
      safeCapo > 0 ? `Capo ${safeCapo}` : '',
    ].filter(Boolean).join(' · ');
    header.innerHTML = `
      <div>
        <h2>${ctx.headline} <span class="print-sig">(${k.sigLabel}${metaBadges ? ` · ${metaBadges}` : ''})</span></h2>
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
    notationWrap.appendChild(renderNotationSVG(ctx, {
      labelMode,
      interactive: false,
      capo: safeCapo,
      instrument: activeInstrument,
      modalColorHalo,
    }));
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
    fretWrap.appendChild(renderFretboardSVG(ctx, {
      labelMode,
      interactive: false,
      hasFlowNeck: false,
      difficulty,
      capo: safeCapo,
      instrument: activeInstrument,
      modalColorHalo,
    }));
    page.appendChild(fretWrap);

    const footer = document.createElement('div');
    footer.className = 'print-page-footer';
    footer.innerHTML = `
      <span>Key Signature: <strong>${k.sigDescription}</strong>${safeCapo > 0 ? ` · Capo Fret <strong>${safeCapo}</strong>` : ''}</span>
      <span>12 Keys Interactive ${isBass ? 'Bass' : (isUkulele ? 'Ukulele' : (isMandolin ? 'Mandolin' : (isBanjo ? 'Banjo' : 'Guitar')))} Studio — Verified Functional Harmony Edition</span>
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

export function triggerPacketPrint(
  focusMode,
  labelMode,
  voicingStyle = 'triads',
  difficulty = 'beginner',
  optionsOrCapo = {},
  instrumentArg = 'guitar',
) {
  buildPrintPacket(focusMode, labelMode, voicingStyle, difficulty, optionsOrCapo, instrumentArg);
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
