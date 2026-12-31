/**
 * Interactive 5-Step Guided Studio Tutorial & Hideable Inline Tips (TODO #25).
 * - Smoothly scrolls to and highlights key sections (including the below-the-fold Chord Stage & YouTube Player).
 * - Caches completion/dismissal in localStorage so returning users aren't interrupted, while keeping
 *   the topbar "Tutorial" and "Tips" buttons available to replay or hide/reveal help anytime.
 */

export const TUTORIAL_SEEN_KEY = '12keys_tutorial_seen_v1';
export const TIPS_VISIBLE_KEY = '12keys_show_tips_v1';

export const TUTORIAL_STEPS = [
  {
    id: 'youtube-workflow',
    targetSelector: '#yt-player-frame',
    badge: '1 of 5 · Start Here (YouTube)',
    title: 'Pick a YouTube Song & Share Tab Audio',
    body: 'First, search any song by name (like “Stairway to Heaven Led Zeppelin”) and pick a YouTube video. Sharing tab audio (“Live Tab Audio” → turn ON “Also share tab audio”) is critical for the best live experience so the studio can hear the song and scan the chords. Once scanned, it saves automatically — and hopefully, as more people use the app and share timelines, you’ll need to scan new songs less and less!',
  },
  {
    id: 'fretboard',
    targetSelector: '.fretboard-card',
    badge: '2 of 5 · Fretboard',
    title: 'Color-Coded Guitar Neck (Starts in Beginner)',
    body: 'Blue notes are Home (Tonic), Yellow are Bridge/Context, and Red are Tendency Pull notes. The studio defaults to Beginner (Pentatonic + Open 0–4) so the neck stays approachable — switch to Intermediate, Advanced, or Full Scale anytime.',
  },
  {
    id: 'chords-stage',
    targetSelector: '#yt-chords-stage',
    badge: '3 of 5 · Live Chords',
    title: 'Live Chord Diagrams & Color Families',
    body: 'Right alongside the player you’ll see large NOW and NEXT chord diagrams (with a live beat countdown) plus the scrolling chord timeline. The three colors work very similarly to chord families — Blue (Home), Yellow (Bridge/Context), and Red (Tension/Pull). The live scanner won’t always be 100% perfect, but even when it gets the color right instead of the exact chord, playing in that color is usually close enough to sound great and harmonize with the music. Click “⛶ Enlarge Chords” anytime to expand across your screen.',
  },
  {
    id: 'modes-brightness',
    targetSelector: '.key-header-bar',
    badge: '4 of 5 · Modes (−1 / +0 / +1)',
    title: 'Brighter or Darker Emotion (1 Accidental Away)',
    body: 'The first chord of a song is OFTEN the key, but not ALWAYS. Modes sit just 1 accidental away on the Circle of Fifths — instead of sounding like “wrong notes,” −1 (Mixolydian/Phrygian) pulls the mood slightly darker and +1 (Lydian/Dorian) pulls it slightly brighter. Use the −1 / +0 / +1 chips to match the song’s feel.',
  },
  {
    id: 'practice-tools',
    targetSelector: '.transport-bar',
    badge: '5 of 5 · Practice & Tips',
    title: 'Drums, Guitar Mic, Coach & Hideable Tips',
    body: 'Practice over built-in Drum Grooves, turn on “🎤 Listen to Guitar” + “🎯 Coach” to grade your guide tones and timing, and use “💡 Tips” in the top bar whenever you want to hide or reveal inline help. Replay this tour anytime via “🎓 Tutorial”.',
  },
];

export class StudioTutorial {
  constructor() {
    this.stepIdx = 0;
    this.active = false;
    this.highlightedEl = null;
    this.tipsVisible = this.loadTipsPref();
    this.applyTipsVisibility();
    this.wireControls();
  }

  hasSeenTutorial() {
    try {
      return localStorage.getItem(TUTORIAL_SEEN_KEY) === 'true';
    } catch {
      return false;
    }
  }

  markTutorialSeen(seen = true) {
    try {
      if (seen) localStorage.setItem(TUTORIAL_SEEN_KEY, 'true');
      else localStorage.removeItem(TUTORIAL_SEEN_KEY);
    } catch {
      /* ignore storage errors */
    }
  }

  loadTipsPref() {
    try {
      const raw = localStorage.getItem(TIPS_VISIBLE_KEY);
      if (raw === null) return true;
      return raw === 'true';
    } catch {
      return true;
    }
  }

  setTipsVisible(visible) {
    this.tipsVisible = Boolean(visible);
    try {
      localStorage.setItem(TIPS_VISIBLE_KEY, String(this.tipsVisible));
    } catch {
      /* ignore storage errors */
    }
    this.applyTipsVisibility();
  }

  applyTipsVisibility() {
    if (typeof document === 'undefined') return;
    document.documentElement?.setAttribute('data-show-tips', String(this.tipsVisible));
    const btn = document.getElementById('btn-toggle-tips');
    if (btn) {
      btn.classList.toggle('is-active', this.tipsVisible);
      btn.setAttribute('aria-pressed', String(this.tipsVisible));
      btn.textContent = this.tipsVisible ? '💡 Tips' : '💡 Tips Off';
    }
  }

  wireControls() {
    if (typeof document === 'undefined') return;
    document.getElementById('btn-studio-tutorial')?.addEventListener('click', () => {
      if (this.active) this.close(false);
      else this.start(0);
    });
    document.getElementById('btn-toggle-tips')?.addEventListener('click', () => {
      this.setTipsVisible(!this.tipsVisible);
    });
    document.getElementById('btn-tutorial-prev')?.addEventListener('click', () => this.goToStep(this.stepIdx - 1));
    document.getElementById('btn-tutorial-next')?.addEventListener('click', () => {
      if (this.stepIdx >= TUTORIAL_STEPS.length - 1) {
        this.close(true);
      } else {
        this.goToStep(this.stepIdx + 1);
      }
    });
    document.getElementById('btn-tutorial-skip')?.addEventListener('click', () => this.close(true));
    document.getElementById('btn-tutorial-close')?.addEventListener('click', () => this.close(true));

    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', (ev) => {
        if (!this.active) return;
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          this.close(true);
        } else if (ev.key === 'ArrowRight') {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          if (this.stepIdx >= TUTORIAL_STEPS.length - 1) this.close(true);
          else this.goToStep(this.stepIdx + 1);
        } else if (ev.key === 'ArrowLeft') {
          ev.preventDefault();
          ev.stopPropagation();
          ev.stopImmediatePropagation();
          if (this.stepIdx > 0) this.goToStep(this.stepIdx - 1);
        }
      }, true);
    }
  }

  maybeAutoStart() {
    if (this.hasSeenTutorial()) return false;
    setTimeout(() => {
      if (!this.active && !this.hasSeenTutorial()) {
        this.start(0);
      }
    }, 650);
    return true;
  }

  start(index = 0) {
    const card = document.getElementById('studio-tutorial-card');
    if (!card) return;
    this.active = true;
    card.hidden = false;
    const rememberChk = document.getElementById('chk-tutorial-dont-show');
    if (rememberChk) rememberChk.checked = true;
    this.goToStep(Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, index)));
  }

  clearHighlight() {
    if (this.highlightedEl) {
      this.highlightedEl.classList.remove('is-tutorial-target');
      this.highlightedEl = null;
    }
  }

  goToStep(index) {
    const clamped = Math.max(0, Math.min(TUTORIAL_STEPS.length - 1, index));
    this.stepIdx = clamped;
    const step = TUTORIAL_STEPS[clamped];

    const badgeEl = document.getElementById('tutorial-step-badge');
    const titleEl = document.getElementById('tutorial-step-title');
    const bodyEl = document.getElementById('tutorial-step-body');
    const prevBtn = document.getElementById('btn-tutorial-prev');
    const nextBtn = document.getElementById('btn-tutorial-next');
    const dotsEl = document.getElementById('tutorial-step-dots');

    if (badgeEl) badgeEl.textContent = step.badge;
    if (titleEl) titleEl.textContent = step.title;
    if (bodyEl) bodyEl.textContent = step.body;
    if (prevBtn) prevBtn.disabled = clamped === 0;
    if (nextBtn) nextBtn.textContent = clamped === TUTORIAL_STEPS.length - 1 ? 'Finish ✓' : 'Next →';

    if (dotsEl) {
      dotsEl.textContent = '';
      TUTORIAL_STEPS.forEach((s, idx) => {
        const dot = document.createElement('button');
        dot.type = 'button';
        dot.className = `tutorial-dot${idx === clamped ? ' is-active' : ''}`;
        dot.setAttribute('aria-label', `Go to step ${idx + 1}: ${s.title}`);
        dot.addEventListener('click', () => this.goToStep(idx));
        dotsEl.appendChild(dot);
      });
    }

    this.clearHighlight();
    const target = document.querySelector(step.targetSelector);
    if (target) {
      this.highlightedEl = target;
      target.classList.add('is-tutorial-target');
      if (typeof target.scrollIntoView === 'function') {
        try {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } catch {
          target.scrollIntoView();
        }
      }
    }
  }

  close(respectRememberCheckbox = true) {
    this.active = false;
    this.clearHighlight();
    const card = document.getElementById('studio-tutorial-card');
    if (card) card.hidden = true;
    if (respectRememberCheckbox) {
      const rememberChk = document.getElementById('chk-tutorial-dont-show');
      if (!rememberChk || rememberChk.checked) {
        this.markTutorialSeen(true);
      }
    }
  }
}
