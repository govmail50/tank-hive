/* Синтезированные звуки на Web Audio — без внешних файлов */
(function (TH) {
  'use strict';

  const Audio = {
    ctx: null,
    master: null,
    noise: null,
    muted: false,
    _last: {},
    _unlocked: false,

    init() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      try {
        this.ctx = new Ctx();
        this.master = this.ctx.createGain();
        this.master.gain.value = 0.55;
        this.master.connect(this.ctx.destination);
        this._buildNoise();
        try {
          this.muted = localStorage.getItem('tankhive.muted') === '1';
        } catch (e) {
          this.muted = false;
        }
        this._unlocked = true;
      } catch (e) {
        this.ctx = null;
      }
    },

    setMuted(value) {
      this.muted = !!value;
      try {
        localStorage.setItem('tankhive.muted', this.muted ? '1' : '0');
      } catch (e) { /* приватный режим */ }
      if (this.master) {
        this.master.gain.setTargetAtTime(this.muted ? 0 : 0.55, this.ctx.currentTime, 0.03);
      }
    },

    toggle() {
      this.setMuted(!this.muted);
      if (!this.muted) this.play('click');
      return this.muted;
    },

    _buildNoise() {
      const ctx = this.ctx;
      const len = Math.floor(ctx.sampleRate * 0.8);
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.noise = buffer;
    },

    _tone(freq, endFreq, duration, type, volume, delay) {
      if (!this.ctx) return;
      const ctx = this.ctx;
      const t0 = ctx.currentTime + (delay || 0);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type || 'square';
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + duration);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(volume, t0 + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + duration + 0.02);
    },

    _noiseBurst(duration, volume, filterFreq, filterType, delay) {
      if (!this.ctx || !this.noise) return;
      const ctx = this.ctx;
      const t0 = ctx.currentTime + (delay || 0);
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = filterType || 'lowpass';
      filter.frequency.setValueAtTime(filterFreq, t0);
      filter.frequency.exponentialRampToValueAtTime(Math.max(60, filterFreq * 0.25), t0 + duration);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(volume, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.master);
      src.start(t0);
      src.stop(t0 + duration + 0.02);
    },

    /** Ограничитель, чтобы шквал выстрелов не превращался в кашу. */
    _throttle(name, ms) {
      const now = performance.now();
      if (this._last[name] && now - this._last[name] < ms) return false;
      this._last[name] = now;
      return true;
    },

    play(name) {
      if (!this.ctx || this.muted) return;
      switch (name) {
        case 'shoot':
          if (!this._throttle('shoot', 55)) return;
          this._tone(760, 250, 0.075, 'square', 0.035);
          this._noiseBurst(0.045, 0.018, 1900, 'highpass');
          break;
        case 'enemyShoot':
          if (!this._throttle('enemyShoot', 65)) return;
          this._tone(190, 75, 0.12, 'sawtooth', 0.028);
          break;
        case 'hit':
          if (!this._throttle('hit', 35)) return;
          this._noiseBurst(0.045, 0.035, 2600, 'highpass');
          break;
        case 'explosion':
          if (!this._throttle('explosion', 45)) return;
          this._noiseBurst(0.38, 0.19, 950, 'lowpass');
          this._tone(95, 28, 0.3, 'sine', 0.14);
          break;
        case 'baseHit':
          if (!this._throttle('baseHit', 70)) return;
          this._tone(120, 42, 0.2, 'sawtooth', 0.08);
          this._noiseBurst(0.12, 0.06, 520, 'lowpass');
          break;
        case 'pickup':
          if (!this._throttle('pickup', 45)) return;
          this._tone(880, 1420, 0.075, 'sine', 0.045);
          break;
        case 'build':
          this._tone(150, 90, 0.12, 'triangle', 0.09);
          this._noiseBurst(0.07, 0.04, 800, 'lowpass');
          break;
        case 'salvage':
          this._tone(330, 520, 0.12, 'triangle', 0.06);
          break;
        case 'upgrade':
          this._tone(440, 660, 0.12, 'sine', 0.07);
          this._tone(660, 990, 0.16, 'sine', 0.055, 0.08);
          break;
        case 'error':
          this._tone(160, 110, 0.1, 'square', 0.05);
          break;
        case 'wave':
          this._tone(110, 82, 0.5, 'sawtooth', 0.055);
          this._tone(164, 123, 0.55, 'sawtooth', 0.04, 0.1);
          this._noiseBurst(0.4, 0.03, 400, 'lowpass');
          break;
        case 'victory':
          [523, 659, 784, 1047].forEach((f, i) => this._tone(f, f, 0.3, 'triangle', 0.07, i * 0.14));
          break;
        case 'defeat':
          [220, 175, 131, 98].forEach((f, i) => this._tone(f, f * 0.85, 0.4, 'sawtooth', 0.05, i * 0.18));
          break;
        case 'slow':
          if (!this._throttle('slow', 70)) return;
          this._tone(420, 150, 0.13, 'sine', 0.045);
          this._noiseBurst(0.09, 0.03, 1200, 'lowpass');
          break;
        case 'click':
          this._tone(520, 460, 0.035, 'square', 0.025);
          break;
        default:
          break;
      }
    }
  };

  TH.Audio = Audio;
})(window.TH);
