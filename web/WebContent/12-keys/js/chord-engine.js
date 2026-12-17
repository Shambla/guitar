/**
 * 12-Key Color-Coded Chord Progression Generator & Guitar Voicing Engine
 * Modeled on Brian Streckfus's Chord Progression Generator across all 12 keys:
 *   - Major:          I(Blue), ii(Yellow), iii(Blue), IV(Yellow), V(Red), vi(Blue), vii°(Red)
 *   - Natural Minor:  i(Blue), ii°(Yellow), III(Blue), iv(Yellow), v(Red), VI(Blue), VII(Red)
 *   - Harmonic Minor: i(Blue), ii°(Yellow), III+(Red), iv(Yellow), V(Red), VI(Blue), vii°(Red)
 */

import { noteNameToPitchClass, formatDisplayNote } from './music-theory.js';

// Open MIDI pitches ordered Low E (string 6) -> High E (string 1)
const OPEN_MIDIS_6_TO_1 = [40, 45, 50, 55, 59, 64];

const CHORD_INTERVALS = {
  maj: [0, 4, 7],
  min: [0, 3, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  maj7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  '7': [0, 4, 7, 10],
  m7b5: [0, 3, 6, 10],
  dim7: [0, 3, 6, 9],
  mMaj7: [0, 3, 7, 11],
  augMaj7: [0, 4, 8, 11],
};

const QUALITY_SUFFIX = {
  maj: '',
  min: 'm',
  dim: '°',
  aug: '+',
  maj7: 'maj7',
  m7: 'm7',
  '7': '7',
  m7b5: 'm7(♭5)',
  dim7: '°7',
  mMaj7: 'm(maj7)',
  augMaj7: '+maj7',
};

// Brian Streckfus's exact Chord Function Color Coding per mode
const MODE_CHORD_SPECS = {
  major: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'tonic', 'dominant'],
    triads: [
      { roman: 'I', quality: 'maj' },
      { roman: 'ii', quality: 'min' },
      { roman: 'iii', quality: 'min' },
      { roman: 'IV', quality: 'maj' },
      { roman: 'V', quality: 'maj' },
      { roman: 'vi', quality: 'min' },
      { roman: 'vii°', quality: 'dim' },
    ],
    jazz7: [
      { roman: 'Imaj7', quality: 'maj7' },
      { roman: 'iim7', quality: 'm7' },
      { roman: 'iiim7', quality: 'm7' },
      { roman: 'IVmaj7', quality: 'maj7' },
      { roman: 'V7', quality: '7' },
      { roman: 'vim7', quality: 'm7' },
      { roman: 'viim7(♭5)', quality: 'm7b5' },
    ],
  },
  minor: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'tonic', 'dominant'],
    triads: [
      { roman: 'i', quality: 'min' },
      { roman: 'ii°', quality: 'dim' },
      { roman: 'III', quality: 'maj' },
      { roman: 'iv', quality: 'min' },
      { roman: 'v', quality: 'min' },
      { roman: 'VI', quality: 'maj' },
      { roman: 'VII', quality: 'maj' },
    ],
    jazz7: [
      { roman: 'im7', quality: 'm7' },
      { roman: 'iim7(♭5)', quality: 'm7b5' },
      { roman: 'IIImaj7', quality: 'maj7' },
      { roman: 'ivm7', quality: 'm7' },
      { roman: 'vm7', quality: 'm7' },
      { roman: 'VImaj7', quality: 'maj7' },
      { roman: 'VII7', quality: '7' },
    ],
  },
  harmonicMinor: {
    // Raised 7th pulls III+, V, and vii° into Red Dominant function!
    funcs: ['tonic', 'predominant', 'dominant', 'predominant', 'dominant', 'tonic', 'dominant'],
    triads: [
      { roman: 'i', quality: 'min' },
      { roman: 'ii°', quality: 'dim' },
      { roman: 'III+', quality: 'aug' },
      { roman: 'iv', quality: 'min' },
      { roman: 'V', quality: 'maj' },
      { roman: 'VI', quality: 'maj' },
      { roman: 'vii°', quality: 'dim' },
    ],
    jazz7: [
      { roman: 'im(maj7)', quality: 'mMaj7' },
      { roman: 'iim7(♭5)', quality: 'm7b5' },
      { roman: 'III+maj7', quality: 'augMaj7' },
      { roman: 'ivm7', quality: 'm7' },
      { roman: 'V7', quality: '7' },
      { roman: 'VImaj7', quality: 'maj7' },
      { roman: 'vii°7', quality: 'dim7' },
    ],
  },
  // Pages 8-12 of Brian Streckfus's Modal Chord Progression Generators:
  dorian: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'predominant', 'dominant'],
    triads: [
      { roman: 'i', quality: 'min' },
      { roman: 'ii', quality: 'min' },
      { roman: 'III', quality: 'maj' },
      { roman: 'IV', quality: 'maj' },
      { roman: 'v', quality: 'min' },
      { roman: 'vi°', quality: 'dim' },
      { roman: 'VII', quality: 'maj' },
    ],
    jazz7: [
      { roman: 'im7', quality: 'm7' },
      { roman: 'iim7', quality: 'm7' },
      { roman: 'IIImaj7', quality: 'maj7' },
      { roman: 'IV7', quality: '7' },
      { roman: 'vm7', quality: 'm7' },
      { roman: 'viø7', quality: 'm7b5' },
      { roman: 'VIImaj7', quality: 'maj7' },
    ],
  },
  phrygian: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'predominant', 'tonic'],
    triads: [
      { roman: 'i', quality: 'min' },
      { roman: 'II', quality: 'maj' },
      { roman: 'III', quality: 'maj' },
      { roman: 'iv', quality: 'min' },
      { roman: 'v°', quality: 'dim' },
      { roman: 'VI', quality: 'maj' },
      { roman: 'vii', quality: 'min' },
    ],
    jazz7: [
      { roman: 'im7', quality: 'm7' },
      { roman: 'IImaj7', quality: 'maj7' },
      { roman: 'III7', quality: '7' },
      { roman: 'ivm7', quality: 'm7' },
      { roman: 'vø7', quality: 'm7b5' },
      { roman: 'VImaj7', quality: 'maj7' },
      { roman: 'viim7', quality: 'm7' },
    ],
  },
  lydian: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'tonic', 'dominant'],
    triads: [
      { roman: 'I', quality: 'maj' },
      { roman: 'II', quality: 'maj' },
      { roman: 'iii', quality: 'min' },
      { roman: '♯iv°', quality: 'dim' },
      { roman: 'V', quality: 'maj' },
      { roman: 'vi', quality: 'min' },
      { roman: 'vii', quality: 'min' },
    ],
    jazz7: [
      { roman: 'Imaj7', quality: 'maj7' },
      { roman: 'II7', quality: '7' },
      { roman: 'iiim7', quality: 'm7' },
      { roman: '♯ivø7', quality: 'm7b5' },
      { roman: 'Vmaj7', quality: 'maj7' },
      { roman: 'vim7', quality: 'm7' },
      { roman: 'viim7', quality: 'm7' },
    ],
  },
  mixolydian: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'tonic', 'dominant'],
    triads: [
      { roman: 'I', quality: 'maj' },
      { roman: 'ii', quality: 'min' },
      { roman: 'iii°', quality: 'dim' },
      { roman: 'IV', quality: 'maj' },
      { roman: 'v', quality: 'min' },
      { roman: 'vi', quality: 'min' },
      { roman: 'VII', quality: 'maj' },
    ],
    jazz7: [
      { roman: 'I7', quality: '7' },
      { roman: 'iim7', quality: 'm7' },
      { roman: 'iiiø7', quality: 'm7b5' },
      { roman: 'IVmaj7', quality: 'maj7' },
      { roman: 'vm7', quality: 'm7' },
      { roman: 'vim7', quality: 'm7' },
      { roman: 'VIImaj7', quality: 'maj7' },
    ],
  },
  locrian: {
    funcs: ['tonic', 'predominant', 'tonic', 'predominant', 'dominant', 'tonic', 'dominant'],
    triads: [
      { roman: 'i°', quality: 'dim' },
      { roman: 'II', quality: 'maj' },
      { roman: 'iii', quality: 'min' },
      { roman: 'iv', quality: 'min' },
      { roman: 'V', quality: 'maj' },
      { roman: 'VI', quality: 'maj' },
      { roman: 'vii', quality: 'min' },
    ],
    jazz7: [
      { roman: 'iø7', quality: 'm7b5' },
      { roman: 'IImaj7', quality: 'maj7' },
      { roman: 'iiim7', quality: 'm7' },
      { roman: 'ivm7', quality: 'm7' },
      { roman: 'Vmaj7', quality: 'maj7' },
      { roman: 'VI7', quality: '7' },
      { roman: 'viim7', quality: 'm7' },
    ],
  },
};

// Authentic open-position guitar voicings [s6, s5, s4, s3, s2, s1] matching Brian's PDF
const OPEN_VOICINGS = {
  '0:maj': [-1, 3, 2, 0, 1, 0],     // C
  '0:maj7': [-1, 3, 2, 0, 0, 0],    // Cmaj7
  '0:augMaj7': [-1, 3, 2, 1, 0, 0], // C+maj7
  '0:aug': [-1, 3, 2, 1, 1, -1],    // C+
  '2:maj': [-1, -1, 0, 2, 3, 2],    // D
  '2:min': [-1, -1, 0, 2, 3, 1],    // Dm
  '2:m7': [-1, -1, 0, 2, 1, 1],     // Dm7
  '2:7': [-1, -1, 0, 2, 1, 2],      // D7
  '2:maj7': [-1, -1, 0, 2, 2, 2],   // Dmaj7
  '4:maj': [0, 2, 2, 1, 0, 0],      // E
  '4:min': [0, 2, 2, 0, 0, 0],      // Em
  '4:m7': [0, 2, 0, 0, 0, 0],       // Em7
  '4:7': [0, 2, 0, 1, 0, 0],        // E7
  '5:maj': [1, 3, 3, 2, 1, 1],      // F
  '5:maj7': [-1, -1, 3, 2, 1, 0],   // Fmaj7
  '7:maj': [3, 2, 0, 0, 0, 3],      // G
  '7:7': [3, 2, 0, 0, 0, 1],        // G7
  '9:maj': [-1, 0, 2, 2, 2, 0],     // A
  '9:min': [-1, 0, 2, 2, 1, 0],     // Am
  '9:m7': [-1, 0, 2, 0, 1, 0],      // Am7
  '9:7': [-1, 0, 2, 0, 2, 0],       // A7
  '9:mMaj7': [-1, 0, 2, 1, 1, 0],   // Am(maj7)
  '11:dim': [-1, -1, 0, 4, 0, 1],   // B° (Brian's PDF: D, B, F)
  '11:m7b5': [-1, 2, 3, 2, 3, -1],  // Bm7(b5)
};

// Movable shapes anchored on String 5 (root offset 0 on s5) or String 6 (root offset 0 on s6)
const MOVABLE_S5 = {
  maj: [-1, 0, 2, 2, 2, 0],
  min: [-1, 0, 2, 2, 1, 0],
  dim: [-1, 0, 1, 2, 1, -1],
  aug: [-1, 0, 3, 2, 2, -1],
  maj7: [-1, 0, 2, 1, 2, 0],
  m7: [-1, 0, 2, 0, 1, 0],
  '7': [-1, 0, 2, 0, 2, 0],
  m7b5: [-1, 0, 1, 0, 1, -1],
  mMaj7: [-1, 0, 2, 1, 1, 0],
  augMaj7: [-1, 0, 3, 1, 2, -1],
};

const MOVABLE_S6 = {
  maj: [0, 2, 2, 1, 0, 0],
  min: [0, 2, 2, 0, 0, 0],
  dim: [0, 1, 2, 0, -1, -1],
  aug: [0, -1, 2, 1, 1, -1],
  maj7: [0, -1, 1, 1, 0, -1],
  m7: [0, -1, 0, 0, 0, -1],
  '7': [0, -1, 0, 1, 0, -1],
  mMaj7: [0, -1, 1, 0, 0, -1],
  augMaj7: [0, -1, 1, 1, 1, -1],
};

// String-4 root movable diminished 7th: s4=root(0), s3=b5(+1), s2=bb7(0), s1=b3(+1)
const MOVABLE_S4_DIM7 = [-1, -1, 0, 1, 0, 1];

function applyShape(shape, rootFret) {
  return shape.map((offset) => (offset === -1 ? -1 : rootFret + offset));
}

export function buildGuitarVoicing(rootPc, quality) {
  const openKey = `${rootPc}:${quality}`;
  let frets;

  if (OPEN_VOICINGS[openKey]) {
    frets = [...OPEN_VOICINGS[openKey]];
  } else if (quality === 'dim7') {
    // Diminished 7th is symmetrical every 3 frets, so r4 % 3 yields an effortless 4-note voicing on frets 0..3
    const r4 = ((rootPc - 2 + 12) % 12) % 3;
    frets = applyShape(MOVABLE_S4_DIM7, r4);
  } else {
    // Pick whichever movable root (string 6 or string 5) lands lower & cleaner on frets 1..7
    const r6 = (rootPc - 4 + 12) % 12;
    const r5 = (rootPc - 9 + 12) % 12;
    const canS6 = Boolean(MOVABLE_S6[quality]);
    const canS5 = Boolean(MOVABLE_S5[quality]);

    if (canS6 && (!canS5 || (r6 >= 1 && r6 <= 7 && (r5 === 0 || r6 <= r5)))) {
      frets = applyShape(MOVABLE_S6[quality], r6);
    } else if (canS5) {
      frets = applyShape(MOVABLE_S5[quality], r5);
    } else {
      frets = applyShape(MOVABLE_S6[quality], r6);
    }
  }

  const playedFrets = frets.filter((f) => f > 0);
  const minFret = playedFrets.length ? Math.min(...playedFrets) : 1;
  const maxFret = playedFrets.length ? Math.max(...playedFrets) : 1;
  const baseFret = maxFret <= 4 ? 1 : minFret;

  const midis = [];
  frets.forEach((f, idx) => {
    if (f >= 0) midis.push(OPEN_MIDIS_6_TO_1[idx] + f);
  });

  const intervals = CHORD_INTERVALS[quality] || CHORD_INTERVALS.maj;
  const chordPcs = new Set(intervals.map((iv) => (rootPc + iv) % 12));

  return {
    frets,
    baseFret,
    midis,
    chordPcs,
    rootPc,
  };
}

export function getDiatonicChords(ctx, voicingStyle = 'triads') {
  const modeSpec = MODE_CHORD_SPECS[ctx.focusMode] || MODE_CHORD_SPECS.major;
  const list = voicingStyle === 'jazz7' ? modeSpec.jazz7 : modeSpec.triads;

  return list.map((item, idx) => {
    const rootSpelling = ctx.activeScale[idx];
    const rootDisplay = formatDisplayNote(rootSpelling);
    const rootPc = noteNameToPitchClass(rootSpelling);
    const func = modeSpec.funcs[idx];
    const symbol = `${rootDisplay}${QUALITY_SUFFIX[item.quality] || ''}`;
    const voicing = buildGuitarVoicing(rootPc, item.quality);

    // Collect readable chord tone names from the active scale
    const chordToneNames = ctx.activeScale
      .filter((sp) => voicing.chordPcs.has(noteNameToPitchClass(sp)))
      .map(formatDisplayNote);

    return {
      degreeIndex: idx,
      roman: item.roman,
      quality: item.quality,
      func,
      symbol,
      rootSpelling,
      rootDisplay,
      chordToneNames,
      ...voicing,
    };
  });
}

export function getProgressionPresets(focusMode = 'major') {
  if (focusMode === 'dorian') {
    return [
      { id: 'dorianVamp', label: 'Dorian Vamp (i – IV – i – VII)', degrees: [0, 3, 0, 6] },
      { id: 'dorianFunk', label: 'Funk Groove (i – ii – IV – i)', degrees: [0, 1, 3, 0] },
      { id: 'dorianSoul', label: 'Modal Soul (i – III – IV – v)', degrees: [0, 2, 3, 4] },
    ];
  }
  if (focusMode === 'phrygian') {
    return [
      { id: 'phrygSpan', label: 'Spanish Pull (i – II – III – II)', degrees: [0, 1, 2, 1] },
      { id: 'phrygDark', label: 'Dark Modal (i – II – iv – i)', degrees: [0, 1, 3, 0] },
    ];
  }
  if (focusMode === 'lydian') {
    return [
      { id: 'lydDream', label: 'Lydian Lift (I – II – I – V)', degrees: [0, 1, 0, 4] },
      { id: 'lydFloat', label: 'Floating Cine (I – II – iii – II)', degrees: [0, 1, 2, 1] },
    ];
  }
  if (focusMode === 'mixolydian') {
    return [
      { id: 'mixoRock', label: 'Classic Rock (I – VII – IV – I)', degrees: [0, 6, 3, 0] },
      { id: 'mixoJam', label: 'Jam Band (I – v – IV – VII)', degrees: [0, 4, 3, 6] },
    ];
  }
  if (focusMode === 'locrian') {
    return [
      { id: 'locDark', label: 'Locrian Tension (i° – II – iv – i°)', degrees: [0, 1, 3, 0] },
      { id: 'locShift', label: 'Diminished Pull (i° – V – II – i°)', degrees: [0, 4, 1, 0] },
    ];
  }
  if (focusMode === 'minor') {
    return [
      { id: 'epic', label: 'Epic Minor (i – VI – III – VII)', degrees: [0, 5, 2, 6] },
      { id: 'groove', label: 'Minor Groove (i – iv – v – i)', degrees: [0, 3, 4, 0] },
      { id: 'andalusian', label: 'Andalusian (i – VII – VI – v)', degrees: [0, 6, 5, 4] },
      { id: 'jazzMinor', label: 'Minor Jazz (ii° – v – i – VI)', degrees: [1, 4, 0, 5] },
    ];
  }
  if (focusMode === 'harmonicMinor') {
    return [
      { id: 'neoclassical', label: 'Neoclassical (i – iv – V – i)', degrees: [0, 3, 4, 0] },
      { id: 'harmJazz', label: 'Harmonic Jazz (i – VI – ii° – V)', degrees: [0, 5, 1, 4] },
      { id: 'dramatic', label: 'Dramatic (i – III+ – iv – V)', degrees: [0, 2, 3, 4] },
      { id: 'tension', label: 'Leading Pull (i – V – VI – vii°)', degrees: [0, 4, 5, 6] },
    ];
  }
  return [
    { id: 'pop', label: 'Pop Anthem (I – V – vi – IV)', degrees: [0, 4, 5, 3] },
    { id: 'jazz', label: 'Jazz Turnaround (ii – V – I – vi)', degrees: [1, 4, 0, 5] },
    { id: 'classic', label: 'Classic Cadence (I – IV – V – I)', degrees: [0, 3, 4, 0] },
    { id: 'axis', label: 'Axis Flow (vi – IV – I – V)', degrees: [5, 3, 0, 4] },
    { id: 'cycle', label: 'Functional Cycle (I – vi – ii – V)', degrees: [0, 5, 1, 4] },
  ];
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs = {}, text = null) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null) n.setAttribute(k, String(v));
  }
  if (text !== null) n.textContent = text;
  return n;
}

/**
 * Render a crisp compact 6-string x 4-fret mini chord-box SVG diagram.
 */
export function renderMiniChordSVG(chord) {
  const w = 88;
  const h = 76;
  const left = 18;
  const top = 16;
  const colGap = 11.5;
  const rowGap = 13;
  const right = left + colGap * 5;
  const bottom = top + rowGap * 4;

  const svg = svgEl('svg', {
    class: `mini-chord-svg func-${chord.func}`,
    viewBox: `0 0 ${w} ${h}`,
    'aria-hidden': 'true',
  });

  // Top nut or fret indicator
  if (chord.baseFret === 1) {
    svg.appendChild(svgEl('line', {
      x1: left - 0.5,
      y1: top,
      x2: right + 0.5,
      y2: top,
      class: 'mc-nut',
    }));
  } else {
    svg.appendChild(svgEl('text', {
      x: left - 4,
      y: top + 10,
      class: 'mc-fret-badge',
      'text-anchor': 'end',
    }, `${chord.baseFret}fr`));
  }

  // Horizontal fret lines
  for (let r = 0; r <= 4; r += 1) {
    const y = top + r * rowGap;
    svg.appendChild(svgEl('line', { x1: left, y1: y, x2: right, y2: y, class: 'mc-grid' }));
  }
  // Vertical string lines (s6 left -> s1 right)
  for (let s = 0; s < 6; s += 1) {
    const x = left + s * colGap;
    svg.appendChild(svgEl('line', { x1: x, y1: top, x2: x, y2: bottom, class: 'mc-grid' }));
  }

  // X / O markers & fretted dots
  chord.frets.forEach((f, idx) => {
    const x = left + idx * colGap;
    if (f === -1) {
      svg.appendChild(svgEl('text', {
        x,
        y: top - 4,
        class: 'mc-mute',
        'text-anchor': 'middle',
      }, '×'));
    } else if (f === 0) {
      svg.appendChild(svgEl('circle', {
        cx: x,
        cy: top - 7,
        r: 3.1,
        class: 'mc-open',
      }));
    } else {
      const rel = f - chord.baseFret + 1;
      if (rel >= 1 && rel <= 4) {
        const cy = top + (rel - 0.5) * rowGap;
        svg.appendChild(svgEl('circle', {
          cx: x,
          cy,
          r: 4.1,
          class: 'mc-dot',
        }));
      }
    }
  });

  return svg;
}
