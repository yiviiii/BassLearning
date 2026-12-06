import {
  getPitchClass,
  getMidiNote,
  getPositionsInRange,
  getOctaveTargets,
  getFifthTargets,
  getUnisonPositions,
  getAnchorHint,
  getChordQuality,
  getChordBoxPositions,
  getScaleType,
  getScaleBoxPositions,
  SCALE_FINGERINGS,
  ARPEGGIO_PATTERNS,
  ARPEGGIO_PROGRESSIONS,
  getArpeggioSequence,
  positionKey,
} from '../music/theory.mjs';

function computeMultiplier(combo) {
  if (combo >= 10) return 4;
  if (combo >= 6) return 3;
  if (combo >= 3) return 2;
  return 1;
}

function summarizeBase({
  mode,
  score,
  hits,
  attempts,
  maxCombo,
  cleared,
  mistakes,
  totalResponseMs,
}) {
  const accuracy = attempts > 0 ? Math.round((hits / attempts) * 100) : 0;
  const avgMs = attempts > 0 ? Math.round(totalResponseMs / attempts) : 0;
  return {
    mode,
    score,
    hits,
    attempts,
    accuracy,
    maxCombo,
    avgMs,
    cleared,
    mistakes,
  };
}

function addMistake(mistakes, pos) {
  const key = positionKey(pos.stringIndex, pos.fret);
  if (!mistakes.some((m) => m.key === key)) {
    mistakes.push({
      stringIndex: pos.stringIndex,
      fret: pos.fret,
      pitchClass: pos.pitchClass ?? getPitchClass(pos.stringIndex, pos.fret),
      key,
    });
  }
}

export class FretSniperEngine {
  constructor({
    candidates,
    specifyString = true,
    variant = 'rounds',
    totalQuestions = 15,
    timeLimitSec = 60,
    questionTimeMs = 8000,
    hearts = 3,
    store = null,
    rng = Math.random,
  }) {
    if (!candidates || candidates.length === 0) {
      throw new Error('FretSniperEngine requires at least one candidate position.');
    }
    this.candidates = candidates;
    this.specifyString = specifyString;
    this.variant = variant;
    this.totalQuestions = totalQuestions;
    this.timeLimitMs = timeLimitSec * 1000;
    this.questionTimeMs = questionTimeMs;
    this.maxHearts = hearts;
    this.store = store;
    this.rng = rng;

    this.reset();
  }

  reset() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.attempts = 0;
    this.questionIndex = 0;
    this.hearts = this.maxHearts;
    this.finished = false;
    this.cleared = false;
    this.currentQuestion = null;
    this.lastKey = null;
    this.startTimeMs = 0;
    this.questionStartMs = 0;
    this.totalResponseMs = 0;
    this.mistakes = [];
  }

  start(nowMs = Date.now()) {
    this.reset();
    this.startTimeMs = nowMs;
    return this.nextQuestion(nowMs);
  }

  nextQuestion(nowMs = Date.now()) {
    if (this.finished) return null;
    if (this.variant === 'rounds' && this.questionIndex >= this.totalQuestions) {
      this.finished = true;
      this.cleared = this.hearts > 0;
      return null;
    }

    const picked = this.store
      ? this.store.pickWeightedPosition(this.candidates, this.lastKey, this.rng)
      : this.candidates[Math.floor(this.rng() * this.candidates.length)];

    this.lastKey = picked.key;
    this.questionIndex += 1;
    this.questionStartMs = nowMs;

    const validPositions = this.specifyString
      ? this.candidates.filter(
          (c) => c.stringIndex === picked.stringIndex && c.pitchClass === picked.pitchClass,
        )
      : this.candidates.filter((c) => c.pitchClass === picked.pitchClass);

    this.currentQuestion = {
      index: this.questionIndex,
      target: picked,
      pitchClass: picked.pitchClass,
      stringIndex: this.specifyString ? picked.stringIndex : null,
      validPositions,
    };

    return this.currentQuestion;
  }

  submitFret(stringIndex, fret, nowMs = Date.now()) {
    if (this.finished || !this.currentQuestion) {
      return { ignored: true, finished: this.finished };
    }

    const responseMs = Math.max(100, nowMs - this.questionStartMs);
    const clickedPc = getPitchClass(stringIndex, fret);
    const matchesString =
      this.currentQuestion.stringIndex === null ||
      this.currentQuestion.stringIndex === stringIndex;
    const isCorrect = matchesString && clickedPc === this.currentQuestion.pitchClass;

    this.attempts += 1;
    this.totalResponseMs += responseMs;

    if (isCorrect) {
      this.hits += 1;
      this.combo += 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      const multiplier = computeMultiplier(this.combo);
      const speedBonus = Math.max(
        0,
        Math.round(((this.questionTimeMs - Math.min(this.questionTimeMs, responseMs)) / this.questionTimeMs) * 60),
      );
      const points = (100 + speedBonus) * multiplier;
      this.score += points;

      this.store?.recordAttempt(stringIndex, fret, {
        correct: true,
        responseMs,
        combo: this.combo,
      });

      const willFinish =
        this.variant === 'rounds' && this.questionIndex >= this.totalQuestions;
      if (willFinish) {
        this.finished = true;
        this.cleared = true;
        this.store?.recordHighScore('sniper', this.score);
      }

      return {
        correct: true,
        points,
        combo: this.combo,
        multiplier,
        responseMs,
        validPositions: this.currentQuestion.validPositions,
        finished: this.finished,
      };
    }

    // Wrong answer
    this.combo = 0;
    if (this.variant === 'rounds') {
      this.hearts = Math.max(0, this.hearts - 1);
    }

    const expected = this.currentQuestion.target;
    addMistake(this.mistakes, expected);
    this.store?.recordAttempt(expected.stringIndex, expected.fret, {
      correct: false,
      responseMs,
      combo: 0,
    });

    if (
      (this.variant === 'rounds' && this.hearts <= 0) ||
      (this.variant === 'rounds' && this.questionIndex >= this.totalQuestions)
    ) {
      this.finished = true;
      this.cleared = this.hearts > 0 && this.questionIndex >= this.totalQuestions;
      this.store?.recordHighScore('sniper', this.score);
    }

    return {
      correct: false,
      expectedPositions: this.currentQuestion.validPositions,
      hint: getAnchorHint(expected.stringIndex, expected.fret),
      hearts: this.hearts,
      finished: this.finished,
    };
  }

  tick(nowMs = Date.now()) {
    if (this.finished || !this.currentQuestion) {
      return { timedOut: false, finished: this.finished, remainingMs: 0 };
    }

    if (this.variant === 'timed') {
      const elapsed = nowMs - this.startTimeMs;
      const remainingMs = Math.max(0, this.timeLimitMs - elapsed);
      if (remainingMs <= 0) {
        this.finished = true;
        this.cleared = this.hits > 0;
        this.store?.recordHighScore('sniper', this.score);
        return { timedOut: true, finished: true, remainingMs: 0 };
      }
      return { timedOut: false, finished: false, remainingMs };
    }

    // Per-question countdown in rounds mode
    const qElapsed = nowMs - this.questionStartMs;
    const remainingMs = Math.max(0, this.questionTimeMs - qElapsed);
    if (remainingMs <= 0) {
      this.attempts += 1;
      this.totalResponseMs += this.questionTimeMs;
      this.combo = 0;
      this.hearts = Math.max(0, this.hearts - 1);

      const expected = this.currentQuestion.target;
      addMistake(this.mistakes, expected);
      this.store?.recordAttempt(expected.stringIndex, expected.fret, {
        correct: false,
        responseMs: this.questionTimeMs,
        combo: 0,
      });

      if (this.hearts <= 0 || this.questionIndex >= this.totalQuestions) {
        this.finished = true;
        this.cleared = this.hearts > 0 && this.questionIndex >= this.totalQuestions;
        this.store?.recordHighScore('sniper', this.score);
      }

      return {
        timedOut: true,
        finished: this.finished,
        remainingMs: 0,
        expectedPositions: this.currentQuestion.validPositions,
        hint: getAnchorHint(expected.stringIndex, expected.fret),
      };
    }

    return { timedOut: false, finished: false, remainingMs };
  }

  getState() {
    return {
      variant: this.variant,
      score: this.score,
      combo: this.combo,
      multiplier: computeMultiplier(this.combo),
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      questionIndex: this.questionIndex,
      totalQuestions: this.totalQuestions,
      currentQuestion: this.currentQuestion,
      finished: this.finished,
      cleared: this.cleared,
    };
  }

  getSummary() {
    return summarizeBase({
      mode: 'sniper',
      score: this.score,
      hits: this.hits,
      attempts: this.attempts,
      maxCombo: this.maxCombo,
      cleared: this.cleared,
      mistakes: this.mistakes,
      totalResponseMs: this.totalResponseMs,
    });
  }
}

export class BassRushEngine {
  constructor({
    candidates,
    targetClears = null,
    maxShields = 3,
    baseSpeed = 0.085,
    store = null,
    rng = Math.random,
  }) {
    if (!candidates || candidates.length === 0) {
      throw new Error('BassRushEngine requires at least one candidate position.');
    }
    this.candidates = candidates;
    this.targetClears = targetClears;
    this.maxShields = maxShields;
    this.baseSpeed = baseSpeed;
    this.store = store;
    this.rng = rng;

    this.reset();
  }

  reset() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.attempts = 0;
    this.shields = this.maxShields;
    this.wave = 1;
    this.activeNotes = [];
    this.nextNoteId = 1;
    this.lastSpawnMs = 0;
    this.lastKey = null;
    this.finished = false;
    this.won = false;
    this.totalResponseMs = 0;
    this.mistakes = [];
  }

  start(nowMs = Date.now()) {
    this.reset();
    this.lastSpawnMs = nowMs;
    this._spawnNote(nowMs);
    return this.getState();
  }

  _currentSpeed() {
    return this.baseSpeed * (1 + Math.min(1.4, (this.wave - 1) * 0.14));
  }

  _spawnIntervalMs() {
    return Math.max(1150, 2600 - (this.wave - 1) * 185);
  }

  _spawnNote(nowMs) {
    // Avoid lanes that already have a recently spawned note near the right edge
    const crowdedStrings = new Set(
      this.activeNotes.filter((n) => n.x > 0.68).map((n) => n.stringIndex),
    );
    let pool = this.candidates.filter((c) => !crowdedStrings.has(c.stringIndex));
    if (pool.length === 0) pool = this.candidates;

    const picked = this.store
      ? this.store.pickWeightedPosition(pool, this.lastKey, this.rng)
      : pool[Math.floor(this.rng() * pool.length)];
    if (!picked) return null;

    this.lastKey = picked.key;
    const note = {
      id: this.nextNoteId++,
      stringIndex: picked.stringIndex,
      fret: picked.fret,
      pitchClass: picked.pitchClass,
      x: 0.98,
      spawnedAt: nowMs,
    };
    this.activeNotes.push(note);
    this.lastSpawnMs = nowMs;
    return note;
  }

  tick(dtMs, nowMs = Date.now()) {
    if (this.finished) {
      return { breached: [], spawned: null, finished: true, won: this.won };
    }

    const dtSec = Math.max(0, dtMs) / 1000;
    const speed = this._currentSpeed();
    const breached = [];
    const remaining = [];

    for (const note of this.activeNotes) {
      note.x -= speed * dtSec;
      if (note.x <= 0.04) {
        breached.push(note);
      } else {
        remaining.push(note);
      }
    }
    this.activeNotes = remaining;

    for (const b of breached) {
      this.shields = Math.max(0, this.shields - 1);
      this.combo = 0;
      this.attempts += 1;
      const elapsed = Math.max(300, nowMs - b.spawnedAt);
      this.totalResponseMs += elapsed;
      addMistake(this.mistakes, b);
      this.store?.recordAttempt(b.stringIndex, b.fret, {
        correct: false,
        responseMs: elapsed,
        combo: 0,
      });
    }

    if (this.shields <= 0) {
      this.finished = true;
      this.won = false;
      this.store?.recordHighScore('rush', this.score);
      return { breached, spawned: null, finished: true, won: false };
    }

    let spawned = null;
    const maxConcurrent = Math.min(4, 2 + Math.floor((this.wave - 1) / 2));
    const shouldSpawn =
      this.activeNotes.length === 0 ||
      (this.activeNotes.length < maxConcurrent &&
        nowMs - this.lastSpawnMs >= this._spawnIntervalMs());

    if (shouldSpawn) {
      spawned = this._spawnNote(nowMs);
    }

    return { breached, spawned, finished: false, won: false };
  }

  submitFret(stringIndex, fret, nowMs = Date.now()) {
    if (this.finished) {
      return { hit: false, ignored: true, finished: true, won: this.won };
    }

    const clickedPc = getPitchClass(stringIndex, fret);
    // Find frontmost (lowest x) note on that string
    const laneNotes = this.activeNotes
      .filter((n) => n.stringIndex === stringIndex)
      .sort((a, b) => a.x - b.x);

    const matchingIdx = this.activeNotes.findIndex(
      (n) => n.stringIndex === stringIndex && n.pitchClass === clickedPc,
    );

    if (matchingIdx !== -1) {
      // Pick the frontmost matching note on that string
      let frontIdx = matchingIdx;
      for (let i = 0; i < this.activeNotes.length; i += 1) {
        const cand = this.activeNotes[i];
        if (
          cand.stringIndex === stringIndex &&
          cand.pitchClass === clickedPc &&
          cand.x < this.activeNotes[frontIdx].x
        ) {
          frontIdx = i;
        }
      }

      const [clearedNote] = this.activeNotes.splice(frontIdx, 1);
      const responseMs = Math.max(150, nowMs - clearedNote.spawnedAt);
      this.hits += 1;
      this.attempts += 1;
      this.totalResponseMs += responseMs;
      this.combo += 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;

      let judgment = 'GREAT';
      let judgmentBonus = 20;
      if (clearedNote.x >= 0.52) {
        judgment = 'PERFECT';
        judgmentBonus = 50;
      } else if (clearedNote.x <= 0.18) {
        judgment = 'SAVE';
        judgmentBonus = 30;
      }

      const multiplier = computeMultiplier(this.combo);
      const points = (100 + judgmentBonus) * multiplier;
      this.score += points;
      this.wave = 1 + Math.floor(this.hits / 5);

      this.store?.recordAttempt(stringIndex, fret, {
        correct: true,
        responseMs,
        combo: this.combo,
      });

      if (this.targetClears !== null && this.hits >= this.targetClears) {
        this.finished = true;
        this.won = true;
        this.store?.recordHighScore('rush', this.score);
      } else if (this.activeNotes.length === 0) {
        this._spawnNote(nowMs);
      }

      return {
        hit: true,
        clearedNote,
        judgment,
        points,
        combo: this.combo,
        multiplier,
        finished: this.finished,
        won: this.won,
      };
    }

    // Wrong fret
    this.combo = 0;
    this.attempts += 1;
    const expectedNote = laneNotes[0] || this.activeNotes[0] || null;
    if (expectedNote) {
      addMistake(this.mistakes, expectedNote);
      this.store?.recordAttempt(expectedNote.stringIndex, expectedNote.fret, {
        correct: false,
        responseMs: 2500,
        combo: 0,
      });
    }

    return {
      hit: false,
      expectedNote,
      finished: false,
      won: false,
    };
  }

  getState() {
    return {
      score: this.score,
      combo: this.combo,
      multiplier: computeMultiplier(this.combo),
      hits: this.hits,
      targetClears: this.targetClears,
      shields: this.shields,
      maxShields: this.maxShields,
      wave: this.wave,
      activeNotes: this.activeNotes.map((n) => ({ ...n })),
      finished: this.finished,
      won: this.won,
    };
  }

  getSummary() {
    return summarizeBase({
      mode: 'rush',
      score: this.score,
      hits: this.hits,
      attempts: this.attempts,
      maxCombo: this.maxCombo,
      cleared: this.targetClears !== null ? this.won : this.hits >= 10,
      mistakes: this.mistakes,
      totalResponseMs: this.totalResponseMs,
    });
  }
}

export class NoteSpyEngine {
  constructor({
    candidates,
    totalQuestions = 14,
    hearts = 3,
    store = null,
    rng = Math.random,
  }) {
    if (!candidates || candidates.length === 0) {
      throw new Error('NoteSpyEngine requires at least one candidate position.');
    }
    this.candidates = candidates;
    this.totalQuestions = totalQuestions;
    this.maxHearts = hearts;
    this.store = store;
    this.rng = rng;

    this.reset();
  }

  reset() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.attempts = 0;
    this.questionIndex = 0;
    this.hearts = this.maxHearts;
    this.finished = false;
    this.cleared = false;
    this.currentQuestion = null;
    this.lastKey = null;
    this.questionStartMs = 0;
    this.totalResponseMs = 0;
    this.mistakes = [];
  }

  start(nowMs = Date.now()) {
    this.reset();
    return this.nextQuestion(nowMs);
  }

  nextQuestion(nowMs = Date.now()) {
    if (this.finished) return null;
    if (this.questionIndex >= this.totalQuestions) {
      this.finished = true;
      this.cleared = this.hearts > 0;
      return null;
    }

    const picked = this.store
      ? this.store.pickWeightedPosition(this.candidates, this.lastKey, this.rng)
      : this.candidates[Math.floor(this.rng() * this.candidates.length)];

    this.lastKey = picked.key;
    this.questionIndex += 1;
    this.questionStartMs = nowMs;

    this.currentQuestion = {
      index: this.questionIndex,
      position: picked,
      pitchClass: picked.pitchClass,
    };
    return this.currentQuestion;
  }

  submitPitchClass(pitchClass, nowMs = Date.now()) {
    if (this.finished || !this.currentQuestion) {
      return { ignored: true, finished: this.finished };
    }

    const submittedPc = ((pitchClass % 12) + 12) % 12;
    const target = this.currentQuestion.position;
    const responseMs = Math.max(100, nowMs - this.questionStartMs);
    const isCorrect = submittedPc === this.currentQuestion.pitchClass;

    this.attempts += 1;
    this.totalResponseMs += responseMs;

    if (isCorrect) {
      this.hits += 1;
      this.combo += 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      const multiplier = computeMultiplier(this.combo);
      const speedBonus = Math.max(0, Math.round(((6000 - Math.min(6000, responseMs)) / 6000) * 50));
      const points = (100 + speedBonus) * multiplier;
      this.score += points;

      this.store?.recordAttempt(target.stringIndex, target.fret, {
        correct: true,
        responseMs,
        combo: this.combo,
      });

      if (this.questionIndex >= this.totalQuestions) {
        this.finished = true;
        this.cleared = true;
        this.store?.recordHighScore('spy', this.score);
      }

      return {
        correct: true,
        points,
        combo: this.combo,
        multiplier,
        expectedPitchClass: target.pitchClass,
        finished: this.finished,
      };
    }

    this.combo = 0;
    this.hearts = Math.max(0, this.hearts - 1);
    addMistake(this.mistakes, target);
    this.store?.recordAttempt(target.stringIndex, target.fret, {
      correct: false,
      responseMs,
      combo: 0,
    });

    if (this.hearts <= 0 || this.questionIndex >= this.totalQuestions) {
      this.finished = true;
      this.cleared = this.hearts > 0 && this.questionIndex >= this.totalQuestions;
      this.store?.recordHighScore('spy', this.score);
    }

    return {
      correct: false,
      expectedPitchClass: target.pitchClass,
      hint: getAnchorHint(target.stringIndex, target.fret),
      hearts: this.hearts,
      finished: this.finished,
    };
  }

  getState() {
    return {
      score: this.score,
      combo: this.combo,
      multiplier: computeMultiplier(this.combo),
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      questionIndex: this.questionIndex,
      totalQuestions: this.totalQuestions,
      currentQuestion: this.currentQuestion,
      finished: this.finished,
      cleared: this.cleared,
    };
  }

  getSummary() {
    return summarizeBase({
      mode: 'spy',
      score: this.score,
      hits: this.hits,
      attempts: this.attempts,
      maxCombo: this.maxCombo,
      cleared: this.cleared,
      mistakes: this.mistakes,
      totalResponseMs: this.totalResponseMs,
    });
  }
}

export class OctaveGrooveEngine {
  constructor({
    minFret = 0,
    maxFret = 12,
    noteSet = 'natural',
    relationFilter = 'mixed',
    totalQuestions = 12,
    hearts = 3,
    store = null,
    rng = Math.random,
  }) {
    this.minFret = minFret;
    this.maxFret = maxFret;
    this.noteSet = noteSet;
    this.relationFilter = relationFilter;
    this.totalQuestions = totalQuestions;
    this.maxHearts = hearts;
    this.store = store;
    this.rng = rng;

    this.pool = this._buildPromptPool();
    if (this.pool.length === 0) {
      throw new Error('OctaveGrooveEngine could not find any solvable prompts in range.');
    }
    this.reset();
  }

  _buildPromptPool() {
    const anchors = getPositionsInRange({
      minFret: this.minFret,
      maxFret: this.maxFret,
      stringIndices: [0, 1, 2, 3],
      noteSet: this.noteSet,
    });

    const relations =
      this.relationFilter === 'mixed'
        ? ['octave', 'fifth', 'unison']
        : [this.relationFilter];

    const pool = [];
    for (const anchor of anchors) {
      for (const relation of relations) {
        let targets = [];
        let relationLabel = '';
        if (relation === 'octave') {
          targets = getOctaveTargets(anchor.stringIndex, anchor.fret, this.minFret, this.maxFret);
          relationLabel = '高八度 (+12 半音)';
        } else if (relation === 'fifth') {
          targets = getFifthTargets(anchor.stringIndex, anchor.fret, this.minFret, this.maxFret);
          relationLabel = '纯五度 (+7 半音)';
        } else {
          targets = getUnisonPositions(anchor.stringIndex, anchor.fret, this.minFret, this.maxFret);
          relationLabel = '同音异弦 (完全同高)';
        }

        if (targets.length > 0) {
          pool.push({
            id: `${anchor.key}:${relation}`,
            anchor,
            relation,
            relationLabel,
            targets,
            formulaTip: targets[0].tip,
          });
        }
      }
    }
    return pool;
  }

  reset() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.attempts = 0;
    this.questionIndex = 0;
    this.hearts = this.maxHearts;
    this.finished = false;
    this.cleared = false;
    this.currentQuestion = null;
    this.lastPromptId = null;
    this.questionStartMs = 0;
    this.totalResponseMs = 0;
    this.mistakes = [];
  }

  start(nowMs = Date.now()) {
    this.reset();
    return this.nextQuestion(nowMs);
  }

  nextQuestion(nowMs = Date.now()) {
    if (this.finished) return null;
    if (this.questionIndex >= this.totalQuestions) {
      this.finished = true;
      this.cleared = this.hearts > 0;
      return null;
    }

    const candidates =
      this.pool.length > 1 && this.lastPromptId
        ? this.pool.filter((p) => p.id !== this.lastPromptId)
        : this.pool;
    const chosen = candidates[Math.floor(this.rng() * candidates.length)];

    this.lastPromptId = chosen.id;
    this.questionIndex += 1;
    this.questionStartMs = nowMs;

    this.currentQuestion = {
      index: this.questionIndex,
      ...chosen,
    };
    return this.currentQuestion;
  }

  submitFret(stringIndex, fret, nowMs = Date.now()) {
    if (this.finished || !this.currentQuestion) {
      return { ignored: true, finished: this.finished };
    }

    const clickedMidi = getMidiNote(stringIndex, fret);
    const responseMs = Math.max(100, nowMs - this.questionStartMs);
    const matchedTarget = this.currentQuestion.targets.find((t) => t.midi === clickedMidi);

    // Prevent clicking the exact same anchor dot for unison
    const isSameCellAsAnchor =
      stringIndex === this.currentQuestion.anchor.stringIndex &&
      fret === this.currentQuestion.anchor.fret;

    const isCorrect = Boolean(matchedTarget) && !isSameCellAsAnchor;

    this.attempts += 1;
    this.totalResponseMs += responseMs;

    if (isCorrect) {
      this.hits += 1;
      this.combo += 1;
      if (this.combo > this.maxCombo) this.maxCombo = this.combo;
      const multiplier = computeMultiplier(this.combo);
      const points = 120 * multiplier;
      this.score += points;

      this.store?.recordAttempt(stringIndex, fret, {
        correct: true,
        responseMs,
        combo: this.combo,
      });

      if (this.questionIndex >= this.totalQuestions) {
        this.finished = true;
        this.cleared = true;
        this.store?.recordHighScore('octave', this.score);
      }

      return {
        correct: true,
        points,
        combo: this.combo,
        multiplier,
        matchedTarget: {
          stringIndex,
          fret,
          midi: clickedMidi,
          pitchClass: clickedMidi % 12,
          key: positionKey(stringIndex, fret),
        },
        formulaTip: this.currentQuestion.formulaTip,
        finished: this.finished,
      };
    }

    this.combo = 0;
    this.hearts = Math.max(0, this.hearts - 1);
    const primaryTarget = this.currentQuestion.targets[0];
    addMistake(this.mistakes, primaryTarget);
    this.store?.recordAttempt(primaryTarget.stringIndex, primaryTarget.fret, {
      correct: false,
      responseMs,
      combo: 0,
    });

    if (this.hearts <= 0 || this.questionIndex >= this.totalQuestions) {
      this.finished = true;
      this.cleared = this.hearts > 0 && this.questionIndex >= this.totalQuestions;
      this.store?.recordHighScore('octave', this.score);
    }

    return {
      correct: false,
      expectedTargets: this.currentQuestion.targets,
      formulaTip: this.currentQuestion.formulaTip,
      hearts: this.hearts,
      finished: this.finished,
    };
  }

  getState() {
    return {
      score: this.score,
      combo: this.combo,
      multiplier: computeMultiplier(this.combo),
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      questionIndex: this.questionIndex,
      totalQuestions: this.totalQuestions,
      currentQuestion: this.currentQuestion,
      finished: this.finished,
      cleared: this.cleared,
    };
  }

  getSummary() {
    return summarizeBase({
      mode: 'octave',
      score: this.score,
      hits: this.hits,
      attempts: this.attempts,
      maxCombo: this.maxCombo,
      cleared: this.cleared,
      mistakes: this.mistakes,
      totalResponseMs: this.totalResponseMs,
    });
  }
}

export class ChordGrooveEngine {
  constructor({
    minFret = 0,
    maxFret = 12,
    noteSet = 'natural',
    qualityFilter = 'mixed',
    totalQuestions = 8,
    hearts = 3,
    store = null,
    rng = Math.random,
  }) {
    this.minFret = minFret;
    this.maxFret = maxFret;
    this.noteSet = noteSet;
    this.qualityFilter = qualityFilter;
    this.totalQuestions = totalQuestions;
    this.maxHearts = hearts;
    this.store = store;
    this.rng = rng;

    this.pool = this._buildPromptPool();
    if (this.pool.length === 0) {
      throw new Error('ChordGrooveEngine could not find any solvable chords in range.');
    }
    this.reset();
  }

  _buildPromptPool() {
    const qualityIds =
      this.qualityFilter === 'triads'
        ? ['maj', 'min']
        : this.qualityFilter === 'sevenths'
          ? ['dom7', 'maj7', 'min7', 'm7b5']
          : ['maj', 'min', 'dom7', 'maj7', 'min7', 'm7b5'];

    const roots = getPositionsInRange({
      minFret: this.minFret,
      maxFret: this.maxFret,
      stringIndices: [1, 2, 3], // D, A, E strings
      noteSet: this.noteSet,
    });

    const pool = [];
    for (const rootPos of roots) {
      for (const qualityId of qualityIds) {
        const quality = getChordQuality(qualityId);
        // Keep D-string roots for triads so ascending shapes sit naturally across D & G
        if (rootPos.stringIndex === 1 && quality.level !== 'triad') continue;
        const boxPositions = getChordBoxPositions(
          rootPos,
          qualityId,
          this.minFret,
          this.maxFret,
        );
        if (boxPositions && boxPositions.length >= 3) {
          pool.push({
            id: `${rootPos.key}:${qualityId}`,
            root: boxPositions[0],
            quality,
            boxPositions,
          });
        }
      }
    }
    return pool;
  }

  reset() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.attempts = 0;
    this.questionIndex = 0;
    this.hearts = this.maxHearts;
    this.finished = false;
    this.cleared = false;
    this.currentQuestion = null;
    this.lastPromptId = null;
    this.questionStartMs = 0;
    this.stepStartMs = 0;
    this.totalResponseMs = 0;
    this.mistakes = [];
  }

  start(nowMs = Date.now()) {
    this.reset();
    return this.nextQuestion(nowMs);
  }

  nextQuestion(nowMs = Date.now()) {
    if (this.finished) return null;
    if (this.questionIndex >= this.totalQuestions) {
      this.finished = true;
      this.cleared = this.hearts > 0;
      return null;
    }

    const candidates =
      this.pool.length > 1 && this.lastPromptId
        ? this.pool.filter((p) => p.id !== this.lastPromptId)
        : this.pool;
    const chosen = candidates[Math.floor(this.rng() * candidates.length)];

    this.lastPromptId = chosen.id;
    this.questionIndex += 1;
    this.questionStartMs = nowMs;
    this.stepStartMs = nowMs;

    this.currentQuestion = {
      index: this.questionIndex,
      id: chosen.id,
      root: chosen.root,
      quality: chosen.quality,
      boxPositions: chosen.boxPositions,
      stepIndex: 1,
      collected: [{ ...chosen.root }],
    };
    return this.currentQuestion;
  }

  submitFret(stringIndex, fret, nowMs = Date.now()) {
    if (this.finished || !this.currentQuestion) {
      return { ignored: true, finished: this.finished };
    }

    const q = this.currentQuestion;
    const alreadyCollected = q.collected.some(
      (c) => c.stringIndex === stringIndex && c.fret === fret,
    );
    if (alreadyCollected) {
      return { ignored: true, alreadyCollected: true, finished: this.finished };
    }

    const expected = q.boxPositions[q.stepIndex];
    const clickedPc = getPitchClass(stringIndex, fret);
    const clickedMidi = getMidiNote(stringIndex, fret);
    const stepMs = Math.max(100, nowMs - this.stepStartMs);

    if (clickedPc === expected.pitchClass) {
      const hitPos = {
        degree: expected.degree,
        interval: expected.interval,
        stringIndex,
        fret,
        midi: clickedMidi,
        pitchClass: clickedPc,
        key: positionKey(stringIndex, fret),
      };
      q.collected.push(hitPos);
      this.stepStartMs = nowMs;

      this.store?.recordAttempt(stringIndex, fret, {
        correct: true,
        responseMs: stepMs,
        combo: this.combo + 1,
      });

      q.stepIndex += 1;
      if (q.stepIndex >= q.boxPositions.length) {
        const chordDuration = Math.max(250, nowMs - this.questionStartMs);
        this.hits += 1;
        this.attempts += 1;
        this.totalResponseMs += chordDuration;
        this.combo += 1;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;

        const multiplier = computeMultiplier(this.combo);
        const toneScale = q.boxPositions.length >= 4 ? 1.25 : 1;
        const points = Math.round(140 * toneScale) * multiplier;
        this.score += points;

        if (this.questionIndex >= this.totalQuestions) {
          this.finished = true;
          this.cleared = true;
          this.store?.recordHighScore('chord', this.score);
        }

        return {
          correct: true,
          chordCompleted: true,
          stepDegree: expected.degree,
          hitPosition: hitPos,
          points,
          combo: this.combo,
          multiplier,
          collected: [...q.collected],
          finished: this.finished,
        };
      }

      return {
        correct: true,
        chordCompleted: false,
        stepDegree: expected.degree,
        hitPosition: hitPos,
        nextDegree: q.boxPositions[q.stepIndex].degree,
        collected: [...q.collected],
        finished: false,
      };
    }

    // Wrong note
    this.attempts += 1;
    this.combo = 0;
    this.hearts = Math.max(0, this.hearts - 1);
    addMistake(this.mistakes, expected);
    this.store?.recordAttempt(expected.stringIndex, expected.fret, {
      correct: false,
      responseMs: stepMs,
      combo: 0,
    });

    if (this.hearts <= 0) {
      this.finished = true;
      this.cleared = false;
      this.store?.recordHighScore('chord', this.score);
    }

    return {
      correct: false,
      expectedPosition: expected,
      stepDegree: expected.degree,
      formulaTip: q.quality.tipZh,
      hearts: this.hearts,
      finished: this.finished,
    };
  }

  getState() {
    return {
      score: this.score,
      combo: this.combo,
      multiplier: computeMultiplier(this.combo),
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      questionIndex: this.questionIndex,
      totalQuestions: this.totalQuestions,
      currentQuestion: this.currentQuestion,
      finished: this.finished,
      cleared: this.cleared,
    };
  }

  getSummary() {
    return summarizeBase({
      mode: 'chord',
      score: this.score,
      hits: this.hits,
      attempts: this.attempts,
      maxCombo: this.maxCombo,
      cleared: this.cleared,
      mistakes: this.mistakes,
      totalResponseMs: this.totalResponseMs,
    });
  }
}

export class ScaleRunnerEngine {
  constructor({
    minFret = 0,
    maxFret = 12,
    noteSet = 'natural',
    scaleFilter = 'mixed',
    fingeringId = 'auto',
    direction = 'asc',
    totalQuestions = 6,
    hearts = 3,
    store = null,
    rng = Math.random,
  }) {
    this.minFret = minFret;
    this.maxFret = maxFret;
    this.effectiveMinFret = minFret;
    this.effectiveMaxFret = maxFret;
    this.noteSet = noteSet;
    this.scaleFilter = scaleFilter;
    this.fingeringId = fingeringId || 'auto';
    this.direction = direction === 'desc' ? 'desc' : 'asc';
    this.totalQuestions = totalQuestions;
    this.maxHearts = hearts;
    this.store = store;
    this.rng = rng;

    this.pool = this._buildPromptPool(this.minFret, this.maxFret);
    if (this.pool.length === 0 && this.fingeringId !== 'auto') {
      this.effectiveMinFret = 0;
      this.effectiveMaxFret = Math.max(12, this.maxFret);
      this.pool = this._buildPromptPool(this.effectiveMinFret, this.effectiveMaxFret);
    }
    if (this.pool.length === 0) {
      throw new Error('ScaleRunnerEngine could not find any solvable scales in range.');
    }
    this.reset();
  }

  _buildPromptPool(minFret, maxFret) {
    const scaleIds =
      this.scaleFilter === 'pentatonic'
        ? ['pent_minor', 'pent_major']
        : this.scaleFilter === 'basic'
          ? ['major', 'minor']
          : this.scaleFilter === 'groove'
            ? ['blues', 'dorian']
            : ['major', 'minor', 'pent_minor', 'pent_major', 'blues', 'dorian'];

    const roots = getPositionsInRange({
      minFret,
      maxFret,
      stringIndices: [2, 3], // A & E strings so 1-octave box ascends cleanly across neck
      noteSet: this.noteSet,
    });

    const isStrict = this.fingeringId !== 'auto';
    const pool = [];
    for (const rootPos of roots) {
      for (const scaleId of scaleIds) {
        const scale = getScaleType(scaleId);
        const boxPositions = getScaleBoxPositions(
          rootPos,
          scaleId,
          minFret,
          maxFret,
          this.fingeringId,
          { strict: isStrict },
        );
        if (boxPositions && boxPositions.length >= 6) {
          pool.push({
            id: `${rootPos.key}:${scaleId}:${this.fingeringId}`,
            root: boxPositions[0],
            scale,
            boxPositions,
          });
        }
      }
    }
    return pool;
  }

  reset() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.attempts = 0;
    this.questionIndex = 0;
    this.hearts = this.maxHearts;
    this.finished = false;
    this.cleared = false;
    this.currentQuestion = null;
    this.lastPromptId = null;
    this.questionStartMs = 0;
    this.stepStartMs = 0;
    this.totalResponseMs = 0;
    this.mistakes = [];
  }

  start(nowMs = Date.now()) {
    this.reset();
    return this.nextQuestion(nowMs);
  }

  nextQuestion(nowMs = Date.now()) {
    if (this.finished) return null;
    if (this.questionIndex >= this.totalQuestions) {
      this.finished = true;
      this.cleared = this.hearts > 0;
      return null;
    }

    const candidates =
      this.pool.length > 1 && this.lastPromptId
        ? this.pool.filter((p) => p.id !== this.lastPromptId)
        : this.pool;
    const chosen = candidates[Math.floor(this.rng() * candidates.length)];

    this.lastPromptId = chosen.id;
    this.questionIndex += 1;
    this.questionStartMs = nowMs;
    this.stepStartMs = nowMs;

    const orderedPositions =
      this.direction === 'desc'
        ? [...chosen.boxPositions].reverse()
        : [...chosen.boxPositions];
    const startPos = orderedPositions[0];

    const fingering =
      this.fingeringId !== 'auto'
        ? SCALE_FINGERINGS[this.fingeringId] || null
        : SCALE_FINGERINGS[chosen.boxPositions[0]?.fingeringId] || null;

    this.currentQuestion = {
      index: this.questionIndex,
      id: chosen.id,
      root: chosen.root,
      scale: chosen.scale,
      fingeringId: this.fingeringId,
      fingering,
      direction: this.direction,
      boxPositions: chosen.boxPositions,
      orderedPositions,
      startPos,
      stepIndex: 1,
      collected: [{ ...startPos }],
    };
    return this.currentQuestion;
  }

  submitFret(stringIndex, fret, nowMs = Date.now()) {
    if (this.finished || !this.currentQuestion) {
      return { ignored: true, finished: this.finished };
    }

    const q = this.currentQuestion;
    const alreadyCollected = q.collected.some(
      (c) => c.stringIndex === stringIndex && c.fret === fret,
    );
    if (alreadyCollected) {
      return { ignored: true, alreadyCollected: true, finished: this.finished };
    }

    const expected = q.orderedPositions[q.stepIndex];
    const clickedPc = getPitchClass(stringIndex, fret);
    const clickedMidi = getMidiNote(stringIndex, fret);
    const stepMs = Math.max(100, nowMs - this.stepStartMs);

    let matchesTarget = false;
    if (this.fingeringId !== 'auto') {
      matchesTarget = stringIndex === expected.stringIndex && fret === expected.fret;
    } else {
      let octaveOk = true;
      if (this.direction === 'asc' && expected.degree === '8') {
        octaveOk = clickedMidi > q.root.midi;
      } else if (this.direction === 'desc' && expected.degree === '1') {
        octaveOk = clickedMidi < q.startPos.midi;
      }
      matchesTarget = clickedPc === expected.pitchClass && octaveOk;
    }

    if (matchesTarget) {
      const hitPos = {
        degree: expected.degree,
        interval: expected.interval,
        finger: expected.finger,
        stringIndex,
        fret,
        midi: clickedMidi,
        pitchClass: clickedPc,
        key: positionKey(stringIndex, fret),
      };
      q.collected.push(hitPos);
      this.stepStartMs = nowMs;

      this.store?.recordAttempt(stringIndex, fret, {
        correct: true,
        responseMs: stepMs,
        combo: this.combo + 1,
      });

      q.stepIndex += 1;
      if (q.stepIndex >= q.orderedPositions.length) {
        const scaleDuration = Math.max(300, nowMs - this.questionStartMs);
        this.hits += 1;
        this.attempts += 1;
        this.totalResponseMs += scaleDuration;
        this.combo += 1;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;

        const multiplier = computeMultiplier(this.combo);
        const toneScale = q.orderedPositions.length >= 8 ? 1.25 : 1;
        const points = Math.round(180 * toneScale) * multiplier;
        this.score += points;

        if (this.questionIndex >= this.totalQuestions) {
          this.finished = true;
          this.cleared = true;
          this.store?.recordHighScore('scale', this.score);
        }

        return {
          correct: true,
          scaleCompleted: true,
          stepDegree: expected.degree,
          hitPosition: hitPos,
          points,
          combo: this.combo,
          multiplier,
          collected: [...q.collected],
          finished: this.finished,
        };
      }

      return {
        correct: true,
        scaleCompleted: false,
        stepDegree: expected.degree,
        hitPosition: hitPos,
        nextDegree: q.orderedPositions[q.stepIndex].degree,
        collected: [...q.collected],
        finished: false,
      };
    }

    // Wrong note
    this.attempts += 1;
    this.combo = 0;
    this.hearts = Math.max(0, this.hearts - 1);
    addMistake(this.mistakes, expected);
    this.store?.recordAttempt(expected.stringIndex, expected.fret, {
      correct: false,
      responseMs: stepMs,
      combo: 0,
    });

    if (this.hearts <= 0) {
      this.finished = true;
      this.cleared = false;
      this.store?.recordHighScore('scale', this.score);
    }

    return {
      correct: false,
      expectedPosition: expected,
      stepDegree: expected.degree,
      formulaTip:
        this.fingeringId !== 'auto' && q.fingering ? q.fingering.tipZh : q.scale.tipZh,
      hearts: this.hearts,
      finished: this.finished,
    };
  }

  getState() {
    return {
      score: this.score,
      combo: this.combo,
      multiplier: computeMultiplier(this.combo),
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      questionIndex: this.questionIndex,
      totalQuestions: this.totalQuestions,
      currentQuestion: this.currentQuestion,
      finished: this.finished,
      cleared: this.cleared,
    };
  }

  getSummary() {
    return summarizeBase({
      mode: 'scale',
      score: this.score,
      hits: this.hits,
      attempts: this.attempts,
      maxCombo: this.maxCombo,
      cleared: this.cleared,
      mistakes: this.mistakes,
      totalResponseMs: this.totalResponseMs,
    });
  }
}

export class ArpeggioEngine {
  constructor({
    minFret = 0,
    maxFret = 12,
    noteSet = 'natural',
    patternId = 'up',
    progressionId = 'random',
    qualityFilter = 'mixed',
    totalQuestions = 6,
    hearts = 3,
    store = null,
    rng = Math.random,
  }) {
    this.minFret = minFret;
    this.maxFret = maxFret;
    this.noteSet = noteSet;
    this.pattern = ARPEGGIO_PATTERNS[patternId] || ARPEGGIO_PATTERNS.up;
    this.patternId = this.pattern.id;
    this.progression = ARPEGGIO_PROGRESSIONS[progressionId] || null;
    this.progressionId = this.progression ? this.progression.id : 'random';
    this.qualityFilter = qualityFilter;
    this.maxHearts = hearts;
    this.store = store;
    this.rng = rng;

    if (this.progression) {
      this.progressionSteps = this.progression.steps.map((st, idx) => {
        const seq = getArpeggioSequence(
          { stringIndex: st.stringIndex, fret: st.fret },
          st.qualityId,
          this.patternId,
          0,
          Math.max(12, this.maxFret),
        );
        const root = seq.find((s) => s.degree === 'R') || seq[0];
        const highOctave = seq.find((s) => s.degree === '8') || seq[seq.length - 1];
        return {
          id: `${this.progressionId}:${idx}:${st.stringIndex}:${st.fret}:${st.qualityId}`,
          stepIdx: idx,
          root,
          highOctave,
          quality: getChordQuality(st.qualityId),
          sequence: seq,
        };
      });
      this.totalQuestions = this.progressionSteps.length;
      this.pool = this.progressionSteps;
    } else {
      this.totalQuestions = totalQuestions;
      this.pool = this._buildPromptPool();
      if (this.pool.length === 0) {
        throw new Error('ArpeggioEngine could not find any solvable arpeggios in range.');
      }
    }

    this.reset();
  }

  _buildPromptPool() {
    const qualityIds =
      this.qualityFilter === 'triads'
        ? ['maj', 'min']
        : this.qualityFilter === 'sevenths'
          ? ['dom7', 'maj7', 'min7', 'm7b5']
          : ['maj', 'min', 'dom7', 'maj7', 'min7'];

    const roots = getPositionsInRange({
      minFret: this.minFret,
      maxFret: this.maxFret,
      stringIndices: [2, 3], // A & E strings for clean full-octave arpeggios
      noteSet: this.noteSet,
    });

    const pool = [];
    for (const rootPos of roots) {
      for (const qualityId of qualityIds) {
        const quality = getChordQuality(qualityId);
        const seq = getArpeggioSequence(
          rootPos,
          qualityId,
          this.patternId,
          this.minFret,
          this.maxFret,
        );
        if (seq && seq.length >= 4) {
          const root = seq.find((s) => s.degree === 'R') || seq[0];
          const highOctave = seq.find((s) => s.degree === '8') || seq[seq.length - 1];
          pool.push({
            id: `${rootPos.key}:${qualityId}:${this.patternId}`,
            root,
            highOctave,
            quality,
            sequence: seq,
          });
        }
      }
    }
    return pool;
  }

  reset() {
    this.score = 0;
    this.combo = 0;
    this.maxCombo = 0;
    this.hits = 0;
    this.attempts = 0;
    this.questionIndex = 0;
    this.hearts = this.maxHearts;
    this.finished = false;
    this.cleared = false;
    this.currentQuestion = null;
    this.lastPromptId = null;
    this.questionStartMs = 0;
    this.stepStartMs = 0;
    this.totalResponseMs = 0;
    this.mistakes = [];
  }

  start(nowMs = Date.now()) {
    this.reset();
    return this.nextQuestion(nowMs);
  }

  nextQuestion(nowMs = Date.now()) {
    if (this.finished) return null;
    if (this.questionIndex >= this.totalQuestions) {
      this.finished = true;
      this.cleared = this.hearts > 0;
      return null;
    }

    let chosen;
    if (this.progression) {
      chosen = this.progressionSteps[this.questionIndex];
    } else {
      const candidates =
        this.pool.length > 1 && this.lastPromptId
          ? this.pool.filter((p) => p.id !== this.lastPromptId)
          : this.pool;
      chosen = candidates[Math.floor(this.rng() * candidates.length)];
    }

    this.lastPromptId = chosen.id;
    this.questionIndex += 1;
    this.questionStartMs = nowMs;
    this.stepStartMs = nowMs;

    const startPos = chosen.sequence[0];
    this.currentQuestion = {
      index: this.questionIndex,
      id: chosen.id,
      root: chosen.root,
      highOctave: chosen.highOctave,
      quality: chosen.quality,
      pattern: this.pattern,
      sequence: chosen.sequence,
      startPos,
      stepIndex: 1,
      collected: [{ ...startPos }],
    };
    return this.currentQuestion;
  }

  submitFret(stringIndex, fret, nowMs = Date.now()) {
    if (this.finished || !this.currentQuestion) {
      return { ignored: true, finished: this.finished };
    }

    const q = this.currentQuestion;
    const expected = q.sequence[q.stepIndex];
    const lastCollected = q.collected[q.collected.length - 1];

    // Only ignore accidental double-click on the immediately previous collected cell
    // (preserves returning through earlier frets during 'updown' patterns!)
    if (
      lastCollected &&
      lastCollected.stringIndex === stringIndex &&
      lastCollected.fret === fret &&
      expected.key !== lastCollected.key
    ) {
      return { ignored: true, alreadyCollected: true, finished: this.finished };
    }

    const clickedPc = getPitchClass(stringIndex, fret);
    const clickedMidi = getMidiNote(stringIndex, fret);
    const stepMs = Math.max(100, nowMs - this.stepStartMs);

    let octaveOk = true;
    if (expected.degree === '8') {
      octaveOk = clickedMidi > q.root.midi;
    } else if (expected.degree === 'R' && q.highOctave) {
      octaveOk = clickedMidi < q.highOctave.midi;
    }

    if (clickedPc === expected.pitchClass && octaveOk) {
      const hitPos = {
        degree: expected.degree,
        interval: expected.interval,
        stringIndex,
        fret,
        midi: clickedMidi,
        pitchClass: clickedPc,
        key: positionKey(stringIndex, fret),
      };
      q.collected.push(hitPos);
      this.stepStartMs = nowMs;

      this.store?.recordAttempt(stringIndex, fret, {
        correct: true,
        responseMs: stepMs,
        combo: this.combo + 1,
      });

      q.stepIndex += 1;
      if (q.stepIndex >= q.sequence.length) {
        const arpDuration = Math.max(300, nowMs - this.questionStartMs);
        this.hits += 1;
        this.attempts += 1;
        this.totalResponseMs += arpDuration;
        this.combo += 1;
        if (this.combo > this.maxCombo) this.maxCombo = this.combo;

        const multiplier = computeMultiplier(this.combo);
        const points = Math.round(160 * (q.sequence.length / 4)) * multiplier;
        this.score += points;

        if (this.questionIndex >= this.totalQuestions) {
          this.finished = true;
          this.cleared = true;
          this.store?.recordHighScore('arpeggio', this.score);
        }

        return {
          correct: true,
          arpeggioCompleted: true,
          stepDegree: expected.degree,
          hitPosition: hitPos,
          points,
          combo: this.combo,
          multiplier,
          collected: [...q.collected],
          finished: this.finished,
        };
      }

      return {
        correct: true,
        arpeggioCompleted: false,
        stepDegree: expected.degree,
        hitPosition: hitPos,
        nextDegree: q.sequence[q.stepIndex].degree,
        collected: [...q.collected],
        finished: false,
      };
    }

    // Wrong note
    this.attempts += 1;
    this.combo = 0;
    this.hearts = Math.max(0, this.hearts - 1);
    addMistake(this.mistakes, expected);
    this.store?.recordAttempt(expected.stringIndex, expected.fret, {
      correct: false,
      responseMs: stepMs,
      combo: 0,
    });

    if (this.hearts <= 0) {
      this.finished = true;
      this.cleared = false;
      this.store?.recordHighScore('arpeggio', this.score);
    }

    return {
      correct: false,
      expectedPosition: expected,
      stepDegree: expected.degree,
      formulaTip: this.pattern.tipZh,
      hearts: this.hearts,
      finished: this.finished,
    };
  }

  getState() {
    return {
      score: this.score,
      combo: this.combo,
      multiplier: computeMultiplier(this.combo),
      hearts: this.hearts,
      maxHearts: this.maxHearts,
      questionIndex: this.questionIndex,
      totalQuestions: this.totalQuestions,
      progression: this.progression,
      pattern: this.pattern,
      currentQuestion: this.currentQuestion,
      finished: this.finished,
      cleared: this.cleared,
    };
  }

  getSummary() {
    return summarizeBase({
      mode: 'arpeggio',
      score: this.score,
      hits: this.hits,
      attempts: this.attempts,
      maxCombo: this.maxCombo,
      cleared: this.cleared,
      mistakes: this.mistakes,
      totalResponseMs: this.totalResponseMs,
    });
  }
}
