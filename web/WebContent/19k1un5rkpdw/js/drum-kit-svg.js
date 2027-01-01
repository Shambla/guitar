/**
 * Photorealistic Overhead Studio Drum Kit with Aligned Interactive SVG Hit Zones.
 * Uses `./assets/drum-kit-studio.jpg` (16:9 warm tungsten Toontrack-inspired render)
 * layered under invisible SVG hit zones with velocity-sensitive glow/ripple feedback.
 *
 * Color-synced with `drum-notation-renderer.js`:
 *   - Kick:  Blue
 *   - Snare: Red
 *   - Hi-Hat / Crash / Ride: Gold / Amber
 *   - Toms:  Indigo / Slate
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const VIEW_W = 1600;
const VIEW_H = 900;

export const DRUM_KIT_IMAGE_SRC = './assets/drum-kit-studio.jpg';

export const DRUM_KIT_PIECES = [
  { voice: 'crash', label: 'Crash', shortcut: 'C', cx: 515, cy: 128, rx: 132, ry: 68, rot: -3, kind: 'cymbal', accent: '#fbbf24', labelDy: 86 },
  { voice: 'ride', label: 'Ride', shortcut: 'R', cx: 1185, cy: 175, rx: 162, ry: 98, rot: 3, kind: 'cymbal', accent: '#f59e0b', labelDy: 114 },
  { voice: 'tom1', label: 'High Tom', shortcut: 'T', cx: 695, cy: 268, rx: 90, ry: 60, kind: 'tom', accent: '#a5b4fc', labelDy: 78 },
  { voice: 'tom2', label: 'Mid Tom', shortcut: 'Y', cx: 912, cy: 268, rx: 100, ry: 65, kind: 'tom', accent: '#818cf8', labelDy: 82 },
  { voice: 'hh', label: 'Hi-Hat', shortcut: 'H', cx: 345, cy: 365, rx: 115, ry: 60, rot: -6, kind: 'cymbal', accent: '#fde047', labelDy: 78 },
  { voice: 'snare', label: 'Snare', shortcut: 'F/J', cx: 588, cy: 492, rx: 118, ry: 72, kind: 'snare', accent: '#f87171', labelDy: 92 },
  { voice: 'floor', label: 'Floor', shortcut: 'G', cx: 1094, cy: 528, rx: 130, ry: 85, kind: 'tom', accent: '#94a3b8', labelDy: 104 },
  { voice: 'kick', label: 'Kick', shortcut: 'Space/B', cx: 800, cy: 575, rx: 138, ry: 122, kind: 'kick', accent: '#60a5fa', labelDy: 0 },
];

const _flashTimers = new WeakMap();

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getVelocityTier(velocity) {
  if (velocity <= 45) return 'is-vel-soft';
  if (velocity <= 90) return 'is-vel-med';
  return 'is-vel-hard';
}

/**
 * Trigger a velocity-sensitive glow + ripple hit animation on a drum/cymbal pad.
 * @param {SVGElement} svgEl
 * @param {string} voice - kick | snare | tom1 | tom2 | floor | hh | crash | ride
 * @param {number} [durationMs=180]
 * @param {number} [velocity=100] - MIDI velocity 1..127
 */
export function flashDrumKitPiece(svgEl, voice, durationMs = 180, velocity = 100) {
  if (!svgEl || !voice || typeof svgEl.querySelector !== 'function') return;
  const pad = svgEl.querySelector(`[data-voice="${voice}"]`);
  if (!pad || !pad.classList) return;

  const prevTimer = _flashTimers.get(pad);
  if (prevTimer) clearTimeout(prevTimer);

  const vel = Math.max(1, Math.min(127, Number(velocity) || 100));
  const vNorm = vel / 127;
  const tier = getVelocityTier(vel);
  const isCymbal = pad.classList.contains('drum-kind-cymbal');
  const effectiveMs = isCymbal ? Math.round(durationMs + vNorm * 220) : Math.round(durationMs + vNorm * 90);

  if (pad.style?.setProperty) {
    pad.style.setProperty('--hit-opacity', (0.32 + vNorm * 0.68).toFixed(2));
    pad.style.setProperty('--hit-scale', (1.04 + vNorm * 0.16).toFixed(3));
    pad.style.setProperty('--hit-glow', `${Math.round(10 + vNorm * 26)}px`);
    pad.style.setProperty('--hit-stroke', `${(2.5 + vNorm * 4.5).toFixed(1)}px`);
  }

  pad.classList.remove('is-hit', 'is-vel-soft', 'is-vel-med', 'is-vel-hard');
  if (typeof pad.getBoundingClientRect === 'function') {
    void pad.getBoundingClientRect();
  }
  pad.classList.add('is-hit', tier);

  const timer = setTimeout(() => {
    pad.classList.remove('is-hit', 'is-vel-soft', 'is-vel-med', 'is-vel-hard');
    _flashTimers.delete(pad);
  }, effectiveMs);
  _flashTimers.set(pad, timer);
}

/**
 * Render the photorealistic studio drum kit with an aligned interactive SVG hit-zone overlay.
 * Works in browser (returns `<svg>` element with pointer/keyboard handlers) and Node (`asString: true`).
 */
export function renderDrumKitSVG(options = {}) {
  const { leftHanded = false, onHit = null, asString = false, imageSrc = DRUM_KIT_IMAGE_SRC } = options;
  const mx = (x) => (leftHanded ? VIEW_W - x : x);

  const parts = [];
  const raw = (s) => parts.push(s);

  raw(`<svg xmlns="${SVG_NS}" class="drums-kit-svg drums-kit-photo-svg${leftHanded ? ' is-left-handed' : ''}" viewBox="0 0 ${VIEW_W} ${VIEW_H}" role="group" aria-label="Interactive photorealistic studio drum kit">`);
  raw(`<defs>
    <radialGradient id="dk-hit-glow-soft" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#fff7ed" stop-opacity="0.55"/>
      <stop offset="48%" stop-color="#fbbf24" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/>
    </radialGradient>
    <filter id="dk-ripple-blur" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="4"/>
    </filter>
  </defs>`);

  // Photorealistic studio drum kit background image (mirrored in left-handed mode)
  const imgTransform = leftHanded ? ` transform="translate(${VIEW_W}, 0) scale(-1, 1)"` : '';
  raw(`<image href="${escapeXml(imageSrc)}" x="0" y="0" width="${VIEW_W}" height="${VIEW_H}" preserveAspectRatio="xMidYMid slice" class="drum-kit-photo"${imgTransform}/>`);

  const drawLabelPill = (cx, y, label, shortcut) => {
    const text = `${label} · ${shortcut}`;
    const w = Math.max(108, text.length * 8.6 + 26);
    raw(`<g class="drum-label-group" pointer-events="none">`);
    raw(`<rect x="${(cx - w / 2).toFixed(1)}" y="${(y - 16).toFixed(1)}" width="${w.toFixed(1)}" height="30" rx="15" class="drum-label-pill"/>`);
    raw(`<text x="${cx}" y="${(y + 4).toFixed(1)}" text-anchor="middle" class="drum-label-text">${escapeXml(text)}</text>`);
    raw(`</g>`);
  };

  // Interactive SVG hit zones aligned to each drumhead / cymbal surface
  for (const p0 of DRUM_KIT_PIECES) {
    const cx = mx(p0.cx);
    const cy = p0.cy;
    const rot = p0.rot ? (leftHanded ? -p0.rot : p0.rot) : 0;
    const transformAttr = rot ? ` transform="rotate(${rot} ${cx} ${cy})"` : '';

    raw(`<g class="drum-pad drum-pad-${p0.voice} drum-kind-${p0.kind}" data-voice="${p0.voice}" role="button" tabindex="0" aria-label="${escapeXml(`${p0.label} (${p0.shortcut})`)}" style="--pad-accent:${p0.accent}">`);
    raw(`<g${transformAttr}>`);
    // Outer velocity-sensitive ripple ring
    raw(`<ellipse class="drum-pad-ripple" cx="${cx}" cy="${cy}" rx="${p0.rx + 10}" ry="${p0.ry + 8}"/>`);
    // Soft warm strike halo (fades in on hit scaled by velocity)
    raw(`<ellipse class="drum-pad-flash" cx="${cx}" cy="${cy}" rx="${p0.rx}" ry="${p0.ry}" fill="url(#dk-hit-glow-soft)" filter="url(#dk-ripple-blur)"/>`);
    // Invisible hit zone & hover ring
    raw(`<ellipse class="drum-pad-hit" cx="${cx}" cy="${cy}" rx="${p0.rx}" ry="${p0.ry}"/>`);
    raw(`</g>`);
    drawLabelPill(cx, cy + (p0.labelDy || 0), p0.label, p0.shortcut);
    raw(`</g>`);
  }

  raw(`</svg>`);
  const markup = parts.join('');

  if (asString || typeof document === 'undefined') {
    return markup;
  }

  const wrap = document.createElement('div');
  wrap.innerHTML = markup;
  const svgEl = wrap.firstElementChild;
  if (!svgEl) return null;

  svgEl.querySelectorAll('.drum-pad').forEach((pad) => {
    const voice = pad.getAttribute('data-voice');
    const fire = (velocity = 100) => {
      flashDrumKitPiece(svgEl, voice, 180, velocity);
      onHit?.(voice, velocity);
    };
    pad.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      // Estimate velocity from distance to center of hit zone (center = harder)
      const hitEl = pad.querySelector('.drum-pad-hit');
      let vel = 105;
      if (hitEl && typeof hitEl.getBoundingClientRect === 'function') {
        const rect = hitEl.getBoundingClientRect();
        const nx = (ev.clientX - (rect.left + rect.width / 2)) / Math.max(1, rect.width / 2);
        const ny = (ev.clientY - (rect.top + rect.height / 2)) / Math.max(1, rect.height / 2);
        const dist = Math.min(1, Math.hypot(nx, ny));
        vel = Math.round(122 - dist * 58);
      }
      fire(vel);
    });
    pad.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        ev.stopPropagation();
        fire(ev.shiftKey ? 124 : 96);
      }
    });
  });

  return svgEl;
}
