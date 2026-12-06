import { positionKey } from '../music/theory.mjs';

const STORAGE_KEY = 'lowendlab_bass_v1';

const DEFAULT_STATE = () => ({
  mastery: {},
  stages: {},
  profile: {
    xp: 0,
    bestCombo: 0,
    totalHits: 0,
    dailyStreak: 0,
    lastPlayedDate: null,
    highScores: {
      sniper: 0,
      rush: 0,
      spy: 0,
      octave: 0,
      chord: 0,
      scale: 0,
      arpeggio: 0,
    },
  },
  prefs: {
    fretRange: '0-12',
    noteSet: 'natural',
    accidentalPref: 'sharp',
    noteDisplay: 'both',
    showStaff: true,
    showFretGuides: false,
    specifyString: true,
    volume: 0.8,
    muted: false,
    viewPreset: '3d',
    tiltX: 22,
    yawY: -8,
    rollZ: -2,
    flipStrings: false,
  },
});

const LEVEL_THRESHOLDS = [
  { xp: 0, title: '空弦学徒' },
  { xp: 200, title: '律动新秀' },
  { xp: 600, title: '低音猎手' },
  { xp: 1400, title: '把位行者' },
  { xp: 2600, title: '指板大师' },
  { xp: 4500, title: '低频宗师' },
];

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

function resolveDefaultStorage() {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.localStorage) {
      const testKey = '__lowend_probe__';
      globalThis.localStorage.setItem(testKey, '1');
      globalThis.localStorage.removeItem(testKey);
      return globalThis.localStorage;
    }
  } catch {
    // ignore storage restriction
  }
  return createMemoryStorage();
}

function formatLocalDate(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export class ProgressStore {
  constructor(storage = resolveDefaultStorage()) {
    this._storage = storage || createMemoryStorage();
    this._state = this._load();
  }

  _load() {
    const base = DEFAULT_STATE();
    try {
      const raw = this._storage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw);
      return {
        mastery: parsed.mastery && typeof parsed.mastery === 'object' ? parsed.mastery : {},
        stages: parsed.stages && typeof parsed.stages === 'object' ? parsed.stages : {},
        profile: {
          ...base.profile,
          ...(parsed.profile || {}),
          highScores: {
            ...base.profile.highScores,
            ...(parsed.profile?.highScores || {}),
          },
        },
        prefs: {
          ...base.prefs,
          ...(parsed.prefs || {}),
        },
      };
    } catch {
      return base;
    }
  }

  _save() {
    try {
      this._storage.setItem(STORAGE_KEY, JSON.stringify(this._state));
    } catch {
      // ignore quota/private mode errors
    }
  }

  _touchDailyStreak() {
    const today = formatLocalDate();
    const last = this._state.profile.lastPlayedDate;
    if (last === today) return;

    if (!last) {
      this._state.profile.dailyStreak = 1;
    } else {
      const prev = new Date(`${last}T00:00:00`);
      const curr = new Date(`${today}T00:00:00`);
      const diffDays = Math.round((curr - prev) / (1000 * 60 * 60 * 24));
      this._state.profile.dailyStreak =
        diffDays === 1 ? this._state.profile.dailyStreak + 1 : 1;
    }
    this._state.profile.lastPlayedDate = today;
  }

  recordAttempt(stringIndex, fret, { correct, responseMs = 2500, combo = 0 } = {}) {
    const key = positionKey(stringIndex, fret);
    const entry = this._state.mastery[key] || {
      hits: 0,
      misses: 0,
      totalMs: 0,
      streak: 0,
      lastSeen: 0,
    };

    const clampedMs = Math.max(150, Math.min(20000, Number(responseMs) || 2500));
    entry.totalMs += clampedMs;
    entry.lastSeen = Date.now();

    if (correct) {
      entry.hits += 1;
      entry.streak += 1;
      this._state.profile.totalHits += 1;
      this._state.profile.xp += 12 + Math.min(20, combo * 2);
      if (combo > this._state.profile.bestCombo) {
        this._state.profile.bestCombo = combo;
      }
    } else {
      entry.misses += 1;
      entry.streak = 0;
      this._state.profile.xp += 2;
    }

    this._state.mastery[key] = entry;
    this._touchDailyStreak();
    this._save();
    return this.getPositionMastery(stringIndex, fret);
  }

  getPositionMastery(stringIndex, fret) {
    const key = positionKey(stringIndex, fret);
    const entry = this._state.mastery[key];
    if (!entry || entry.hits + entry.misses === 0) {
      return {
        score: 0,
        status: 'unseen',
        accuracy: 0,
        avgMs: 0,
        attempts: 0,
        streak: 0,
      };
    }

    const attempts = entry.hits + entry.misses;
    const accuracy = entry.hits / attempts;
    const avgMs = Math.round(entry.totalMs / attempts);
    const speedFactor = Math.max(0, Math.min(1, (5500 - avgMs) / 4300));
    const streakBonus = Math.min(20, entry.streak * 4);
    const confidence = Math.min(1, attempts / 3);
    const rawScore = (accuracy * 65 + speedFactor * 15 + streakBonus) * (0.45 + 0.55 * confidence);
    const score = Math.max(0, Math.min(100, Math.round(rawScore)));

    let status = 'learning';
    if (score < 42 || (entry.misses > entry.hits && entry.streak === 0)) {
      status = 'weak';
    } else if (score >= 76 && entry.streak >= 2 && attempts >= 2) {
      status = 'mastered';
    }

    return {
      score,
      status,
      accuracy: Math.round(accuracy * 100),
      avgMs,
      attempts,
      streak: entry.streak,
    };
  }

  getWeakPositions(candidates, limit = 8) {
    const practiced = candidates
      .map((pos) => ({
        ...pos,
        mastery: this.getPositionMastery(pos.stringIndex, pos.fret),
      }))
      .filter((item) => item.mastery.attempts > 0 && item.mastery.status !== 'mastered');

    practiced.sort((a, b) => a.mastery.score - b.mastery.score);
    return practiced.slice(0, limit);
  }

  pickWeightedPosition(candidates, excludeKey = null, rng = Math.random) {
    if (!candidates || candidates.length === 0) return null;
    const pool =
      candidates.length > 1 && excludeKey
        ? candidates.filter((c) => c.key !== excludeKey)
        : candidates;
    const activePool = pool.length > 0 ? pool : candidates;

    const weights = activePool.map((pos) => {
      const { status } = this.getPositionMastery(pos.stringIndex, pos.fret);
      if (status === 'weak') return 5;
      if (status === 'unseen') return 3.5;
      if (status === 'learning') return 2;
      return 0.8;
    });

    const total = weights.reduce((acc, w) => acc + w, 0);
    let roll = rng() * total;
    for (let i = 0; i < activePool.length; i += 1) {
      roll -= weights[i];
      if (roll <= 0) {
        return activePool[i];
      }
    }
    return activePool[activePool.length - 1];
  }

  recordHighScore(mode, score) {
    if (!mode || !(mode in this._state.profile.highScores)) return;
    if (score > this._state.profile.highScores[mode]) {
      this._state.profile.highScores[mode] = score;
      this._save();
    }
  }

  recordStageResult(stageId, { score = 0, accuracy = 0, cleared = false, stars = 0 } = {}) {
    const prev = this._state.stages[stageId] || { cleared: false, stars: 0, bestScore: 0 };
    const next = {
      cleared: Boolean(prev.cleared || cleared),
      stars: Math.max(prev.stars, cleared ? stars : 0),
      bestScore: Math.max(prev.bestScore, score),
      lastAccuracy: accuracy,
    };
    this._state.stages[stageId] = next;
    if (cleared && !prev.cleared) {
      this._state.profile.xp += 60;
    }
    this._touchDailyStreak();
    this._save();
    return next;
  }

  getLevelInfo() {
    const xp = this._state.profile.xp;
    let levelIdx = 0;
    for (let i = 0; i < LEVEL_THRESHOLDS.length; i += 1) {
      if (xp >= LEVEL_THRESHOLDS[i].xp) {
        levelIdx = i;
      }
    }
    const currentTier = LEVEL_THRESHOLDS[levelIdx];
    const nextTier = LEVEL_THRESHOLDS[levelIdx + 1];
    if (!nextTier) {
      return {
        level: levelIdx + 1,
        title: currentTier.title,
        currentXp: xp,
        nextLevelXp: currentTier.xp,
        progressPct: 100,
      };
    }
    const span = nextTier.xp - currentTier.xp;
    const gained = xp - currentTier.xp;
    return {
      level: levelIdx + 1,
      title: currentTier.title,
      currentXp: xp,
      nextLevelXp: nextTier.xp,
      progressPct: Math.max(0, Math.min(100, Math.round((gained / span) * 100))),
    };
  }

  updatePrefs(partial) {
    this._state.prefs = { ...this._state.prefs, ...partial };
    this._save();
    return this._state.prefs;
  }

  getSnapshot() {
    return {
      mastery: { ...this._state.mastery },
      stages: { ...this._state.stages },
      profile: {
        ...this._state.profile,
        highScores: { ...this._state.profile.highScores },
      },
      prefs: { ...this._state.prefs },
    };
  }

  resetProgress() {
    const preservedPrefs = { ...this._state.prefs };
    this._state = DEFAULT_STATE();
    this._state.prefs = preservedPrefs;
    this._save();
  }
}
