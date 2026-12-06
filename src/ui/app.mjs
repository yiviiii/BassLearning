import {
  STRINGS,
  MAX_FRET,
  getMidiNote,
  midiToFrequency,
  getPitchClass,
  formatNoteName,
  formatFullNote,
  formatSolfege,
  formatJianpu,
  formatNoteDisplay,
  getPositionsInRange,
  getAllPositionsForPitchClass,
  getUnisonPositions,
  getOctaveTargets,
  getFifthTargets,
  getAnchorHint,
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
  positionKey,
} from '../music/theory.mjs';
import { bassSynth } from '../audio/bassSynth.mjs';
import { ProgressStore } from '../state/progressStore.mjs';
import {
  CAMPAIGN_STAGES,
  getStageCandidates,
  computeStageStars,
} from '../game/stages.mjs';
import {
  FretSniperEngine,
  BassRushEngine,
  NoteSpyEngine,
  OctaveGrooveEngine,
  ChordGrooveEngine,
  ScaleRunnerEngine,
  ArpeggioEngine,
} from '../game/engines.mjs';
import { FretboardView } from './fretboard.mjs';
import { renderBassNotationCard } from './notation.mjs';

const MODE_LABELS = {
  campaign: '闯关路线',
  sniper: '极速找音',
  rush: '音符防线',
  spy: '看位识音',
  octave: '八度律动',
  chord: '和弦分解',
  arpeggio: '琶音训练',
  scale: '音阶跑动',
  explore: '自由探索',
};

const NATURAL_KEYS = [
  { pc: 0, label: 'C', shortcut: 'C' },
  { pc: 2, label: 'D', shortcut: 'D' },
  { pc: 4, label: 'E', shortcut: 'E' },
  { pc: 5, label: 'F', shortcut: 'F' },
  { pc: 7, label: 'G', shortcut: 'G' },
  { pc: 9, label: 'A', shortcut: 'A' },
  { pc: 11, label: 'B', shortcut: 'B' },
];

const ACCIDENTAL_KEYS = [
  { pc: 1, shortcut: 'Shift+C' },
  { pc: 3, shortcut: 'Shift+D' },
  { pc: 6, shortcut: 'Shift+F' },
  { pc: 8, shortcut: 'Shift+G' },
  { pc: 10, shortcut: 'Shift+A' },
];

const VIEW_PRESETS = {
  '3d': { viewPreset: '3d', tiltX: 22, yawY: -8, rollZ: -2, flipStrings: false },
  player: { viewPreset: 'player', tiltX: 28, yawY: -10, rollZ: -2.5, flipStrings: true },
  flat: { viewPreset: 'flat', tiltX: 0, yawY: 0, rollZ: 0, flipStrings: false },
};

function parseRange(rangeStr) {
  const [minStr, maxStr] = String(rangeStr || '0-12').split('-');
  return { minFret: Number(minStr) || 0, maxFret: Number(maxStr) || 12 };
}

class BassDojoApp {
  constructor() {
    this.store = new ProgressStore();
    this.prefs = this.store.getSnapshot().prefs;

    bassSynth.setMuted(this.prefs.muted);
    bassSynth.setVolume(this.prefs.volume);

    this.mode = 'campaign';
    this.activeStage = null;
    this.engine = null;
    this.sniperVariant = 'rounds';
    this.octaveFilter = 'mixed';
    this.chordFilter = 'mixed';
    this.arpeggioPattern = 'up';
    this.arpeggioProgression = 'random';
    this.arpeggioBpm = 90;
    this.scaleFilter = 'mixed';
    this.scaleFingering = 'auto';
    this.scaleDirection = 'asc';
    this.exploreChordQuality = 'none';
    this.exploreScaleType = 'none';
    this.exploreScaleFingering = 'middle';
    this.exploreArpeggioPattern = 'up';
    this.exploreHeatmap = false;
    this.lastExploredPos = null;
    this.customWeakPositions = null;

    this.rafId = null;
    this.tickIntervalId = null;
    this.transitionTimeoutId = null;
    this.demoTimers = [];
    this.demoRunning = false;
    this.rushPaused = false;
    this.lastFrameTs = 0;
    this.rushJudgment = null;
    this.rushJudgmentTimer = null;

    this.$stagePanel = document.getElementById('stage-panel');
    this.$bottomDeck = document.getElementById('bottom-deck');
    this.$rangeBadge = document.getElementById('active-range-badge');
    this.$replayBtn = document.getElementById('btn-replay-sound');
    this.$summaryDialog = document.getElementById('summary-dialog');
    this.$summaryContent = document.getElementById('summary-content');
    this.$settingsPopover = document.getElementById('settings-popover');

    this.fretboard = new FretboardView(document.getElementById('fretboard-root'), {
      onFretClick: (s, f) => this.handleFretClick(s, f),
    });

    this._bindChromeEvents();
    this._syncProfileHud();
    this._syncSettingsUi();
    this._applyViewPrefs();
    this.switchMode('campaign');
  }

  _bindChromeEvents() {
    document.querySelectorAll('.mode-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.switchMode(tab.dataset.mode);
      });
    });

    const muteBtn = document.getElementById('btn-mute');
    muteBtn.addEventListener('click', () => this.toggleMute());

    const settingsBtn = document.getElementById('btn-settings');
    settingsBtn.addEventListener('click', () => {
      const hidden = this.$settingsPopover.hasAttribute('hidden');
      if (hidden) {
        this.$settingsPopover.removeAttribute('hidden');
        settingsBtn.setAttribute('aria-expanded', 'true');
      } else {
        this.$settingsPopover.setAttribute('hidden', '');
        settingsBtn.setAttribute('aria-expanded', 'false');
      }
    });

    document.getElementById('btn-close-settings').addEventListener('click', () => {
      this.$settingsPopover.setAttribute('hidden', '');
      settingsBtn.setAttribute('aria-expanded', 'false');
    });

    this.$settingsPopover.querySelectorAll('.segmented button').forEach((btn) => {
      btn.addEventListener('click', () => {
        const prefKey = btn.parentElement.dataset.pref;
        const val = btn.dataset.val;
        this.prefs = this.store.updatePrefs({ [prefKey]: val });
        this._syncSettingsUi();
        this._onPrefsChanged(prefKey);
      });
    });

    document.getElementById('pref-specify-string').addEventListener('change', (e) => {
      this.prefs = this.store.updatePrefs({ specifyString: e.target.checked });
      if (this.mode === 'sniper' && !this.activeStage) {
        this.startSniper();
      }
    });

    document.getElementById('pref-fret-guides').addEventListener('change', (e) => {
      this.prefs = this.store.updatePrefs({ showFretGuides: e.target.checked });
      this.fretboard.setGuideNotes(
        this.prefs.showFretGuides,
        this.prefs.accidentalPref,
        this.prefs.noteDisplay,
      );
    });

    document.getElementById('pref-show-staff')?.addEventListener('change', (e) => {
      this.prefs = this.store.updatePrefs({ showStaff: e.target.checked });
      this._syncSettingsUi();
      this._refreshActiveModeUi();
    });

    document.getElementById('btn-toggle-staff')?.addEventListener('click', () => {
      this.prefs = this.store.updatePrefs({ showStaff: !this.prefs.showStaff });
      this._syncSettingsUi();
      this._refreshActiveModeUi();
    });

    document.getElementById('pref-volume').addEventListener('input', (e) => {
      const vol = Number(e.target.value);
      bassSynth.setVolume(vol);
      this.prefs = this.store.updatePrefs({ volume: vol });
    });

    document.getElementById('btn-reset-progress').addEventListener('click', () => {
      this.store.resetProgress();
      this._syncProfileHud();
      if (this.mode === 'campaign') this.renderCampaign();
      if (this.mode === 'explore' && this.exploreHeatmap) {
        this.fretboard.renderHeatmap(this.store, this.prefs.accidentalPref);
      }
    });

    this.$replayBtn.addEventListener('click', () => this.replayCurrentAudio());

    this._bindViewControls();

    window.addEventListener('keydown', (e) => this._handleKeyDown(e));
  }

  _bindViewControls() {
    document.querySelectorAll('[data-view-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = VIEW_PRESETS[btn.dataset.viewPreset];
        if (!preset) return;
        this.prefs = this.store.updatePrefs(preset);
        this._applyViewPrefs();
      });
    });

    const drawerBtn = document.getElementById('btn-toggle-angle-drawer');
    const drawer = document.getElementById('angle-drawer');
    drawerBtn?.addEventListener('click', () => {
      const isHidden = drawer.hasAttribute('hidden');
      if (isHidden) {
        drawer.removeAttribute('hidden');
        drawerBtn.setAttribute('aria-expanded', 'true');
        drawerBtn.classList.add('is-active');
      } else {
        drawer.setAttribute('hidden', '');
        drawerBtn.setAttribute('aria-expanded', 'false');
        drawerBtn.classList.remove('is-active');
      }
    });

    const bindSlider = (id, key) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', (e) => {
        this.prefs = this.store.updatePrefs({
          viewPreset: 'custom',
          [key]: Number(e.target.value),
        });
        this._applyViewPrefs({ dragging: true });
      });
      el.addEventListener('change', () => {
        this._applyViewPrefs({ dragging: false });
      });
    };

    bindSlider('slider-tilt-x', 'tiltX');
    bindSlider('slider-yaw-y', 'yawY');
    bindSlider('slider-roll-z', 'rollZ');

    document.getElementById('chk-flip-strings')?.addEventListener('change', (e) => {
      this.prefs = this.store.updatePrefs({
        viewPreset: 'custom',
        flipStrings: e.target.checked,
      });
      this._applyViewPrefs();
    });

    document.getElementById('btn-reset-angle')?.addEventListener('click', () => {
      this.prefs = this.store.updatePrefs(VIEW_PRESETS['3d']);
      this._applyViewPrefs();
    });
  }

  _applyViewPrefs({ dragging = false } = {}) {
    const viewCfg = {
      viewPreset: this.prefs.viewPreset ?? '3d',
      tiltX: this.prefs.tiltX ?? 22,
      yawY: this.prefs.yawY ?? -8,
      rollZ: this.prefs.rollZ ?? -2,
      flipStrings: Boolean(this.prefs.flipStrings),
    };

    this.fretboard.setViewConfig(viewCfg, { dragging });

    document.querySelectorAll('[data-view-preset]').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.viewPreset === viewCfg.viewPreset);
    });

    const noteEl = document.getElementById('neck-orientation-note');
    if (noteEl) {
      noteEl.textContent = viewCfg.flipStrings
        ? '低头实弹视角 · 从上到下：4弦 E → 1弦 G（低头看琴视角）'
        : '标准四弦调音 · 从上到下：1弦 G → 4弦 E（谱面视角）';
    }

    const tiltEl = document.getElementById('slider-tilt-x');
    const yawEl = document.getElementById('slider-yaw-y');
    const rollEl = document.getElementById('slider-roll-z');
    const flipChk = document.getElementById('chk-flip-strings');
    if (tiltEl) tiltEl.value = String(viewCfg.tiltX);
    if (yawEl) yawEl.value = String(viewCfg.yawY);
    if (rollEl) rollEl.value = String(viewCfg.rollZ);
    if (flipChk) flipChk.checked = viewCfg.flipStrings;

    const valTilt = document.getElementById('val-tilt-x');
    const valYaw = document.getElementById('val-yaw-y');
    const valRoll = document.getElementById('val-roll-z');
    if (valTilt) valTilt.textContent = `${viewCfg.tiltX}°`;
    if (valYaw) valYaw.textContent = `${viewCfg.yawY}°`;
    if (valRoll) valRoll.textContent = `${viewCfg.rollZ}°`;

    if (this.mode === 'rush' && this.engine) {
      this._updateRushFrame();
    }
  }

  _handleKeyDown(e) {
    if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) {
      return;
    }

    if (e.key === 'Escape') {
      if (this.$summaryDialog.open) this.$summaryDialog.close();
      this.$settingsPopover.setAttribute('hidden', '');
      document.getElementById('btn-settings').setAttribute('aria-expanded', 'false');
      return;
    }

    if (e.key.toLowerCase() === 'm') {
      this.toggleMute();
      return;
    }

    if (e.code === 'Space') {
      e.preventDefault();
      if (this.mode === 'rush' && this.engine && !this.engine.finished) {
        this.toggleRushPause();
      } else {
        this.replayCurrentAudio();
      }
      return;
    }

    if (this.mode === 'spy' && this.engine && !this.engine.finished) {
      const key = e.key.toUpperCase();
      const baseMap = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
      if (key in baseMap) {
        let pc = baseMap[key];
        if (e.shiftKey && pc !== 4 && pc !== 11) {
          pc = (pc + 1) % 12;
        }
        this.handleSpyNoteSubmit(pc);
      }
    }
  }

  toggleMute() {
    const nextMuted = !bassSynth.isMuted();
    bassSynth.setMuted(nextMuted);
    this.prefs = this.store.updatePrefs({ muted: nextMuted });
    this._syncSettingsUi();
  }

  _syncSettingsUi() {
    const muteBtn = document.getElementById('btn-mute');
    const muteIcon = document.getElementById('mute-icon');
    muteBtn.classList.toggle('is-muted', this.prefs.muted);
    muteIcon.textContent = this.prefs.muted ? '🔇' : '🔊';

    this.$settingsPopover.querySelectorAll('.segmented').forEach((group) => {
      const key = group.dataset.pref;
      group.querySelectorAll('button').forEach((btn) => {
        btn.classList.toggle('is-selected', btn.dataset.val === this.prefs[key]);
      });
    });

    document.getElementById('pref-specify-string').checked = Boolean(this.prefs.specifyString);
    document.getElementById('pref-fret-guides').checked = Boolean(this.prefs.showFretGuides);
    const staffChk = document.getElementById('pref-show-staff');
    if (staffChk) staffChk.checked = this.prefs.showStaff !== false;
    const staffPill = document.getElementById('btn-toggle-staff');
    if (staffPill) {
      const staffOn = this.prefs.showStaff !== false;
      staffPill.classList.toggle('is-active', staffOn);
      staffPill.setAttribute('aria-pressed', String(staffOn));
    }
    document.getElementById('pref-volume').value = String(this.prefs.volume);
    this.fretboard.setGuideNotes(
      this.prefs.showFretGuides,
      this.prefs.accidentalPref,
      this.prefs.noteDisplay,
    );
  }

  _fmtNote(pc) {
    return formatNoteDisplay(pc, {
      noteDisplay: this.prefs.noteDisplay || 'both',
      accidentalPref: this.prefs.accidentalPref,
    }).primary;
  }

  _fmtNoteSub(pc) {
    const nd = this.prefs.noteDisplay || 'both';
    if (nd === 'letter') return '';
    if (nd === 'solfege') return `简谱 ${formatJianpu(pc, this.prefs.accidentalPref)}`;
    return `${formatSolfege(pc, this.prefs.accidentalPref)} (${formatJianpu(pc, this.prefs.accidentalPref)})`;
  }

  _fmtCombined(pc, compact = false) {
    return formatNoteDisplay(pc, {
      noteDisplay: this.prefs.noteDisplay || 'both',
      accidentalPref: this.prefs.accidentalPref,
      compact,
    }).combined;
  }

  _refreshActiveModeUi() {
    if (this.mode === 'explore') {
      this.renderExplore();
    } else if (this.mode === 'sniper' && this.engine) {
      this._renderSniperHud('点击指板上对应的位置');
    } else if (this.mode === 'spy' && this.engine) {
      this._renderSpyUi('观察指板高亮圆点，选择正确的音名');
    } else if (this.mode === 'octave' && this.engine) {
      this._renderOctaveUi('根据蓝色根音起点，点出对应的目标音位置');
    } else if (this.mode === 'chord' && this.engine) {
      this._renderChordUi('按顺序点出和弦分解音');
    } else if (this.mode === 'arpeggio' && this.engine) {
      this._renderArpeggioUi('按琶音指型顺序跑通八度琶音');
    } else if (this.mode === 'scale' && this.engine) {
      this._renderScaleUi('沿把位依次跑通完整音阶');
    } else if (this.mode === 'rush' && this.engine) {
      this._updateRushFrame();
    }
  }

  _onPrefsChanged(prefKey = null) {
    if (prefKey === 'noteDisplay' || prefKey === 'accidentalPref') {
      this._refreshActiveModeUi();
      return;
    }
    if (this.mode === 'explore') {
      this.renderExplore();
    } else if (!this.activeStage) {
      if (this.mode === 'sniper') this.startSniper();
      if (this.mode === 'rush') this.startRush();
      if (this.mode === 'spy') this.startSpy();
      if (this.mode === 'octave') this.startOctave();
      if (this.mode === 'chord') this.startChord();
      if (this.mode === 'arpeggio') this.startArpeggio();
      if (this.mode === 'scale') this.startScale();
    }
  }

  _syncProfileHud() {
    const snap = this.store.getSnapshot();
    const lvl = this.store.getLevelInfo();
    document.getElementById('hud-level').textContent = `Lv.${lvl.level} ${lvl.title}`;
    document.getElementById('hud-xp').textContent = `${lvl.currentXp} XP`;
    document.getElementById('hud-daily-streak').textContent = `${snap.profile.dailyStreak}天`;
  }

  _clearDemoTimers() {
    if (this.demoTimers.length > 0) {
      for (const t of this.demoTimers) clearTimeout(t);
      this.demoTimers = [];
    }
    this.demoRunning = false;
    for (const cell of this.fretboard.cells.values()) {
      cell.btn.classList.remove('is-demo-active');
    }
  }

  _runVisualArpeggioDemo(positions, { bpm = this.arpeggioBpm, onDone } = {}) {
    this._clearDemoTimers();
    if (!positions || positions.length === 0) return;

    this.demoRunning = true;
    const stepMs = Math.max(170, Math.round(60000 / bpm / 2));

    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();

    positions.forEach((pos, idx) => {
      const t = setTimeout(() => {
        for (const cell of this.fretboard.cells.values()) {
          cell.btn.classList.remove('is-demo-active');
        }
        const freq = midiToFrequency(pos.midi);
        bassSynth.playNote(freq, { duration: 0.72, velocity: 0.85 });
        this.fretboard.pluckString(pos.stringIndex, 'normal');
        this.fretboard.setMarker(pos.stringIndex, pos.fret, {
          variant: idx === 0 ? 'anchor' : 'correct',
          text: this._fmtNote(pos.pitchClass),
          subtext: pos.finger ? `${pos.degree}·${pos.finger}指` : pos.degree,
        });
        const cell = this.fretboard.cells.get(positionKey(pos.stringIndex, pos.fret));
        cell?.btn.classList.add('is-demo-active');
        this.fretboard.flashFeedback(pos.stringIndex, pos.fret, 'neutral', pos.degree, 380);
        if (idx > 0) {
          this.fretboard.drawArc(positions[idx - 1], pos, pos.degree);
        }
      }, idx * stepMs);
      this.demoTimers.push(t);
    });

    const endTimer = setTimeout(() => {
      this._clearDemoTimers();
      onDone?.();
    }, positions.length * stepMs + 420);
    this.demoTimers.push(endTimer);
  }

  stopActiveLoops() {
    this._clearDemoTimers();
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.tickIntervalId) {
      clearInterval(this.tickIntervalId);
      this.tickIntervalId = null;
    }
    if (this.transitionTimeoutId) {
      clearTimeout(this.transitionTimeoutId);
      this.transitionTimeoutId = null;
    }
    if (this.rushJudgmentTimer) {
      clearTimeout(this.rushJudgmentTimer);
      this.rushJudgmentTimer = null;
    }
  }

  switchMode(mode, { stage = null, weakPositions = null } = {}) {
    this.stopActiveLoops();
    if (this.$summaryDialog.open) this.$summaryDialog.close();

    this.mode = mode;
    this.activeStage = stage;
    this.customWeakPositions = weakPositions;
    this.rushPaused = false;
    this.rushJudgment = null;
    this.exploreHeatmap = false;
    this.lastExploredPos = null;

    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();
    this.fretboard.clearHeatmap();

    document.querySelectorAll('.mode-tab').forEach((tab) => {
      tab.classList.toggle('is-active', tab.dataset.mode === mode);
    });

    if (mode === 'campaign') {
      this.renderCampaign();
    } else if (mode === 'sniper') {
      this.startSniper(stage);
    } else if (mode === 'rush') {
      this.startRush(stage);
    } else if (mode === 'spy') {
      this.startSpy(stage);
    } else if (mode === 'octave') {
      this.startOctave(stage);
    } else if (mode === 'chord') {
      this.startChord(stage);
    } else if (mode === 'arpeggio') {
      this.startArpeggio(stage);
    } else if (mode === 'scale') {
      this.startScale(stage);
    } else if (mode === 'explore') {
      this.renderExplore();
    }
  }

  _launchStage(stage) {
    this.switchMode(stage.mode, { stage });
  }

  // ==================== CAMPAIGN MODE ====================
  renderCampaign() {
    this.engine = null;
    this.fretboard.setActiveRange(0, MAX_FRET, [0, 1, 2, 3]);
    this.$rangeBadge.textContent = '自由试音 · 点击任意品位听声';

    const snap = this.store.getSnapshot();
    const nextStage =
      CAMPAIGN_STAGES.find((s) => !snap.stages[s.id]?.cleared) || CAMPAIGN_STAGES[0];

    this.$stagePanel.innerHTML = `
      <div class="campaign-head">
        <div class="campaign-headline">
          <h2>指板征服路线 · ${CAMPAIGN_STAGES.length} 关循序渐进</h2>
          <p>按游戏关卡记忆，先攻克锚点品位，再扩展全指板、几何关系与和弦分解。</p>
        </div>
        <button type="button" class="primary-btn" id="btn-start-next-stage">
          ▶ 开始第 ${nextStage.order} 关：${nextStage.title}
        </button>
      </div>
      <div class="campaign-grid">
        ${CAMPAIGN_STAGES.map((stage) => {
          const st = snap.stages[stage.id] || { cleared: false, stars: 0 };
          const starsText = '★'.repeat(st.stars) + '☆'.repeat(3 - st.stars);
          const isNext = stage.id === nextStage.id;
          return `
            <button type="button" class="stage-card ${st.cleared ? 'is-cleared' : ''} ${isNext ? 'is-next' : ''}" data-stage-id="${stage.id}">
              <div class="stage-top-row">
                <span>STAGE 0${stage.order}</span>
                <span class="stage-stars">${starsText}</span>
              </div>
              <div class="stage-title">${stage.title}</div>
              <div class="stage-sub">${stage.subtitle}</div>
              <span class="stage-mode-tag">${MODE_LABELS[stage.mode]}</span>
            </button>
          `;
        }).join('')}
      </div>
    `;

    document.getElementById('btn-start-next-stage').addEventListener('click', () => {
      this._launchStage(nextStage);
    });

    this.$stagePanel.querySelectorAll('.stage-card').forEach((card) => {
      card.addEventListener('click', () => {
        const st = CAMPAIGN_STAGES.find((s) => s.id === card.dataset.stageId);
        if (st) this._launchStage(st);
      });
    });

    this.$bottomDeck.innerHTML = `
      <div class="tip-strip">
        <div class="tip-strip-main">
          <span class="tip-badge">TIP</span>
          <span>点击下方指板任意琴弦即可直接发声试弹；准备好就点击上方关卡开始游戏！</span>
        </div>
        <button type="button" class="secondary-btn" id="btn-go-weak-sniper">专攻薄弱点</button>
      </div>
    `;

    document.getElementById('btn-go-weak-sniper').addEventListener('click', () => {
      this._launchWeakPractice();
    });
  }

  _launchWeakPractice() {
    const { minFret, maxFret } = parseRange(this.prefs.fretRange);
    const all = getPositionsInRange({
      minFret,
      maxFret,
      noteSet: this.prefs.noteSet,
    });
    const weak = this.store.getWeakPositions(all, 10);
    const pool = weak.length > 0 ? weak : all;
    this.switchMode('sniper', { weakPositions: pool });
  }

  // ==================== FRET SNIPER MODE ====================
  startSniper(stage = null) {
    this.stopActiveLoops();
    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();

    const { minFret, maxFret } = stage
      ? { minFret: stage.minFret ?? 0, maxFret: stage.maxFret ?? 12 }
      : parseRange(this.prefs.fretRange);

    const activeStrings = stage?.stringIndices || [0, 1, 2, 3];
    const allowedFrets = stage?.frets || null;
    this.fretboard.setActiveRange(minFret, maxFret, activeStrings, allowedFrets);

    const candidates = this.customWeakPositions
      ? this.customWeakPositions
      : stage
        ? getStageCandidates(stage)
        : getPositionsInRange({
            minFret,
            maxFret,
            stringIndices: [0, 1, 2, 3],
            noteSet: this.prefs.noteSet,
          });

    this.$rangeBadge.textContent = stage
      ? `关卡 ${stage.order} · ${stage.subtitle}`
      : this.customWeakPositions
        ? `薄弱点特训 (${candidates.length} 个位置)`
        : `范围：${minFret}–${maxFret} 品 · ${this.prefs.noteSet === 'natural' ? '自然音' : '全半音'}`;

    this.engine = new FretSniperEngine({
      candidates,
      specifyString: stage ? stage.specifyString : this.prefs.specifyString,
      variant: stage ? 'rounds' : this.sniperVariant,
      totalQuestions: stage?.totalQuestions || 15,
      timeLimitSec: 60,
      questionTimeMs: stage?.questionTimeMs || 8000,
      hearts: stage?.hearts || 3,
      store: this.store,
    });

    this.engine.start();
    this._renderSniperHud('点击指板上对应的位置');
    this._playPromptPitch();

    this.tickIntervalId = setInterval(() => {
      if (!this.engine || this.engine.finished || this.transitionTimeoutId) return;
      const tickRes = this.engine.tick();
      const bar = document.getElementById('sniper-timer-fill');
      if (bar) {
        const total =
          this.engine.variant === 'timed'
            ? this.engine.timeLimitMs
            : this.engine.questionTimeMs;
        const pct = Math.max(0, Math.min(100, (tickRes.remainingMs / total) * 100));
        bar.style.width = `${pct}%`;
        bar.classList.toggle('is-urgent', pct < 28);
      }

      if (tickRes.timedOut) {
        bassSynth.playSfx('wrong');
        if (tickRes.expectedPositions) {
          for (const p of tickRes.expectedPositions) {
            this.fretboard.setMarker(p.stringIndex, p.fret, {
              variant: 'wrong',
              text: this._fmtNote(p.pitchClass),
              subtext:
                this.prefs.noteDisplay === 'both'
                  ? formatSolfege(p.pitchClass, this.prefs.accidentalPref)
                  : '',
            });
          }
        }
        if (tickRes.finished) {
          this._finishRound(this.engine.getSummary());
        } else {
          this._renderSniperHud(tickRes.hint || '超时了！看一眼红标记忆位置');
          this.transitionTimeoutId = setTimeout(() => {
            this.transitionTimeoutId = null;
            this.fretboard.clearMarkers();
            this.engine.nextQuestion();
            this._renderSniperHud('点击指板上对应的位置');
            this._playPromptPitch();
          }, 1100);
        }
      }
    }, 60);
  }

  _renderSniperHud(statusText = '') {
    const state = this.engine.getState();
    const q = state.currentQuestion;
    const noteText = q ? this._fmtNote(q.pitchClass) : '--';
    const noteSub = q ? this._fmtNoteSub(q.pitchClass) : '';
    const noteFull = q ? this._fmtCombined(q.pitchClass) : '--';
    const stringText =
      q && q.stringIndex !== null ? STRINGS[q.stringIndex].label : '任意琴弦';

    const staffHtml =
      this.prefs.showStaff !== false && q?.target
        ? renderBassNotationCard({
            notes: [{ midi: q.target.midi, role: 'primary' }],
            accidentalPref: this.prefs.accidentalPref,
            showTab: false,
            compact: true,
          })
        : '';

    const heartsHtml =
      state.variant === 'rounds'
        ? `<div class="hearts-row" aria-label="生命值">
            ${Array.from({ length: state.maxHearts }, (_, i) => `<span class="heart-dot ${i >= state.hearts ? 'is-lost' : ''}">♥</span>`).join('')}
           </div>`
        : '';

    const progressLabel =
      state.variant === 'timed'
        ? '60秒极限'
        : `第 ${state.questionIndex} / ${state.totalQuestions} 题`;

    const modeSwitchHtml = !this.activeStage
      ? `
        <div class="hud-controls">
          <button type="button" class="secondary-btn ${this.sniperVariant === 'rounds' ? 'is-active' : ''}" data-sniper-var="rounds">15题闯关</button>
          <button type="button" class="secondary-btn ${this.sniperVariant === 'timed' ? 'is-active' : ''}" data-sniper-var="timed">60秒计时</button>
          <button type="button" class="secondary-btn" id="btn-sniper-weak">专攻薄弱点</button>
        </div>
      `
      : `
        <div class="hud-controls">
          <span class="tip-badge">${this.activeStage.title}</span>
          <button type="button" class="secondary-btn" id="btn-back-campaign">返回关卡</button>
        </div>
      `;

    this.$stagePanel.innerHTML = `
      <div class="hud-bar">
        <div class="hud-prompt-zone">
          <div class="target-badge">
            <span class="target-note-big">${noteText}</span>
            ${noteSub ? `<span class="target-solfege-sub">${noteSub}</span>` : ''}
            <span class="target-string-sub">${stringText}</span>
          </div>
          ${staffHtml}
          <div class="prompt-copy">
            <h2>在 ${stringText} 上找到 <strong>${noteFull}</strong></h2>
            <p>${statusText}</p>
          </div>
        </div>

        <div class="hud-metrics">
          ${heartsHtml}
          <div class="metric-item">
            <span class="metric-label">进度</span>
            <span class="metric-val">${progressLabel}</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">连击</span>
            <span class="metric-val is-combo" id="hud-combo">${state.combo}x</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">得分</span>
            <span class="metric-val">${state.score}</span>
          </div>
          ${modeSwitchHtml}
        </div>
        <div class="timer-track">
          <div class="timer-fill" id="sniper-timer-fill" style="width: 100%"></div>
        </div>
      </div>
    `;

    this.$stagePanel.querySelectorAll('[data-sniper-var]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.sniperVariant = btn.dataset.sniperVar;
        this.customWeakPositions = null;
        this.startSniper();
      });
    });

    const weakBtn = document.getElementById('btn-sniper-weak');
    if (weakBtn) {
      weakBtn.addEventListener('click', () => this._launchWeakPractice());
    }
    const backBtn = document.getElementById('btn-back-campaign');
    if (backBtn) {
      backBtn.addEventListener('click', () => this.switchMode('campaign'));
    }

    this.$bottomDeck.innerHTML = `
      <div class="tip-strip">
        <div class="tip-strip-main">
          <span class="tip-badge">技巧</span>
          <span>先看 3 / 5 / 7 / 12 记号圆点，再用半音推算。按 <strong>Space</strong> 可重播提示音。</span>
        </div>
      </div>
    `;
  }

  _playPromptPitch() {
    if (!this.engine || !this.engine.currentQuestion) return;
    const target = this.engine.currentQuestion.target || this.engine.currentQuestion.position || this.engine.currentQuestion.anchor;
    if (!target) return;
    const freq = midiToFrequency(getMidiNote(target.stringIndex, target.fret));
    bassSynth.playNote(freq, { duration: 0.75, velocity: 0.7 });
  }

  // ==================== BASS RUSH MODE ====================
  startRush(stage = null) {
    this.stopActiveLoops();
    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();

    const { minFret, maxFret } = stage
      ? { minFret: stage.minFret ?? 0, maxFret: stage.maxFret ?? 12 }
      : parseRange(this.prefs.fretRange);

    const activeStrings = stage?.stringIndices || [0, 1, 2, 3];
    this.fretboard.setActiveRange(minFret, maxFret, activeStrings);

    const candidates = stage
      ? getStageCandidates(stage)
      : getPositionsInRange({
          minFret,
          maxFret,
          stringIndices: [0, 1, 2, 3],
          noteSet: this.prefs.noteSet,
        });

    this.$rangeBadge.textContent = stage
      ? `关卡 ${stage.order} · ${stage.subtitle}`
      : `音符防线 · ${minFret}–${maxFret} 品`;

    this.engine = new BassRushEngine({
      candidates,
      targetClears: stage?.targetClears ?? null,
      maxShields: stage?.maxShields || 3,
      baseSpeed: 0.085,
      store: this.store,
    });

    this.rushPaused = false;
    this.engine.start(performance.now());
    this._mountRushStage();
    this._updateRushFrame();

    this.lastFrameTs = performance.now();
    const step = (ts) => {
      if (!this.engine || this.mode !== 'rush') return;
      const dt = Math.min(80, Math.max(0, ts - this.lastFrameTs));
      this.lastFrameTs = ts;

      if (!this.rushPaused && !this.engine.finished) {
        const res = this.engine.tick(dt, ts);
        if (res.breached.length > 0) {
          bassSynth.playSfx('wrong');
          for (const b of res.breached) {
            this.fretboard.pluckString(b.stringIndex, 'miss');
          }
        }
        this._updateRushFrame();

        if (res.finished) {
          this._finishRound(this.engine.getSummary());
          return;
        }
      }

      if (!this.engine.finished) {
        this.rafId = requestAnimationFrame(step);
      }
    };

    this.rafId = requestAnimationFrame(step);
  }

  toggleRushPause() {
    this.rushPaused = !this.rushPaused;
    this.lastFrameTs = performance.now();
    this._updateRushFrame();
  }

  _mountRushStage() {
    this.$stagePanel.innerHTML = `
      <div class="rush-stage">
        <div class="rush-topbar">
          <div class="prompt-copy">
            <h2 id="rush-title">音符防线 · Wave 1</h2>
            <p>音符滑向左侧红线前，在对应琴弦上按下同名音将其击破！</p>
          </div>
          <div class="hud-metrics">
            <div class="hearts-row" id="rush-shields"></div>
            <div class="metric-item">
              <span class="metric-label">击破</span>
              <span class="metric-val" id="rush-hits">0</span>
            </div>
            <div class="metric-item">
              <span class="metric-label">连击</span>
              <span class="metric-val is-combo" id="rush-combo">0x</span>
            </div>
            <div class="metric-item">
              <span class="metric-label">得分</span>
              <span class="metric-val" id="rush-score">0</span>
            </div>
            <button type="button" class="secondary-btn" id="btn-rush-pause">暂停 (Space)</button>
            <button type="button" class="secondary-btn" id="btn-rush-restart">重开</button>
          </div>
        </div>

        <div class="rush-track" id="rush-track"></div>
      </div>
    `;

    document.getElementById('btn-rush-pause').addEventListener('click', () => {
      this.toggleRushPause();
    });
    document.getElementById('btn-rush-restart').addEventListener('click', () => {
      this.startRush(this.activeStage);
    });

    this.$bottomDeck.innerHTML = `
      <div class="tip-strip">
        <div class="tip-strip-main">
          <span class="tip-badge">防守规则</span>
          <span>注意看音符所在轨道（G / D / A / E），必须在<strong>同一根弦</strong>上按出目标音名才能消除。</span>
        </div>
      </div>
    `;
  }

  _updateRushFrame() {
    if (!this.engine) return;
    const state = this.engine.getState();
    const goalText = state.targetClears
      ? `${state.hits} / ${state.targetClears}`
      : `${state.hits} 击破`;

    const titleEl = document.getElementById('rush-title');
    if (titleEl) {
      titleEl.textContent = `音符防线 · Wave ${state.wave} ${this.rushPaused ? '(已暂停)' : ''}`;
    }

    const shieldsEl = document.getElementById('rush-shields');
    if (shieldsEl) {
      shieldsEl.innerHTML = Array.from({ length: state.maxShields }, (_, i) => {
        const active = i < state.shields;
        return `<span class="heart-dot ${active ? '' : 'is-lost'}">🛡</span>`;
      }).join('');
    }

    const hitsEl = document.getElementById('rush-hits');
    if (hitsEl) hitsEl.textContent = goalText;
    const comboEl = document.getElementById('rush-combo');
    if (comboEl) comboEl.textContent = `${state.combo}x`;
    const scoreEl = document.getElementById('rush-score');
    if (scoreEl) scoreEl.textContent = String(state.score);

    const pauseBtn = document.getElementById('btn-rush-pause');
    if (pauseBtn) {
      pauseBtn.textContent = this.rushPaused ? '继续 (Space)' : '暂停 (Space)';
    }

    const trackEl = document.getElementById('rush-track');
    if (trackEl) {
      const rushStrings = this.prefs.flipStrings ? [...STRINGS].reverse() : STRINGS;
      trackEl.innerHTML = `
        <div class="rush-danger-line" aria-hidden="true"></div>
        ${this.rushJudgment ? `<div class="rush-judgment">${this.rushJudgment}</div>` : ''}
        ${rushStrings.map((s) => {
          const notes = state.activeNotes.filter((n) => n.stringIndex === s.index);
          return `
            <div class="rush-lane">
              <span class="rush-lane-label">${s.name}</span>
              ${notes
                .map((n) => {
                  const leftPct = Math.max(4, Math.min(96, n.x * 100));
                  const isDanger = n.x < 0.24;
                  return `<span class="rush-note-chip ${isDanger ? 'is-danger' : ''}" style="left:${leftPct}%">${this._fmtCombined(n.pitchClass, true)}</span>`;
                })
                .join('')}
            </div>
          `;
        }).join('')}
      `;
    }
  }

  // ==================== NOTE SPY MODE ====================
  startSpy(stage = null) {
    this.stopActiveLoops();
    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();

    const { minFret, maxFret } = stage
      ? { minFret: stage.minFret ?? 0, maxFret: stage.maxFret ?? 12 }
      : parseRange(this.prefs.fretRange);

    const activeStrings = stage?.stringIndices || [0, 1, 2, 3];
    this.fretboard.setActiveRange(minFret, maxFret, activeStrings);

    const candidates = stage
      ? getStageCandidates(stage)
      : getPositionsInRange({
          minFret,
          maxFret,
          stringIndices: [0, 1, 2, 3],
          noteSet: this.prefs.noteSet,
        });

    this.$rangeBadge.textContent = stage
      ? `关卡 ${stage.order} · ${stage.subtitle}`
      : `看位识音 · ${minFret}–${maxFret} 品`;

    this.engine = new NoteSpyEngine({
      candidates,
      totalQuestions: stage?.totalQuestions || 14,
      hearts: stage?.hearts || 3,
      store: this.store,
    });

    this.engine.start();
    this._renderSpyUi('观察指板高亮圆点，选择正确的音名');
    this._playPromptPitch();
  }

  _renderSpyUi(statusText = '') {
    const state = this.engine.getState();
    const q = state.currentQuestion;
    this.fretboard.clearMarkers();
    if (q) {
      const pos = q.position;
      this.fretboard.setMarker(pos.stringIndex, pos.fret, {
        variant: 'target',
        text: '?',
      });
    }

    const heartsHtml = Array.from({ length: state.maxHearts }, (_, i) => {
      return `<span class="heart-dot ${i >= state.hearts ? 'is-lost' : ''}">♥</span>`;
    }).join('');

    const posDesc = q
      ? `${STRINGS[q.position.stringIndex].label} · ${q.position.fret === 0 ? '空弦' : `第 ${q.position.fret} 品`}`
      : '--';

    const staffSlotHtml =
      this.prefs.showStaff !== false
        ? `<div id="spy-notation-slot">
            ${renderBassNotationCard({
              notes: [],
              accidentalPref: this.prefs.accidentalPref,
              showTab: false,
              mystery: true,
              compact: true,
            })}
           </div>`
        : '';

    this.$stagePanel.innerHTML = `
      <div class="hud-bar">
        <div class="hud-prompt-zone">
          <div class="target-badge">
            <span class="target-note-big">?</span>
            <span class="target-string-sub">${posDesc}</span>
          </div>
          ${staffSlotHtml}
          <div class="prompt-copy">
            <h2>指出指板高亮位置（${posDesc}）的音名</h2>
            <p>${statusText}</p>
          </div>
        </div>
        <div class="hud-metrics">
          <div class="hearts-row">${heartsHtml}</div>
          <div class="metric-item">
            <span class="metric-label">进度</span>
            <span class="metric-val">${state.questionIndex} / ${state.totalQuestions}</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">连击</span>
            <span class="metric-val is-combo">${state.combo}x</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">得分</span>
            <span class="metric-val">${state.score}</span>
          </div>
        </div>
      </div>
    `;

    const showAccidentals =
      (this.activeStage ? this.activeStage.noteSet : this.prefs.noteSet) === 'chromatic';

    const renderKeyBtn = (k, isAcc = false) => {
      const letter = formatNoteName(k.pc, this.prefs.accidentalPref);
      const solfege = formatSolfege(k.pc, this.prefs.accidentalPref);
      const jianpu = formatJianpu(k.pc, this.prefs.accidentalPref);
      const nd = this.prefs.noteDisplay || 'both';
      const primary = nd === 'solfege' ? solfege : letter;
      const sub =
        nd === 'letter'
          ? ''
          : nd === 'solfege'
            ? `简 ${jianpu}`
            : `${solfege} · ${jianpu}`;
      return `
        <button type="button" class="note-key-btn ${isAcc ? 'is-accidental' : ''}" data-pc="${k.pc}">
          <span class="key-name">${primary}</span>
          ${sub ? `<span class="note-key-solfege">${sub}</span>` : ''}
          <span class="key-shortcut">${k.shortcut}</span>
        </button>
      `;
    };

    this.$bottomDeck.innerHTML = `
      <div class="spy-keypad-wrap">
        ${
          showAccidentals
            ? `<div class="spy-pad-row">
                ${ACCIDENTAL_KEYS.map((k) => renderKeyBtn(k, true)).join('')}
              </div>`
            : ''
        }
        <div class="spy-pad-row">
          ${NATURAL_KEYS.map((k) => renderKeyBtn(k, false)).join('')}
        </div>
      </div>
    `;

    this.$bottomDeck.querySelectorAll('.note-key-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.handleSpyNoteSubmit(Number(btn.dataset.pc), btn);
      });
    });
  }

  handleSpyNoteSubmit(pc, btnEl = null) {
    if (!this.engine || this.engine.finished || this.transitionTimeoutId) return;
    const pos = this.engine.currentQuestion?.position;
    const res = this.engine.submitPitchClass(pc);
    if (res.ignored) return;

    const btn =
      btnEl || this.$bottomDeck.querySelector(`.note-key-btn[data-pc="${pc}"]`);

    if (pos) {
      const midi = getMidiNote(pos.stringIndex, pos.fret);
      const freq = midiToFrequency(midi);
      bassSynth.playNote(freq, { duration: 0.9, velocity: 0.85 });
      this.fretboard.pluckString(pos.stringIndex, res.correct ? 'hit' : 'miss');
    }

    const revealSpyStaff = (isHit) => {
      const slot = document.getElementById('spy-notation-slot');
      if (!slot || !pos || this.prefs.showStaff === false) return;
      slot.innerHTML = renderBassNotationCard({
        notes: [
          {
            midi: getMidiNote(pos.stringIndex, pos.fret),
            stringIndex: pos.stringIndex,
            fret: pos.fret,
            role: isHit ? 'target' : 'wrong',
          },
        ],
        accidentalPref: this.prefs.accidentalPref,
        showTab: true,
        compact: true,
      });
    };

    if (res.correct) {
      btn?.classList.add('is-hit');
      bassSynth.playSfx(res.combo >= 3 ? 'combo' : 'correct');
      if (pos) {
        this.fretboard.setMarker(pos.stringIndex, pos.fret, {
          variant: 'correct',
          text: this._fmtNote(res.expectedPitchClass),
          subtext:
            this.prefs.noteDisplay === 'both'
              ? formatSolfege(res.expectedPitchClass, this.prefs.accidentalPref)
              : '',
        });
      }
      revealSpyStaff(true);
      if (res.finished) {
        this._finishRound(this.engine.getSummary());
      } else {
        this.transitionTimeoutId = setTimeout(() => {
          this.transitionTimeoutId = null;
          this.engine.nextQuestion();
          this._renderSpyUi('观察指板高亮圆点，选择正确的音名');
          this._playPromptPitch();
        }, 650);
      }
    } else {
      btn?.classList.add('is-miss');
      bassSynth.playSfx('wrong');
      if (pos) {
        this.fretboard.setMarker(pos.stringIndex, pos.fret, {
          variant: 'wrong',
          text: this._fmtNote(res.expectedPitchClass),
          subtext:
            this.prefs.noteDisplay === 'both'
              ? formatSolfege(res.expectedPitchClass, this.prefs.accidentalPref)
              : '',
        });
      }
      if (res.finished) {
        this._finishRound(this.engine.getSummary());
      } else {
        this._renderSpyUi(res.hint || '记一下这个把位的锚点！');
        if (pos) {
          this.fretboard.setMarker(pos.stringIndex, pos.fret, {
            variant: 'wrong',
            text: this._fmtNote(res.expectedPitchClass),
          });
        }
        revealSpyStaff(false);
        this.transitionTimeoutId = setTimeout(() => {
          this.transitionTimeoutId = null;
          this.engine.nextQuestion();
          this._renderSpyUi('观察指板高亮圆点，选择正确的音名');
          this._playPromptPitch();
        }, 1200);
      }
    }
  }

  // ==================== OCTAVE & GROOVE MODE ====================
  startOctave(stage = null) {
    this.stopActiveLoops();
    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();

    const { minFret, maxFret } = stage
      ? { minFret: stage.minFret ?? 0, maxFret: stage.maxFret ?? 12 }
      : parseRange(this.prefs.fretRange);

    this.fretboard.setActiveRange(minFret, maxFret, [0, 1, 2, 3]);
    this.$rangeBadge.textContent = stage
      ? `关卡 ${stage.order} · ${stage.subtitle}`
      : `八度律动 · ${minFret}–${maxFret} 品`;

    this.engine = new OctaveGrooveEngine({
      minFret,
      maxFret,
      noteSet: stage?.noteSet || this.prefs.noteSet,
      relationFilter: stage?.relationFilter || this.octaveFilter,
      totalQuestions: stage?.totalQuestions || 12,
      hearts: stage?.hearts || 3,
      store: this.store,
    });

    this.engine.start();
    this._renderOctaveUi('根据蓝色根音起点，点出对应的目标音位置');
    this._playPromptPitch();
  }

  _renderOctaveUi(statusText = '') {
    const state = this.engine.getState();
    const q = state.currentQuestion;
    this.fretboard.clearMarkers();

    if (q) {
      const anchorName = this._fmtNote(q.anchor.pitchClass);
      this.fretboard.setMarker(q.anchor.stringIndex, q.anchor.fret, {
        variant: 'anchor',
        text: anchorName,
        subtext: '起点',
      });
    }

    const heartsHtml = Array.from({ length: state.maxHearts }, (_, i) => {
      return `<span class="heart-dot ${i >= state.hearts ? 'is-lost' : ''}">♥</span>`;
    }).join('');

    const anchorLabel = q
      ? `${STRINGS[q.anchor.stringIndex].name}弦 ${q.anchor.fret}品 (${this._fmtCombined(q.anchor.pitchClass)})`
      : '--';

    const octaveStaffHtml =
      this.prefs.showStaff !== false && q
        ? `<div id="octave-notation-slot">
            ${renderBassNotationCard({
              notes: [{ midi: q.anchor.midi, role: 'anchor', label: '起点' }],
              accidentalPref: this.prefs.accidentalPref,
              showTab: false,
              compact: true,
            })}
           </div>`
        : '';

    const filterHtml = !this.activeStage
      ? `
        <div class="hud-controls">
          ${[
            { id: 'mixed', label: '综合' },
            { id: 'octave', label: '高八度' },
            { id: 'fifth', label: '纯五度' },
            { id: 'unison', label: '同音异弦' },
          ]
            .map(
              (f) =>
                `<button type="button" class="secondary-btn ${this.octaveFilter === f.id ? 'is-active' : ''}" data-oct-filter="${f.id}">${f.label}</button>`,
            )
            .join('')}
        </div>
      `
      : '';

    this.$stagePanel.innerHTML = `
      <div class="hud-bar">
        <div class="hud-prompt-zone">
          <div class="target-badge">
            <span class="target-note-big">${q ? this._fmtNote(q.anchor.pitchClass) : '--'}</span>
            ${q && this._fmtNoteSub(q.anchor.pitchClass) ? `<span class="target-solfege-sub">${this._fmtNoteSub(q.anchor.pitchClass)}</span>` : ''}
            <span class="target-string-sub">${q ? q.relationLabel.split(' ')[0] : ''}</span>
          </div>
          ${octaveStaffHtml}
          <div class="prompt-copy">
            <h2>从 ${anchorLabel} 出发，找出它的 <strong>${q ? q.relationLabel : ''}</strong></h2>
            <p>${statusText}</p>
          </div>
        </div>
        <div class="hud-metrics">
          <div class="hearts-row">${heartsHtml}</div>
          <div class="metric-item">
            <span class="metric-label">进度</span>
            <span class="metric-val">${state.questionIndex} / ${state.totalQuestions}</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">连击</span>
            <span class="metric-val is-combo">${state.combo}x</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">得分</span>
            <span class="metric-val">${state.score}</span>
          </div>
          ${filterHtml}
        </div>
      </div>
    `;

    this.$stagePanel.querySelectorAll('[data-oct-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.octaveFilter = btn.dataset.octFilter;
        this.startOctave();
      });
    });

    this.$bottomDeck.innerHTML = `
      <div class="tip-strip">
        <div class="tip-strip-main">
          <span class="tip-badge">几何口诀</span>
          <span><strong>高八度</strong> = 往细弦跨 2 根 + 右移 2 品；<strong>纯五度</strong> = 往细弦移 1 根 + 右移 2 品；<strong>同音异弦</strong> = 往细弦移 1 根 + 左移 5 品。</span>
        </div>
      </div>
    `;
  }

  // ==================== CHORD ARPEGGIO MODE ====================
  startChord(stage = null) {
    this.stopActiveLoops();
    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();

    const { minFret, maxFret } = stage
      ? { minFret: stage.minFret ?? 0, maxFret: stage.maxFret ?? 12 }
      : parseRange(this.prefs.fretRange);

    this.fretboard.setActiveRange(minFret, maxFret, [0, 1, 2, 3]);
    this.$rangeBadge.textContent = stage
      ? `关卡 ${stage.order} · ${stage.subtitle}`
      : `和弦分解 · ${minFret}–${maxFret} 品`;

    this.engine = new ChordGrooveEngine({
      minFret,
      maxFret,
      noteSet: stage?.noteSet || this.prefs.noteSet,
      qualityFilter: stage?.qualityFilter || this.chordFilter,
      totalQuestions: stage?.totalQuestions || 8,
      hearts: stage?.hearts || 3,
      store: this.store,
    });

    this.engine.start();
    this._renderChordUi('按根音起点顺序依次弹出每个和弦内音');
    this._playCurrentChordArpeggio(false);
  }

  _playCurrentChordArpeggio(full = true) {
    const q = this.engine?.currentQuestion;
    if (!q) return;
    if (full) {
      const freqs = q.boxPositions.map((p) => midiToFrequency(p.midi));
      bassSynth.playArpeggio(freqs, { stepMs: 165, duration: 0.95, velocity: 0.82 });
    } else {
      const freq = midiToFrequency(q.root.midi);
      bassSynth.playNote(freq, { duration: 0.85, velocity: 0.78 });
    }
  }

  _renderChordUi(statusText = '') {
    const state = this.engine.getState();
    const q = state.currentQuestion;
    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();

    if (q) {
      q.collected.forEach((pos, idx) => {
        const isRoot = idx === 0;
        this.fretboard.setMarker(pos.stringIndex, pos.fret, {
          variant: isRoot ? 'anchor' : 'correct',
          text: this._fmtNote(pos.pitchClass),
          subtext: pos.degree,
        });
        if (idx > 0) {
          this.fretboard.drawArc(q.collected[idx - 1], pos, pos.degree);
        }
      });
    }

    const heartsHtml = Array.from({ length: state.maxHearts }, (_, i) => {
      return `<span class="heart-dot ${i >= state.hearts ? 'is-lost' : ''}">♥</span>`;
    }).join('');

    const chordSymbol = q
      ? formatChordSymbol(q.root.pitchClass, q.quality.id, this.prefs.accidentalPref)
      : '--';
    const currentStep = q && q.stepIndex < q.boxPositions.length ? q.boxPositions[q.stepIndex] : null;
    const stepPrompt = currentStep ? `找 ${currentStep.degree} 音` : '分解完成！';

    const stepsHtml = q
      ? q.boxPositions
          .map((bp, idx) => {
            const cls =
              idx === 0
                ? 'is-anchor'
                : idx < q.stepIndex
                  ? 'is-done'
                  : idx === q.stepIndex
                    ? 'is-current'
                    : '';
            const suffix = idx === 0 ? ' ✓' : idx < q.stepIndex ? ' ✓' : '';
            return `<span class="chord-step-pill ${cls}">${bp.degree}${suffix}</span>`;
          })
          .join('<span class="meta-arrow">→</span>')
      : '';

    const staffNotes = q
      ? q.collected.map((c, idx) => ({
          midi: c.midi,
          stringIndex: c.stringIndex,
          fret: c.fret,
          role: idx === 0 ? 'anchor' : 'target',
          label: c.degree,
        }))
      : [];

    const staffHtml =
      this.prefs.showStaff !== false && q
        ? `<div id="chord-notation-slot">
            ${renderBassNotationCard({
              notes: staffNotes,
              accidentalPref: this.prefs.accidentalPref,
              showTab: true,
              compact: true,
              chordSymbol,
              wide: true,
            })}
           </div>`
        : '';

    const filterHtml = !this.activeStage
      ? `
        <div class="hud-controls">
          ${[
            { id: 'triads', label: '三和弦' },
            { id: 'sevenths', label: '七和弦' },
            { id: 'mixed', label: '综合' },
          ]
            .map(
              (f) =>
                `<button type="button" class="secondary-btn ${this.chordFilter === f.id ? 'is-active' : ''}" data-chord-filter="${f.id}">${f.label}</button>`,
            )
            .join('')}
          <button type="button" class="secondary-btn" id="btn-play-chord-arp">♪ 听分解</button>
        </div>
      `
      : `
        <div class="hud-controls">
          <button type="button" class="secondary-btn" id="btn-play-chord-arp">♪ 听分解</button>
          <button type="button" class="secondary-btn" id="btn-back-campaign">返回关卡</button>
        </div>
      `;

    this.$stagePanel.innerHTML = `
      <div class="hud-bar">
        <div class="hud-prompt-zone">
          <div class="target-badge">
            <span class="target-note-big">${chordSymbol}</span>
            <span class="target-solfege-sub">${q ? q.quality.nameZh : ''}</span>
            <span class="target-string-sub">${stepPrompt}</span>
          </div>
          ${staffHtml}
          <div class="prompt-copy">
            <h2>${chordSymbol}（${q ? q.quality.formula : ''}）· ${stepPrompt}</h2>
            <p>${statusText}</p>
            <div class="chord-steps-row">${stepsHtml}</div>
          </div>
        </div>

        <div class="hud-metrics">
          <div class="hearts-row">${heartsHtml}</div>
          <div class="metric-item">
            <span class="metric-label">进度</span>
            <span class="metric-val">${state.questionIndex} / ${state.totalQuestions}</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">连击</span>
            <span class="metric-val is-combo">${state.combo}x</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">得分</span>
            <span class="metric-val">${state.score}</span>
          </div>
          ${filterHtml}
        </div>
      </div>
    `;

    this.$stagePanel.querySelectorAll('[data-chord-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.chordFilter = btn.dataset.chordFilter;
        this.startChord();
      });
    });

    document.getElementById('btn-play-chord-arp')?.addEventListener('click', () => {
      this._playCurrentChordArpeggio(true);
    });

    document.getElementById('btn-back-campaign')?.addEventListener('click', () => {
      this.switchMode('campaign');
    });

    this.$bottomDeck.innerHTML = `
      <div class="tip-strip">
        <div class="tip-strip-main">
          <span class="tip-badge">和弦手型</span>
          <span>${q ? q.quality.tipZh : '点击蓝色根音后的下一个和弦内音。'}</span>
        </div>
      </div>
    `;
  }

  // ==================== ARPEGGIO TRAINER MODE ====================
  startArpeggio(stage = null) {
    this.stopActiveLoops();
    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();

    const { minFret, maxFret } = stage
      ? { minFret: stage.minFret ?? 0, maxFret: stage.maxFret ?? 12 }
      : parseRange(this.prefs.fretRange);

    this.fretboard.setActiveRange(minFret, maxFret, [0, 1, 2, 3]);
    this.$rangeBadge.textContent = stage
      ? `关卡 ${stage.order} · ${stage.subtitle}`
      : `琶音训练 · ${ARPEGGIO_PATTERNS[this.arpeggioPattern]?.nameZh || '上行八度'}`;

    this.engine = new ArpeggioEngine({
      minFret,
      maxFret,
      noteSet: stage?.noteSet || this.prefs.noteSet,
      patternId: this.arpeggioPattern,
      progressionId: this.arpeggioProgression,
      qualityFilter: 'mixed',
      totalQuestions: 6,
      hearts: stage?.hearts || 3,
      store: this.store,
    });

    this.engine.start();
    this._renderArpeggioUi('跟着蓝色起点顺序弹完完整八度琶音');
    this._playCurrentArpeggio(false);
  }

  _playCurrentArpeggio(full = true) {
    const q = this.engine?.currentQuestion;
    if (!q) return;
    if (full) {
      const stepMs = Math.max(150, Math.round(60000 / this.arpeggioBpm / 2));
      bassSynth.playArpeggio(
        q.sequence.map((p) => midiToFrequency(p.midi)),
        { stepMs, duration: 0.78, velocity: 0.84 },
      );
    } else {
      bassSynth.playNote(midiToFrequency(q.startPos.midi), { duration: 0.85, velocity: 0.78 });
    }
  }

  _renderArpeggioUi(statusText = '') {
    const state = this.engine.getState();
    const q = state.currentQuestion;
    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();

    if (q) {
      q.collected.forEach((pos, idx) => {
        const isStart = idx === 0;
        this.fretboard.setMarker(pos.stringIndex, pos.fret, {
          variant: isStart ? 'anchor' : 'correct',
          text: this._fmtNote(pos.pitchClass),
          subtext: pos.degree,
        });
        if (idx > 0) {
          this.fretboard.drawArc(q.collected[idx - 1], pos, pos.degree);
        }
      });
    }

    const heartsHtml = Array.from({ length: state.maxHearts }, (_, i) => {
      return `<span class="heart-dot ${i >= state.hearts ? 'is-lost' : ''}">♥</span>`;
    }).join('');

    const chordSymbol = q
      ? formatChordSymbol(q.root.pitchClass, q.quality.id, this.prefs.accidentalPref)
      : '--';
    const currentStep = q && q.stepIndex < q.sequence.length ? q.sequence[q.stepIndex] : null;
    const stepPrompt = currentStep ? `找 ${currentStep.degree} 音` : '琶音完成！';
    const patternInfo = q?.pattern || ARPEGGIO_PATTERNS[this.arpeggioPattern];

    const progRibbonHtml = state.progression
      ? `<div class="progression-track">
          ${this.engine.progressionSteps
            .map((ps, idx) => {
              const sym = formatChordSymbol(ps.root.pitchClass, ps.quality.id, this.prefs.accidentalPref);
              const cls =
                idx + 1 < state.questionIndex
                  ? 'is-done'
                  : idx + 1 === state.questionIndex
                    ? 'is-current'
                    : '';
              const mark = idx + 1 < state.questionIndex ? ' ✓' : '';
              return `<span class="prog-pill ${cls}">${sym}${mark}</span>`;
            })
            .join('<span class="meta-arrow">→</span>')}
         </div>`
      : '';

    const stepsHtml = q
      ? q.sequence
          .map((sp, idx) => {
            const cls =
              idx === 0
                ? 'is-anchor'
                : idx < q.stepIndex
                  ? 'is-done'
                  : idx === q.stepIndex
                    ? 'is-current'
                    : '';
            const suffix = idx < q.stepIndex ? '✓' : '';
            return `<span class="chord-step-pill ${cls}">${sp.degree}${suffix}</span>`;
          })
          .join('<span class="meta-arrow">→</span>')
      : '';

    const staffNotes = q
      ? q.collected.slice(-4).map((c) => {
          const isStart = c.key === q.startPos.key && c.degree === q.startPos.degree;
          return {
            midi: c.midi,
            stringIndex: c.stringIndex,
            fret: c.fret,
            role: isStart ? 'anchor' : 'target',
            label: c.degree,
          };
        })
      : [];

    const staffHtml =
      this.prefs.showStaff !== false && q
        ? `<div id="arpeggio-notation-slot">
            ${renderBassNotationCard({
              notes: staffNotes,
              accidentalPref: this.prefs.accidentalPref,
              showTab: true,
              compact: true,
              chordSymbol,
              wide: true,
            })}
           </div>`
        : '';

    const patternControls = Object.values(ARPEGGIO_PATTERNS)
      .map(
        (pat) =>
          `<button type="button" class="secondary-btn ${this.arpeggioPattern === pat.id ? 'is-active' : ''}" data-arp-pattern="${pat.id}">${pat.nameZh} ${pat.badge}</button>`,
      )
      .join('');

    const progressionControls = [
      { id: 'random', label: '随机单和弦' },
      ...Object.values(ARPEGGIO_PROGRESSIONS).map((p) => ({
        id: p.id,
        label: p.nameZh,
      })),
    ]
      .map(
        (pr) =>
          `<button type="button" class="chord-chip-btn ${this.arpeggioProgression === pr.id ? 'is-active' : ''}" data-arp-prog="${pr.id}">${pr.label}</button>`,
      )
      .join('');

    this.$stagePanel.innerHTML = `
      <div class="hud-bar">
        <div class="hud-prompt-zone">
          <div class="target-badge">
            <span class="target-note-big">${chordSymbol}</span>
            <span class="target-solfege-sub">${patternInfo.nameZh} ${patternInfo.badge}</span>
            <span class="target-string-sub">${stepPrompt}</span>
          </div>
          ${staffHtml}
          <div class="prompt-copy">
            ${progRibbonHtml}
            <h2>${chordSymbol}（${q ? q.quality.nameZh : ''} · ${patternInfo.nameZh}）· ${stepPrompt}</h2>
            <p>${statusText}</p>
            <div class="chord-steps-row">${stepsHtml}</div>
          </div>
        </div>

        <div class="hud-metrics">
          <div class="hearts-row">${heartsHtml}</div>
          <div class="metric-item">
            <span class="metric-label">进度</span>
            <span class="metric-val">${state.questionIndex} / ${state.totalQuestions}</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">连击</span>
            <span class="metric-val is-combo">${state.combo}x</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">得分</span>
            <span class="metric-val">${state.score}</span>
          </div>
          <div class="hud-controls">
            ${patternControls}
            <label class="bpm-control">
              <span>速度 <strong id="val-arp-bpm">${this.arpeggioBpm} BPM</strong></span>
              <input type="range" id="slider-arp-bpm" min="60" max="140" step="5" value="${this.arpeggioBpm}" />
            </label>
            <button type="button" class="primary-btn" id="btn-arp-visual-demo">▶ 视觉领弹</button>
          </div>
        </div>
      </div>
    `;

    this.$stagePanel.querySelectorAll('[data-arp-pattern]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.arpeggioPattern = btn.dataset.arpPattern;
        this.startArpeggio();
      });
    });

    document.getElementById('slider-arp-bpm')?.addEventListener('input', (e) => {
      this.arpeggioBpm = Number(e.target.value);
      const valEl = document.getElementById('val-arp-bpm');
      if (valEl) valEl.textContent = `${this.arpeggioBpm} BPM`;
    });

    document.getElementById('btn-arp-visual-demo')?.addEventListener('click', () => {
      if (!q) return;
      this._runVisualArpeggioDemo(q.sequence, {
        bpm: this.arpeggioBpm,
        onDone: () => {
          if (this.mode === 'arpeggio' && this.engine && !this.engine.finished) {
            this._renderArpeggioUi('看完领弹演示啦，轮到你弹一遍！');
          }
        },
      });
    });

    this.$bottomDeck.innerHTML = `
      <div class="tip-strip">
        <div class="explore-chord-bar">
          <span class="tip-badge">和弦进行</span>
          ${progressionControls}
        </div>
        <span class="neck-orientation-note">${patternInfo.tipZh}</span>
      </div>
    `;

    this.$bottomDeck.querySelectorAll('[data-arp-prog]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.arpeggioProgression = btn.dataset.arpProg;
        this.startArpeggio();
      });
    });
  }

  // ==================== SCALE RUNNER MODE ====================
  startScale(stage = null) {
    this.stopActiveLoops();
    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();

    const { minFret, maxFret } = stage
      ? { minFret: stage.minFret ?? 0, maxFret: stage.maxFret ?? 12 }
      : parseRange(this.prefs.fretRange);

    this.engine = new ScaleRunnerEngine({
      minFret,
      maxFret,
      noteSet: stage?.noteSet || this.prefs.noteSet,
      scaleFilter: stage?.scaleFilter || this.scaleFilter,
      fingeringId: stage ? 'auto' : this.scaleFingering,
      direction: stage?.direction || this.scaleDirection,
      totalQuestions: stage?.totalQuestions || 6,
      hearts: stage?.hearts || 3,
      store: this.store,
    });

    this.fretboard.setActiveRange(
      this.engine.effectiveMinFret,
      this.engine.effectiveMaxFret,
      [0, 1, 2, 3],
    );
    const activeFingering =
      this.scaleFingering !== 'auto'
        ? SCALE_FINGERINGS[this.scaleFingering]?.nameZh
        : '自动指型';
    this.$rangeBadge.textContent = stage
      ? `关卡 ${stage.order} · ${stage.subtitle}`
      : `音阶跑动 · ${activeFingering} · ${this.engine.effectiveMinFret}–${this.engine.effectiveMaxFret} 品`;

    this.engine.start();
    this._renderScaleUi('从蓝色起点开始，按顺序跑通完整八度音阶');
    this._playCurrentScaleRun(false);
  }

  _playCurrentScaleRun(full = true) {
    const q = this.engine?.currentQuestion;
    if (!q) return;
    if (full) {
      const freqs = q.orderedPositions.map((p) => midiToFrequency(p.midi));
      bassSynth.playArpeggio(freqs, { stepMs: 130, duration: 0.72, velocity: 0.82 });
    } else {
      const freq = midiToFrequency(q.startPos.midi);
      bassSynth.playNote(freq, { duration: 0.85, velocity: 0.78 });
    }
  }

  _renderScaleUi(statusText = '') {
    const state = this.engine.getState();
    const q = state.currentQuestion;
    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();

    if (q) {
      q.collected.forEach((pos, idx) => {
        const isStart = idx === 0;
        const showFinger = this.scaleFingering !== 'auto' && pos.finger;
        this.fretboard.setMarker(pos.stringIndex, pos.fret, {
          variant: isStart ? 'anchor' : 'correct',
          text: this._fmtNote(pos.pitchClass),
          subtext: showFinger ? `${pos.degree}·${pos.finger}指` : pos.degree,
        });
        if (idx > 0) {
          this.fretboard.drawArc(q.collected[idx - 1], pos, pos.degree);
        }
      });
    }

    const heartsHtml = Array.from({ length: state.maxHearts }, (_, i) => {
      return `<span class="heart-dot ${i >= state.hearts ? 'is-lost' : ''}">♥</span>`;
    }).join('');

    const rootName = q ? formatNoteName(q.root.pitchClass, this.prefs.accidentalPref) : '--';
    const scaleName = q ? formatScaleName(q.root.pitchClass, q.scale.id, this.prefs.accidentalPref) : '--';
    const currentStep =
      q && q.stepIndex < q.orderedPositions.length ? q.orderedPositions[q.stepIndex] : null;
    const stepPrompt = currentStep ? `找 ${currentStep.degree} 音` : '音阶完成！';

    const stepsHtml = q
      ? q.orderedPositions
          .map((sp, idx) => {
            const cls =
              idx === 0
                ? 'is-anchor'
                : idx < q.stepIndex
                  ? 'is-done'
                  : idx === q.stepIndex
                    ? 'is-current'
                    : '';
            const suffix = idx < q.stepIndex ? '✓' : '';
            return `<span class="chord-step-pill ${cls}">${sp.degree}${suffix}</span>`;
          })
          .join('<span class="meta-arrow">→</span>')
      : '';

    const staffNotes = q
      ? q.collected.slice(-4).map((c) => {
          const isStart = c.key === q.startPos.key && c.degree === q.startPos.degree;
          return {
            midi: c.midi,
            stringIndex: c.stringIndex,
            fret: c.fret,
            role: isStart ? 'anchor' : 'target',
            label: c.degree,
          };
        })
      : [];

    const staffHtml =
      this.prefs.showStaff !== false && q
        ? `<div id="scale-notation-slot">
            ${renderBassNotationCard({
              notes: staffNotes,
              accidentalPref: this.prefs.accidentalPref,
              showTab: true,
              compact: true,
              chordSymbol: scaleName,
              wide: true,
            })}
           </div>`
        : '';

    const filterHtml = !this.activeStage
      ? `
        <div class="hud-controls">
          ${[
            { id: 'pentatonic', label: '五声音阶' },
            { id: 'basic', label: '大/小调' },
            { id: 'groove', label: '布鲁斯/调式' },
            { id: 'mixed', label: '综合' },
          ]
            .map(
              (f) =>
                `<button type="button" class="secondary-btn ${this.scaleFilter === f.id ? 'is-active' : ''}" data-scale-filter="${f.id}">${f.label}</button>`,
            )
            .join('')}
          <button type="button" class="secondary-btn ${this.scaleDirection === 'desc' ? 'is-active' : ''}" id="btn-scale-dir">
            ${this.scaleDirection === 'asc' ? '上行 ↑' : '下行 ↓'}
          </button>
          <button type="button" class="secondary-btn" id="btn-play-scale-run">♪ 听音阶</button>
        </div>
      `
      : `
        <div class="hud-controls">
          <button type="button" class="secondary-btn" id="btn-play-scale-run">♪ 听音阶</button>
          <button type="button" class="secondary-btn" id="btn-back-campaign">返回关卡</button>
        </div>
      `;

    const activeFingeringObj =
      this.scaleFingering !== 'auto'
        ? SCALE_FINGERINGS[this.scaleFingering]
        : q?.fingering || null;
    const subTag = q
      ? this.scaleFingering !== 'auto' && activeFingeringObj
        ? `${q.scale.shortZh} · ${activeFingeringObj.shortZh}`
        : q.scale.shortZh
      : '';

    this.$stagePanel.innerHTML = `
      <div class="hud-bar">
        <div class="hud-prompt-zone">
          <div class="target-badge">
            <span class="target-note-big">${rootName}</span>
            <span class="target-solfege-sub">${subTag}</span>
            <span class="target-string-sub">${stepPrompt}</span>
          </div>
          ${staffHtml}
          <div class="prompt-copy">
            <h2>${scaleName}（${q ? q.scale.formula : ''}）· ${stepPrompt}</h2>
            <p>${statusText}</p>
            <div class="chord-steps-row">${stepsHtml}</div>
          </div>
        </div>

        <div class="hud-metrics">
          <div class="hearts-row">${heartsHtml}</div>
          <div class="metric-item">
            <span class="metric-label">进度</span>
            <span class="metric-val">${state.questionIndex} / ${state.totalQuestions}</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">连击</span>
            <span class="metric-val is-combo">${state.combo}x</span>
          </div>
          <div class="metric-item">
            <span class="metric-label">得分</span>
            <span class="metric-val">${state.score}</span>
          </div>
          ${filterHtml}
        </div>
      </div>
    `;

    this.$stagePanel.querySelectorAll('[data-scale-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.scaleFilter = btn.dataset.scaleFilter;
        this.startScale();
      });
    });

    document.getElementById('btn-scale-dir')?.addEventListener('click', () => {
      this.scaleDirection = this.scaleDirection === 'asc' ? 'desc' : 'asc';
      this.startScale();
    });

    document.getElementById('btn-play-scale-run')?.addEventListener('click', () => {
      this._playCurrentScaleRun(true);
    });

    document.getElementById('btn-back-campaign')?.addEventListener('click', () => {
      this.switchMode('campaign');
    });

    const fingeringBtns = !this.activeStage
      ? [
          { id: 'auto', label: '自动指型' },
          ...Object.values(SCALE_FINGERINGS).map((f) => ({
            id: f.id,
            label: `${f.nameZh} ${f.shortZh}`,
          })),
        ]
          .map(
            (fb) =>
              `<button type="button" class="chord-chip-btn ${this.scaleFingering === fb.id ? 'is-active' : ''}" data-scale-fingering="${fb.id}">${fb.label}</button>`,
          )
          .join('')
      : '';

    const tipCopy =
      this.scaleFingering !== 'auto' && activeFingeringObj
        ? activeFingeringObj.tipZh
        : q
          ? q.scale.tipZh
          : '沿指板跑通完整八度音阶。';

    this.$bottomDeck.innerHTML = `
      <div class="tip-strip">
        ${
          fingeringBtns
            ? `<div class="explore-chord-bar">
                <span class="tip-badge">音阶指型</span>
                ${fingeringBtns}
               </div>`
            : `<div class="tip-strip-main"><span class="tip-badge">音阶指型</span><span>${tipCopy}</span></div>`
        }
        <span class="neck-orientation-note">${tipCopy}</span>
      </div>
    `;

    this.$bottomDeck.querySelectorAll('[data-scale-fingering]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.scaleFingering = btn.dataset.scaleFingering;
        this.startScale();
      });
    });
  }

  _resolveExploreScaleBox(rootPos, scaleId) {
    const availList = getAvailableScaleFingerings(rootPos, scaleId, 0, MAX_FRET);
    const chosen = availList.find((a) => a.id === this.exploreScaleFingering && a.available);
    if (chosen) {
      return {
        fingeringId: chosen.id,
        fingering: SCALE_FINGERINGS[chosen.id],
        box: chosen.box,
        availList,
      };
    }
    const firstAvail = availList.find((a) => a.available);
    if (firstAvail) {
      return {
        fingeringId: firstAvail.id,
        fingering: SCALE_FINGERINGS[firstAvail.id],
        box: firstAvail.box,
        availList,
      };
    }
    const fallbackBox = getScaleBoxPositions(rootPos, scaleId, 0, MAX_FRET, 'auto');
    const fallbackId = fallbackBox?.[0]?.fingeringId || 'middle';
    return {
      fingeringId: fallbackId,
      fingering: SCALE_FINGERINGS[fallbackId],
      box: fallbackBox,
      availList,
    };
  }

  // ==================== EXPLORE & HEATMAP MODE ====================
  renderExplore() {
    this.engine = null;
    const { minFret, maxFret } = parseRange(this.prefs.fretRange);
    this.fretboard.setActiveRange(minFret, maxFret, [0, 1, 2, 3]);
    this.$rangeBadge.textContent = `自由探索 · ${minFret}–${maxFret} 品`;

    const candidates = getPositionsInRange({
      minFret,
      maxFret,
      noteSet: this.prefs.noteSet,
    });
    const weakCount = this.store.getWeakPositions(candidates, 99).length;
    const isChordOverlay = this.exploreChordQuality !== 'none';
    const isScaleOverlay = this.exploreScaleType !== 'none';

    const emptyStaffHtml =
      this.prefs.showStaff !== false
        ? renderBassNotationCard({
            notes: [],
            accidentalPref: this.prefs.accidentalPref,
            showTab: true,
            compact: false,
          })
        : '';

    let inspectorHtml = `
      ${emptyStaffHtml}
      <div class="prompt-copy">
        <h2>${isChordOverlay ? '点击指板任意音作为根音，透视和弦指型' : isScaleOverlay ? '点击指板任意音作为根音，透视音阶指型' : '点击指板任意位置试音 & 查看五线谱 / 唱名'}</h2>
        <p>${isChordOverlay ? `当前透视：${CHORD_QUALITIES[this.exploreChordQuality].nameZh}（${CHORD_QUALITIES[this.exploreChordQuality].formula}）` : isScaleOverlay ? `当前透视：${SCALE_TYPES[this.exploreScaleType].nameZh}（${SCALE_TYPES[this.exploreScaleType].formula}）` : '可开启熟练度热力图查看红色薄弱把位，或点击下方和弦/音阶透视查看指板把位。'}</p>
      </div>
    `;

    if (this.lastExploredPos) {
      const { stringIndex, fret } = this.lastExploredPos;
      const midi = getMidiNote(stringIndex, fret);
      const pc = midi % 12;
      const freq = midiToFrequency(midi).toFixed(2);
      const fullName = formatFullNote(stringIndex, fret, this.prefs.accidentalPref);
      const hint = getAnchorHint(stringIndex, fret, this.prefs.accidentalPref);
      const m = this.store.getPositionMastery(stringIndex, fret);
      const statusText =
        m.attempts === 0 ? '未练习' : `熟练度 ${m.score}% (正确率 ${m.accuracy}%)`;

      if (isChordOverlay && !this.exploreHeatmap) {
        const quality = CHORD_QUALITIES[this.exploreChordQuality];
        const symbol = formatChordSymbol(pc, quality.id, this.prefs.accidentalPref);
        const tones = getChordTones(pc, quality.id, this.prefs.accidentalPref);
        const box = getChordBoxPositions({ stringIndex, fret }, quality.id, 0, MAX_FRET);
        const staffNotes = box
          ? box.map((bp, idx) => ({
              midi: bp.midi,
              stringIndex: bp.stringIndex,
              fret: bp.fret,
              role: idx === 0 ? 'anchor' : 'target',
              label: bp.degree,
            }))
          : [{ midi, stringIndex, fret, role: 'anchor', label: 'R' }];

        const staffHtml =
          this.prefs.showStaff !== false
            ? renderBassNotationCard({
                notes: staffNotes,
                accidentalPref: this.prefs.accidentalPref,
                showTab: true,
                compact: false,
                chordSymbol: symbol,
                wide: true,
              })
            : '';

        const toneBreakdown = tones
          .map((t) => `${t.degree}: ${t.noteName}(${t.solfege})`)
          .join(' · ');

        inspectorHtml = `
          <div class="target-badge">
            <span class="target-note-big">${symbol}</span>
            <span class="target-solfege-sub">${quality.nameZh}</span>
            <span class="target-string-sub">${quality.formula}</span>
          </div>
          ${staffHtml}
          <div class="prompt-copy">
            <h2>${symbol} 和弦分解把位（根音 ${STRINGS[stringIndex].name}弦 ${fret}品）</h2>
            <p>${toneBreakdown}</p>
          </div>
        `;
      } else if (isScaleOverlay && !this.exploreHeatmap) {
        const scale = SCALE_TYPES[this.exploreScaleType];
        const rootName = formatNoteName(pc, this.prefs.accidentalPref);
        const scaleTitle = formatScaleName(pc, scale.id, this.prefs.accidentalPref);
        const tones = getScaleTones(pc, scale.id, this.prefs.accidentalPref);
        const resolved = this._resolveExploreScaleBox({ stringIndex, fret }, scale.id);
        const box = resolved.box;
        const activeFingering = resolved.fingering;
        const staffNotes = box
          ? box.slice(0, 4).map((bp, idx) => ({
              midi: bp.midi,
              stringIndex: bp.stringIndex,
              fret: bp.fret,
              role: idx === 0 ? 'anchor' : 'target',
              label: bp.degree,
            }))
          : [{ midi, stringIndex, fret, role: 'anchor', label: '1' }];

        const staffHtml =
          this.prefs.showStaff !== false
            ? renderBassNotationCard({
                notes: staffNotes,
                accidentalPref: this.prefs.accidentalPref,
                showTab: true,
                compact: false,
                chordSymbol: scaleTitle,
                wide: true,
              })
            : '';

        const toneBreakdown = tones
          .map((t) => `${t.degree}: ${t.noteName}(${t.solfege})`)
          .join(' · ');

        inspectorHtml = `
          <div class="target-badge">
            <span class="target-note-big">${rootName}</span>
            <span class="target-solfege-sub">${scale.shortZh} · ${activeFingering ? activeFingering.shortZh : ''}</span>
            <span class="target-string-sub">${STRINGS[stringIndex].name}弦 ${fret}品起</span>
          </div>
          ${staffHtml}
          <div class="prompt-copy">
            <h2>${scaleTitle} · ${activeFingering ? activeFingering.nameZh : ''}（${scale.formula}）</h2>
            <p>${activeFingering ? `${activeFingering.tipZh} ｜ ` : ''}${toneBreakdown}</p>
          </div>
        `;
      } else {
        const primary = this._fmtNote(pc);
        const sub = this._fmtNoteSub(pc);
        const staffHtml =
          this.prefs.showStaff !== false
            ? renderBassNotationCard({
                notes: [{ midi, stringIndex, fret, role: 'anchor' }],
                accidentalPref: this.prefs.accidentalPref,
                showTab: true,
                compact: false,
              })
            : '';

        inspectorHtml = `
          <div class="target-badge">
            <span class="target-note-big">${primary}</span>
            ${sub ? `<span class="target-solfege-sub">${sub}</span>` : ''}
            <span class="target-string-sub">${fullName} · ${freq}Hz</span>
          </div>
          ${staffHtml}
          <div class="prompt-copy">
            <h2>${STRINGS[stringIndex].label} ${fret === 0 ? '空弦' : `第 ${fret} 品`} · ${statusText}</h2>
            <p>${hint}</p>
          </div>
        `;
      }
    }

    this.$stagePanel.innerHTML = `
      <div class="hud-bar">
        <div class="hud-prompt-zone">${inspectorHtml}</div>
        <div class="hud-controls">
          <button type="button" class="secondary-btn ${this.exploreHeatmap ? 'is-active' : ''}" id="btn-toggle-heatmap">
            ${this.exploreHeatmap ? '关闭热力图' : '熟练度热力图'}
          </button>
          <button type="button" class="primary-btn" id="btn-explore-weak">
            专攻薄弱点 (${weakCount})
          </button>
        </div>
      </div>
    `;

    document.getElementById('btn-toggle-heatmap').addEventListener('click', () => {
      this.exploreHeatmap = !this.exploreHeatmap;
      this.fretboard.clearMarkers();
      this.fretboard.clearArcs();
      if (this.exploreHeatmap) {
        this.fretboard.renderHeatmap(this.store, this.prefs.accidentalPref);
      } else {
        this.fretboard.clearHeatmap();
        if (this.lastExploredPos) {
          this._applyExploreOverlay(this.lastExploredPos.stringIndex, this.lastExploredPos.fret, false);
        }
      }
      this.renderExplore();
    });

    document.getElementById('btn-explore-weak').addEventListener('click', () => {
      this._launchWeakPractice();
    });

    const chordButtons = [
      { id: 'none', label: '单音' },
      { id: 'maj', label: '大三' },
      { id: 'min', label: '小三' },
      { id: 'dom7', label: '属七 7' },
      { id: 'maj7', label: '大七 maj7' },
      { id: 'min7', label: '小七 m7' },
      { id: 'm7b5', label: '半减 m7b5' },
    ];

    const scaleButtons = [
      { id: 'major', label: '自然大调' },
      { id: 'minor', label: '自然小调' },
      { id: 'pent_minor', label: '小调五声' },
      { id: 'pent_major', label: '大调五声' },
      { id: 'blues', label: '布鲁斯' },
      { id: 'dorian', label: '多利亚' },
    ];

    const scaleAvail =
      isScaleOverlay && this.lastExploredPos
        ? this._resolveExploreScaleBox(this.lastExploredPos, this.exploreScaleType)
        : null;

    this.$bottomDeck.innerHTML = `
      <div class="tip-strip">
        <div class="explore-overlay-stack">
          <div class="explore-chord-bar">
            <span class="tip-badge">和弦透视</span>
            ${chordButtons
              .map(
                (c) =>
                  `<button type="button" class="chord-chip-btn ${this.exploreChordQuality === c.id && !isScaleOverlay ? 'is-active' : ''}" data-explore-chord="${c.id}">${c.label}</button>`,
              )
              .join('')}
          </div>
          <div class="explore-chord-bar">
            <span class="tip-badge">音阶透视</span>
            ${scaleButtons
              .map(
                (s) =>
                  `<button type="button" class="chord-chip-btn ${this.exploreScaleType === s.id ? 'is-active' : ''}" data-explore-scale="${s.id}">${s.label}</button>`,
              )
              .join('')}
          </div>
        </div>
        ${
          (isChordOverlay || isScaleOverlay) && this.lastExploredPos
            ? `<div class="hud-controls">
                ${
                  isChordOverlay
                    ? Object.values(ARPEGGIO_PATTERNS)
                        .map(
                          (pat) =>
                            `<button type="button" class="chord-chip-btn ${this.exploreArpeggioPattern === pat.id ? 'is-active' : ''}" data-explore-arp-pat="${pat.id}">${pat.nameZh}</button>`,
                        )
                        .join('')
                    : Object.values(SCALE_FINGERINGS)
                        .map((f) => {
                          const entry = scaleAvail?.availList.find((a) => a.id === f.id);
                          const disabledAttr = entry && !entry.available ? 'disabled title="当前根音位置无法完整容纳此指型"' : '';
                          const isActive = scaleAvail?.fingeringId === f.id;
                          return `<button type="button" class="chord-chip-btn ${isActive ? 'is-active' : ''}" data-explore-scale-fing="${f.id}" ${disabledAttr}>${f.nameZh} ${f.shortZh}</button>`;
                        })
                        .join('')
                }
                <button type="button" class="secondary-btn" id="btn-explore-play-arp">${isScaleOverlay ? '▶ 逐音演示音阶' : '▶ 逐音演示琶音'}</button>
               </div>`
            : ''
        }
      </div>
    `;

    this.$bottomDeck.querySelectorAll('[data-explore-scale-fing]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.exploreScaleFingering = btn.dataset.exploreScaleFing;
        if (this.lastExploredPos && !this.exploreHeatmap) {
          this._applyExploreOverlay(
            this.lastExploredPos.stringIndex,
            this.lastExploredPos.fret,
            true,
          );
        }
        this.renderExplore();
      });
    });

    this.$bottomDeck.querySelectorAll('[data-explore-arp-pat]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.exploreArpeggioPattern = btn.dataset.exploreArpPat;
        this.renderExplore();
      });
    });

    this.$bottomDeck.querySelectorAll('[data-explore-chord]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.exploreChordQuality = btn.dataset.exploreChord;
        this.exploreScaleType = 'none';
        if (this.lastExploredPos && !this.exploreHeatmap) {
          this._applyExploreOverlay(
            this.lastExploredPos.stringIndex,
            this.lastExploredPos.fret,
            true,
          );
        }
        this.renderExplore();
      });
    });

    this.$bottomDeck.querySelectorAll('[data-explore-scale]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.exploreScaleType = btn.dataset.exploreScale;
        this.exploreChordQuality = 'none';
        if (this.lastExploredPos && !this.exploreHeatmap) {
          this._applyExploreOverlay(
            this.lastExploredPos.stringIndex,
            this.lastExploredPos.fret,
            true,
          );
        }
        this.renderExplore();
      });
    });

    document.getElementById('btn-explore-play-arp')?.addEventListener('click', () => {
      if (!this.lastExploredPos) return;
      if (this.exploreScaleType !== 'none') {
        const resolved = this._resolveExploreScaleBox(this.lastExploredPos, this.exploreScaleType);
        if (resolved.box) {
          this._runVisualArpeggioDemo(resolved.box, {
            bpm: this.arpeggioBpm,
            onDone: () => {
              if (this.mode === 'explore' && this.lastExploredPos && !this.exploreHeatmap) {
                this._applyExploreOverlay(
                  this.lastExploredPos.stringIndex,
                  this.lastExploredPos.fret,
                  false,
                );
              }
            },
          });
        }
      } else if (this.exploreChordQuality !== 'none') {
        const seq =
          getArpeggioSequence(
            this.lastExploredPos,
            this.exploreChordQuality,
            this.exploreArpeggioPattern,
            0,
            MAX_FRET,
          ) || getChordBoxPositions(this.lastExploredPos, this.exploreChordQuality, 0, MAX_FRET);
        if (seq) {
          this._runVisualArpeggioDemo(seq, {
            bpm: this.arpeggioBpm,
            onDone: () => {
              if (this.mode === 'explore' && this.lastExploredPos && !this.exploreHeatmap) {
                this._applyExploreOverlay(
                  this.lastExploredPos.stringIndex,
                  this.lastExploredPos.fret,
                  false,
                );
              }
            },
          });
        }
      }
    });
  }

  _applyExploreOverlay(stringIndex, fret, playAudio = true) {
    const midi = getMidiNote(stringIndex, fret);
    const freq = midiToFrequency(midi);
    const pc = midi % 12;

    this.fretboard.clearMarkers();
    this.fretboard.clearArcs();

    if (this.exploreScaleType !== 'none') {
      const neckTones = getAllScalePositionsOnNeck(pc, this.exploreScaleType, 0, MAX_FRET);
      for (const t of neckTones) {
        this.fretboard.setMarker(t.stringIndex, t.fret, {
          variant: 'unison',
          text: this._fmtNote(t.pitchClass),
          subtext: t.degree,
        });
      }

      const resolved = this._resolveExploreScaleBox({ stringIndex, fret }, this.exploreScaleType);
      const box = resolved.box;
      if (box) {
        box.forEach((bp, idx) => {
          this.fretboard.setMarker(bp.stringIndex, bp.fret, {
            variant: idx === 0 ? 'anchor' : 'correct',
            text: this._fmtNote(bp.pitchClass),
            subtext: bp.finger ? `${bp.degree}·${bp.finger}指` : bp.degree,
          });
          if (idx > 0) {
            this.fretboard.drawArc(box[idx - 1], bp, bp.degree);
          }
        });
        if (playAudio) {
          bassSynth.playArpeggio(
            box.map((b) => midiToFrequency(b.midi)),
            { stepMs: 130, duration: 0.72, velocity: 0.85 },
          );
        }
      } else if (playAudio) {
        bassSynth.playNote(freq, { duration: 1.2, velocity: 0.9 });
      }
      return;
    }

    if (this.exploreChordQuality !== 'none') {
      const neckTones = getAllChordPositionsOnNeck(pc, this.exploreChordQuality, 0, MAX_FRET);
      for (const t of neckTones) {
        this.fretboard.setMarker(t.stringIndex, t.fret, {
          variant: 'unison',
          text: this._fmtNote(t.pitchClass),
          subtext: t.degree,
        });
      }

      const box = getChordBoxPositions({ stringIndex, fret }, this.exploreChordQuality, 0, MAX_FRET);
      if (box) {
        box.forEach((bp, idx) => {
          this.fretboard.setMarker(bp.stringIndex, bp.fret, {
            variant: idx === 0 ? 'anchor' : 'correct',
            text: this._fmtNote(bp.pitchClass),
            subtext: bp.degree,
          });
          if (idx > 0) {
            this.fretboard.drawArc(box[idx - 1], bp, bp.degree);
          }
        });
        if (playAudio) {
          bassSynth.playArpeggio(
            box.map((b) => midiToFrequency(b.midi)),
            { stepMs: 155, duration: 0.95, velocity: 0.85 },
          );
        }
      } else if (playAudio) {
        bassSynth.playNote(freq, { duration: 1.2, velocity: 0.9 });
      }
      return;
    }

    if (playAudio) {
      bassSynth.playNote(freq, { duration: 1.25, velocity: 0.9 });
    }

    const noteName = this._fmtNote(pc);
    const solfegeSub =
      this.prefs.noteDisplay === 'both'
        ? formatSolfege(pc, this.prefs.accidentalPref)
        : '';
    const samePc = getAllPositionsForPitchClass(pc, { minFret: 0, maxFret: MAX_FRET });
    for (const p of samePc) {
      this.fretboard.setMarker(p.stringIndex, p.fret, {
        variant: 'unison',
        text: noteName,
        subtext: solfegeSub,
      });
    }
    const octaves = getOctaveTargets(stringIndex, fret, 0, MAX_FRET);
    const fifths = getFifthTargets(stringIndex, fret, 0, MAX_FRET);
    if (octaves[0]) {
      this.fretboard.drawArc({ stringIndex, fret }, octaves[0], '八度');
    }
    if (fifths[0]) {
      this.fretboard.drawArc({ stringIndex, fret }, fifths[0], '五度');
    }
    this.fretboard.setMarker(stringIndex, fret, {
      variant: 'anchor',
      text: noteName,
      subtext: `${Math.round(freq)}Hz`,
    });
  }

  // ==================== FRET CLICK DISPATCHER ====================
  handleFretClick(stringIndex, fret) {
    if (this.demoRunning) {
      this._clearDemoTimers();
      if (this.mode === 'arpeggio' && this.engine) {
        this._renderArpeggioUi('继续按顺序完成琶音');
      }
    }
    const midi = getMidiNote(stringIndex, fret);
    const freq = midiToFrequency(midi);
    const pc = midi % 12;

    if (this.mode === 'campaign' || this.mode === 'explore') {
      this.fretboard.pluckString(stringIndex, 'normal');

      if (this.mode === 'explore') {
        this.lastExploredPos = { stringIndex, fret };
        if (!this.exploreHeatmap) {
          this._applyExploreOverlay(stringIndex, fret, true);
        } else {
          bassSynth.playNote(freq, { duration: 1.25, velocity: 0.9 });
        }
        this.renderExplore();
      } else {
        bassSynth.playNote(freq, { duration: 1.25, velocity: 0.9 });
        this.fretboard.flashFeedback(
          stringIndex,
          fret,
          'neutral',
          this._fmtCombined(pc, true),
          650,
        );
        const liveNotation =
          this.prefs.showStaff !== false
            ? renderBassNotationCard({
                notes: [{ midi, stringIndex, fret, role: 'primary' }],
                accidentalPref: this.prefs.accidentalPref,
                showTab: true,
                compact: true,
              })
            : '';
        this.$bottomDeck.innerHTML = `
          <div class="tip-strip">
            <div class="tip-strip-main">
              <span class="tip-badge">${STRINGS[stringIndex].label} ${fret === 0 ? '空弦' : `${fret}品`}</span>
              <span><strong>${formatFullNote(stringIndex, fret, this.prefs.accidentalPref)}</strong> · 唱名 <strong>${formatSolfege(pc, this.prefs.accidentalPref)}</strong>（简谱 ${formatJianpu(pc, this.prefs.accidentalPref)}）· ${freq.toFixed(1)}Hz</span>
            </div>
            ${liveNotation}
          </div>
        `;
      }
      return;
    }

    if (this.mode === 'sniper' && this.engine) {
      if (this.engine.finished || this.transitionTimeoutId) return;
      const res = this.engine.submitFret(stringIndex, fret);
      if (res.ignored) return;

      bassSynth.playNote(freq, {
        duration: 0.95,
        velocity: 0.85,
        muted: !res.correct,
      });
      this.fretboard.pluckString(stringIndex, res.correct ? 'hit' : 'miss');

      if (res.correct) {
        bassSynth.playSfx(res.combo >= 3 ? 'combo' : 'correct');
        this.fretboard.flashFeedback(
          stringIndex,
          fret,
          'correct',
          `+${res.points}`,
          560,
        );
        this.fretboard.setMarker(stringIndex, fret, {
          variant: 'correct',
          text: this._fmtNote(pc),
          subtext:
            this.prefs.noteDisplay === 'both'
              ? formatSolfege(pc, this.prefs.accidentalPref)
              : '',
        });

        if (res.finished) {
          this._finishRound(this.engine.getSummary());
        } else {
          this._renderSniperHud('漂亮！继续下一音');
          const comboEl = document.getElementById('hud-combo');
          comboEl?.classList.add('pop');
          this.transitionTimeoutId = setTimeout(() => {
            this.transitionTimeoutId = null;
            this.fretboard.clearMarkers();
            this.engine.nextQuestion();
            this._renderSniperHud('点击指板上对应的位置');
            this._playPromptPitch();
          }, 420);
        }
      } else {
        bassSynth.playSfx('wrong');
        this.fretboard.flashFeedback(
          stringIndex,
          fret,
          'wrong',
          this._fmtCombined(pc, true),
          600,
        );
        for (const p of res.expectedPositions) {
          this.fretboard.setMarker(p.stringIndex, p.fret, {
            variant: 'wrong',
            text: this._fmtNote(p.pitchClass),
            subtext:
              this.prefs.noteDisplay === 'both'
                ? formatSolfege(p.pitchClass, this.prefs.accidentalPref)
                : '',
          });
        }

        if (res.finished) {
          this._finishRound(this.engine.getSummary());
        } else {
          this._renderSniperHud(res.hint || '记一下正确位置！');
          this.transitionTimeoutId = setTimeout(() => {
            this.transitionTimeoutId = null;
            this.fretboard.clearMarkers();
            this.engine.nextQuestion();
            this._renderSniperHud('点击指板上对应的位置');
            this._playPromptPitch();
          }, 1150);
        }
      }
      return;
    }

    if (this.mode === 'rush' && this.engine) {
      if (this.rushPaused || this.engine.finished) return;
      const res = this.engine.submitFret(stringIndex, fret, performance.now());
      if (res.ignored) return;

      bassSynth.playNote(freq, {
        duration: 0.75,
        velocity: 0.85,
        muted: !res.hit,
      });
      this.fretboard.pluckString(stringIndex, res.hit ? 'hit' : 'miss');

      if (res.hit) {
        bassSynth.playSfx(res.combo >= 3 ? 'combo' : 'correct');
        this.fretboard.flashFeedback(
          stringIndex,
          fret,
          'correct',
          `${res.judgment} +${res.points}`,
          520,
        );
        this.rushJudgment = `${res.judgment} +${res.points}`;
        if (this.rushJudgmentTimer) clearTimeout(this.rushJudgmentTimer);
        this.rushJudgmentTimer = setTimeout(() => {
          this.rushJudgment = null;
        }, 550);
        this._updateRushFrame();
        if (res.finished) {
          this._finishRound(this.engine.getSummary());
        }
      } else {
        bassSynth.playSfx('wrong');
        this.fretboard.flashFeedback(
          stringIndex,
          fret,
          'wrong',
          formatNoteName(pc, this.prefs.accidentalPref),
          450,
        );
        this._updateRushFrame();
      }
      return;
    }

    if (this.mode === 'spy') {
      // Allow plucking the fretboard in Note Spy to compare pitch
      bassSynth.playNote(freq, { duration: 0.7, velocity: 0.65 });
      this.fretboard.pluckString(stringIndex, 'normal');
      return;
    }

    if (this.mode === 'octave' && this.engine) {
      if (this.engine.finished || this.transitionTimeoutId) return;
      const q = this.engine.currentQuestion;
      const res = this.engine.submitFret(stringIndex, fret);
      if (res.ignored) return;

      bassSynth.playNote(freq, {
        duration: 1.1,
        velocity: 0.85,
        muted: !res.correct,
      });
      this.fretboard.pluckString(stringIndex, res.correct ? 'hit' : 'miss');

      const renderOctaveComparison = (targetPos, isHit) => {
        const slot = document.getElementById('octave-notation-slot');
        if (!slot || !q || !targetPos || this.prefs.showStaff === false) return;
        slot.innerHTML = renderBassNotationCard({
          notes: [
            {
              midi: q.anchor.midi,
              stringIndex: q.anchor.stringIndex,
              fret: q.anchor.fret,
              role: 'anchor',
              label: '起点',
            },
            {
              midi: targetPos.midi ?? getMidiNote(targetPos.stringIndex, targetPos.fret),
              stringIndex: targetPos.stringIndex,
              fret: targetPos.fret,
              role: isHit ? 'target' : 'wrong',
              label: isHit ? '命中' : '正解',
            },
          ],
          accidentalPref: this.prefs.accidentalPref,
          showTab: true,
          compact: true,
        });
      };

      if (res.correct) {
        bassSynth.playSfx(res.combo >= 3 ? 'combo' : 'correct');
        this.fretboard.setMarker(stringIndex, fret, {
          variant: 'correct',
          text: this._fmtNote(pc),
          subtext: `+${res.points}`,
        });
        if (q) {
          this.fretboard.drawArc(q.anchor, { stringIndex, fret }, res.formulaTip.split('：')[0]);
        }
        if (res.finished) {
          this._finishRound(this.engine.getSummary());
        } else {
          this._renderOctaveUi(res.formulaTip);
          this.fretboard.setMarker(stringIndex, fret, {
            variant: 'correct',
            text: this._fmtNote(pc),
          });
          renderOctaveComparison({ stringIndex, fret, midi }, true);
          this.transitionTimeoutId = setTimeout(() => {
            this.transitionTimeoutId = null;
            this.fretboard.clearArcs();
            this.engine.nextQuestion();
            this._renderOctaveUi('根据蓝色根音起点，点出对应的目标音位置');
            this._playPromptPitch();
          }, 1050);
        }
      } else {
        bassSynth.playSfx('wrong');
        const firstTarget = res.expectedTargets[0];
        if (firstTarget) {
          this.fretboard.setMarker(firstTarget.stringIndex, firstTarget.fret, {
            variant: 'wrong',
            text: this._fmtNote(firstTarget.pitchClass),
          });
          if (q) {
            this.fretboard.drawArc(q.anchor, firstTarget, '正解');
          }
        }
        if (res.finished) {
          this._finishRound(this.engine.getSummary());
        } else {
          this._renderOctaveUi(res.formulaTip);
          if (firstTarget) {
            this.fretboard.setMarker(firstTarget.stringIndex, firstTarget.fret, {
              variant: 'wrong',
              text: this._fmtNote(firstTarget.pitchClass),
            });
            renderOctaveComparison(firstTarget, false);
          }
          this.transitionTimeoutId = setTimeout(() => {
            this.transitionTimeoutId = null;
            this.fretboard.clearArcs();
            this.engine.nextQuestion();
            this._renderOctaveUi('根据蓝色根音起点，点出对应的目标音位置');
            this._playPromptPitch();
          }, 1450);
        }
      }
      return;
    }

    if (this.mode === 'chord' && this.engine) {
      if (this.engine.finished || this.transitionTimeoutId) return;
      const q = this.engine.currentQuestion;
      const res = this.engine.submitFret(stringIndex, fret);
      if (res.ignored) return;

      bassSynth.playNote(freq, {
        duration: 1.0,
        velocity: 0.85,
        muted: !res.correct,
      });
      this.fretboard.pluckString(stringIndex, res.correct ? 'hit' : 'miss');

      if (res.correct) {
        if (res.chordCompleted) {
          bassSynth.playSfx(res.combo >= 3 ? 'combo' : 'correct');
          this._renderChordUi(`完成 ${formatChordSymbol(q.root.pitchClass, q.quality.id, this.prefs.accidentalPref)} 分解！+${res.points}`);
          this.fretboard.flashFeedback(stringIndex, fret, 'correct', `+${res.points}`, 650);
          if (res.finished) {
            this._finishRound(this.engine.getSummary());
          } else {
            this.transitionTimeoutId = setTimeout(() => {
              this.transitionTimeoutId = null;
              this.engine.nextQuestion();
              this._renderChordUi('按根音起点顺序依次弹出每个和弦内音');
              this._playCurrentChordArpeggio(false);
            }, 950);
          }
        } else {
          bassSynth.playSfx('correct');
          this.fretboard.flashFeedback(stringIndex, fret, 'correct', res.stepDegree, 500);
          this._renderChordUi(`命中 ${res.stepDegree} 音，下一个找 ${res.nextDegree} 音！`);
        }
      } else {
        bassSynth.playSfx('wrong');
        this.fretboard.flashFeedback(
          stringIndex,
          fret,
          'wrong',
          this._fmtCombined(pc, true),
          600,
        );
        const exp = res.expectedPosition;
        if (exp) {
          this.fretboard.setMarker(exp.stringIndex, exp.fret, {
            variant: 'wrong',
            text: this._fmtNote(exp.pitchClass),
            subtext: res.stepDegree,
          });
          if (q && q.collected.length > 0) {
            this.fretboard.drawArc(q.collected[q.collected.length - 1], exp, res.stepDegree);
          }
        }
        if (res.finished) {
          this._finishRound(this.engine.getSummary());
        } else {
          const tip = res.formulaTip || '留意这个和弦内音指型！';
          const statusEl = this.$stagePanel.querySelector('.prompt-copy p');
          if (statusEl) statusEl.textContent = tip;
          this.transitionTimeoutId = setTimeout(() => {
            this.transitionTimeoutId = null;
            this._renderChordUi(`再试试看：找 ${res.stepDegree} 音（${tip}）`);
          }, 1250);
        }
      }
      return;
    }

    if (this.mode === 'scale' && this.engine) {
      if (this.engine.finished || this.transitionTimeoutId) return;
      const q = this.engine.currentQuestion;
      const res = this.engine.submitFret(stringIndex, fret);
      if (res.ignored) return;

      bassSynth.playNote(freq, {
        duration: 0.9,
        velocity: 0.85,
        muted: !res.correct,
      });
      this.fretboard.pluckString(stringIndex, res.correct ? 'hit' : 'miss');

      if (res.correct) {
        if (res.scaleCompleted) {
          bassSynth.playSfx(res.combo >= 3 ? 'combo' : 'correct');
          this._renderScaleUi(`跑通 ${formatScaleName(q.root.pitchClass, q.scale.id, this.prefs.accidentalPref)}！+${res.points}`);
          this.fretboard.flashFeedback(stringIndex, fret, 'correct', `+${res.points}`, 650);
          if (res.finished) {
            this._finishRound(this.engine.getSummary());
          } else {
            this.transitionTimeoutId = setTimeout(() => {
              this.transitionTimeoutId = null;
              this.engine.nextQuestion();
              this._renderScaleUi('从蓝色起点开始，按顺序跑通完整八度音阶');
              this._playCurrentScaleRun(false);
            }, 950);
          }
        } else {
          bassSynth.playSfx('correct');
          this.fretboard.flashFeedback(stringIndex, fret, 'correct', res.stepDegree, 450);
          this._renderScaleUi(`命中 ${res.stepDegree} 音，下一个找 ${res.nextDegree} 音！`);
        }
      } else {
        bassSynth.playSfx('wrong');
        this.fretboard.flashFeedback(
          stringIndex,
          fret,
          'wrong',
          this._fmtCombined(pc, true),
          600,
        );
        const exp = res.expectedPosition;
        if (exp) {
          this.fretboard.setMarker(exp.stringIndex, exp.fret, {
            variant: 'wrong',
            text: this._fmtNote(exp.pitchClass),
            subtext: res.stepDegree,
          });
          if (q && q.collected.length > 0) {
            this.fretboard.drawArc(q.collected[q.collected.length - 1], exp, res.stepDegree);
          }
        }
        if (res.finished) {
          this._finishRound(this.engine.getSummary());
        } else {
          const tip = res.formulaTip || '留意这个音阶的指型规律！';
          const statusEl = this.$stagePanel.querySelector('.prompt-copy p');
          if (statusEl) statusEl.textContent = tip;
          this.transitionTimeoutId = setTimeout(() => {
            this.transitionTimeoutId = null;
            this._renderScaleUi(`再试试看：找 ${res.stepDegree} 音（${tip}）`);
          }, 1250);
        }
      }
      return;
    }

    if (this.mode === 'arpeggio' && this.engine) {
      if (this.engine.finished || this.transitionTimeoutId) return;
      const q = this.engine.currentQuestion;
      const res = this.engine.submitFret(stringIndex, fret);
      if (res.ignored) return;

      bassSynth.playNote(freq, {
        duration: 0.9,
        velocity: 0.85,
        muted: !res.correct,
      });
      this.fretboard.pluckString(stringIndex, res.correct ? 'hit' : 'miss');

      if (res.correct) {
        if (res.arpeggioCompleted) {
          bassSynth.playSfx(res.combo >= 3 ? 'combo' : 'correct');
          this._renderArpeggioUi(
            `完成 ${formatChordSymbol(q.root.pitchClass, q.quality.id, this.prefs.accidentalPref)} 琶音！+${res.points}`,
          );
          this.fretboard.flashFeedback(stringIndex, fret, 'correct', `+${res.points}`, 650);
          if (res.finished) {
            this._finishRound(this.engine.getSummary());
          } else {
            this.transitionTimeoutId = setTimeout(() => {
              this.transitionTimeoutId = null;
              this.engine.nextQuestion();
              this._renderArpeggioUi('跟着蓝色起点顺序弹完完整八度琶音');
              this._playCurrentArpeggio(false);
            }, 950);
          }
        } else {
          bassSynth.playSfx('correct');
          this.fretboard.flashFeedback(stringIndex, fret, 'correct', res.stepDegree, 450);
          this._renderArpeggioUi(`命中 ${res.stepDegree} 音，下一个找 ${res.nextDegree} 音！`);
        }
      } else {
        bassSynth.playSfx('wrong');
        this.fretboard.flashFeedback(
          stringIndex,
          fret,
          'wrong',
          this._fmtCombined(pc, true),
          600,
        );
        const exp = res.expectedPosition;
        if (exp) {
          this.fretboard.setMarker(exp.stringIndex, exp.fret, {
            variant: 'wrong',
            text: this._fmtNote(exp.pitchClass),
            subtext: res.stepDegree,
          });
          if (q && q.collected.length > 0) {
            this.fretboard.drawArc(q.collected[q.collected.length - 1], exp, res.stepDegree);
          }
        }
        if (res.finished) {
          this._finishRound(this.engine.getSummary());
        } else {
          const tip = res.formulaTip || '留意琶音连接指型！';
          const statusEl = this.$stagePanel.querySelector('.prompt-copy p');
          if (statusEl) statusEl.textContent = tip;
          this.transitionTimeoutId = setTimeout(() => {
            this.transitionTimeoutId = null;
            this._renderArpeggioUi(`再试试看：找 ${res.stepDegree} 音（${tip}）`);
          }, 1250);
        }
      }
    }
  }

  replayCurrentAudio() {
    if (this.mode === 'arpeggio') {
      this._playCurrentArpeggio(true);
    } else if (this.mode === 'scale') {
      this._playCurrentScaleRun(true);
    } else if (this.mode === 'chord') {
      this._playCurrentChordArpeggio(true);
    } else if (this.mode === 'sniper' || this.mode === 'spy' || this.mode === 'octave') {
      this._playPromptPitch();
    } else if (this.mode === 'explore' && this.exploreScaleType !== 'none' && this.lastExploredPos) {
      const resolved = this._resolveExploreScaleBox(this.lastExploredPos, this.exploreScaleType);
      if (resolved.box) {
        bassSynth.playArpeggio(
          resolved.box.map((b) => midiToFrequency(b.midi)),
          { stepMs: 130, duration: 0.72, velocity: 0.82 },
        );
      }
    } else if (this.mode === 'explore' && this.exploreChordQuality !== 'none' && this.lastExploredPos) {
      const box = getChordBoxPositions(this.lastExploredPos, this.exploreChordQuality, 0, MAX_FRET);
      if (box) {
        bassSynth.playArpeggio(
          box.map((b) => midiToFrequency(b.midi)),
          { stepMs: 165, duration: 0.95, velocity: 0.82 },
        );
      }
    } else if (this.lastExploredPos) {
      const freq = midiToFrequency(
        getMidiNote(this.lastExploredPos.stringIndex, this.lastExploredPos.fret),
      );
      bassSynth.playNote(freq, { duration: 1.0, velocity: 0.85 });
    } else {
      // Pluck open E string as studio reference
      bassSynth.playNote(midiToFrequency(28), { duration: 1.0, velocity: 0.8 });
      this.fretboard.pluckString(3, 'normal');
    }
  }

  _finishRound(summary) {
    this.stopActiveLoops();
    let stars = 0;
    let nextCampaignStage = null;

    if (this.activeStage) {
      stars = computeStageStars({
        cleared: summary.cleared,
        accuracy: summary.accuracy,
        maxCombo: summary.maxCombo,
      });
      this.store.recordStageResult(this.activeStage.id, {
        score: summary.score,
        accuracy: summary.accuracy,
        cleared: summary.cleared,
        stars,
      });
      if (summary.cleared) {
        const idx = CAMPAIGN_STAGES.findIndex((s) => s.id === this.activeStage.id);
        if (idx >= 0 && idx + 1 < CAMPAIGN_STAGES.length) {
          nextCampaignStage = CAMPAIGN_STAGES[idx + 1];
        }
      }
    }

    bassSynth.playSfx(summary.cleared ? 'stageClear' : 'gameOver');
    this._syncProfileHud();

    const lvl = this.store.getLevelInfo();
    const starsHtml = this.activeStage
      ? `<span class="summary-stars">${'★'.repeat(stars)}${'☆'.repeat(3 - stars)}</span>`
      : '';

    const title = this.activeStage
      ? summary.cleared
        ? `${this.activeStage.title} · 通关！`
        : `${this.activeStage.title} · 差一点`
      : summary.cleared
        ? '本局完成！'
        : '防线失守';

    const mistakesHtml =
      summary.mistakes.length > 0
        ? `
          <div class="mistakes-box">
            <h3>本局错题 (${summary.mistakes.length} 处)</h3>
            <div class="mistake-pills">
              ${summary.mistakes
                .map(
                  (m) =>
                    `<span class="mistake-pill">${STRINGS[m.stringIndex].name}弦 ${m.fret}品 = ${formatNoteName(m.pitchClass, this.prefs.accidentalPref)} (${formatSolfege(m.pitchClass, this.prefs.accidentalPref)})</span>`,
                )
                .join('')}
            </div>
          </div>
        `
        : '<div class="mistakes-box"><h3>本局零失误，指板掌控完美！</h3></div>';

    this.$summaryContent.innerHTML = `
      <div class="summary-header">
        <h2>${title}</h2>
        ${starsHtml}
      </div>

      <div class="summary-stats-grid">
        <div class="stat-box"><span>总得分</span><strong>${summary.score}</strong></div>
        <div class="stat-box"><span>准确率</span><strong>${summary.accuracy}%</strong></div>
        <div class="stat-box"><span>最高连击</span><strong>${summary.maxCombo}x</strong></div>
        <div class="stat-box"><span>平均反应</span><strong>${(summary.avgMs / 1000).toFixed(2)}s</strong></div>
      </div>

      <div class="xp-progress-wrap">
        <div class="xp-progress-label">
          <span>Lv.${lvl.level} ${lvl.title}</span>
          <span>${lvl.currentXp} XP</span>
        </div>
        <div class="xp-bar-track">
          <div class="xp-bar-fill" style="width: ${lvl.progressPct}%"></div>
        </div>
      </div>

      ${mistakesHtml}

      <div class="summary-actions">
        <button type="button" class="secondary-btn" id="btn-sum-replay">再来一局</button>
        ${
          summary.mistakes.length > 0
            ? '<button type="button" class="secondary-btn" id="btn-sum-drill">专攻本局错题</button>'
            : ''
        }
        ${
          nextCampaignStage
            ? `<button type="button" class="primary-btn" id="btn-sum-next">下一关：${nextCampaignStage.title}</button>`
            : '<button type="button" class="primary-btn" id="btn-sum-home">返回</button>'
        }
      </div>
    `;

    document.getElementById('btn-sum-replay').addEventListener('click', () => {
      this.$summaryDialog.close();
      this.switchMode(this.mode, {
        stage: this.activeStage,
        weakPositions: this.customWeakPositions,
      });
    });

    const drillBtn = document.getElementById('btn-sum-drill');
    if (drillBtn) {
      drillBtn.addEventListener('click', () => {
        this.$summaryDialog.close();
        this.switchMode('sniper', { weakPositions: summary.mistakes });
      });
    }

    const nextBtn = document.getElementById('btn-sum-next');
    if (nextBtn && nextCampaignStage) {
      nextBtn.addEventListener('click', () => {
        this.$summaryDialog.close();
        this._launchStage(nextCampaignStage);
      });
    }

    const homeBtn = document.getElementById('btn-sum-home');
    if (homeBtn) {
      homeBtn.addEventListener('click', () => {
        this.$summaryDialog.close();
        this.switchMode('campaign');
      });
    }

    if (typeof this.$summaryDialog.showModal === 'function') {
      this.$summaryDialog.showModal();
    } else {
      this.$summaryDialog.setAttribute('open', '');
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  new BassDojoApp();
});
