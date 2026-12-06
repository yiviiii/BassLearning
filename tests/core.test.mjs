import test from 'node:test';
import assert from 'node:assert/strict';

import {
  STRINGS,
  getMidiNote,
  midiToFrequency,
  getPitchClass,
  formatNoteName,
  formatFullNote,
  formatSolfege,
  formatJianpu,
  formatNoteDisplay,
  getBassStaffInfo,
  getPositionsInRange,
  getUnisonPositions,
  getOctaveTargets,
  getFifthTargets,
  CHORD_QUALITIES,
  formatChordSymbol,
  getChordTones,
  getChordBoxPositions,
  getAllChordPositionsOnNeck,
  SCALE_TYPES,
  SCALE_FINGERINGS,
  formatScaleName,
  getScaleTones,
  getScaleBoxPositions,
  getAvailableScaleFingerings,
  getAllScalePositionsOnNeck,
  ARPEGGIO_PATTERNS,
  ARPEGGIO_PROGRESSIONS,
  getArpeggioSequence,
} from '../src/music/theory.mjs';
import { ProgressStore } from '../src/state/progressStore.mjs';
import { CAMPAIGN_STAGES, getStageCandidates, computeStageStars } from '../src/game/stages.mjs';
import {
  FretSniperEngine,
  BassRushEngine,
  NoteSpyEngine,
  OctaveGrooveEngine,
  ChordGrooveEngine,
  ScaleRunnerEngine,
  ArpeggioEngine,
} from '../src/game/engines.mjs';

function createMemoryStorage() {
  const data = new Map();
  return {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

test('4-string bass tuning, frequencies, and fret equivalences', () => {
  assert.equal(STRINGS.length, 4);
  assert.equal(STRINGS[0].name, 'G');
  assert.equal(STRINGS[3].name, 'E');

  // Open string MIDI & Hz checks: E1=28 (~41.20Hz), A1=33 (55Hz), D2=38 (~73.42Hz), G2=43 (~98Hz)
  assert.equal(getMidiNote(3, 0), 28);
  assert.equal(getMidiNote(2, 0), 33);
  assert.equal(getMidiNote(1, 0), 38);
  assert.equal(getMidiNote(0, 0), 43);

  assert.ok(Math.abs(midiToFrequency(28) - 41.2034) < 0.01);
  assert.ok(Math.abs(midiToFrequency(33) - 55.0) < 0.001);
  assert.ok(Math.abs(midiToFrequency(38) - 73.4162) < 0.01);
  assert.ok(Math.abs(midiToFrequency(43) - 97.9989) < 0.01);

  assert.equal(formatFullNote(3, 0), 'E1');
  assert.equal(formatFullNote(2, 5), 'D2');

  // 5th fret unison equivalence: E string 5th fret == A string open (A1)
  assert.equal(getMidiNote(3, 5), getMidiNote(2, 0));
  const unisons = getUnisonPositions(3, 5);
  assert.ok(unisons.some((u) => u.stringIndex === 2 && u.fret === 0));

  // 12th fret octave == open + 12
  assert.equal(getMidiNote(3, 12), getMidiNote(3, 0) + 12);
  assert.equal(getPitchClass(3, 12), getPitchClass(3, 0));

  // Accidental formatting
  assert.equal(formatNoteName(1, 'sharp'), 'C#');
  assert.equal(formatNoteName(1, 'flat'), 'Db');
  assert.equal(formatNoteName(1, 'both'), 'C#/Db');

  // Bass octave geometry: E string 3rd fret (G1) -> D string 5th fret (G2)
  const octaves = getOctaveTargets(3, 3, 0, 12);
  assert.ok(octaves.some((o) => o.stringIndex === 1 && o.fret === 5));

  // Bass fifth geometry: E string 3rd fret (G1) -> A string 5th fret (D2)
  const fifths = getFifthTargets(3, 3, 0, 12);
  assert.ok(fifths.some((f) => f.stringIndex === 2 && f.fret === 5));
});

test('Solfege, Jianpu, and Bass Clef 8vb staff mapping', () => {
  // Natural & accidental formatting
  assert.equal(formatSolfege(0, 'sharp'), 'Do');
  assert.equal(formatSolfege(7, 'sharp'), 'Sol');
  assert.equal(formatSolfege(6, 'sharp'), '#Fa');
  assert.equal(formatSolfege(6, 'flat'), 'bSol');
  assert.equal(formatSolfege(6, 'both'), '#Fa/bSol');

  assert.equal(formatJianpu(4, 'sharp'), '3');
  assert.equal(formatJianpu(10, 'flat'), 'b7');
  assert.equal(formatJianpu(10, 'both'), '#6/b7');

  assert.equal(formatNoteDisplay(7, { noteDisplay: 'both' }).combined, 'G · Sol');
  assert.equal(formatNoteDisplay(7, { noteDisplay: 'letter' }).combined, 'G');
  assert.equal(formatNoteDisplay(7, { noteDisplay: 'solfege' }).combined, 'Sol');

  // Open 4-string E (MIDI 28 -> written E2, 1 ledger line below)
  const openE = getBassStaffInfo(28, 'sharp');
  assert.equal(openE.writtenMidi, 40);
  assert.equal(openE.diatonicStep, 16);
  assert.deepEqual(openE.ledgerLines, [16]);
  assert.equal(openE.stemDirection, 'up');
  assert.equal(openE.solfege, 'Mi');
  assert.equal(openE.jianpu, '3');
  assert.equal(openE.jianpuOctaveShift, -1);

  // 4-string E 3rd fret G (MIDI 31 -> written G2, Line 1, 0 ledger lines)
  const g1 = getBassStaffInfo(31, 'sharp');
  assert.equal(g1.diatonicStep, 18);
  assert.deepEqual(g1.ledgerLines, []);
  assert.equal(g1.stemDirection, 'up');

  // Open 2-string D (MIDI 38 -> written D3, Line 3 middle line, stem down)
  const openD = getBassStaffInfo(38, 'sharp');
  assert.equal(openD.diatonicStep, 22);
  assert.equal(openD.staffOffset, 0);
  assert.equal(openD.stemDirection, 'down');
  assert.equal(openD.jianpuOctaveShift, 0);

  // 1-string G 5th fret C (MIDI 48 -> written C4, 1 ledger line above)
  const c3 = getBassStaffInfo(48, 'sharp');
  assert.equal(c3.diatonicStep, 28);
  assert.deepEqual(c3.ledgerLines, [28]);
  assert.equal(c3.jianpuOctaveShift, 1);

  // 1-string G 15th fret (MIDI 58 -> A#4 vs Bb4)
  const bbSharp = getBassStaffInfo(58, 'sharp');
  const bbFlat = getBassStaffInfo(58, 'flat');
  assert.equal(bbSharp.letter, 'A');
  assert.equal(bbSharp.accidental, '#');
  assert.equal(bbSharp.diatonicStep, 33);
  assert.deepEqual(bbSharp.ledgerLines, [28, 30, 32]);

  assert.equal(bbFlat.letter, 'B');
  assert.equal(bbFlat.accidental, 'b');
  assert.equal(bbFlat.diatonicStep, 34);
  assert.deepEqual(bbFlat.ledgerLines, [28, 30, 32, 34]);
});

test('ProgressStore tracks mastery, weak positions, and stage stars', () => {
  const store = new ProgressStore(createMemoryStorage());

  // Record mistakes on E string 1st fret (F) and hits on E string 3rd fret (G)
  store.recordAttempt(3, 1, { correct: false, responseMs: 4200, combo: 0 });
  store.recordAttempt(3, 1, { correct: false, responseMs: 3900, combo: 0 });
  store.recordAttempt(3, 3, { correct: true, responseMs: 1200, combo: 1 });
  store.recordAttempt(3, 3, { correct: true, responseMs: 1100, combo: 2 });
  store.recordAttempt(3, 3, { correct: true, responseMs: 1000, combo: 3 });

  const weakF = store.getPositionMastery(3, 1);
  const strongG = store.getPositionMastery(3, 3);
  assert.equal(weakF.status, 'weak');
  assert.equal(strongG.status, 'mastered');
  assert.ok(strongG.score > weakF.score);

  const candidates = getPositionsInRange({ minFret: 0, maxFret: 5, noteSet: 'natural' });
  const weakList = store.getWeakPositions(candidates, 5);
  assert.equal(weakList[0].stringIndex, 3);
  assert.equal(weakList[0].fret, 1);

  const stageRes = store.recordStageResult('anchor-dots', {
    score: 1200,
    accuracy: 95,
    cleared: true,
    stars: computeStageStars({ cleared: true, accuracy: 95, maxCombo: 8 }),
  });
  assert.equal(stageRes.cleared, true);
  assert.equal(stageRes.stars, 3);
});

test('ProgressStore persists 3D fretboard view and flip orientation preferences', () => {
  const storage = createMemoryStorage();
  const store1 = new ProgressStore(storage);
  const initialPrefs = store1.getSnapshot().prefs;

  assert.equal(initialPrefs.viewPreset, '3d');
  assert.equal(initialPrefs.tiltX, 22);
  assert.equal(initialPrefs.yawY, -8);
  assert.equal(initialPrefs.rollZ, -2);
  assert.equal(initialPrefs.flipStrings, false);
  assert.equal(initialPrefs.noteDisplay, 'both');
  assert.equal(initialPrefs.showStaff, true);

  store1.updatePrefs({
    viewPreset: 'player',
    tiltX: 28,
    yawY: -10,
    rollZ: -2.5,
    flipStrings: true,
    noteDisplay: 'solfege',
    showStaff: false,
  });

  const store2 = new ProgressStore(storage);
  const reloadedPrefs = store2.getSnapshot().prefs;
  assert.equal(reloadedPrefs.viewPreset, 'player');
  assert.equal(reloadedPrefs.tiltX, 28);
  assert.equal(reloadedPrefs.yawY, -10);
  assert.equal(reloadedPrefs.rollZ, -2.5);
  assert.equal(reloadedPrefs.flipStrings, true);
  assert.equal(reloadedPrefs.noteDisplay, 'solfege');
  assert.equal(reloadedPrefs.showStaff, false);
});

test('FretSniperEngine validates enharmonics, combo multiplier, and timeout', () => {
  const store = new ProgressStore(createMemoryStorage());
  const candidates = getPositionsInRange({
    minFret: 0,
    maxFret: 12,
    stringIndices: [3],
    noteSet: 'chromatic',
  });

  const engine = new FretSniperEngine({
    candidates,
    specifyString: true,
    variant: 'rounds',
    totalQuestions: 3,
    questionTimeMs: 5000,
    hearts: 2,
    store,
    rng: () => 0.1, // deterministically picks C#/Db (fret 9) or F# etc.
  });

  const q1 = engine.start(1000);
  assert.ok(q1);
  const target = q1.target;

  // Correct hit within 1000ms
  const hitRes = engine.submitFret(target.stringIndex, target.fret, 1800);
  assert.equal(hitRes.correct, true);
  assert.equal(hitRes.combo, 1);
  assert.ok(hitRes.points > 100);

  // Next question -> trigger timeout
  const q2 = engine.nextQuestion(2000);
  assert.ok(q2);
  const tickBefore = engine.tick(4000);
  assert.equal(tickBefore.timedOut, false);
  const tickAfter = engine.tick(7500);
  assert.equal(tickAfter.timedOut, true);
  assert.equal(engine.getState().hearts, 1);
});

test('BassRushEngine spawns, moves, clears, breaches, and wins', () => {
  const candidates = getPositionsInRange({
    minFret: 0,
    maxFret: 5,
    noteSet: 'natural',
  });
  const engine = new BassRushEngine({
    candidates,
    targetClears: 2,
    maxShields: 2,
    baseSpeed: 0.25,
    rng: () => 0.25,
  });

  engine.start(0);
  assert.equal(engine.getState().activeNotes.length, 1);

  const firstNote = engine.getState().activeNotes[0];
  const hit1 = engine.submitFret(firstNote.stringIndex, firstNote.fret, 500);
  assert.equal(hit1.hit, true);
  assert.equal(hit1.finished, false);

  // Next spawned note: let it move past left danger line
  const tickRes = engine.tick(5000, 5500);
  assert.equal(tickRes.breached.length, 1);
  assert.equal(engine.getState().shields, 1);

  // Clear the freshly spawned note to reach targetClears = 2
  const secondNote = engine.getState().activeNotes[0];
  const hit2 = engine.submitFret(secondNote.stringIndex, secondNote.fret, 6000);
  assert.equal(hit2.hit, true);
  assert.equal(hit2.won, true);
  assert.equal(hit2.finished, true);
});

test('NoteSpyEngine & OctaveGrooveEngine validate answers and stage configs', () => {
  // All campaign stages produce valid candidates
  for (const stage of CAMPAIGN_STAGES) {
    const cands = getStageCandidates(stage);
    assert.ok(cands.length > 0, `Stage ${stage.id} must have candidates`);
  }

  const spy = new NoteSpyEngine({
    candidates: getPositionsInRange({ minFret: 0, maxFret: 5 }),
    totalQuestions: 2,
    rng: () => 0.3,
  });
  const sq = spy.start(100);
  const spyHit = spy.submitPitchClass(sq.pitchClass, 900);
  assert.equal(spyHit.correct, true);

  const octave = new OctaveGrooveEngine({
    minFret: 0,
    maxFret: 12,
    noteSet: 'natural',
    relationFilter: 'octave',
    totalQuestions: 2,
    rng: () => 0.2,
  });
  const oq = octave.start(100);
  const validTarget = oq.targets[0];
  const octHit = octave.submitFret(validTarget.stringIndex, validTarget.fret, 1200);
  assert.equal(octHit.correct, true);
  assert.equal(octHit.matchedTarget.midi, oq.anchor.midi + 12);
});

test('Chord theory, 4-string bass box shapes, and ChordGrooveEngine', () => {
  assert.equal(Object.keys(CHORD_QUALITIES).length, 6);
  assert.equal(CAMPAIGN_STAGES.length, 9);

  assert.equal(formatChordSymbol(7, 'dom7', 'sharp'), 'G7');
  assert.equal(formatChordSymbol(9, 'min', 'sharp'), 'Am');
  assert.equal(formatChordSymbol(0, 'maj7', 'sharp'), 'Cmaj7');
  assert.equal(formatChordSymbol(6, 'min7', 'sharp'), 'F#m7');

  const g7Tones = getChordTones(7, 'dom7', 'sharp');
  assert.deepEqual(
    g7Tones.map((t) => `${t.degree}:${t.noteName}`),
    ['R:G', '3:B', '5:D', 'b7:F'],
  );

  // G maj triad from E-3 -> E-3 (G1), A-2 (B1), A-5 (D2)
  const gMajBox = getChordBoxPositions({ stringIndex: 3, fret: 3 }, 'maj', 0, 12);
  assert.deepEqual(
    gMajBox.map((p) => `${p.stringIndex}:${p.fret}`),
    ['3:3', '2:2', '2:5'],
  );

  // G7 from E-3 -> E-3, A-2, A-5, D-3
  const g7Box = getChordBoxPositions({ stringIndex: 3, fret: 3 }, 'dom7', 0, 12);
  assert.deepEqual(
    g7Box.map((p) => `${p.stringIndex}:${p.fret}`),
    ['3:3', '2:2', '2:5', '1:3'],
  );

  // Am7 from E-5 -> exact MIDI intervals [0, 3, 7, 10]
  const am7Box = getChordBoxPositions({ stringIndex: 3, fret: 5 }, 'min7', 0, 12);
  assert.deepEqual(
    am7Box.map((p) => p.midi - am7Box[0].midi),
    [0, 3, 7, 10],
  );

  const neckG7 = getAllChordPositionsOnNeck(7, 'dom7', 0, 12);
  assert.ok(neckG7.some((p) => p.stringIndex === 3 && p.fret === 3 && p.isRoot));
  assert.ok(neckG7.some((p) => p.stringIndex === 1 && p.fret === 3 && p.degree === 'b7'));

  // ChordGrooveEngine multi-step chord completion
  const store = new ProgressStore(createMemoryStorage());
  const chordEngine = new ChordGrooveEngine({
    minFret: 0,
    maxFret: 12,
    noteSet: 'natural',
    qualityFilter: 'sevenths',
    totalQuestions: 2,
    hearts: 3,
    store,
    rng: () => 0.15,
  });

  const q1 = chordEngine.start(100);
  assert.equal(q1.collected.length, 1); // R is pre-anchored
  assert.equal(q1.boxPositions.length, 4);

  // Re-clicking root is ignored
  const reclick = chordEngine.submitFret(q1.root.stringIndex, q1.root.fret, 200);
  assert.equal(reclick.ignored, true);

  // Complete 3, 5, 7 in sequence
  const step1 = chordEngine.submitFret(
    q1.boxPositions[1].stringIndex,
    q1.boxPositions[1].fret,
    600,
  );
  assert.equal(step1.correct, true);
  assert.equal(step1.chordCompleted, false);

  const step2 = chordEngine.submitFret(
    q1.boxPositions[2].stringIndex,
    q1.boxPositions[2].fret,
    1000,
  );
  assert.equal(step2.correct, true);
  assert.equal(step2.chordCompleted, false);

  const step3 = chordEngine.submitFret(
    q1.boxPositions[3].stringIndex,
    q1.boxPositions[3].fret,
    1400,
  );
  assert.equal(step3.correct, true);
  assert.equal(step3.chordCompleted, true);
  assert.equal(step3.combo, 1);
  assert.ok(step3.points > 140);
  assert.equal(step3.finished, false);
});

test('Scale theory, 1-octave 4-string bass boxes, and ScaleRunnerEngine', () => {
  assert.equal(Object.keys(SCALE_TYPES).length, 6);
  assert.equal(formatScaleName(7, 'major', 'sharp'), 'G 自然大调');
  assert.equal(formatScaleName(9, 'pent_minor', 'sharp'), 'A 小调五声');
  assert.equal(formatScaleName(4, 'blues', 'sharp'), 'E 布鲁斯');

  const aBluesTones = getScaleTones(9, 'blues', 'sharp');
  assert.deepEqual(
    aBluesTones.map((t) => `${t.degree}:${t.noteName}`),
    ['1:A', 'b3:C', '4:D', 'b5:D#', '5:E', 'b7:G'],
  );

  // G major from E-3 -> 3:3, 3:5, 2:2, 2:3, 2:5, 1:2, 1:4, 1:5
  const gMajBox = getScaleBoxPositions({ stringIndex: 3, fret: 3 }, 'major', 0, 12);
  assert.deepEqual(
    gMajBox.map((p) => `${p.stringIndex}:${p.fret}`),
    ['3:3', '3:5', '2:2', '2:3', '2:5', '1:2', '1:4', '1:5'],
  );

  // A minor pentatonic from E-5 -> 3:5, 3:8, 2:5, 2:7, 1:5, 1:7
  const aPentBox = getScaleBoxPositions({ stringIndex: 3, fret: 5 }, 'pent_minor', 0, 12);
  assert.deepEqual(
    aPentBox.map((p) => `${p.stringIndex}:${p.fret}`),
    ['3:5', '3:8', '2:5', '2:7', '1:5', '1:7'],
  );

  // A blues from E-5 includes b5 at 2:6
  const aBluesBox = getScaleBoxPositions({ stringIndex: 3, fret: 5 }, 'blues', 0, 12);
  assert.ok(aBluesBox.some((p) => p.degree === 'b5' && p.stringIndex === 2 && p.fret === 6));

  const neckPent = getAllScalePositionsOnNeck(9, 'pent_minor', 0, 12);
  assert.ok(neckPent.some((p) => p.stringIndex === 3 && p.fret === 5 && p.isRoot));
  assert.ok(neckPent.some((p) => p.stringIndex === 1 && p.fret === 5 && p.degree === 'b7'));

  // ScaleRunnerEngine ascending + octave direction check
  const store = new ProgressStore(createMemoryStorage());
  const ascEngine = new ScaleRunnerEngine({
    minFret: 0,
    maxFret: 12,
    noteSet: 'natural',
    scaleFilter: 'pentatonic',
    direction: 'asc',
    totalQuestions: 2,
    hearts: 3,
    store,
    rng: () => 0.1,
  });

  const qAsc = ascEngine.start(100);
  assert.equal(qAsc.startPos.degree, '1');
  for (let i = 1; i < qAsc.orderedPositions.length - 1; i += 1) {
    const pos = qAsc.orderedPositions[i];
    const stepRes = ascEngine.submitFret(pos.stringIndex, pos.fret, 100 + i * 300);
    assert.equal(stepRes.correct, true);
    assert.equal(stepRes.scaleCompleted, false);
  }
  const highOct = qAsc.orderedPositions[qAsc.orderedPositions.length - 1];
  const ascComplete = ascEngine.submitFret(highOct.stringIndex, highOct.fret, 3000);
  assert.equal(ascComplete.correct, true);
  assert.equal(ascComplete.scaleCompleted, true);
  assert.ok(ascComplete.points >= 180);

  // ScaleRunnerEngine descending
  const descEngine = new ScaleRunnerEngine({
    minFret: 0,
    maxFret: 12,
    noteSet: 'natural',
    scaleFilter: 'pentatonic',
    direction: 'desc',
    totalQuestions: 1,
    hearts: 3,
    store,
    rng: () => 0.25,
  });
  const qDesc = descEngine.start(100);
  assert.equal(qDesc.startPos.degree, '8');
  for (let i = 1; i < qDesc.orderedPositions.length; i += 1) {
    const pos = qDesc.orderedPositions[i];
    const res = descEngine.submitFret(pos.stringIndex, pos.fret, 100 + i * 250);
    assert.equal(res.correct, true);
    if (i === qDesc.orderedPositions.length - 1) {
      assert.equal(res.scaleCompleted, true);
      assert.equal(res.finished, true);
    }
  }
});

test('Arpeggio patterns, progressions, and ArpeggioEngine', () => {
  assert.equal(Object.keys(ARPEGGIO_PATTERNS).length, 4);
  assert.equal(Object.keys(ARPEGGIO_PROGRESSIONS).length, 3);

  // G major arpeggio sequences from E-3 (octave 8 at D-5 -> 1:5)
  const gUp = getArpeggioSequence({ stringIndex: 3, fret: 3 }, 'maj', 'up', 0, 12);
  assert.deepEqual(
    gUp.map((p) => `${p.degree}@${p.key}`),
    ['R@3:3', '3@2:2', '5@2:5', '8@1:5'],
  );

  const gDown = getArpeggioSequence({ stringIndex: 3, fret: 3 }, 'maj', 'down', 0, 12);
  assert.deepEqual(
    gDown.map((p) => p.degree),
    ['8', '5', '3', 'R'],
  );

  const gUpDown = getArpeggioSequence({ stringIndex: 3, fret: 3 }, 'maj', 'updown', 0, 12);
  assert.deepEqual(
    gUpDown.map((p) => p.degree),
    ['R', '3', '5', '8', '5', '3', 'R'],
  );

  const g7Bounce = getArpeggioSequence({ stringIndex: 3, fret: 3 }, 'dom7', 'bounce', 0, 12);
  assert.deepEqual(
    g7Bounce.map((p) => p.degree),
    ['R', '5', '3', 'b7', '8'],
  );

  // ArpeggioEngine with jazz-251 progression + updown pattern
  const store = new ProgressStore(createMemoryStorage());
  const arpEngine = new ArpeggioEngine({
    minFret: 0,
    maxFret: 12,
    patternId: 'updown',
    progressionId: 'jazz-251',
    hearts: 3,
    store,
  });

  assert.equal(arpEngine.totalQuestions, 4);
  const q1 = arpEngine.start(100);
  // First chord in jazz-251 is Dm7 from A-5 (2:5)
  assert.equal(q1.quality.id, 'min7');
  assert.equal(q1.root.key, '2:5');
  assert.deepEqual(
    q1.sequence.map((s) => s.degree),
    ['R', 'b3', '5', 'b7', '8', 'b7', '5', 'b3', 'R'],
  );

  // Complete full updown return sequence through R without false alreadyCollected
  for (let i = 1; i < q1.sequence.length; i += 1) {
    const step = q1.sequence[i];
    const res = arpEngine.submitFret(step.stringIndex, step.fret, 100 + i * 250);
    assert.equal(res.correct, true);
    if (i === q1.sequence.length - 1) {
      assert.equal(res.arpeggioCompleted, true);
      assert.equal(res.combo, 1);
      assert.equal(res.finished, false);
    }
  }

  // Next chord in jazz-251 is G7 from E-3 (3:3)
  const q2 = arpEngine.nextQuestion(3000);
  assert.equal(q2.quality.id, 'dom7');
  assert.equal(q2.root.key, '3:3');
});

test('Scale fingerings (middle, index, pinky, shift) and strict ScaleRunnerEngine drill', () => {
  assert.equal(Object.keys(SCALE_FINGERINGS).length, 4);

  const aRoot = { stringIndex: 3, fret: 5 };
  const middleBox = getScaleBoxPositions(aRoot, 'major', 0, 12, 'middle', { strict: true });
  const indexBox = getScaleBoxPositions(aRoot, 'major', 0, 12, 'index', { strict: true });
  const pinkyBox = getScaleBoxPositions(aRoot, 'major', 0, 12, 'pinky', { strict: true });
  const shiftBox = getScaleBoxPositions(aRoot, 'major', 0, 12, 'shift', { strict: true });

  assert.deepEqual(
    middleBox.map((p) => p.key),
    ['3:5', '3:7', '2:4', '2:5', '2:7', '1:4', '1:6', '1:7'],
  );
  assert.deepEqual(
    indexBox.map((p) => p.key),
    ['3:5', '3:7', '3:9', '2:5', '2:7', '2:9', '1:6', '1:7'],
  );
  assert.deepEqual(
    pinkyBox.map((p) => p.key),
    ['3:5', '2:2', '2:4', '2:5', '1:2', '1:4', '0:1', '0:2'],
  );
  assert.deepEqual(
    shiftBox.map((p) => p.key),
    ['3:5', '3:7', '3:9', '3:10', '2:7', '2:9', '2:11', '2:12'],
  );

  // Availability checks: E-5 supports all 4, open E-0 cannot do leftward pinky
  const availE5 = getAvailableScaleFingerings(aRoot, 'major', 0, 12);
  assert.equal(availE5.every((a) => a.available), true);

  const availE0 = getAvailableScaleFingerings({ stringIndex: 3, fret: 0 }, 'major', 0, 12);
  const pinkyE0 = availE0.find((a) => a.id === 'pinky');
  assert.equal(pinkyE0.available, false);

  // Strict pinky drill in ScaleRunnerEngine rejects non-pinky fret with same pitch class
  const store = new ProgressStore(createMemoryStorage());
  const pinkyEngine = new ScaleRunnerEngine({
    minFret: 0,
    maxFret: 12,
    noteSet: 'natural',
    scaleFilter: 'basic',
    fingeringId: 'pinky',
    direction: 'asc',
    totalQuestions: 1,
    hearts: 3,
    store,
    rng: () => 0.25,
  });

  const q = pinkyEngine.start(100);
  assert.equal(q.fingeringId, 'pinky');
  const expectedStep2 = q.orderedPositions[1]; // degree '2' on thinner string (f - 3)
  // Clicking +2 frets on same root string produces same pitch class (degree '2') but WRONG fingering box!
  const wrongFingeringSamePc = pinkyEngine.submitFret(
    q.root.stringIndex,
    q.root.fret + 2,
    500,
  );
  assert.equal(wrongFingeringSamePc.correct, false);
  assert.equal(wrongFingeringSamePc.expectedPosition.key, expectedStep2.key);

  // Now complete with exact pinky positions
  for (let i = 1; i < q.orderedPositions.length; i += 1) {
    const step = q.orderedPositions[i];
    const res = pinkyEngine.submitFret(step.stringIndex, step.fret, 600 + i * 250);
    assert.equal(res.correct, true);
    if (i === q.orderedPositions.length - 1) {
      assert.equal(res.scaleCompleted, true);
      assert.equal(res.finished, true);
    }
  }
});
