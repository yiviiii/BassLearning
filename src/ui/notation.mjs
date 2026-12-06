import {
  STRINGS,
  formatNoteName,
  getBassStaffInfo,
} from '../music/theory.mjs';

const STAFF_LINE_STEPS = [26, 24, 22, 20, 18]; // A3, F3, D3, B2, G2
const LINE_3_Y = 66;
const STEP_PX = 4;

function stepToY(diatonicStep) {
  return LINE_3_Y - (diatonicStep - 22) * STEP_PX;
}

function getRoleColor(role = 'primary') {
  if (role === 'anchor') return '#58b4e8';
  if (role === 'target') return '#3ecf8e';
  if (role === 'wrong') return '#e85d5a';
  return '#f4efe6';
}

function renderJianpuBadge(info) {
  const octClass =
    info.jianpuOctaveShift > 0
      ? 'is-oct-high'
      : info.jianpuOctaveShift < 0
        ? 'is-oct-low'
        : '';
  return `<span class="jianpu-token ${octClass}">${info.jianpu}</span>`;
}

function getNoteXs(count, wide) {
  if (count >= 4) return [78, 120, 162, 202];
  if (count === 3) return [84, 134, 184];
  if (count === 2) return wide ? [96, 156] : [94, 144];
  return wide ? [126] : [114];
}

function renderStaffSvg(notes, accidentalPref, mystery, chordSymbol, wide) {
  const capped = notes.slice(0, 4);
  const viewW = wide ? 220 : 184;
  const noteXs = getNoteXs(capped.length, wide);
  const infos = capped.map((n) => ({
    ...n,
    staff: getBassStaffInfo(n.midi, accidentalPref),
  }));

  const staffLinesMarkup = STAFF_LINE_STEPS.map((step) => {
    const y = stepToY(step);
    return `<line x1="8" y1="${y}" x2="${viewW - 8}" y2="${y}" class="staff-line" />`;
  }).join('');

  // Vector Bass Clef (F-clef anchored on Line 4 / F3 = y:58)
  const bassClefMarkup = `
    <g class="bass-clef-glyph">
      <circle cx="23" cy="58" r="3.4" />
      <path d="M 21 58 C 20 48, 36 45, 38 57 C 40 69, 28 77, 17 83" fill="none" stroke-width="3.2" stroke-linecap="round" />
      <circle cx="44" cy="54" r="2.2" />
      <circle cx="44" cy="62" r="2.2" />
      <text x="27" y="96" class="clef-8vb">8</text>
    </g>
  `;

  const chordSymbolMarkup = chordSymbol
    ? `<text x="64" y="16" class="staff-chord-symbol">${chordSymbol}</text>`
    : '';

  let contentMarkup = '';
  if (mystery) {
    const cx = viewW * 0.62;
    contentMarkup = `
      <circle cx="${cx}" cy="66" r="13" class="staff-mystery-ring" />
      <text x="${cx}" y="72" text-anchor="middle" class="staff-mystery-q">?</text>
    `;
  } else if (infos.length === 0) {
    const cx = viewW * 0.62;
    contentMarkup = `
      <text x="${cx}" y="70" text-anchor="middle" class="staff-empty-hint">点击指板显示记谱</text>
    `;
  } else {
    contentMarkup = infos
      .map((item, idx) => {
        const cx = noteXs[idx];
        const cy = stepToY(item.staff.diatonicStep);
        const color = getRoleColor(item.role);

        const ledgers = item.staff.ledgerLines
          .map((lStep) => {
            const ly = stepToY(lStep);
            return `<line x1="${cx - 10}" y1="${ly}" x2="${cx + 10}" y2="${ly}" class="staff-ledger-line" />`;
          })
          .join('');

        const accGlyph =
          item.staff.accidental === '#'
            ? '♯'
            : item.staff.accidental === 'b'
              ? '♭'
              : '';
        const accMarkup = accGlyph
          ? `<text x="${cx - 13}" y="${cy + 5}" text-anchor="middle" class="staff-accidental" fill="${color}">${accGlyph}</text>`
          : '';

        const stemX = item.staff.stemDirection === 'up' ? cx + 5.6 : cx - 5.6;
        const stemY2 = item.staff.stemDirection === 'up' ? cy - 24 : cy + 24;

        const labelMarkup = item.label
          ? `<text x="${cx}" y="${chordSymbol ? 30 : 12}" text-anchor="middle" class="staff-note-tag" fill="${color}">${item.label}</text>`
          : '';

        return `
          <g class="staff-note-group">
            ${ledgers}
            ${accMarkup}
            <line x1="${stemX}" y1="${cy}" x2="${stemX}" y2="${stemY2}" stroke="${color}" stroke-width="1.9" stroke-linecap="round" />
            <ellipse cx="${cx}" cy="${cy}" rx="6.1" ry="4.3" transform="rotate(-18 ${cx} ${cy})" fill="${color}" />
            ${labelMarkup}
          </g>
        `;
      })
      .join('');
  }

  return `
    <svg class="bass-staff-svg ${wide ? 'is-wide' : ''}" viewBox="0 0 ${viewW} 108" role="img" aria-label="低音谱号五线谱">
      ${staffLinesMarkup}
      ${bassClefMarkup}
      ${chordSymbolMarkup}
      ${contentMarkup}
    </svg>
  `;
}

function renderTabSvg(notes, mystery, wide) {
  const tabYs = [46, 58, 70, 82]; // G, D, A, E top-to-bottom
  const viewW = wide ? 112 : 76;
  const linesMarkup = STRINGS.map((s, idx) => {
    const y = tabYs[idx];
    return `
      <text x="6" y="${y + 3.5}" class="tab-string-label">${s.name}</text>
      <line x1="18" y1="${y}" x2="${viewW - 4}" y2="${y}" class="tab-line" />
    `;
  }).join('');

  const capped = notes.slice(0, 4);
  const tabXs =
    capped.length >= 4
      ? [30, 52, 74, 96]
      : capped.length === 3
        ? [34, 62, 90]
        : capped.length === 2
          ? wide
            ? [42, 78]
            : [36, 58]
          : [wide ? 62 : 46];

  const fretMarkup = mystery
    ? `<text x="${viewW * 0.6}" y="68" text-anchor="middle" class="tab-mystery-q">?</text>`
    : capped
        .filter((n) => typeof n.stringIndex === 'number' && typeof n.fret === 'number')
        .map((n, idx) => {
          const y = tabYs[n.stringIndex];
          const x = tabXs[idx];
          const color = getRoleColor(n.role);
          return `
            <rect x="${x - 8}" y="${y - 7}" width="16" height="14" rx="4" class="tab-fret-pill" stroke="${color}" />
            <text x="${x}" y="${y + 3.5}" text-anchor="middle" class="tab-fret-num" fill="${color}">${n.fret}</text>
          `;
        })
        .join('');

  return `
    <svg class="bass-tab-svg ${wide ? 'is-wide' : ''}" viewBox="0 0 ${viewW} 108" role="img" aria-label="四弦贝斯 TAB 谱">
      <text x="18" y="26" class="tab-header-tag">TAB</text>
      ${linesMarkup}
      ${fretMarkup}
    </svg>
  `;
}

/**
 * Render a reusable Bass Clef + optional 4-line TAB + Solfege/Jianpu card as HTML.
 * Supports 0..4 notes and optional chord symbol.
 */
export function renderBassNotationCard({
  notes = [],
  accidentalPref = 'sharp',
  showTab = true,
  mystery = false,
  compact = false,
  chordSymbol = '',
  wide = false,
} = {}) {
  const isWide = Boolean(wide || notes.length >= 3);
  const staffHtml = renderStaffSvg(notes, accidentalPref, mystery, chordSymbol, isWide);
  const tabHtml = showTab ? renderTabSvg(notes, mystery, isWide) : '';

  let metaHtml = '';
  if (mystery) {
    metaHtml = `<div class="notation-meta"><span class="meta-muted">? · 辨认当前音高</span></div>`;
  } else if (notes.length === 0) {
    metaHtml = `<div class="notation-meta"><span class="meta-muted">低音谱号 (8vb)</span></div>`;
  } else if (notes.length >= 3) {
    const tokens = notes.slice(0, 4).map((n) => {
      const info = getBassStaffInfo(n.midi, accidentalPref);
      const letter = formatNoteName(info.pitchClass, accidentalPref);
      const tag = n.label ? `(${n.label})` : `·${info.solfege}`;
      return `<span class="meta-note-pair"><strong>${letter}</strong>${tag}</span>`;
    });
    metaHtml = `<div class="notation-meta">${tokens.join('<span class="meta-arrow">→</span>')}</div>`;
  } else {
    const tokens = notes.slice(0, 2).map((n) => {
      const info = getBassStaffInfo(n.midi, accidentalPref);
      const letter = formatNoteName(info.pitchClass, accidentalPref);
      return `<span class="meta-note-pair"><strong>${letter}</strong> · ${info.solfege} (${renderJianpuBadge(info)})</span>`;
    });
    metaHtml = `<div class="notation-meta">${tokens.join('<span class="meta-arrow">→</span>')}</div>`;
  }

  return `
    <div class="notation-card ${compact ? 'is-compact' : ''} ${showTab ? 'has-tab' : ''} ${isWide ? 'is-wide' : ''}">
      <div class="notation-svgs">
        ${staffHtml}
        ${tabHtml}
      </div>
      ${metaHtml}
    </div>
  `;
}
