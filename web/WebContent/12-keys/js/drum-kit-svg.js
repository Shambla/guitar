/**
 * Pure-Code Realistic 3/4-Perspective Interactive SVG Drum Kit (TODO #57 Beta).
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
  { voice: 'kick', label: 'Kick', shortcut: 'Space/B', cx: 360, cy: 238, rx: 74, ry: 58, shellH: 0, kind: 'kick', accent: '#60a5fa' },
  { voice: 'floor', label: 'Floor', shortcut: 'G', cx: 508, cy: 234, rx: 56, ry: 32, shellH: 54, kind: 'tom', accent: '#94a3b8' },
  { voice: 'tom1', label: 'High Tom', shortcut: 'T', cx: 298, cy: 146, rx: 44, ry: 25, shellH: 38, kind: 'tom', accent: '#a5b4fc' },
  { voice: 'tom2', label: 'Mid Tom', shortcut: 'Y', cx: 422, cy: 146, rx: 48, ry: 27, shellH: 42, kind: 'tom', accent: '#818cf8' },
  { voice: 'snare', label: 'Snare', shortcut: 'F/J', cx: 218, cy: 242, rx: 54, ry: 30, shellH: 32, kind: 'snare', accent: '#f87171' },
  { voice: 'hh', label: 'Hi-Hat', shortcut: 'H', cx: 120, cy: 196, rx: 50, ry: 22, rot: -4, kind: 'cymbal', accent: '#fde047' },
  { voice: 'crash', label: 'Crash', shortcut: 'C', cx: 172, cy: 86, rx: 66, ry: 26, rot: -10, kind: 'cymbal', accent: '#fbbf24' },
  { voice: 'ride', label: 'Ride', shortcut: 'R', cx: 552, cy: 100, rx: 76, ry: 30, rot: 9, kind: 'cymbal', accent: '#f59e0b' },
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
export function flashDrumKitPiece(svgEl, voice, durationMs = 160) {
  if (!svgEl || !voice || typeof svgEl.querySelector !== 'function') return;
  const pad = svgEl.querySelector(`[data-voice="${voice}"]`);
  if (!pad || !pad.classList) return;

  const prevTimer = _flashTimers.get(pad);
  if (prevTimer) clearTimeout(prevTimer);

  pad.classList.remove('is-hit');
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
 * Render a realistic 3/4-perspective studio SVG drum kit.
 * Works in browser (returns `<svg>` element with pointer/keyboard handlers) and Node (`asString: true`).
 */
export function renderDrumKitSVG(options = {}) {
  const { leftHanded = false, onHit = null, asString = false } = options;
  const viewW = 720;
  const viewH = 390;
  const mx = (x) => (leftHanded ? viewW - x : x);

  const parts = [];
  const raw = (s) => parts.push(s);

  raw(`<svg xmlns="${SVG_NS}" class="drums-kit-svg${leftHanded ? ' is-left-handed' : ''}" viewBox="0 0 ${viewW} ${viewH}" role="group" aria-label="Interactive 3D studio drum kit">`);
  raw(`<defs>
    <linearGradient id="dk-rug" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#0b1120"/>
    </linearGradient>
    <linearGradient id="dk-shell-navy" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#071226"/>
      <stop offset="22%" stop-color="#1d3b6b"/>
      <stop offset="40%" stop-color="#335b96"/>
      <stop offset="56%" stop-color="#17325c"/>
      <stop offset="85%" stop-color="#0b1b36"/>
      <stop offset="100%" stop-color="#050c1a"/>
    </linearGradient>
    <linearGradient id="dk-shell-steel" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#334155"/>
      <stop offset="24%" stop-color="#cbd5e1"/>
      <stop offset="38%" stop-color="#f8fafc"/>
      <stop offset="58%" stop-color="#94a3b8"/>
      <stop offset="86%" stop-color="#475569"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <radialGradient id="dk-head-coated" cx="46%" cy="38%" r="64%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="58%" stop-color="#e7ecf2"/>
      <stop offset="88%" stop-color="#c3cdd9"/>
      <stop offset="100%" stop-color="#94a3b8"/>
    </radialGradient>
    <radialGradient id="dk-head-kick" cx="45%" cy="36%" r="66%">
      <stop offset="0%" stop-color="#223e68"/>
      <stop offset="55%" stop-color="#0f2342"/>
      <stop offset="100%" stop-color="#060e1d"/>
    </radialGradient>
    <linearGradient id="dk-wood-hoop" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#d6a76c"/>
      <stop offset="48%" stop-color="#8f5f2e"/>
      <stop offset="100%" stop-color="#4f3114"/>
    </linearGradient>
    <linearGradient id="dk-chrome" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#475569"/>
      <stop offset="35%" stop-color="#f1f5f9"/>
      <stop offset="65%" stop-color="#cbd5e1"/>
      <stop offset="100%" stop-color="#334155"/>
    </linearGradient>
    <radialGradient id="dk-cymbal" cx="42%" cy="34%" r="68%">
      <stop offset="0%" stop-color="#fef9c3"/>
      <stop offset="36%" stop-color="#f59e0b"/>
      <stop offset="72%" stop-color="#b45309"/>
      <stop offset="100%" stop-color="#78350f"/>
    </radialGradient>
    <radialGradient id="dk-cymbal-ride" cx="40%" cy="32%" r="70%">
      <stop offset="0%" stop-color="#fef08a"/>
      <stop offset="38%" stop-color="#d97706"/>
      <stop offset="78%" stop-color="#92400e"/>
      <stop offset="100%" stop-color="#5c2808"/>
    </radialGradient>
  </defs>`);

  // Layer 1: Woven stage rug & cast contact shadows
  raw(`<rect x="34" y="210" width="652" height="162" rx="28" class="drum-kit-rug"/>`);
  raw(`<rect x="46" y="220" width="628" height="142" rx="22" class="drum-kit-rug-stitch"/>`);
  raw(`<ellipse cx="${mx(360)}" cy="316" rx="108" ry="26" class="drum-shadow"/>`);
  raw(`<ellipse cx="${mx(508)}" cy="306" rx="70" ry="20" class="drum-shadow"/>`);
  raw(`<ellipse cx="${mx(218)}" cy="316" rx="64" ry="18" class="drum-shadow"/>`);
  raw(`<ellipse cx="${mx(120)}" cy="318" rx="44" ry="14" class="drum-shadow"/>`);
  raw(`<ellipse cx="${mx(172)}" cy="300" rx="42" ry="12" class="drum-shadow"/>`);
  raw(`<ellipse cx="${mx(552)}" cy="304" rx="46" ry="13" class="drum-shadow"/>`);

  // Layer 2: Chrome hardware, boom stands, tripod legs & spurs
  raw(`<g class="drum-hardware" stroke-linecap="round" stroke-linejoin="round">`);
  // Crash stand & tripod
  raw(`<line x1="${mx(172)}" y1="92" x2="${mx(172)}" y2="292" class="drum-stand-pipe"/>`);
  raw(`<path d="M ${mx(172)} 256 L ${mx(138)} 300 M ${mx(172)} 256 L ${mx(206)} 298 M ${mx(172)} 256 L ${mx(172)} 306" class="drum-stand-leg"/>`);
  // Ride boom stand & tripod
  raw(`<line x1="${mx(552)}" y1="106" x2="${mx(574)}" y2="286" class="drum-stand-pipe"/>`);
  raw(`<line x1="${mx(524)}" y1="112" x2="${mx(580)}" y2="128" class="drum-stand-pipe"/>`);
  raw(`<path d="M ${mx(574)} 254 L ${mx(536)} 304 M ${mx(574)} 254 L ${mx(610)} 298 M ${mx(574)} 254 L ${mx(574)} 308" class="drum-stand-leg"/>`);
  // Hi-hat stand, pull rod, tripod & footboard
  raw(`<line x1="${mx(120)}" y1="168" x2="${mx(120)}" y2="306" class="drum-stand-rod"/>`);
  raw(`<line x1="${mx(120)}" y1="216" x2="${mx(120)}" y2="306" class="drum-stand-pipe"/>`);
  raw(`<path d="M ${mx(120)} 274 L ${mx(84)} 318 M ${mx(120)} 274 L ${mx(156)} 316 M ${mx(120)} 274 L ${mx(120)} 324" class="drum-stand-leg"/>`);
  raw(`<polygon points="${mx(108)},310 ${mx(132)},310 ${mx(138)},344 ${mx(102)},344" class="drum-pedal-board"/>`);
  // Floor tom 3 chrome legs
  raw(`<path d="M ${mx(456)} 252 L ${mx(452)} 308 M ${mx(560)} 252 L ${mx(566)} 306 M ${mx(508)} 292 L ${mx(508)} 326" class="drum-stand-leg"/>`);
  // Bass drum spurs
  raw(`<path d="M ${mx(286)} 264 L ${mx(258)} 314 M ${mx(434)} 264 L ${mx(462)} 314" class="drum-stand-leg"/>`);
  // Snare stand tripod & basket
  raw(`<line x1="${mx(218)}" y1="274" x2="${mx(218)}" y2="310" class="drum-stand-pipe"/>`);
  raw(`<path d="M ${mx(218)} 288 L ${mx(182)} 318 M ${mx(218)} 288 L ${mx(254)} 318 M ${mx(218)} 288 L ${mx(218)} 324" class="drum-stand-leg"/>`);
  // Central bass-drum double-tom mount post
  raw(`<line x1="${mx(360)}" y1="184" x2="${mx(360)}" y2="152" class="drum-stand-pipe-thick"/>`);
  raw(`<path d="M ${mx(360)} 158 L ${mx(318)} 148 M ${mx(360)} 158 L ${mx(402)} 148" class="drum-stand-pipe"/>`);
  raw(`</g>`);

  const drawShell = (cx, cy, rx, ry, h, shellFill, lugCount) => {
    raw(`<path d="M ${cx - rx} ${cy} L ${cx - rx} ${cy + h} A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy + h} L ${cx + rx} ${cy} Z" fill="${shellFill}" class="drum-shell"/>`);
    // Bottom chrome hoop
    raw(`<path d="M ${cx - rx} ${cy + h - 4} A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy + h - 4} L ${cx + rx} ${cy + h + 2} A ${rx} ${ry} 0 0 1 ${cx - rx} ${cy + h + 2} Z" fill="url(#dk-chrome)" class="drum-hoop"/>`);
    // Subtle vertical shell highlight
    raw(`<rect x="${cx - rx * 0.42}" y="${cy + 6}" width="${rx * 0.2}" height="${Math.max(8, h - 10)}" rx="4" fill="#ffffff" opacity="0.12"/>`);
    // Visible tension rods & chrome lugs along front arc
    for (let i = 0; i < lugCount; i += 1) {
      const ang = (Math.PI * (i + 0.5)) / lugCount;
      const lx = cx - Math.cos(ang) * rx;
      const topY = cy + Math.sin(ang) * ry;
      const botY = topY + h;
      raw(`<line x1="${lx.toFixed(1)}" y1="${(topY + 2).toFixed(1)}" x2="${lx.toFixed(1)}" y2="${(botY - 2).toFixed(1)}" class="drum-tension-rod"/>`);
      raw(`<rect x="${(lx - 3).toFixed(1)}" y="${(topY + h * 0.36).toFixed(1)}" width="6" height="9" rx="2" class="drum-lug"/>`);
    }
  };

  const drawLabelPill = (cx, y, label, shortcut) => {
    const text = `${label} · ${shortcut}`;
    const w = Math.max(66, text.length * 6.4 + 14);
    raw(`<g class="drum-label-group" pointer-events="none">`);
    raw(`<rect x="${(cx - w / 2).toFixed(1)}" y="${(y - 10).toFixed(1)}" width="${w.toFixed(1)}" height="18" rx="9" class="drum-label-pill"/>`);
    raw(`<text x="${cx}" y="${(y + 2.5).toFixed(1)}" text-anchor="middle" class="drum-label-text">${escapeXml(text)}</text>`);
    raw(`</g>`);
  };

  // Layer 3 & 4: Painter's order interactive drums & cymbals
  for (const p0 of DRUM_KIT_PIECES) {
    const cx = mx(p0.cx);
    const cy = p0.cy;
    const rot = p0.rot ? (leftHanded ? -p0.rot : p0.rot) : 0;
    const transformAttr = rot ? ` transform="rotate(${rot} ${cx} ${cy})"` : '';

    raw(`<g class="drum-pad drum-pad-${p0.voice} drum-kind-${p0.kind}" data-voice="${p0.voice}" role="button" tabindex="0" aria-label="${escapeXml(`${p0.label} (${p0.shortcut})`)}" style="--pad-accent:${p0.accent}">`);

    if (p0.kind === 'kick') {
      // Back-shell depth arc behind bass drum hoop
      raw(`<ellipse cx="${cx}" cy="${cy - 8}" rx="${p0.rx + 4}" ry="${p0.ry + 4}" fill="url(#dk-shell-navy)" class="drum-shell"/>`);
      // Ripple ring
      raw(`<ellipse class="drum-pad-ripple" cx="${cx}" cy="${cy}" rx="${p0.rx + 10}" ry="${p0.ry + 10}"/>`);
      // Maple bass-drum hoop
      raw(`<ellipse cx="${cx}" cy="${cy}" rx="${p0.rx + 7}" ry="${p0.ry + 7}" fill="url(#dk-wood-hoop)" class="drum-kick-hoop"/>`);
      // Resonant/batter drum head
      raw(`<ellipse class="drum-pad-rim" cx="${cx}" cy="${cy}" rx="${p0.rx}" ry="${p0.ry}" fill="url(#dk-head-kick)"/>`);
      // Subtle internal concentric dampening ring & gloss arc
      raw(`<ellipse cx="${cx}" cy="${cy}" rx="${p0.rx - 10}" ry="${p0.ry - 9}" class="drum-kick-ring"/>`);
      raw(`<path d="M ${cx - 48} ${cy - 22} A 58 42 0 0 1 ${cx + 28} ${cy - 40}" class="drum-gloss-arc"/>`);
      // Mic port hole (offset to bottom-right / mirrored)
      const portX = mx(398);
      raw(`<circle cx="${portX}" cy="${cy + 16}" r="14" class="drum-kick-port"/>`);
      // 10 chrome claws/lugs around hoop
      for (let i = 0; i < 10; i += 1) {
        const ang = (Math.PI * 2 * i) / 10;
        const lx = cx + Math.cos(ang) * (p0.rx + 4);
        const ly = cy + Math.sin(ang) * (p0.ry + 4);
        raw(`<rect x="${(lx - 3.5).toFixed(1)}" y="${(ly - 3.5).toFixed(1)}" width="7" height="7" rx="2" class="drum-lug"/>`);
      }
      // Kick pedal & felt beater
      raw(`<g class="drum-kick-pedal-group">`);
      raw(`<polygon points="${cx - 14},${cy + p0.ry + 2} ${cx + 14},${cy + p0.ry + 2} ${cx + 20},${cy + p0.ry + 46} ${cx - 20},${cy + p0.ry + 46}" class="drum-pedal-board"/>`);
      raw(`<line x1="${cx}" y1="${cy + p0.ry + 8}" x2="${cx}" y2="${cy + 26}" class="drum-stand-rod"/>`);
      raw(`<ellipse cx="${cx}" cy="${cy + 22}" rx="9" ry="6" class="drum-beater"/>`);
      raw(`</g>`);
      drawLabelPill(cx, cy - 8, p0.label, p0.shortcut);
    } else if (p0.kind === 'tom' || p0.kind === 'snare') {
      const shellFill = p0.kind === 'snare' ? 'url(#dk-shell-steel)' : 'url(#dk-shell-navy)';
      const lugs = p0.kind === 'snare' ? 6 : 5;
      drawShell(cx, cy, p0.rx, p0.ry, p0.shellH, shellFill, lugs);
      if (p0.kind === 'snare') {
        // Side snare strainer throw-off lever
        const stX = leftHanded ? cx + p0.rx - 1 : cx - p0.rx - 6;
        raw(`<rect x="${stX}" y="${cy + 10}" width="7" height="14" rx="2" class="drum-strainer"/>`);
      }
      raw(`<ellipse class="drum-pad-ripple" cx="${cx}" cy="${cy}" rx="${p0.rx + 8}" ry="${p0.ry + 6}"/>`);
      // Chrome top hoop
      raw(`<ellipse cx="${cx}" cy="${cy + 2}" rx="${p0.rx + 3}" ry="${p0.ry + 3}" fill="url(#dk-chrome)" class="drum-hoop"/>`);
      // Foreshortened coated batter head
      raw(`<ellipse class="drum-pad-rim" cx="${cx}" cy="${cy}" rx="${p0.rx}" ry="${p0.ry}" fill="url(#dk-head-coated)"/>`);
      // Subtle center impact ring / stick wear
      raw(`<ellipse cx="${cx}" cy="${cy - 1}" rx="${Math.round(p0.rx * 0.34)}" ry="${Math.round(p0.ry * 0.32)}" class="drum-head-wear"/>`);
      drawLabelPill(cx, cy + p0.shellH + 18, p0.label, p0.shortcut);
    } else {
      // Cymbals (Hi-Hat double stack, Crash, Ride)
      const cymFill = p0.voice === 'ride' ? 'url(#dk-cymbal-ride)' : 'url(#dk-cymbal)';
      raw(`<g${transformAttr}>`);
      if (p0.voice === 'hh') {
        // Lower hi-hat cymbal for authentic 2-cymbal profile
        raw(`<ellipse cx="${cx}" cy="${cy + 6}" rx="${p0.rx}" ry="${p0.ry}" fill="url(#dk-cymbal-ride)" class="drum-cymbal-bottom"/>`);
      }
      raw(`<ellipse class="drum-pad-ripple" cx="${cx}" cy="${cy}" rx="${p0.rx + 9}" ry="${p0.ry + 7}"/>`);
      raw(`<ellipse class="drum-pad-rim" cx="${cx}" cy="${cy}" rx="${p0.rx}" ry="${p0.ry}" fill="${cymFill}"/>`);
      // Concentric lathe grooves
      raw(`<ellipse cx="${cx}" cy="${cy}" rx="${Math.round(p0.rx * 0.80)}" ry="${Math.round(p0.ry * 0.80)}" class="drum-cymbal-groove"/>`);
      raw(`<ellipse cx="${cx}" cy="${cy}" rx="${Math.round(p0.rx * 0.60)}" ry="${Math.round(p0.ry * 0.60)}" class="drum-cymbal-groove"/>`);
      // Specular metallic sheen wedge
      raw(`<path d="M ${cx} ${cy} L ${cx - p0.rx * 0.72} ${cy - p0.ry * 0.55} A ${p0.rx} ${p0.ry} 0 0 1 ${cx - p0.rx * 0.12} ${cy - p0.ry * 0.96} Z" fill="#ffffff" opacity="0.22"/>`);
      // Raised cymbal bell dome + felt + wingnut/clutch
      const bellRx = Math.round(p0.rx * 0.24);
      const bellRy = Math.round(p0.ry * 0.34);
      raw(`<ellipse cx="${cx}" cy="${cy - 2}" rx="${bellRx}" ry="${bellRy}" class="drum-cymbal-bell"/>`);
      raw(`<circle cx="${cx}" cy="${cy - 3}" r="4.2" class="drum-cymbal-nut"/>`);
      raw(`</g>`);
      drawLabelPill(cx, cy + p0.ry + 12, p0.label, p0.shortcut);
    }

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
    const fire = () => {
      flashDrumKitPiece(svgEl, voice);
      onHit?.(voice);
    };
    pad.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      fire();
    });
    pad.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        ev.stopPropagation();
        fire();
      }
    });
  });

  return svgEl;
}
