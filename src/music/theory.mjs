/**
 * 4-string standard bass (E1-A1-D2-G2) music theory & geometry helpers.
 * Top-to-bottom order matches right-handed player POV (1弦 G at top, 4弦 E at bottom).
 */

export const STRINGS = [
  { index: 0, name: 'G', label: '1弦 G', openMidi: 43, openOctave: 2, gauge: 1.6 },
  { index: 1, name: 'D', label: '2弦 D', openMidi: 38, openOctave: 2, gauge: 2.5 },
  { index: 2, name: 'A', label: '3弦 A', openMidi: 33, openOctave: 1, gauge: 3.5 },
  { index: 3, name: 'E', label: '4弦 E', openMidi: 28, openOctave: 1, gauge: 4.6 },
];

export const MAX_FRET = 15;
export const INLAY_FRETS = [3, 5, 7, 9, 12, 15];

export const PITCH_CLASSES_SHARP = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
];

export const PITCH_CLASSES_FLAT = [
  'C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B',
];

export const SOLFEGE_SHARP = [
  'Do', '#Do', 'Re', '#Re', 'Mi', 'Fa', '#Fa', 'Sol', '#Sol', 'La', '#La', 'Si',
];

export const SOLFEGE_FLAT = [
  'Do', 'bRe', 'Re', 'bMi', 'Mi', 'Fa', 'bSol', 'Sol', 'bLa', 'La', 'bSi', 'Si',
];

export const JIANPU_SHARP = [
  '1', '#1', '2', '#2', '3', '4', '#4', '5', '#5', '6', '#6', '7',
];

export const JIANPU_FLAT = [
  '1', 'b2', '2', 'b3', '3', '4', 'b5', '5', 'b6', '6', 'b7', '7',
];

const DIATONIC_LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

export const NATURAL_PITCH_CLASSES = new Set([0, 2, 4, 5, 7, 9, 11]);

/** Compute MIDI note number for a string index (0..3) and fret (0..MAX_FRET). */
export function getMidiNote(stringIndex, fret) {
  const stringInfo = STRINGS[stringIndex];
  if (!stringInfo) {
    throw new RangeError(`Invalid string index: ${stringIndex}`);
  }
  return stringInfo.openMidi + fret;
}

/** Convert a MIDI note number to frequency in Hz (A4 = 440 Hz). */
export function midiToFrequency(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/** Return pitch class 0..11 (C = 0) for a given string and fret. */
export function getPitchClass(stringIndex, fret) {
  return ((getMidiNote(stringIndex, fret) % 12) + 12) % 12;
}

/** Whether a pitch class (0..11) is a natural note (no accidental). */
export function isNaturalPitchClass(pitchClass) {
  return NATURAL_PITCH_CLASSES.has(((pitchClass % 12) + 12) % 12);
}

/** Format a pitch class using sharp, flat, or dual enharmonic notation. */
export function formatNoteName(pitchClass, accidentalPref = 'sharp') {
  const pc = ((pitchClass % 12) + 12) % 12;
  const sharp = PITCH_CLASSES_SHARP[pc];
  const flat = PITCH_CLASSES_FLAT[pc];
  if (sharp === flat) {
    return sharp;
  }
  if (accidentalPref === 'flat') {
    return flat;
  }
  if (accidentalPref === 'both') {
    return `${sharp}/${flat}`;
  }
  return sharp;
}

/** Format full note with octave number, e.g. E1, F#1, G2. */
export function formatFullNote(stringIndex, fret, accidentalPref = 'sharp') {
  const midi = getMidiNote(stringIndex, fret);
  const pc = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  return `${formatNoteName(pc, accidentalPref)}${octave}`;
}

function formatByTable(pitchClass, sharpTable, flatTable, accidentalPref = 'sharp') {
  const pc = ((pitchClass % 12) + 12) % 12;
  const sharp = sharpTable[pc];
  const flat = flatTable[pc];
  if (sharp === flat) return sharp;
  if (accidentalPref === 'flat') return flat;
  if (accidentalPref === 'both') return `${sharp}/${flat}`;
  return sharp;
}

/** Format fixed-Do solfege (Do..Si) using sharp, flat, or dual enharmonic spelling. */
export function formatSolfege(pitchClass, accidentalPref = 'sharp') {
  return formatByTable(pitchClass, SOLFEGE_SHARP, SOLFEGE_FLAT, accidentalPref);
}

/** Format numbered musical notation (1..7) using sharp, flat, or dual spelling. */
export function formatJianpu(pitchClass, accidentalPref = 'sharp') {
  return formatByTable(pitchClass, JIANPU_SHARP, JIANPU_FLAT, accidentalPref);
}

/** Format primary/secondary/combined note labels according to user display preference. */
export function formatNoteDisplay(
  pitchClass,
  { noteDisplay = 'both', accidentalPref = 'sharp', compact = false } = {},
) {
  const letter = formatNoteName(pitchClass, accidentalPref);
  const solfege = formatSolfege(pitchClass, accidentalPref);

  if (noteDisplay === 'letter') {
    return { primary: letter, secondary: '', combined: letter };
  }
  if (noteDisplay === 'solfege') {
    return { primary: solfege, secondary: '', combined: solfege };
  }
  const sep = compact ? '·' : ' · ';
  return {
    primary: letter,
    secondary: solfege,
    combined: `${letter}${sep}${solfege}`,
  };
}

/**
 * Compute standard 4-string electric bass written staff info (sounding 8vb,
 * so writtenMidi = midi + 12) relative to Bass Clef (Line 3 = D3 = diatonicStep 22).
 */
export function getBassStaffInfo(midi, accidentalPref = 'sharp') {
  const pitchClass = ((midi % 12) + 12) % 12;
  const writtenMidi = midi + 12;
  const writtenOctave = Math.floor(writtenMidi / 12) - 1;

  const spelled =
    accidentalPref === 'flat'
      ? PITCH_CLASSES_FLAT[pitchClass]
      : PITCH_CLASSES_SHARP[pitchClass];
  const letter = spelled[0];
  const accidental = spelled.length > 1 ? spelled.slice(1) : '';
  const letterIdx = DIATONIC_LETTERS.indexOf(letter);
  const diatonicStep = writtenOctave * 7 + letterIdx;
  const staffOffset = diatonicStep - 22; // D3 (Line 3) = 22

  const ledgerLines = [];
  if (diatonicStep <= 16) {
    for (let step = 16; step >= diatonicStep; step -= 2) {
      ledgerLines.push(step);
    }
    ledgerLines.sort((a, b) => a - b);
  } else if (diatonicStep >= 28) {
    for (let step = 28; step <= diatonicStep; step += 2) {
      ledgerLines.push(step);
    }
  }

  return {
    midi,
    writtenMidi,
    pitchClass,
    letter,
    accidental,
    writtenOctave,
    diatonicStep,
    staffOffset,
    ledgerLines,
    stemDirection: diatonicStep >= 22 ? 'down' : 'up',
    solfege: formatSolfege(pitchClass, accidentalPref),
    jianpu: formatJianpu(pitchClass, accidentalPref),
    jianpuOctaveShift: writtenOctave - 3,
  };
}

/** Canonical string key for a fretboard position. */
export function positionKey(stringIndex, fret) {
  return `${stringIndex}:${fret}`;
}

/** Parse a canonical "stringIndex:fret" position key. */
export function parsePositionKey(key) {
  const [sStr, fStr] = String(key).split(':');
  return { stringIndex: Number(sStr), fret: Number(fStr) };
}

/** Return all valid fretboard position objects matching the requested filters. */
export function getPositionsInRange({
  minFret = 0,
  maxFret = 12,
  stringIndices = [0, 1, 2, 3],
  noteSet = 'natural',
  frets = null,
} = {}) {
  const fretList = Array.isArray(frets)
    ? frets.filter((f) => f >= 0 && f <= MAX_FRET)
    : Array.from(
        { length: Math.max(0, maxFret - minFret + 1) },
        (_, i) => minFret + i,
      );

  const positions = [];
  for (const stringIndex of stringIndices) {
    if (!STRINGS[stringIndex]) continue;
    for (const fret of fretList) {
      const midi = getMidiNote(stringIndex, fret);
      const pitchClass = midi % 12;
      if (noteSet === 'natural' && !isNaturalPitchClass(pitchClass)) {
        continue;
      }
      positions.push({
        stringIndex,
        fret,
        midi,
        pitchClass,
        key: positionKey(stringIndex, fret),
      });
    }
  }
  return positions;
}

/** Find all fretboard positions producing a given pitch class within the filter. */
export function getAllPositionsForPitchClass(pitchClass, opts = {}) {
  const targetPc = ((pitchClass % 12) + 12) % 12;
  const candidates = getPositionsInRange({
    noteSet: 'chromatic',
    ...opts,
  });
  return candidates.filter((pos) => pos.pitchClass === targetPc);
}

/** Find other-string positions with the exact same MIDI pitch. */
export function getUnisonPositions(stringIndex, fret, minFret = 0, maxFret = 15) {
  const targetMidi = getMidiNote(stringIndex, fret);
  const results = [];
  for (const str of STRINGS) {
    if (str.index === stringIndex) continue;
    const targetFret = targetMidi - str.openMidi;
    if (targetFret >= minFret && targetFret <= maxFret) {
      results.push({
        stringIndex: str.index,
        fret: targetFret,
        midi: targetMidi,
        pitchClass: targetMidi % 12,
        key: positionKey(str.index, targetFret),
        tip:
          str.index < stringIndex
            ? `同音异弦：往细弦移 ${stringIndex - str.index} 根 + 往琴头左移 ${fret - targetFret} 品`
            : `同音异弦：往粗弦移 ${str.index - stringIndex} 根 + 往高把位右移 ${targetFret - fret} 品`,
      });
    }
  }
  return results;
}

/** Find +12 semitone octave targets, prioritizing cross-string bass shapes. */
export function getOctaveTargets(stringIndex, fret, minFret = 0, maxFret = 15) {
  const targetMidi = getMidiNote(stringIndex, fret) + 12;
  const crossString = [];
  const sameString = [];

  for (const str of STRINGS) {
    const targetFret = targetMidi - str.openMidi;
    if (targetFret < minFret || targetFret > maxFret) continue;
    const stringDiff = str.index - stringIndex; // negative = thinner string
    const fretDiff = targetFret - fret;

    if (str.index < stringIndex) {
      let tip = `高八度：往细弦移 ${-stringDiff} 根 + `;
      if (stringDiff === -2 && fretDiff === 2) {
        tip = '高八度：往细弦跨 2 根 + 往高把位右移 2 品';
      } else if (fretDiff >= 0) {
        tip += `右移 ${fretDiff} 品`;
      } else {
        tip += `左移 ${-fretDiff} 品`;
      }
      crossString.push({
        stringIndex: str.index,
        fret: targetFret,
        midi: targetMidi,
        pitchClass: targetMidi % 12,
        key: positionKey(str.index, targetFret),
        tip,
      });
    } else if (str.index === stringIndex) {
      sameString.push({
        stringIndex: str.index,
        fret: targetFret,
        midi: targetMidi,
        pitchClass: targetMidi % 12,
        key: positionKey(str.index, targetFret),
        tip: '同弦高八度：沿同一根弦往高把位右移 12 品',
      });
    }
  }

  return crossString.length > 0 ? crossString : sameString;
}

/** Find +7 semitone fifth targets, prioritizing adjacent thinner string (+2 frets). */
export function getFifthTargets(stringIndex, fret, minFret = 0, maxFret = 15) {
  const targetMidi = getMidiNote(stringIndex, fret) + 7;
  const crossString = [];
  const sameString = [];

  for (const str of STRINGS) {
    const targetFret = targetMidi - str.openMidi;
    if (targetFret < minFret || targetFret > maxFret) continue;
    const stringDiff = str.index - stringIndex;
    const fretDiff = targetFret - fret;

    if (str.index < stringIndex) {
      let tip = `纯五度：往细弦移 ${-stringDiff} 根 + 调整 ${fretDiff} 品`;
      if (stringDiff === -1 && fretDiff === 2) {
        tip = '纯五度：往细弦移 1 根 + 往高把位右移 2 品';
      } else if (stringDiff === -2 && fretDiff === -3) {
        tip = '纯五度：往细弦跨 2 根 + 往琴头左移 3 品';
      }
      crossString.push({
        stringIndex: str.index,
        fret: targetFret,
        midi: targetMidi,
        pitchClass: targetMidi % 12,
        key: positionKey(str.index, targetFret),
        tip,
      });
    } else if (str.index === stringIndex) {
      sameString.push({
        stringIndex: str.index,
        fret: targetFret,
        midi: targetMidi,
        pitchClass: targetMidi % 12,
        key: positionKey(str.index, targetFret),
        tip: '同弦纯五度：沿同一根弦右移 7 品',
      });
    }
  }

  return crossString.length > 0 ? crossString : sameString;
}

/** Build a concise Chinese memory anchor hint referencing open strings or inlay dots. */
export function getAnchorHint(stringIndex, fret, accidentalPref = 'sharp') {
  const str = STRINGS[stringIndex];
  const noteName = formatNoteName(getPitchClass(stringIndex, fret), accidentalPref);
  const strName = str.name;

  if (fret === 0) {
    return `${str.label} 空弦 = ${noteName}（最基础的空弦音高锚点）`;
  }
  if (fret === 12) {
    return `${strName} 弦 12 品 = ${noteName}（双圆点八度记号，和 ${strName} 空弦同名高八度）`;
  }
  if (fret === 5 && stringIndex > 0) {
    const thinner = STRINGS[stringIndex - 1];
    return `${strName} 弦 5 品 = ${noteName}（5 品记号点，和下一根 ${thinner.name} 空弦同音）`;
  }
  if (INLAY_FRETS.includes(fret)) {
    return `${strName} 弦 ${fret} 品 = ${noteName}（指板第 ${fret} 品圆点记号位置）`;
  }

  // Find nearest landmark (0, 3, 5, 7, 9, 12, 15)
  const landmarks = [0, ...INLAY_FRETS];
  let nearest = 0;
  let minDiff = Infinity;
  for (const lm of landmarks) {
    const diff = Math.abs(fret - lm);
    if (diff < minDiff) {
      minDiff = diff;
      nearest = lm;
    }
  }
  const lmNote = formatNoteName(getPitchClass(stringIndex, nearest), accidentalPref);
  const dir = fret > nearest ? `右移 ${fret - nearest} 品` : `左移 ${nearest - fret} 品`;
  const lmLabel = nearest === 0 ? `${strName} 空弦 ${lmNote}` : `${nearest} 品记号点 ${lmNote}`;
  return `${strName} 弦 ${fret} 品 = ${noteName}（由 ${lmLabel} 往${dir}）`;
}

// ==================== 4-STRING BASS CHORDS & ARPEGGIOS ====================

export const CHORD_QUALITIES = {
  maj: {
    id: 'maj',
    suffix: '',
    nameZh: '大三和弦',
    formula: '1 - 3 - 5',
    intervals: [0, 4, 7],
    degrees: ['R', '3', '5'],
    level: 'triad',
    tipZh: '大三度 = 细一弦左移1品；纯五度 = 细一弦右移2品',
  },
  min: {
    id: 'min',
    suffix: 'm',
    nameZh: '小三和弦',
    formula: '1 - b3 - 5',
    intervals: [0, 3, 7],
    degrees: ['R', 'b3', '5'],
    level: 'triad',
    tipZh: '小三度 = 同弦右移3品(或细一弦左移2品)；纯五度 = 细一弦右移2品',
  },
  dom7: {
    id: 'dom7',
    suffix: '7',
    nameZh: '属七和弦',
    formula: '1 - 3 - 5 - b7',
    intervals: [0, 4, 7, 10],
    degrees: ['R', '3', '5', 'b7'],
    level: 'seventh',
    tipZh: '小七度(b7) = 跨两细弦同品位，贝斯布鲁斯/放克灵魂音！',
  },
  maj7: {
    id: 'maj7',
    suffix: 'maj7',
    nameZh: '大七和弦',
    formula: '1 - 3 - 5 - 7',
    intervals: [0, 4, 7, 11],
    degrees: ['R', '3', '5', '7'],
    level: 'seventh',
    tipZh: '大七度(7) = 跨两细弦右移1品（高八度退1品）',
  },
  min7: {
    id: 'min7',
    suffix: 'm7',
    nameZh: '小七和弦',
    formula: '1 - b3 - 5 - b7',
    intervals: [0, 3, 7, 10],
    degrees: ['R', 'b3', '5', 'b7'],
    level: 'seventh',
    tipZh: '小三度 + 纯五度 + 跨两细弦同品位 b7',
  },
  m7b5: {
    id: 'm7b5',
    suffix: 'm7b5',
    nameZh: '半减七和弦',
    formula: '1 - b3 - b5 - b7',
    intervals: [0, 3, 6, 10],
    degrees: ['R', 'b3', 'b5', 'b7'],
    level: 'seventh',
    tipZh: '减五度(b5) = 细一弦右移1品；小七度(b7) = 跨两细弦同品位',
  },
};

export function getChordQuality(qualityId) {
  return CHORD_QUALITIES[qualityId] || CHORD_QUALITIES.maj;
}

export function formatChordSymbol(rootPc, qualityId, accidentalPref = 'sharp') {
  const q = getChordQuality(qualityId);
  return `${formatNoteName(rootPc, accidentalPref)}${q.suffix}`;
}

export function getChordTones(rootPc, qualityId, accidentalPref = 'sharp') {
  const q = getChordQuality(qualityId);
  return q.intervals.map((interval, idx) => {
    const pitchClass = (((rootPc + interval) % 12) + 12) % 12;
    return {
      degree: q.degrees[idx],
      interval,
      pitchClass,
      noteName: formatNoteName(pitchClass, accidentalPref),
      solfege: formatSolfege(pitchClass, accidentalPref),
      jianpu: formatJianpu(pitchClass, accidentalPref),
    };
  });
}

const PREFERRED_INTERVAL_OFFSETS = {
  0: [{ ds: 0, df: 0 }],
  3: [
    { ds: -1, df: -2 },
    { ds: 0, df: 3 },
  ],
  4: [{ ds: -1, df: -1 }],
  6: [{ ds: -1, df: 1 }],
  7: [{ ds: -1, df: 2 }],
  10: [{ ds: -2, df: 0 }],
  11: [{ ds: -2, df: 1 }],
};

/**
 * Compute an ergonomic 1-position ascending 4-string bass arpeggio shape
 * starting from `rootPos = { stringIndex, fret }`, or null if unsolvable in range.
 */
export function getChordBoxPositions(rootPos, qualityId, minFret = 0, maxFret = MAX_FRET) {
  const q = getChordQuality(qualityId);
  if (!rootPos || rootPos.fret < minFret || rootPos.fret > maxFret) return null;

  const rootMidi = getMidiNote(rootPos.stringIndex, rootPos.fret);
  const results = [];

  for (let i = 0; i < q.intervals.length; i += 1) {
    const interval = q.intervals[i];
    const degree = q.degrees[i];
    const targetMidi = rootMidi + interval;
    let chosen = null;

    // 1. Try ergonomic bass box offsets first
    const prefs = PREFERRED_INTERVAL_OFFSETS[interval] || [];
    for (const off of prefs) {
      const sIdx = rootPos.stringIndex + off.ds;
      const f = rootPos.fret + off.df;
      if (
        STRINGS[sIdx] &&
        f >= minFret &&
        f <= maxFret &&
        getMidiNote(sIdx, f) === targetMidi
      ) {
        chosen = { stringIndex: sIdx, fret: f };
        break;
      }
    }

    // 2. Fallback: pick valid position with matching exact MIDI & minimal stretch
    if (!chosen) {
      let bestScore = Infinity;
      for (const s of STRINGS) {
        const f = targetMidi - s.openMidi;
        if (f < minFret || f > maxFret) continue;
        // Prefer staying on same or thinner strings, minimal fret distance from root
        const stringPenalty = s.index > rootPos.stringIndex ? 20 : 0;
        const stretch = Math.abs(f - rootPos.fret);
        const score = stringPenalty + stretch;
        if (score < bestScore) {
          bestScore = score;
          chosen = { stringIndex: s.index, fret: f };
        }
      }
    }

    if (!chosen) return null;

    results.push({
      degree,
      interval,
      stringIndex: chosen.stringIndex,
      fret: chosen.fret,
      midi: targetMidi,
      pitchClass: targetMidi % 12,
      key: positionKey(chosen.stringIndex, chosen.fret),
    });
  }

  return results;
}

/** Return all fretboard positions belonging to a chord, annotated with degree & isRoot. */
export function getAllChordPositionsOnNeck(
  rootPc,
  qualityId,
  minFret = 0,
  maxFret = MAX_FRET,
) {
  const tones = getChordTones(rootPc, qualityId);
  const byPc = new Map(tones.map((t) => [t.pitchClass, t]));
  const all = getPositionsInRange({
    minFret,
    maxFret,
    stringIndices: [0, 1, 2, 3],
    noteSet: 'chromatic',
  });

  const matched = [];
  for (const pos of all) {
    const tone = byPc.get(pos.pitchClass);
    if (!tone) continue;
    matched.push({
      ...pos,
      degree: tone.degree,
      interval: tone.interval,
      isRoot: tone.interval === 0,
    });
  }
  return matched;
}

// ==================== 4-STRING BASS SCALES & MODES ====================

export const SCALE_TYPES = {
  major: {
    id: 'major',
    nameZh: '自然大调',
    shortZh: '自然大调',
    formula: '1 - 2 - 3 - 4 - 5 - 6 - 7 - 8',
    intervals: [0, 2, 4, 5, 7, 9, 11, 12],
    degrees: ['1', '2', '3', '4', '5', '6', '7', '8'],
    level: 'basic',
    tipZh: '经典一把位大调指型：2-4 / 1-2-4 / 1-3-4（中指按根音最顺手）',
  },
  minor: {
    id: 'minor',
    nameZh: '自然小调',
    shortZh: '自然小调',
    formula: '1 - 2 - b3 - 4 - 5 - b6 - b7 - 8',
    intervals: [0, 2, 3, 5, 7, 8, 10, 12],
    degrees: ['1', '2', 'b3', '4', '5', 'b6', 'b7', '8'],
    level: 'basic',
    tipZh: '食指按根音：1-3-4 / 1-3-4 / 1-3，四度定弦下非常对称',
  },
  pent_minor: {
    id: 'pent_minor',
    nameZh: '小调五声',
    shortZh: '小调五声',
    formula: '1 - b3 - 4 - 5 - b7 - 8',
    intervals: [0, 3, 5, 7, 10, 12],
    degrees: ['1', 'b3', '4', '5', 'b7', '8'],
    level: 'pentatonic',
    tipZh: '摇滚/放克加花神器：每根弦仅 2 个音（1-4 / 1-3 / 1-3）',
  },
  pent_major: {
    id: 'pent_major',
    nameZh: '大调五声',
    shortZh: '大调五声',
    formula: '1 - 2 - 3 - 5 - 6 - 8',
    intervals: [0, 2, 4, 7, 9, 12],
    degrees: ['1', '2', '3', '5', '6', '8'],
    level: 'pentatonic',
    tipZh: '去掉半音碰撞，流行走低音线最安全明亮的 5 个音',
  },
  blues: {
    id: 'blues',
    nameZh: '布鲁斯音阶',
    shortZh: '布鲁斯',
    formula: '1 - b3 - 4 - b5 - 5 - b7 - 8',
    intervals: [0, 3, 5, 6, 7, 10, 12],
    degrees: ['1', 'b3', '4', 'b5', '5', 'b7', '8'],
    level: 'groove',
    tipZh: '在小调五声里加入 b5 蓝调经过音，瞬间拉满律动感',
  },
  dorian: {
    id: 'dorian',
    nameZh: '多利亚调式',
    shortZh: '多利亚',
    formula: '1 - 2 - b3 - 4 - 5 - 6 - b7 - 8',
    intervals: [0, 2, 3, 5, 7, 9, 10, 12],
    degrees: ['1', '2', 'b3', '4', '5', '6', 'b7', '8'],
    level: 'groove',
    tipZh: '小调基础上把 b6 升为大六度 6，搭配小七和弦 (m7) 超带感',
  },
};

export function getScaleType(scaleId) {
  return SCALE_TYPES[scaleId] || SCALE_TYPES.major;
}

export function formatScaleName(rootPc, scaleId, accidentalPref = 'sharp') {
  const s = getScaleType(scaleId);
  return `${formatNoteName(rootPc, accidentalPref)} ${s.shortZh}`;
}

export function getScaleTones(rootPc, scaleId, accidentalPref = 'sharp') {
  const s = getScaleType(scaleId);
  return s.intervals
    .map((interval, idx) => ({ interval, degree: s.degrees[idx] }))
    .filter((item) => item.interval < 12)
    .map((item) => {
      const pitchClass = (((rootPc + item.interval) % 12) + 12) % 12;
      return {
        degree: item.degree,
        interval: item.interval,
        pitchClass,
        noteName: formatNoteName(pitchClass, accidentalPref),
        solfege: formatSolfege(pitchClass, accidentalPref),
        jianpu: formatJianpu(pitchClass, accidentalPref),
      };
    });
}

export const SCALE_FINGERINGS = {
  middle: {
    id: 'middle',
    nameZh: '中指把位',
    shortZh: '2指起',
    tipZh: '中指按根音，手型稳定在 4 品跨度内（2-4 / 1-2-4 / 1-3-4），大调最经典把位',
  },
  index: {
    id: 'index',
    nameZh: '食指把位',
    shortZh: '1指起',
    tipZh: '食指按根音往高把位延伸（不向左退品），小调/五声及低把位最顺手',
  },
  pinky: {
    id: 'pinky',
    nameZh: '小指把位',
    shortZh: '4指起',
    tipZh: '小指按根音往低把位回缩，横跨四根弦，低把位衔接和弦超顺手',
  },
  shift: {
    id: 'shift',
    nameZh: '双弦滑把',
    shortZh: '双弦滑把',
    tipZh: '沿 2 根弦横向往高把位推进（如大调两组相同的全-全-半四音列），过门加花利器',
  },
};

const SCALE_FINGERING_OFFSETS = {
  middle: {
    0: [{ ds: 0, df: 0, finger: '2' }],
    2: [{ ds: 0, df: 2, finger: '4' }],
    3: [
      { ds: -1, df: -2, finger: '1' },
      { ds: 0, df: 3, finger: '4' },
    ],
    4: [{ ds: -1, df: -1, finger: '1' }],
    5: [{ ds: -1, df: 0, finger: '2' }],
    6: [{ ds: -1, df: 1, finger: '3' }],
    7: [{ ds: -1, df: 2, finger: '4' }],
    8: [
      { ds: -2, df: -2, finger: '1' },
      { ds: -1, df: 3, finger: '4' },
    ],
    9: [{ ds: -2, df: -1, finger: '1' }],
    10: [{ ds: -2, df: 0, finger: '2' }],
    11: [{ ds: -2, df: 1, finger: '3' }],
    12: [{ ds: -2, df: 2, finger: '4' }],
  },
  index: {
    0: [{ ds: 0, df: 0, finger: '1' }],
    2: [{ ds: 0, df: 2, finger: '2' }],
    3: [{ ds: 0, df: 3, finger: '4' }],
    4: [{ ds: 0, df: 4, finger: '4' }],
    5: [{ ds: -1, df: 0, finger: '1' }],
    6: [{ ds: -1, df: 1, finger: '2' }],
    7: [{ ds: -1, df: 2, finger: '3' }],
    8: [{ ds: -1, df: 3, finger: '4' }],
    9: [{ ds: -1, df: 4, finger: '4' }],
    10: [{ ds: -2, df: 0, finger: '1' }],
    11: [{ ds: -2, df: 1, finger: '2' }],
    12: [{ ds: -2, df: 2, finger: '3' }],
  },
  pinky: {
    0: [{ ds: 0, df: 0, finger: '4' }],
    2: [{ ds: -1, df: -3, finger: '1' }],
    3: [{ ds: -1, df: -2, finger: '2' }],
    4: [{ ds: -1, df: -1, finger: '3' }],
    5: [{ ds: -1, df: 0, finger: '4' }],
    6: [
      { ds: -2, df: -4, finger: '1' },
      { ds: -1, df: 1, finger: '4' },
    ],
    7: [{ ds: -2, df: -3, finger: '1' }],
    8: [{ ds: -2, df: -2, finger: '2' }],
    9: [{ ds: -2, df: -1, finger: '3' }],
    10: [{ ds: -2, df: 0, finger: '4' }],
    11: [
      { ds: -3, df: -4, finger: '1' },
      { ds: -2, df: 1, finger: '4' },
    ],
    12: [
      { ds: -3, df: -3, finger: '2' },
      { ds: -2, df: 2, finger: '4' },
    ],
  },
  shift: {
    0: [{ ds: 0, df: 0, finger: '1' }],
    2: [{ ds: 0, df: 2, finger: '2' }],
    3: [{ ds: 0, df: 3, finger: '3' }],
    4: [{ ds: 0, df: 4, finger: '4' }],
    5: [{ ds: 0, df: 5, finger: '4' }],
    6: [{ ds: -1, df: 1, finger: '1' }],
    7: [{ ds: -1, df: 2, finger: '1' }],
    8: [{ ds: -1, df: 3, finger: '2' }],
    9: [{ ds: -1, df: 4, finger: '3' }],
    10: [{ ds: -1, df: 5, finger: '4' }],
    11: [{ ds: -1, df: 6, finger: '4' }],
    12: [{ ds: -1, df: 7, finger: '4' }],
  },
};

function resolveScaleFingeringId(scaleId, fingeringId = 'auto') {
  if (fingeringId && fingeringId !== 'auto' && SCALE_FINGERINGS[fingeringId]) {
    return fingeringId;
  }
  return scaleId === 'major' || scaleId === 'pent_major' ? 'middle' : 'index';
}

/**
 * Compute an ergonomic 1-octave 4-string bass scale box starting from
 * `rootPos = { stringIndex, fret }` using the requested fingering ('auto' | 'middle' | 'index' | 'pinky' | 'shift').
 */
export function getScaleBoxPositions(
  rootPos,
  scaleId,
  minFret = 0,
  maxFret = MAX_FRET,
  fingeringId = 'auto',
  { strict = false } = {},
) {
  const scale = getScaleType(scaleId);
  if (!rootPos || rootPos.fret < minFret || rootPos.fret > maxFret) return null;

  const resolvedFingering = resolveScaleFingeringId(scale.id, fingeringId);
  const offsetTable = SCALE_FINGERING_OFFSETS[resolvedFingering] || SCALE_FINGERING_OFFSETS.middle;

  const rootMidi = getMidiNote(rootPos.stringIndex, rootPos.fret);
  const results = [];

  for (let i = 0; i < scale.intervals.length; i += 1) {
    const interval = scale.intervals[i];
    const degree = scale.degrees[i];
    const targetMidi = rootMidi + interval;
    let chosen = null;

    const prefs = offsetTable[interval] || [];
    for (const off of prefs) {
      const sIdx = rootPos.stringIndex + off.ds;
      const f = rootPos.fret + off.df;
      if (
        STRINGS[sIdx] &&
        f >= minFret &&
        f <= maxFret &&
        getMidiNote(sIdx, f) === targetMidi
      ) {
        chosen = { stringIndex: sIdx, fret: f, finger: off.finger };
        break;
      }
    }

    if (!chosen && !strict) {
      let bestScore = Infinity;
      for (const s of STRINGS) {
        const f = targetMidi - s.openMidi;
        if (f < minFret || f > maxFret) continue;
        const stringPenalty = s.index > rootPos.stringIndex ? 20 : 0;
        const stretch = Math.abs(f - rootPos.fret);
        const score = stringPenalty + stretch;
        if (score < bestScore) {
          bestScore = score;
          chosen = { stringIndex: s.index, fret: f, finger: f === 0 ? '0' : '1' };
        }
      }
    }

    if (!chosen) return null;

    results.push({
      degree,
      interval,
      stringIndex: chosen.stringIndex,
      fret: chosen.fret,
      finger: chosen.finger,
      fingeringId: resolvedFingering,
      midi: targetMidi,
      pitchClass: targetMidi % 12,
      key: positionKey(chosen.stringIndex, chosen.fret),
    });
  }

  return results;
}

/** Return availability & strict box for all 4 classic scale fingerings at a root position. */
export function getAvailableScaleFingerings(
  rootPos,
  scaleId,
  minFret = 0,
  maxFret = MAX_FRET,
) {
  return Object.keys(SCALE_FINGERINGS).map((id) => {
    const box = getScaleBoxPositions(rootPos, scaleId, minFret, maxFret, id, { strict: true });
    return {
      id,
      available: Boolean(box),
      box,
    };
  });
}

/** Return all fretboard positions belonging to a scale, annotated with degree & isRoot. */
export function getAllScalePositionsOnNeck(
  rootPc,
  scaleId,
  minFret = 0,
  maxFret = MAX_FRET,
) {
  const tones = getScaleTones(rootPc, scaleId);
  const byPc = new Map(tones.map((t) => [t.pitchClass, t]));
  const all = getPositionsInRange({
    minFret,
    maxFret,
    stringIndices: [0, 1, 2, 3],
    noteSet: 'chromatic',
  });

  const matched = [];
  for (const pos of all) {
    const tone = byPc.get(pos.pitchClass);
    if (!tone) continue;
    matched.push({
      ...pos,
      degree: tone.degree,
      interval: tone.interval,
      isRoot: tone.interval === 0,
    });
  }
  return matched;
}

// ==================== 4-STRING BASS ARPEGGIO PATTERNS & PROGRESSIONS ====================

export const ARPEGGIO_PATTERNS = {
  up: {
    id: 'up',
    nameZh: '上行八度',
    badge: '↑',
    tipZh: '从根音一路上行到高八度 8，建立完整把位闭环',
  },
  down: {
    id: 'down',
    nameZh: '下行八度',
    badge: '↓',
    tipZh: '从高八度 8 往下收回到根音 R，乐队过门收尾最常用',
  },
  updown: {
    id: 'updown',
    nameZh: '上下折返',
    badge: '↑↓',
    tipZh: 'R → 3 → 5 → 8 → 5 → 3 → R，经典爬指琶音折返',
  },
  bounce: {
    id: 'bounce',
    nameZh: '律动跳进',
    badge: '⇄',
    tipZh: '先跳纯五度再回三音上八度（R → 5 → 3 → (7) → 8），贝斯律动感拉满',
  },
};

export const ARPEGGIO_PROGRESSIONS = {
  'pop-c': {
    id: 'pop-c',
    nameZh: '流行 1-5-6-4',
    subtitle: 'C → G → Am → F',
    steps: [
      { stringIndex: 2, fret: 3, qualityId: 'maj' },
      { stringIndex: 3, fret: 3, qualityId: 'maj' },
      { stringIndex: 3, fret: 5, qualityId: 'min' },
      { stringIndex: 3, fret: 1, qualityId: 'maj' },
    ],
  },
  'jazz-251': {
    id: 'jazz-251',
    nameZh: '爵士 II-V-I',
    subtitle: 'Dm7 → G7 → Cmaj7 → Am7',
    steps: [
      { stringIndex: 2, fret: 5, qualityId: 'min7' },
      { stringIndex: 3, fret: 3, qualityId: 'dom7' },
      { stringIndex: 2, fret: 3, qualityId: 'maj7' },
      { stringIndex: 3, fret: 5, qualityId: 'min7' },
    ],
  },
  'blues-g': {
    id: 'blues-g',
    nameZh: 'G调布鲁斯',
    subtitle: 'G7 → C7 → G7 → D7',
    steps: [
      { stringIndex: 3, fret: 3, qualityId: 'dom7' },
      { stringIndex: 2, fret: 3, qualityId: 'dom7' },
      { stringIndex: 3, fret: 3, qualityId: 'dom7' },
      { stringIndex: 2, fret: 5, qualityId: 'dom7' },
    ],
  },
};

/**
 * Build an ordered full-octave 4-string bass arpeggio sequence for a root & quality.
 * Appends the ergonomic high octave ('8') and orders by patternId.
 */
export function getArpeggioSequence(
  rootPos,
  qualityId,
  patternId = 'up',
  minFret = 0,
  maxFret = MAX_FRET,
) {
  const baseBox = getChordBoxPositions(rootPos, qualityId, minFret, maxFret);
  if (!baseBox) return null;

  const rootMidi = getMidiNote(rootPos.stringIndex, rootPos.fret);
  const octMidi = rootMidi + 12;
  let octChoice = null;

  const prefStr = rootPos.stringIndex - 2;
  const prefFret = rootPos.fret + 2;
  if (
    STRINGS[prefStr] &&
    prefFret >= minFret &&
    prefFret <= maxFret &&
    getMidiNote(prefStr, prefFret) === octMidi
  ) {
    octChoice = { stringIndex: prefStr, fret: prefFret };
  } else {
    let bestScore = Infinity;
    for (const s of STRINGS) {
      const f = octMidi - s.openMidi;
      if (f < minFret || f > maxFret) continue;
      const stringPenalty = s.index > rootPos.stringIndex ? 20 : 0;
      const stretch = Math.abs(f - rootPos.fret);
      const score = stringPenalty + stretch;
      if (score < bestScore) {
        bestScore = score;
        octChoice = { stringIndex: s.index, fret: f };
      }
    }
  }

  if (!octChoice) return null;

  const highOctPos = {
    degree: '8',
    interval: 12,
    stringIndex: octChoice.stringIndex,
    fret: octChoice.fret,
    midi: octMidi,
    pitchClass: octMidi % 12,
    key: positionKey(octChoice.stringIndex, octChoice.fret),
  };

  const fullAsc = [...baseBox, highOctPos];
  let ordered;

  if (patternId === 'down') {
    ordered = [...fullAsc].reverse();
  } else if (patternId === 'updown') {
    ordered = [...fullAsc, ...fullAsc.slice(0, -1).reverse()];
  } else if (patternId === 'bounce') {
    if (fullAsc.length === 4) {
      ordered = [fullAsc[0], fullAsc[2], fullAsc[1], fullAsc[3]];
    } else {
      ordered = [fullAsc[0], fullAsc[2], fullAsc[1], fullAsc[3], fullAsc[4]];
    }
  } else {
    ordered = fullAsc;
  }

  return ordered.map((item) => ({ ...item }));
}
