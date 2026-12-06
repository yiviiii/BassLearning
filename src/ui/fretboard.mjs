import {
  STRINGS,
  MAX_FRET,
  INLAY_FRETS,
  getPitchClass,
  formatNoteName,
  formatSolfege,
  positionKey,
} from '../music/theory.mjs';

const FRET_WEIGHTS = [
  0.76, // 0: Nut / Open string column
  1.26, 1.21, 1.16, 1.11, 1.07,
  1.02, 0.98, 0.94, 0.91, 0.88,
  0.85, 0.82, 0.79, 0.77, 0.75,
];

const SVG_NS = 'http://www.w3.org/2000/svg';

export class FretboardView {
  constructor(containerEl, { onFretClick } = {}) {
    this.container = containerEl;
    this.onFretClick = onFretClick;
    this.cells = new Map();
    this.stringRows = new Map();
    this.stringLines = new Map();
    this.stringLabels = new Map();
    this.feedbackTimers = new Map();
    this.pluckTimers = new Map();
    this.guideNotesEnabled = false;
    this.accidentalPref = 'sharp';
    this.noteDisplay = 'both';
    this.heatmapStore = null;

    this.viewConfig = {
      viewPreset: '3d',
      tiltX: 22,
      yawY: -8,
      rollZ: -2,
      flipStrings: false,
    };
    this._activeArcs = [];

    this._buildDom();
    this.setViewConfig(this.viewConfig);
  }

  _getVisualStrings() {
    return this.viewConfig.flipStrings ? [...STRINGS].reverse() : STRINGS;
  }

  _createSideDotRow(colTemplate) {
    const row = document.createElement('div');
    row.className = 'side-dots-grid';
    row.style.gridTemplateColumns = colTemplate;

    for (let fret = 0; fret <= MAX_FRET; fret += 1) {
      const slot = document.createElement('div');
      slot.className = 'side-dot-slot';
      if (INLAY_FRETS.includes(fret)) {
        if (fret === 12) {
          const d1 = document.createElement('span');
          d1.className = 'side-dot';
          const d2 = document.createElement('span');
          d2.className = 'side-dot';
          slot.append(d1, d2);
        } else {
          const d = document.createElement('span');
          d.className = 'side-dot';
          slot.appendChild(d);
        }
      }
      row.appendChild(slot);
    }
    return row;
  }

  _buildHeadstockSvg() {
    const visualStrings = this._getVisualStrings();
    const postCoords = [
      { x: 112, y: 58 },
      { x: 84, y: 76 },
      { x: 56, y: 95 },
      { x: 28, y: 115 },
    ];
    const nutYs = [30, 89, 148, 207];

    const stringPaths = visualStrings.map((s, rowIdx) => ({
      label: s.name,
      gauge: s.gauge,
      nutY: nutYs[rowIdx],
      post: postCoords[rowIdx],
    }));

    return `
      <svg class="headstock-svg" viewBox="0 0 154 246" aria-hidden="true">
        <defs>
          <linearGradient id="mapleHeadGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#c89457" />
            <stop offset="52%" stop-color="#a8743d" />
            <stop offset="100%" stop-color="#7c4f24" />
          </linearGradient>
          <linearGradient id="chromePegGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#f2efe9" />
            <stop offset="50%" stop-color="#a9a49c" />
            <stop offset="100%" stop-color="#5d5852" />
          </linearGradient>
        </defs>

        <!-- 4 Clover-leaf Bass Tuning Pegs protruding above top edge -->
        ${stringPaths
          .map(
            (sp) => `
          <g class="tuner-assembly">
            <rect x="${sp.post.x - 4}" y="${sp.post.y - 44}" width="8" height="24" rx="2" fill="url(#chromePegGrad)" stroke="#3e3934" stroke-width="1"/>
            <ellipse cx="${sp.post.x}" cy="${sp.post.y - 46}" rx="12" ry="8" fill="url(#chromePegGrad)" stroke="#443f39" stroke-width="1.2"/>
            <circle cx="${sp.post.x - 9}" cy="${sp.post.y - 46}" r="4.2" fill="url(#chromePegGrad)"/>
            <circle cx="${sp.post.x + 9}" cy="${sp.post.y - 46}" r="4.2" fill="url(#chromePegGrad)"/>
          </g>
        `,
          )
          .join('')}

        <!-- Sculpted Vintage 4-in-line Maple Headstock Silhouette -->
        <path
          d="M 154 16
             C 122 14, 72 34, 20 82
             C 4 97, 3 122, 16 144
             C 30 166, 62 178, 92 186
             C 118 193, 134 206, 154 224 Z"
          fill="url(#mapleHeadGrad)"
          stroke="#5c3818"
          stroke-width="2"
        />

        <!-- Maple thickness bottom bevel -->
        <path
          d="M 154 224
             C 134 206, 118 193, 92 186
             C 62 178, 30 166, 16 144
             L 16 154
             C 30 176, 62 188, 92 196
             C 118 203, 134 216, 154 234 Z"
          fill="#4b2d13"
          opacity="0.92"
        />

        <!-- Headstock Decal -->
        <text x="58" y="156" fill="#2a1709" font-family="Bricolage Grotesque, sans-serif" font-size="10" font-weight="800" letter-spacing="1.2" opacity="0.72" transform="rotate(-14 58 156)">LOW END 4</text>

        <!-- Strings routing from Nut slots to Tuning Posts -->
        ${stringPaths
          .map(
            (sp) => `
          <line x1="154" y1="${sp.nutY}" x2="${sp.post.x}" y2="${sp.post.y}" stroke="#1c140e" stroke-width="${sp.gauge + 1.4}" opacity="0.45"/>
          <line x1="154" y1="${sp.nutY}" x2="${sp.post.x}" y2="${sp.post.y}" stroke="#ddd6ca" stroke-width="${sp.gauge}" stroke-linecap="round"/>
          <circle cx="${sp.post.x}" cy="${sp.post.y}" r="7.5" fill="url(#chromePegGrad)" stroke="#3b352f" stroke-width="1.2"/>
          <circle cx="${sp.post.x}" cy="${sp.post.y}" r="3.2" fill="#2e2a26"/>
        `,
          )
          .join('')}
      </svg>
    `;
  }

  _buildBodyCutawaySvg() {
    const nutYs = [30, 89, 148, 207];
    const visualStrings = this._getVisualStrings();
    return `
      <svg class="body-cutaway-svg" viewBox="0 0 116 250" aria-hidden="true">
        <defs>
          <linearGradient id="sunburstBody" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#8b3f19" />
            <stop offset="48%" stop-color="#3c1b0d" />
            <stop offset="100%" stop-color="#180d08" />
          </linearGradient>
          <linearGradient id="tortoiseGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stop-color="#612319" />
            <stop offset="50%" stop-color="#3e140e" />
            <stop offset="100%" stop-color="#280c08" />
          </linearGradient>
        </defs>

        <!-- Bass Body Horns & Cutaway -->
        <path
          d="M 0 12
             C 32 -2, 68 -8, 116 -4
             L 116 250
             C 68 250, 32 246, 0 232 Z"
          fill="url(#sunburstBody)"
          stroke="#5c3119"
          stroke-width="2"
        />

        <!-- Tortoiseshell Pickguard Edge -->
        <path
          d="M 4 148
             C 24 148, 34 176, 48 202
             C 62 226, 86 238, 114 242
             L 114 226
             C 88 220, 68 206, 54 182
             C 40 156, 26 138, 4 138 Z"
          fill="url(#tortoiseGrad)"
          opacity="0.9"
        />

        <!-- Neck Jazz/Precision Pickup Housing -->
        <rect x="44" y="18" width="28" height="202" rx="6" fill="#171514" stroke="#48413a" stroke-width="1.5"/>
        ${visualStrings
          .map(
            (s, i) => `
          <line x1="0" y1="${nutYs[i]}" x2="116" y2="${nutYs[i]}" stroke="#0c0907" stroke-width="${s.gauge + 2}" opacity="0.5"/>
          <circle cx="58" cy="${nutYs[i] - 8}" r="4" fill="#d5cfc5" stroke="#5b554e" stroke-width="1"/>
          <circle cx="58" cy="${nutYs[i] + 8}" r="4" fill="#d5cfc5" stroke="#5b554e" stroke-width="1"/>
          <line x1="0" y1="${nutYs[i]}" x2="116" y2="${nutYs[i]}" stroke="#dad3c7" stroke-width="${s.gauge}"/>
        `,
          )
          .join('')}
      </svg>
    `;
  }

  _buildDom() {
    this.container.innerHTML = '';

    const stage3d = document.createElement('div');
    stage3d.className = 'bass-3d-stage';
    this.stage3dEl = stage3d;

    const rig3d = document.createElement('div');
    rig3d.className = 'bass-3d-rig';
    this.rig3dEl = rig3d;

    const colTemplate = FRET_WEIGHTS.map((w) => `${w}fr`).join(' ');

    // Top fret numbers rail aligned directly above the rosewood neck
    const topBarRow = document.createElement('div');
    topBarRow.className = 'neck-rail-row';
    const headstockSpacer = document.createElement('div');
    headstockSpacer.className = 'rail-headstock-spacer';

    const topRail = document.createElement('div');
    topRail.className = 'fret-numbers-rail';
    topRail.style.gridTemplateColumns = colTemplate;

    for (let fret = 0; fret <= MAX_FRET; fret += 1) {
      const numEl = document.createElement('span');
      numEl.className = 'fret-num';
      if (INLAY_FRETS.includes(fret)) numEl.classList.add('is-inlay');
      numEl.textContent = fret === 0 ? '空弦' : String(fret);
      topRail.appendChild(numEl);
    }

    const bodySpacer = document.createElement('div');
    bodySpacer.className = 'rail-body-spacer';
    topBarRow.append(headstockSpacer, topRail, bodySpacer);

    // Main physical bass assembly row: [String Labels] + [Headstock] + [3D Neck] + [Body Edge]
    const boardWrap = document.createElement('div');
    boardWrap.className = 'fretboard-wrap';

    // String labels left rail
    const stringRail = document.createElement('div');
    stringRail.className = 'string-names-rail';
    this.stringRailEl = stringRail;
    for (const s of this._getVisualStrings()) {
      const sLabel = document.createElement('div');
      sLabel.className = 'string-name-badge';
      sLabel.innerHTML = `<span class="s-idx">${s.index + 1}弦</span><strong class="s-note">${s.name}</strong>`;
      stringRail.appendChild(sLabel);
      this.stringLabels.set(s.index, sLabel);
    }

    // Left: Maple 4-in-line Headstock
    const headstock = document.createElement('div');
    headstock.className = 'bass-headstock';
    headstock.innerHTML = this._buildHeadstockSvg();
    this.headstockEl = headstock;

    // Center: 3D Neck Assembly (top binding + rosewood surface + bottom maple thickness)
    const neckBody3d = document.createElement('div');
    neckBody3d.className = 'fretboard-body-3d';

    const topSidewall = document.createElement('div');
    topSidewall.className = 'neck-sidewall-top';
    topSidewall.appendChild(this._createSideDotRow(colTemplate));

    const board = document.createElement('div');
    board.className = 'fretboard-surface';
    board.setAttribute('role', 'group');
    board.setAttribute('aria-label', '四弦贝斯指板');
    this.boardEl = board;

    const bottomSidewall = document.createElement('div');
    bottomSidewall.className = 'neck-sidewall-bottom';
    bottomSidewall.appendChild(this._createSideDotRow(colTemplate));

    // Layer 1: Fret columns background + inlays + 3D raised fret wires
    const backdropGrid = document.createElement('div');
    backdropGrid.className = 'fretboard-backdrop';
    backdropGrid.style.gridTemplateColumns = colTemplate;

    for (let fret = 0; fret <= MAX_FRET; fret += 1) {
      const col = document.createElement('div');
      col.className = 'fret-col';
      if (fret === 0) col.classList.add('is-nut-col');

      if (INLAY_FRETS.includes(fret)) {
        if (fret === 12) {
          const dotTop = document.createElement('span');
          dotTop.className = 'inlay-dot is-double-top';
          const dotBot = document.createElement('span');
          dotBot.className = 'inlay-dot is-double-bot';
          col.append(dotTop, dotBot);
        } else {
          const dot = document.createElement('span');
          dot.className = 'inlay-dot';
          col.appendChild(dot);
        }
      }
      backdropGrid.appendChild(col);
    }

    // Layer 2: Physical wound steel string lines
    const stringsLayer = document.createElement('div');
    stringsLayer.className = 'strings-visual-layer';
    this.stringsLayerEl = stringsLayer;
    for (const s of this._getVisualStrings()) {
      const row = document.createElement('div');
      row.className = 'string-visual-row';
      const line = document.createElement('div');
      line.className = 'bass-string-line';
      line.style.setProperty('--string-gauge', `${s.gauge}px`);
      row.appendChild(line);
      stringsLayer.appendChild(row);
      this.stringRows.set(s.index, row);
      this.stringLines.set(s.index, line);
    }

    // Layer 3: SVG arc overlay (for octave/fifth/unison geometry)
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'fretboard-arc-svg');
    svg.setAttribute('viewBox', '0 0 1000 240');
    svg.setAttribute('preserveAspectRatio', 'none');
    this.arcSvg = svg;

    // Layer 4: Interactive fret cells grid
    const cellsGrid = document.createElement('div');
    cellsGrid.className = 'fretboard-cells-grid';
    cellsGrid.style.gridTemplateColumns = colTemplate;
    this.cellsGridEl = cellsGrid;

    for (const s of this._getVisualStrings()) {
      for (let fret = 0; fret <= MAX_FRET; fret += 1) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'fret-cell';
        if (fret === 0) btn.classList.add('is-nut-cell');
        btn.dataset.string = String(s.index);
        btn.dataset.fret = String(fret);
        const fretText = fret === 0 ? '空弦' : `第 ${fret} 品`;
        btn.setAttribute('aria-label', `${s.label} ${fretText}`);

        const marker = document.createElement('span');
        marker.className = 'fret-marker';
        btn.appendChild(marker);

        const guide = document.createElement('span');
        guide.className = 'fret-guide-note';
        btn.appendChild(guide);

        btn.addEventListener('click', () => {
          this.onFretClick?.(s.index, fret, btn);
        });

        cellsGrid.appendChild(btn);
        this.cells.set(positionKey(s.index, fret), {
          btn,
          marker,
          guide,
          stringIndex: s.index,
          fret,
        });
      }
    }

    board.append(backdropGrid, stringsLayer, svg, cellsGrid);
    neckBody3d.append(topSidewall, board, bottomSidewall);

    // Right: Bass Body Cutaway & Pickup Edge
    const bodyEdge = document.createElement('div');
    bodyEdge.className = 'bass-body-edge';
    bodyEdge.innerHTML = this._buildBodyCutawaySvg();
    this.bodyEdgeEl = bodyEdge;

    boardWrap.append(stringRail, headstock, neckBody3d, bodyEdge);
    rig3d.append(topBarRow, boardWrap);
    stage3d.appendChild(rig3d);
    this.container.appendChild(stage3d);
  }

  _reorderVisualStrings() {
    const visualStrings = this._getVisualStrings();
    for (const s of visualStrings) {
      const label = this.stringLabels.get(s.index);
      if (label) this.stringRailEl.appendChild(label);

      const row = this.stringRows.get(s.index);
      if (row) this.stringsLayerEl.appendChild(row);

      for (let fret = 0; fret <= MAX_FRET; fret += 1) {
        const cell = this._getCell(s.index, fret);
        if (cell) this.cellsGridEl.appendChild(cell.btn);
      }
    }

    if (this.headstockEl) {
      this.headstockEl.innerHTML = this._buildHeadstockSvg();
    }
    if (this.bodyEdgeEl) {
      this.bodyEdgeEl.innerHTML = this._buildBodyCutawaySvg();
    }
    this._redrawArcs();
  }

  setViewConfig(config = {}, { dragging = false } = {}) {
    const prevFlip = this.viewConfig.flipStrings;
    this.viewConfig = {
      ...this.viewConfig,
      ...config,
    };

    const { tiltX, yawY, rollZ, flipStrings } = this.viewConfig;
    const is3d =
      Math.abs(tiltX) > 0.5 || Math.abs(yawY) > 0.5 || Math.abs(rollZ) > 0.5;

    this.rig3dEl.style.setProperty('--neck-rx', `${tiltX}deg`);
    this.rig3dEl.style.setProperty('--neck-ry', `${yawY}deg`);
    this.rig3dEl.style.setProperty('--neck-rz', `${rollZ}deg`);
    this.rig3dEl.classList.toggle('is-3d', is3d);
    this.rig3dEl.classList.toggle('is-flipped', Boolean(flipStrings));
    this.rig3dEl.classList.toggle('is-dragging', Boolean(dragging));

    if (prevFlip !== Boolean(flipStrings)) {
      this._reorderVisualStrings();
    }
  }

  _getCell(stringIndex, fret) {
    return this.cells.get(positionKey(stringIndex, fret)) || null;
  }

  setActiveRange(minFret = 0, maxFret = MAX_FRET, activeStrings = [0, 1, 2, 3], allowedFrets = null) {
    const strSet = new Set(activeStrings);
    const fretSet = Array.isArray(allowedFrets) ? new Set(allowedFrets) : null;

    for (const cell of this.cells.values()) {
      const inFret = fretSet
        ? fretSet.has(cell.fret)
        : cell.fret >= minFret && cell.fret <= maxFret;
      const inStr = strSet.has(cell.stringIndex);
      cell.btn.classList.toggle('is-dimmed', !(inFret && inStr));
    }

    for (const [idx, label] of this.stringLabels.entries()) {
      label.classList.toggle('is-dimmed', !strSet.has(idx));
    }
  }

  setGuideNotes(enabled, accidentalPref = 'sharp', noteDisplay = 'both') {
    this.guideNotesEnabled = Boolean(enabled);
    this.accidentalPref = accidentalPref;
    this.noteDisplay = noteDisplay;
    const anchorFrets = new Set([0, 3, 5, 7, 12]);

    for (const cell of this.cells.values()) {
      if (this.guideNotesEnabled && anchorFrets.has(cell.fret)) {
        const pc = getPitchClass(cell.stringIndex, cell.fret);
        cell.guide.textContent =
          noteDisplay === 'solfege'
            ? formatSolfege(pc, accidentalPref)
            : formatNoteName(pc, accidentalPref);
        cell.guide.classList.add('is-visible');
      } else {
        cell.guide.textContent = '';
        cell.guide.classList.remove('is-visible');
      }
    }
  }

  clearMarkers() {
    for (const cell of this.cells.values()) {
      cell.btn.classList.remove(
        'has-marker',
        'variant-target',
        'variant-anchor',
        'variant-correct',
        'variant-wrong',
        'variant-hint',
        'variant-unison',
        'variant-octave',
        'variant-fifth',
      );
      cell.marker.innerHTML = '';
    }
  }

  setMarker(stringIndex, fret, { variant = 'target', text = '', subtext = '' } = {}) {
    const cell = this._getCell(stringIndex, fret);
    if (!cell) return;

    cell.btn.classList.remove(
      'variant-target',
      'variant-anchor',
      'variant-correct',
      'variant-wrong',
      'variant-hint',
      'variant-unison',
      'variant-octave',
      'variant-fifth',
    );
    cell.btn.classList.add('has-marker', `variant-${variant}`);

    const mainSpan = document.createElement('span');
    mainSpan.className = 'marker-main';
    mainSpan.textContent = text;
    cell.marker.innerHTML = '';
    cell.marker.appendChild(mainSpan);

    if (subtext) {
      const subSpan = document.createElement('span');
      subSpan.className = 'marker-sub';
      subSpan.textContent = subtext;
      cell.marker.appendChild(subSpan);
    }
  }

  flashFeedback(stringIndex, fret, variant = 'correct', text = '', durationMs = 540) {
    const key = positionKey(stringIndex, fret);
    const cell = this.cells.get(key);
    if (!cell) return;

    const existingTimer = this.feedbackTimers.get(key);
    if (existingTimer) clearTimeout(existingTimer);

    cell.btn.classList.remove('flash-correct', 'flash-wrong', 'flash-neutral');
    void cell.btn.offsetWidth;
    cell.btn.classList.add(`flash-${variant}`);

    let floatEl = cell.btn.querySelector('.cell-float-pill');
    if (text) {
      if (!floatEl) {
        floatEl = document.createElement('span');
        floatEl.className = 'cell-float-pill';
        cell.btn.appendChild(floatEl);
      }
      floatEl.textContent = text;
      floatEl.className = `cell-float-pill is-${variant}`;
    }

    const timer = setTimeout(() => {
      cell.btn.classList.remove('flash-correct', 'flash-wrong', 'flash-neutral');
      const pill = cell.btn.querySelector('.cell-float-pill');
      if (pill) pill.remove();
      this.feedbackTimers.delete(key);
    }, durationMs);

    this.feedbackTimers.set(key, timer);
  }

  pluckString(stringIndex, variant = 'normal') {
    const line = this.stringLines.get(stringIndex);
    if (!line) return;

    const prev = this.pluckTimers.get(stringIndex);
    if (prev) clearTimeout(prev);

    line.classList.remove('is-plucked', 'is-plucked-hit', 'is-plucked-miss');
    void line.offsetWidth;
    line.classList.add('is-plucked');
    if (variant === 'hit') line.classList.add('is-plucked-hit');
    if (variant === 'miss') line.classList.add('is-plucked-miss');

    const timer = setTimeout(() => {
      line.classList.remove('is-plucked', 'is-plucked-hit', 'is-plucked-miss');
      this.pluckTimers.delete(stringIndex);
    }, 520);
    this.pluckTimers.set(stringIndex, timer);
  }

  _getNormalizedSvgCoords(stringIndex, fret) {
    const totalWeight = FRET_WEIGHTS.reduce((a, b) => a + b, 0);
    let prefix = 0;
    for (let f = 0; f < fret; f += 1) {
      prefix += FRET_WEIGHTS[f];
    }
    const centerWeight = prefix + FRET_WEIGHTS[fret] * 0.5;
    const x = (centerWeight / totalWeight) * 1000;
    const visualRow = this.viewConfig.flipStrings
      ? STRINGS.length - 1 - stringIndex
      : stringIndex;
    const y = ((visualRow + 0.5) / STRINGS.length) * 240;
    return { x, y };
  }

  clearArcs() {
    this._activeArcs = [];
    this.arcSvg.innerHTML = '';
  }

  _renderArcElement({ fromPos, toPos, label }) {
    const p1 = this._getNormalizedSvgCoords(fromPos.stringIndex, fromPos.fret);
    const p2 = this._getNormalizedSvgCoords(toPos.stringIndex, toPos.fret);

    const midX = (p1.x + p2.x) / 2;
    const midY = (p1.y + p2.y) / 2;
    const curveLift = Math.abs(p1.y - p2.y) < 20 ? -42 : -22;
    const ctrlY = Math.max(16, Math.min(224, midY + curveLift));

    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', `M ${p1.x} ${p1.y} Q ${midX} ${ctrlY} ${p2.x} ${p2.y}`);
    path.setAttribute('class', 'geometry-arc-path');
    this.arcSvg.appendChild(path);

    if (label) {
      const pillX = midX;
      const pillY = (p1.y + 2 * ctrlY + p2.y) / 4;
      const bg = document.createElementNS(SVG_NS, 'rect');
      const w = Math.max(54, label.length * 10 + 18);
      bg.setAttribute('x', String(pillX - w / 2));
      bg.setAttribute('y', String(pillY - 12));
      bg.setAttribute('width', String(w));
      bg.setAttribute('height', '24');
      bg.setAttribute('rx', '12');
      bg.setAttribute('class', 'geometry-arc-bg');

      const txt = document.createElementNS(SVG_NS, 'text');
      txt.setAttribute('x', String(pillX));
      txt.setAttribute('y', String(pillY + 4));
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('class', 'geometry-arc-label');
      txt.textContent = label;

      this.arcSvg.append(bg, txt);
    }
  }

  _redrawArcs() {
    this.arcSvg.innerHTML = '';
    for (const arc of this._activeArcs) {
      this._renderArcElement(arc);
    }
  }

  drawArc(fromPos, toPos, label = '') {
    const arc = { fromPos, toPos, label };
    this._activeArcs.push(arc);
    this._renderArcElement(arc);
  }

  renderHeatmap(store, accidentalPref = 'sharp') {
    this.heatmapStore = store;
    for (const cell of this.cells.values()) {
      cell.btn.classList.remove(
        'heat-unseen',
        'heat-weak',
        'heat-learning',
        'heat-mastered',
      );
      const m = store.getPositionMastery(cell.stringIndex, cell.fret);
      cell.btn.classList.add(`heat-${m.status}`);
      if (m.attempts > 0) {
        const pc = getPitchClass(cell.stringIndex, cell.fret);
        this.setMarker(cell.stringIndex, cell.fret, {
          variant:
            m.status === 'mastered'
              ? 'correct'
              : m.status === 'weak'
                ? 'wrong'
                : 'hint',
          text: formatNoteName(pc, accidentalPref),
          subtext: `${m.score}%`,
        });
      }
    }
  }

  clearHeatmap() {
    this.heatmapStore = null;
    for (const cell of this.cells.values()) {
      cell.btn.classList.remove(
        'heat-unseen',
        'heat-weak',
        'heat-learning',
        'heat-mastered',
      );
    }
  }
}
