/**
 * Pure-Code Top-Down Interactive SVG Drum Kit (TODO #57 Beta).
 * Zero external dependencies and zero image-generation credits required.
 *
 * Color-synced with `drum-notation-renderer.js`:
 *   - Kick:  Blue
 *   - Snare: Red
 *   - Hi-Hat / Crash / Ride: Gold / Amber
 *   - Toms:  Indigo / Slate
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

export const DRUM_KIT_PIECES = [
  { voice: 'crash', label: 'Crash', shortcut: 'C', cx: 148, cy: 84, r: 54, kind: 'cymbal', accent: '#fbbf24' },
  { voice: 'ride', label: 'Ride', shortcut: 'R', cx: 508, cy: 96, r: 60, kind: 'cymbal', accent: '#f59e0b' },
  { voice: 'hh', label: 'Hi-Hat', shortcut: 'H', cx: 112, cy: 196, r: 46, kind: 'cymbal', accent: '#fde047' },
  { voice: 'tom1', label: 'High Tom', shortcut: 'T', cx: 266, cy: 112, r: 42, kind: 'tom', accent: '#a5b4fc' },
  { voice: 'tom2', label: 'Mid Tom', shortcut: 'Y', cx: 374, cy: 112, r: 46, kind: 'tom', accent: '#818cf8' },
  { voice: 'kick', label: 'Kick', shortcut: 'Space', cx: 320, cy: 236, r: 58, kind: 'kick', accent: '#60a5fa' },
  { voice: 'snare', label: 'Snare', shortcut: 'F/J', cx: 224, cy: 222, r: 50, kind: 'snare', accent: '#f87171' },
  { voice: 'floor', label: 'Floor', shortcut: 'G', cx: 454, cy: 212, r: 52, kind: 'tom', accent: '#94a3b8' },
];

const _flashTimers = new WeakMap();

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Trigger a crisp hit-flash animation on a single drum/cymbal pad inside the rendered SVG.
 */
export function flashDrumKitPiece(svgEl, voice, durationMs = 150) {
  if (!svgEl || !voice || typeof svgEl.querySelector !== 'function') return;
  const pad = svgEl.querySelector(`[data-voice="${voice}"]`);
  if (!pad || !pad.classList) return;

  const prevTimer = _flashTimers.get(pad);
  if (prevTimer) clearTimeout(prevTimer);

  pad.classList.remove('is-hit');
  // Restart transition cleanly if re-triggered on consecutive 16th notes
  if (typeof pad.getBoundingClientRect === 'function') {
    void pad.getBoundingClientRect();
  }
  pad.classList.add('is-hit');

  const timer = setTimeout(() => {
    pad.classList.remove('is-hit');
    _flashTimers.delete(pad);
  }, durationMs);
  _flashTimers.set(pad, timer);
}

/**
 * Render an interactive top-down "drummer's-eye" SVG drum kit.
 * Works in browser (returns `<svg>` element with pointer/keyboard handlers) and Node (`asString: true`).
 */
export function renderDrumKitSVG(options = {}) {
  const { leftHanded = false, onHit = null, asString = false } = options;
  const viewW = 640;
  const viewH = 320;

  const parts = [];
  const raw = (s) => parts.push(s);

  raw(`<svg xmlns="${SVG_NS}" class="drums-kit-svg${leftHanded ? ' is-left-handed' : ''}" viewBox="0 0 ${viewW} ${viewH}" role="group" aria-label="Interactive top-down drum kit">`);
  raw(`<defs>
    <radialGradient id="dk-head-kick" cx="42%" cy="38%" r="65%">
      <stop offset="0%" stop-color="#1e3a5f"/>
      <stop offset="68%" stop-color="#0f2544"/>
      <stop offset="100%" stop-color="#091529"/>
    </radialGradient>
    <radialGradient id="dk-head-snare" cx="42%" cy="38%" r="65%">
      <stop offset="0%" stop-color="#fef2f2"/>
      <stop offset="55%" stop-color="#cbd5e1"/>
      <stop offset="100%" stop-color="#475569"/>
    </radialGradient>
    <radialGradient id="dk-head-tom" cx="42%" cy="38%" r="65%">
      <stop offset="0%" stop-color="#e2e8f0"/>
      <stop offset="60%" stop-color="#94a3b8"/>
      <stop offset="100%" stop-color="#334155"/>
    </radialGradient>
    <radialGradient id="dk-cymbal" cx="42%" cy="35%" r="68%">
      <stop offset="0%" stop-color="#fef08a"/>
      <stop offset="45%" stop-color="#d97706"/>
      <stop offset="82%" stop-color="#92400e"/>
      <stop offset="100%" stop-color="#78350f"/>
    </radialGradient>
  </defs>`);

  // Subtle floor mat halo behind the kit
  raw(`<ellipse cx="320" cy="176" rx="286" ry="132" class="drum-kit-mat"/>`);

  // Subtle stand lines from center toward cymbals/kick
  const ordered = DRUM_KIT_PIECES.map((p) => ({
    ...p,
    cx: leftHanded ? viewW - p.cx : p.cx,
  }));

  for (const p of ordered) {
    const fillId = p.kind === 'cymbal'
      ? 'url(#dk-cymbal)'
      : p.kind === 'kick'
        ? 'url(#dk-head-kick)'
        : p.kind === 'snare'
          ? 'url(#dk-head-snare)'
          : 'url(#dk-head-tom)';

    raw(`<g class="drum-pad drum-pad-${p.voice} drum-kind-${p.kind}" data-voice="${p.voice}" role="button" tabindex="0" aria-label="${escapeXml(`${p.label} (${p.shortcut})`)}" style="--pad-accent:${p.accent}">`);
    // Outer animated ripple ring
    raw(`<circle class="drum-pad-ripple" cx="${p.cx}" cy="${p.cy}" r="${p.r + 5}"/>`);
    // Outer rim / shell
    raw(`<circle class="drum-pad-rim" cx="${p.cx}" cy="${p.cy}" r="${p.r}"/>`);
    // Main drumhead or cymbal disc
    raw(`<circle class="drum-pad-head" cx="${p.cx}" cy="${p.cy}" r="${p.r - 4}" fill="${fillId}"/>`);

    if (p.kind === 'cymbal') {
      // Lathe groove rings + central bell
      raw(`<circle class="drum-cymbal-groove" cx="${p.cx}" cy="${p.cy}" r="${Math.round(p.r * 0.72)}"/>`);
      raw(`<circle class="drum-cymbal-groove" cx="${p.cx}" cy="${p.cy}" r="${Math.round(p.r * 0.48)}"/>`);
      raw(`<circle class="drum-cymbal-bell" cx="${p.cx}" cy="${p.cy}" r="${Math.round(p.r * 0.2)}"/>`);
      raw(`<circle class="drum-cymbal-nut" cx="${p.cx}" cy="${p.cy}" r="3.5"/>`);
    } else {
      // 8 lug dots around the rim
      const lugCount = p.kind === 'kick' ? 10 : 8;
      for (let i = 0; i < lugCount; i += 1) {
        const ang = (i * 2 * Math.PI) / lugCount;
        const lx = (p.cx + Math.cos(ang) * (p.r - 1.5)).toFixed(1);
        const ly = (p.cy + Math.sin(ang) * (p.r - 1.5)).toFixed(1);
        raw(`<circle class="drum-lug" cx="${lx}" cy="${ly}" r="2.1"/>`);
      }
      if (p.kind === 'kick') {
        // Beater / pedal indicator at bottom edge of kick
        raw(`<rect class="drum-kick-pedal" x="${p.cx - 8}" y="${p.cy + p.r - 14}" width="16" height="18" rx="4"/>`);
      }
    }

    // Label + keyboard shortcut hint
    const labelY = p.kind === 'cymbal' ? p.cy + p.r * 0.42 : p.cy - 2;
    const keyY = p.kind === 'cymbal' ? p.cy + p.r * 0.66 : p.cy + 14;
    raw(`<text class="drum-pad-label" x="${p.cx}" y="${labelY.toFixed(1)}" text-anchor="middle">${escapeXml(p.label)}</text>`);
    raw(`<text class="drum-pad-key" x="${p.cx}" y="${keyY.toFixed(1)}" text-anchor="middle">${escapeXml(p.shortcut)}</text>`);
    raw(`</g>`);
  }

  raw('</svg>');
  const markup = parts.join('');

  if (asString || typeof document === 'undefined' || !document.createElement) {
    return markup;
  }

  const wrap = document.createElement('div');
  wrap.innerHTML = markup;
  const svgEl = wrap.firstElementChild;
  if (!svgEl) return markup;

  const fire = (voice) => {
    flashDrumKitPiece(svgEl, voice);
    if (typeof onHit === 'function') onHit(voice);
  };

  svgEl.querySelectorAll?.('.drum-pad').forEach((pad) => {
    const voice = pad.getAttribute?.('data-voice');
    if (!voice) return;
    pad.addEventListener?.('pointerdown', (ev) => {
      ev.preventDefault?.();
      fire(voice);
    });
    pad.addEventListener?.('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault?.();
        fire(voice);
      }
    });
  });

  return svgEl;
}
