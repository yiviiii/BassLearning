/**
 * Real-time Web Audio API 4-string electric bass synthesizer & studio SFX.
 */

export class BassSynth {
  constructor() {
    this._ctx = null;
    this._masterGain = null;
    this._compressor = null;
    this._noiseBuffer = null;
    this._muted = false;
    this._volume = 0.8;
  }

  _ensureContext() {
    if (typeof window === 'undefined') return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;

    if (!this._ctx) {
      try {
        this._ctx = new AudioCtx();
        this._compressor = this._ctx.createDynamicsCompressor();
        this._compressor.threshold.setValueAtTime(-16, this._ctx.currentTime);
        this._compressor.knee.setValueAtTime(12, this._ctx.currentTime);
        this._compressor.ratio.setValueAtTime(4, this._ctx.currentTime);
        this._compressor.attack.setValueAtTime(0.004, this._ctx.currentTime);
        this._compressor.release.setValueAtTime(0.18, this._ctx.currentTime);

        this._masterGain = this._ctx.createGain();
        this._masterGain.gain.setValueAtTime(
          this._muted ? 0 : this._volume,
          this._ctx.currentTime,
        );

        this._compressor.connect(this._masterGain);
        this._masterGain.connect(this._ctx.destination);
      } catch {
        this._ctx = null;
        return null;
      }
    }

    if (this._ctx.state === 'suspended') {
      this._ctx.resume().catch(() => {});
    }
    return this._ctx;
  }

  _getNoiseBuffer(ctx) {
    if (this._noiseBuffer && this._noiseBuffer.sampleRate === ctx.sampleRate) {
      return this._noiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.05);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i += 1) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.28));
    }
    this._noiseBuffer = buffer;
    return buffer;
  }

  setMuted(muted) {
    this._muted = Boolean(muted);
    if (this._ctx && this._masterGain) {
      try {
        this._masterGain.gain.setTargetAtTime(
          this._muted ? 0 : this._volume,
          this._ctx.currentTime,
          0.015,
        );
      } catch {
        // ignore audio errors
      }
    }
  }

  isMuted() {
    return this._muted;
  }

  setVolume(vol) {
    const clamped = Math.max(0, Math.min(1, Number(vol)));
    this._volume = Number.isFinite(clamped) ? clamped : 0.8;
    if (this._ctx && this._masterGain && !this._muted) {
      try {
        this._masterGain.gain.setTargetAtTime(this._volume, this._ctx.currentTime, 0.015);
      } catch {
        // ignore
      }
    }
  }

  getVolume() {
    return this._volume;
  }

  /**
   * Play a synthesized electric bass note at `frequency` Hz.
   */
  playNote(frequency, { duration = 1.15, velocity = 0.85, muted = false, delaySec = 0 } = {}) {
    if (this._muted) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._compressor) return;

    try {
      const now = ctx.currentTime + Math.max(0, Number(delaySec) || 0);
      const amp = Math.max(0.05, Math.min(1, velocity)) * 0.55;

      if (muted) {
        // Tight percussive dead-note thud
        const osc = ctx.createOscillator();
        const thudFilter = ctx.createBiquadFilter();
        const thudGain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(Math.max(70, frequency * 1.1), now);
        osc.frequency.exponentialRampToValueAtTime(55, now + 0.08);
        thudFilter.type = 'lowpass';
        thudFilter.frequency.setValueAtTime(340, now);
        thudGain.gain.setValueAtTime(0.001, now);
        thudGain.gain.linearRampToValueAtTime(amp * 0.65, now + 0.006);
        thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.095);

        osc.connect(thudFilter);
        thudFilter.connect(thudGain);
        thudGain.connect(this._compressor);
        osc.start(now);
        osc.stop(now + 0.11);
        return;
      }

      const noteGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.setValueAtTime(2.6, now);

      const startCutoff = Math.min(2100, Math.max(480, frequency * 14));
      const sustainCutoff = Math.max(240, frequency * 3.2);
      filter.frequency.setValueAtTime(startCutoff, now);
      filter.frequency.exponentialRampToValueAtTime(sustainCutoff, now + 0.22);

      // Fundamental triangle + rich sawtooth + subtle 2nd harmonic sine for small speakers
      const oscFund = ctx.createOscillator();
      const oscHarm = ctx.createOscillator();
      const oscOver = ctx.createOscillator();

      const gainFund = ctx.createGain();
      const gainHarm = ctx.createGain();
      const gainOver = ctx.createGain();

      oscFund.type = 'triangle';
      oscFund.frequency.setValueAtTime(frequency, now);

      oscHarm.type = 'sawtooth';
      oscHarm.frequency.setValueAtTime(frequency, now);

      oscOver.type = 'sine';
      oscOver.frequency.setValueAtTime(frequency * 2, now);

      gainFund.gain.setValueAtTime(0.68, now);
      gainHarm.gain.setValueAtTime(0.28, now);
      gainOver.gain.setValueAtTime(0.22, now);

      oscFund.connect(gainFund);
      oscHarm.connect(gainHarm);
      oscOver.connect(gainOver);
      gainFund.connect(filter);
      gainHarm.connect(filter);
      gainOver.connect(filter);

      // Finger pluck transient
      const noise = ctx.createBufferSource();
      noise.buffer = this._getNoiseBuffer(ctx);
      const noiseFilter = ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.setValueAtTime(1100, now);
      noiseFilter.Q.setValueAtTime(1.4, now);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(amp * 0.28, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

      noise.connect(noiseFilter);
      noiseFilter.connect(noiseGain);
      noiseGain.connect(this._compressor);

      // Amp envelope
      noteGain.gain.setValueAtTime(0.0001, now);
      noteGain.gain.linearRampToValueAtTime(amp, now + 0.008);
      noteGain.gain.exponentialRampToValueAtTime(amp * 0.48, now + 0.16);
      noteGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      filter.connect(noteGain);
      noteGain.connect(this._compressor);

      oscFund.start(now);
      oscHarm.start(now);
      oscOver.start(now);
      noise.start(now);

      const stopAt = now + duration + 0.04;
      oscFund.stop(stopAt);
      oscHarm.stop(stopAt);
      oscOver.stop(stopAt);
      noise.stop(now + 0.03);
    } catch {
      // safe no-op in headless/restricted environments
    }
  }

  /** Play an ascending or pattern arpeggio sequentially on the Web Audio timeline. */
  playArpeggio(frequencies, { stepMs = 155, duration = 0.9, velocity = 0.8 } = {}) {
    if (this._muted || !Array.isArray(frequencies) || frequencies.length === 0) return;
    const stepSec = Math.max(0.05, stepMs / 1000);
    frequencies.forEach((freq, idx) => {
      this.playNote(freq, {
        duration,
        velocity,
        delaySec: idx * stepSec,
      });
    });
  }

  /** Play subtle studio UI/game feedback SFX. */
  playSfx(kind) {
    if (this._muted) return;
    const ctx = this._ensureContext();
    if (!ctx || !this._compressor) return;

    try {
      const now = ctx.currentTime;
      const playTone = (freq, startOffset, dur, type = 'triangle', peak = 0.14) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, now + startOffset);
        g.gain.setValueAtTime(0.0001, now + startOffset);
        g.gain.linearRampToValueAtTime(peak, now + startOffset + 0.01);
        g.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);
        osc.connect(g);
        g.connect(this._compressor);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + dur + 0.02);
      };

      if (kind === 'correct') {
        playTone(523.25, 0, 0.11, 'sine', 0.1);
        playTone(659.25, 0.045, 0.14, 'sine', 0.11);
      } else if (kind === 'combo') {
        playTone(587.33, 0, 0.1, 'triangle', 0.11);
        playTone(783.99, 0.05, 0.12, 'triangle', 0.12);
        playTone(1046.5, 0.1, 0.18, 'sine', 0.11);
      } else if (kind === 'wrong') {
        playTone(175, 0, 0.12, 'sawtooth', 0.09);
        playTone(145, 0.07, 0.16, 'sawtooth', 0.08);
      } else if (kind === 'stageClear') {
        playTone(440, 0, 0.13, 'triangle', 0.12);
        playTone(554.37, 0.09, 0.13, 'triangle', 0.12);
        playTone(659.25, 0.18, 0.15, 'triangle', 0.13);
        playTone(880, 0.27, 0.28, 'sine', 0.14);
      } else if (kind === 'gameOver') {
        playTone(293.66, 0, 0.16, 'triangle', 0.11);
        playTone(246.94, 0.12, 0.18, 'triangle', 0.1);
        playTone(196.0, 0.24, 0.28, 'triangle', 0.1);
      }
    } catch {
      // safe no-op
    }
  }
}

export const bassSynth = new BassSynth();
