/**
 * Drum Practice Achievements (localStorage-persisted).
 * Tracks:
 *  - Patient Monk: play at the same BPM 5 times (with custom meditating monk badge)
 *  - Tempo Master: go through all BPM rungs (50–180 BPM in 10-BPM steps)
 *  - Exercise Master: play through all built-in drum exercises/rudiments
 */

const STORAGE_KEY = '12keys_drum_achievements_v1';

export const BPM_RUNGS = [50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180];

export const ACHIEVEMENT_DEFS = [
  {
    id: 'patient_monk',
    title: 'Patient Monk',
    desc: 'Practice at the same BPM 5 times.',
    image: './assets/achievement-patient-monk.jpg',
    fallbackIcon: '🧘',
  },
  {
    id: 'tempo_master',
    title: 'Tempo Master',
    desc: 'Master achievement: practice through all BPMs (50–180).',
    image: null,
    fallbackIcon: '👑',
  },
  {
    id: 'exercise_master',
    title: 'Exercise Master',
    desc: 'Practice through all built-in drum exercises.',
    image: null,
    fallbackIcon: '🥁',
  },
  {
    id: 'rudiments_master',
    title: 'Rudiments Master',
    desc: 'Practice through all 40 PAS drum rudiments.',
    image: null,
    fallbackIcon: '🏆',
  },
];

function createEmptyState() {
  return {
    bpmCounts: {},
    bpmRungs: [],
    completedExercises: [],
    completedRudiments: [],
    unlocked: {},
  };
}

export function loadDrumAchievements() {
  try {
    if (typeof localStorage === 'undefined') return createEmptyState();
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyState();
    const parsed = JSON.parse(raw);
    return {
      bpmCounts: parsed?.bpmCounts && typeof parsed.bpmCounts === 'object' ? parsed.bpmCounts : {},
      bpmRungs: Array.isArray(parsed?.bpmRungs) ? parsed.bpmRungs : [],
      completedExercises: Array.isArray(parsed?.completedExercises) ? parsed.completedExercises : [],
      completedRudiments: Array.isArray(parsed?.completedRudiments) ? parsed.completedRudiments : [],
      unlocked: parsed?.unlocked && typeof parsed.unlocked === 'object' ? parsed.unlocked : {},
    };
  } catch {
    return createEmptyState();
  }
}

function saveDrumAchievements(state) {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

function toBpmRung(bpm) {
  const clamped = Math.max(50, Math.min(180, Math.round(Number(bpm) || 112)));
  return Math.round(clamped / 10) * 10;
}

/**
 * Record one drum practice run and return { state, newlyUnlocked }.
 */
export function recordDrumPractice({
  bpm,
  exerciseId,
  exerciseCategory = '',
  totalExercises = 1,
  totalRudiments = 40,
} = {}) {
  const state = loadDrumAchievements();
  const newlyUnlocked = [];
  const now = Date.now();

  const cleanBpm = Math.max(50, Math.min(180, Math.round(Number(bpm) || 0)));
  if (cleanBpm >= 50) {
    const key = String(cleanBpm);
    state.bpmCounts[key] = (Number(state.bpmCounts[key]) || 0) + 1;

    const rung = toBpmRung(cleanBpm);
    if (BPM_RUNGS.includes(rung) && !state.bpmRungs.includes(rung)) {
      state.bpmRungs.push(rung);
    }

    if (!state.unlocked.patient_monk && state.bpmCounts[key] >= 5) {
      state.unlocked.patient_monk = now;
      newlyUnlocked.push(ACHIEVEMENT_DEFS[0]);
    }
    if (!state.unlocked.tempo_master && state.bpmRungs.length >= BPM_RUNGS.length) {
      state.unlocked.tempo_master = now;
      newlyUnlocked.push(ACHIEVEMENT_DEFS[1]);
    }
  }

  if (exerciseId && !state.completedExercises.includes(exerciseId)) {
    state.completedExercises.push(exerciseId);
  }
  if (!state.unlocked.exercise_master && totalExercises > 0 && state.completedExercises.length >= totalExercises) {
    state.unlocked.exercise_master = now;
    newlyUnlocked.push(ACHIEVEMENT_DEFS[2]);
  }

  if (exerciseId && exerciseCategory === 'rudiment' && !state.completedRudiments.includes(exerciseId)) {
    state.completedRudiments.push(exerciseId);
  }
  if (!state.unlocked.rudiments_master && totalRudiments > 0 && state.completedRudiments.length >= totalRudiments) {
    state.unlocked.rudiments_master = now;
    newlyUnlocked.push(ACHIEVEMENT_DEFS[3]);
  }

  saveDrumAchievements(state);
  return { state, newlyUnlocked };
}

/**
 * Render the compact drum achievements strip inside a mount element.
 */
export function renderDrumAchievements(mountEl, {
  totalExercises = 1,
  totalRudiments = 40,
  activeBpm = 112,
  justUnlockedIds = [],
} = {}) {
  if (!mountEl) return;
  const state = loadDrumAchievements();
  const cleanBpm = Math.max(50, Math.min(180, Math.round(Number(activeBpm) || 112)));
  const maxSameBpm = Math.max(
    Number(state.bpmCounts[String(cleanBpm)]) || 0,
    ...Object.values(state.bpmCounts).map((n) => Number(n) || 0),
    0,
  );

  const progressMap = {
    patient_monk: `${Math.min(5, maxSameBpm)}/5`,
    tempo_master: `${state.bpmRungs.length}/${BPM_RUNGS.length}`,
    exercise_master: `${Math.min(totalExercises, state.completedExercises.length)}/${totalExercises}`,
    rudiments_master: `${Math.min(totalRudiments, state.completedRudiments.length)}/${totalRudiments}`,
  };

  mountEl.innerHTML = ACHIEVEMENT_DEFS.map((def) => {
    const isUnlocked = Boolean(state.unlocked[def.id]);
    const isNew = justUnlockedIds.includes(def.id);
    const media = def.image
      ? `<img src="${def.image}" alt="${def.title}" class="drum-ach-img" loading="lazy" />`
      : `<span class="drum-ach-emoji" aria-hidden="true">${def.fallbackIcon}</span>`;
    return `
      <div class="drum-ach-card${isUnlocked ? ' is-unlocked' : ''}${isNew ? ' is-just-unlocked' : ''}" title="${def.desc}">
        <div class="drum-ach-badge">${media}</div>
        <div class="drum-ach-info">
          <div class="drum-ach-title">${def.title}</div>
          <div class="drum-ach-progress">${isUnlocked ? 'Unlocked' : progressMap[def.id]}</div>
        </div>
      </div>
    `;
  }).join('');
}
