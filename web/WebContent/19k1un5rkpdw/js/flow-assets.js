/**
 * Google Flow + Nano Banana 3 Layer Manager, 2.5D Pointer Parallax, and Fret Calibrator.
 *
 * Auto-detects dropped WebP/PNG assets in assets/flow/:
 *   - neon-stage-bg.webp         (z-scene)
 *   - neon-neck-layer.webp       (z-mid in Neon mode)
 *   - neon-foreground-frame.webp (z-near in Neon mode)
 *   - wood-neck-layer.webp       (z-mid in Print-Friendly / Wood mode)
 */

const STORAGE_KEY = '12keys_flow_calibration_v1';

export const FLOW_SLOTS = [
  {
    id: 'neonStageBg',
    filename: 'neon-stage-bg.webp',
    path: './assets/flow/neon-stage-bg.webp',
    fallbackPath: './assets/flow/neon-stage-bg.png',
    title: 'Neon Studio 4K Backdrop (z-scene)',
    prompt:
      'Ultra-clean 4K dark midnight synthwave recording studio backdrop, deep obsidian indigo atmosphere with subtle horizontal electric-blue and magenta-violet neon light beams along the lower third, soft out-of-focus studio bokeh in the far corners, wide calm dark empty center negative space with smooth gradient falloff for high-contrast UI readability, cinematic studio lighting, no text, no letters, no numbers, no guitar, no logos.',
  },
  {
    id: 'neonNeck',
    filename: 'neon-neck-layer.webp',
    path: './assets/flow/neon-neck-layer.webp',
    fallbackPath: './assets/flow/neon-neck-layer.png',
    title: 'Transparent Neon Guitar Neck (z-mid)',
    prompt:
      'Straight-on orthographic flat-lay close-up of a sleek modern electric guitar headstock on the far left flowing horizontally into a dark satin ebony 12-fret guitar neck extending straight to the right edge, crisp electric cyan-blue and subtle magenta neon rim-lighting tracing the outer contour of the headstock and neck binding, minimalist dark fretboard wood with faint metallic fret wire sheen, isolated cleanly on a pure transparent background, zero perspective distortion, perfectly horizontal, no text, no note letters, no numbers, no dots, no hands.',
  },
  {
    id: 'neonForeground',
    filename: 'neon-foreground-frame.webp',
    path: './assets/flow/neon-foreground-frame.webp',
    fallbackPath: './assets/flow/neon-foreground-frame.png',
    title: 'Near-Lens Foreground Frame (z-near)',
    prompt:
      'Shallow depth-of-field foreground framing elements along the extreme bottom-left and top-right corners only: soft glowing braided guitar cable curve and warm out-of-focus studio tube-amp corner edge with subtle blue and amber light bokeh, 85% completely empty pure transparent center so nothing blocks the middle of the frame, isolated cleanly on transparent background, no text, no logos.',
  },
  {
    id: 'woodNeck',
    filename: 'wood-neck-layer.webp',
    path: './assets/flow/wood-neck-layer.webp',
    fallbackPath: './assets/flow/wood-neck-layer.png',
    title: 'Transparent Wood Guitar Neck (Print/Wood)',
    prompt:
      'Straight-on orthographic flat-lay close-up of a handcrafted acoustic-electric guitar maple headstock on the far left flowing horizontally into a warm satin rosewood 12-fret fingerboard extending straight to the right edge, soft natural luthier daylight studio lighting, subtle natural wood grain and clean silver fret sheen, isolated cleanly on a pure transparent background, perfectly horizontal with zero perspective tilt, no text, no note letters, no numbers, no hands.',
  },
];

const KNOWN_SLOT_IDS = new Set(FLOW_SLOTS.map((slot) => slot.id));

const DEFAULT_CAL = {
  offsetX: 0,
  offsetY: 0,
  scaleX: 100,
  scaleY: 100,
  opacity: 96,
};

export class FlowAssetManager {
  constructor(onChange) {
    this.onChange = onChange;
    this.loadedUrls = {
      neonStageBg: null,
      neonNeck: null,
      neonForeground: null,
      woodNeck: null,
    };
    this.calibration = this.loadCalibration();
    this.initParallax();
  }

  loadCalibration() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_CAL };
      return { ...DEFAULT_CAL, ...JSON.parse(raw) };
    } catch {
      return { ...DEFAULT_CAL };
    }
  }

  saveCalibration() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.calibration));
    } catch {
      // ignore storage quota errors
    }
  }

  resetCalibration() {
    this.calibration = { ...DEFAULT_CAL };
    this.saveCalibration();
    this.applyCalibrationToDOM();
  }

  updateCalibration(patch) {
    this.calibration = { ...this.calibration, ...patch };
    this.saveCalibration();
    this.applyCalibrationToDOM();
  }

  applyCalibrationToDOM() {
    const root = document.documentElement;
    root.style.setProperty('--neck-offset-x', `${this.calibration.offsetX}px`);
    root.style.setProperty('--neck-offset-y', `${this.calibration.offsetY}px`);
    root.style.setProperty('--neck-scale-x', `${this.calibration.scaleX / 100}`);
    root.style.setProperty('--neck-scale-y', `${this.calibration.scaleY / 100}`);
    root.style.setProperty('--neck-art-opacity', `${this.calibration.opacity / 100}`);
  }

  probeImage(url) {
    return new Promise((resolve) => {
      const busted = `${url}?t=${Date.now()}`;
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth > 0 ? busted : null);
      img.onerror = () => resolve(null);
      img.src = busted;
    });
  }

  async probeSlot(slot) {
    const webpUrl = await this.probeImage(slot.path);
    if (webpUrl) return webpUrl;
    if (slot.fallbackPath && slot.fallbackPath !== slot.path) {
      return this.probeImage(slot.fallbackPath);
    }
    return null;
  }

  async detectDiskAssets(forceScanAll = false) {
    const resolvedFromManifest = new Set();
    let manifestLoaded = false;

    try {
      const res = await fetch(`./assets/flow/manifest.json?t=${Date.now()}`, { cache: 'no-store' });
      if (res.ok) {
        const manifest = await res.json();
        manifestLoaded = true;
        const entries = Object.entries(manifest || {}).filter(([id]) => KNOWN_SLOT_IDS.has(id));
        await Promise.all(
          entries.map(async ([id, url]) => {
            if (!url || this.loadedUrls[id]?.startsWith('blob:')) return;
            const okUrl = await this.probeImage(url);
            if (okUrl) {
              this.loadedUrls[id] = okUrl;
              resolvedFromManifest.add(id);
            }
          })
        );
      }
    } catch {
      // fallback to direct slot scan if manifest missing
    }

    if (forceScanAll || !manifestLoaded) {
      const remainingSlots = FLOW_SLOTS.filter(
        (slot) => !resolvedFromManifest.has(slot.id) && !this.loadedUrls[slot.id]?.startsWith('blob:')
      );
      const results = await Promise.all(
        remainingSlots.map(async (slot) => [slot.id, await this.probeSlot(slot)])
      );
      for (const [id, okUrl] of results) {
        if (okUrl) {
          this.loadedUrls[id] = okUrl;
        }
      }
    }

    this.applyAssetsToDOM();
    if (this.onChange) this.onChange();
  }

  setLocalPreviewFile(slotId, file) {
    if (!file) return;
    if (this.loadedUrls[slotId]?.startsWith('blob:')) {
      URL.revokeObjectURL(this.loadedUrls[slotId]);
    }
    this.loadedUrls[slotId] = URL.createObjectURL(file);
    this.applyAssetsToDOM();
    if (this.onChange) this.onChange();
  }

  hasActiveNeck(theme) {
    return theme === 'print' ? Boolean(this.loadedUrls.woodNeck) : Boolean(this.loadedUrls.neonNeck);
  }

  applyAssetsToDOM() {
    const bgImg = document.getElementById('flow-bg-img');
    const fgImg = document.getElementById('flow-fg-img');
    const neonNeckImg = document.getElementById('flow-neon-neck-img');
    const woodNeckImg = document.getElementById('flow-wood-neck-img');

    if (bgImg) {
      if (this.loadedUrls.neonStageBg) {
        bgImg.src = this.loadedUrls.neonStageBg;
        bgImg.classList.add('is-loaded');
        document.body.classList.add('has-flow-bg');
      } else {
        bgImg.classList.remove('is-loaded');
        document.body.classList.remove('has-flow-bg');
      }
    }
    if (fgImg) {
      if (this.loadedUrls.neonForeground) {
        fgImg.src = this.loadedUrls.neonForeground;
        fgImg.classList.add('is-loaded');
      } else {
        fgImg.classList.remove('is-loaded');
      }
    }
    if (neonNeckImg) {
      if (this.loadedUrls.neonNeck) {
        neonNeckImg.src = this.loadedUrls.neonNeck;
        neonNeckImg.classList.add('is-loaded');
      } else {
        neonNeckImg.classList.remove('is-loaded');
      }
    }
    if (woodNeckImg) {
      if (this.loadedUrls.woodNeck) {
        woodNeckImg.src = this.loadedUrls.woodNeck;
        woodNeckImg.classList.add('is-loaded');
        document.body.classList.add('has-flow-wood-neck');
      } else {
        woodNeckImg.classList.remove('is-loaded');
        document.body.classList.remove('has-flow-wood-neck');
      }
    }

    this.applyCalibrationToDOM();
  }

  initParallax() {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const coarse = window.matchMedia('(pointer: coarse)');
    if (reduced.matches || coarse.matches) return;

    let rafId = null;
    let targetX = 0;
    let targetY = 0;

    window.addEventListener('pointermove', (ev) => {
      if (reduced.matches) return;
      targetX = (ev.clientX / window.innerWidth - 0.5) * 2;
      targetY = (ev.clientY / window.innerHeight - 0.5) * 2;
      if (!rafId) {
        rafId = requestAnimationFrame(() => {
          document.documentElement.style.setProperty('--px', targetX.toFixed(4));
          document.documentElement.style.setProperty('--py', targetY.toFixed(4));
          rafId = null;
        });
      }
    }, { passive: true });
  }
}
