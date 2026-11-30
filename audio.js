'use strict';
/**
 * 程序化音频引擎（零素材、零依赖）
 *
 * 全部用 WebAudio 现场合成 —— 没有 mp3/ogg，所以整个游戏还是单文件级体积，
 * 也不会因为加载音频失败而静音。
 *
 * BGM：五声音阶琶音 + 低音铺底 + 轻微混响，8 秒一循环。
 * 音效：出牌 / 选牌 / 炸弹 / 王炸 / 胜利 / 失败 / 倒计时 / 进球 / 撞击。
 */
(function () {
  const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12); // MIDI -> Hz

  const S = {
    ctx: null,
    master: null,
    bgmGain: null,
    sfxGain: null,
    reverb: null,
    enabled: true,
    bgmOn: true,
    _bgmTimer: null,
    _bgmStep: 0,
    _started: false,

    /** 必须由用户手势触发一次，浏览器才允许出声 */
    unlock() {
      if (this.ctx) {
        if (this.ctx.state === 'suspended') this.ctx.resume();
        return;
      }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      const ctx = new AC();
      this.ctx = ctx;

      const master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
      this.master = master;

      // 简易混响：短脉冲响应 + convolver
      const conv = ctx.createConvolver();
      const len = (ctx.sampleRate * 1.8) | 0;
      const ir = ctx.createBuffer(2, len, ctx.sampleRate);
      for (let ch = 0; ch < 2; ch++) {
        const d = ir.getChannelData(ch);
        for (let i = 0; i < len; i++) {
          const t = i / len;
          d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.6) * 0.5;
        }
      }
      conv.buffer = ir;
      const wet = ctx.createGain();
      wet.gain.value = 0.22;
      conv.connect(wet);
      wet.connect(master);
      this.reverb = conv;

      const bgm = ctx.createGain();
      bgm.gain.value = 0.0;
      bgm.connect(master);
      bgm.gain.setTargetAtTime(0.24, ctx.currentTime, 0.8);
      this.bgmGain = bgm;

      const sfx = ctx.createGain();
      sfx.gain.value = 0.55;
      sfx.connect(master);
      this.sfxGain = sfx;

      this._started = true;
      if (this.bgmOn) this._startBgm();
    },

    setEnabled(on) {
      this.enabled = !!on;
      if (!this.ctx) return;
      const g = this.master.gain, t = this.ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      // 用线性斜坡真正到达 0 / 0.9（setTargetAtTime 是渐近的，永远到不了 0）
      g.linearRampToValueAtTime(on ? 0.9 : 0, t + 0.06);
    },

    setBgm(on) {
      this.bgmOn = !!on;
      if (!this.ctx || !this.bgmGain) return;
      const g = this.bgmGain.gain, t = this.ctx.currentTime;
      g.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t);
      g.linearRampToValueAtTime(on ? 0.24 : 0, t + 0.25);
      if (on && !this._bgmTimer) this._startBgm();
    },

    // ---------------------------------------------------------- 基础发声
    _tone(freq, t0, dur, opt) {
      const ctx = this.ctx;
      if (!ctx) return;
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      const type = (opt && opt.type) || 'sine';
      o.type = type;
      o.frequency.setValueAtTime(freq, t0);
      if (opt && opt.slideTo) o.frequency.exponentialRampToValueAtTime(opt.slideTo, t0 + dur);
      const peak = (opt && opt.gain) != null ? opt.gain : 0.2;
      const atk = (opt && opt.atk) || 0.006;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(peak, t0 + atk);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      g.connect((opt && opt.bus) || this.sfxGain);
      if (opt && opt.rev && this.reverb) g.connect(this.reverb);
      o.start(t0);
      o.stop(t0 + dur + 0.02);
    },

    _noise(t0, dur, opt) {
      const ctx = this.ctx;
      if (!ctx) return;
      const n = (ctx.sampleRate * dur) | 0;
      const buf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const f = ctx.createBiquadFilter();
      f.type = (opt && opt.filter) || 'lowpass';
      f.frequency.setValueAtTime((opt && opt.f0) || 2000, t0);
      if (opt && opt.f1) f.frequency.exponentialRampToValueAtTime(opt.f1, t0 + dur);
      f.Q.value = (opt && opt.q) || 1;
      const g = ctx.createGain();
      g.gain.setValueAtTime((opt && opt.gain) || 0.25, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(this.sfxGain);
      if (opt && opt.rev && this.reverb) g.connect(this.reverb);
      src.start(t0);
      src.stop(t0 + dur + 0.02);
    },

    // ---------------------------------------------------------- 音效
    sfx(name) {
      if (!this.enabled || !this.ctx) return;
      const t = this.ctx.currentTime + 0.001;
      switch (name) {
        case 'tap':
          this._tone(NOTE(84), t, 0.07, { type: 'triangle', gain: 0.16 });
          break;
        case 'select':
          this._tone(NOTE(76), t, 0.06, { type: 'sine', gain: 0.13 });
          this._tone(NOTE(83), t + 0.005, 0.05, { type: 'sine', gain: 0.07 });
          break;
        case 'unselect':
          this._tone(NOTE(72), t, 0.05, { type: 'sine', gain: 0.10 });
          break;
        case 'deal':
          // 一叠牌甩出去
          for (let i = 0; i < 7; i++) {
            this._noise(t + i * 0.045, 0.055, {
              filter: 'bandpass', f0: 2600 + Math.random() * 1200, q: 1.6, gain: 0.10,
            });
          }
          break;
        case 'play':
          this._noise(t, 0.10, { filter: 'highpass', f0: 900, gain: 0.18 });
          this._tone(NOTE(72), t, 0.14, { type: 'triangle', gain: 0.13, slideTo: NOTE(67) });
          break;
        case 'pass':
          this._tone(NOTE(64), t, 0.13, { type: 'sine', gain: 0.11, slideTo: NOTE(58) });
          break;
        case 'bomb':
          this._noise(t, 0.55, { filter: 'lowpass', f0: 1800, f1: 90, gain: 0.5, rev: true });
          this._tone(NOTE(33), t, 0.55, { type: 'sine', gain: 0.42, slideTo: NOTE(21) });
          this._tone(NOTE(45), t + 0.02, 0.28, { type: 'square', gain: 0.1 });
          break;
        case 'rocket':
          this._tone(NOTE(48), t, 0.75, { type: 'sawtooth', gain: 0.22, slideTo: NOTE(96) });
          this._noise(t, 0.7, { filter: 'bandpass', f0: 400, f1: 5200, q: 0.8, gain: 0.3, rev: true });
          this._tone(NOTE(84), t + 0.32, 0.4, { type: 'triangle', gain: 0.24 });
          break;
        case 'bid':
          this._tone(NOTE(74), t, 0.1, { type: 'triangle', gain: 0.14 });
          this._tone(NOTE(81), t + 0.07, 0.14, { type: 'triangle', gain: 0.14 });
          break;
        case 'landlord':
          [72, 76, 79, 84].forEach((n, i) => {
            this._tone(NOTE(n), t + i * 0.075, 0.32, { type: 'triangle', gain: 0.2, rev: true });
          });
          break;
        case 'win':
          [72, 76, 79, 84, 88].forEach((n, i) => {
            this._tone(NOTE(n), t + i * 0.1, 0.6, { type: 'triangle', gain: 0.22, rev: true });
          });
          this._tone(NOTE(48), t, 1.1, { type: 'sine', gain: 0.22 });
          break;
        case 'lose':
          [67, 64, 60, 55].forEach((n, i) => {
            this._tone(NOTE(n), t + i * 0.14, 0.5, { type: 'sine', gain: 0.18, rev: true });
          });
          break;
        case 'tick':
          this._tone(NOTE(88), t, 0.04, { type: 'square', gain: 0.07 });
          break;
        case 'click':
          this._tone(NOTE(70), t, 0.05, { type: 'square', gain: 0.09 });
          break;
        case 'cue':
          // 台球杆击球：硬脆的木质撞击
          this._noise(t, 0.06, { filter: 'bandpass', f0: 2200, q: 3, gain: 0.34 });
          this._tone(NOTE(58), t, 0.09, { type: 'triangle', gain: 0.2, slideTo: NOTE(50) });
          break;
        case 'ball':
          this._noise(t, 0.05, { filter: 'bandpass', f0: 3400, q: 4, gain: 0.16 });
          this._tone(NOTE(76), t, 0.05, { type: 'sine', gain: 0.1 });
          break;
        case 'pocket':
          // 落袋：球进洞的闷响 + 滚动
          this._noise(t, 0.22, { filter: 'lowpass', f0: 900, f1: 180, gain: 0.3 });
          this._tone(NOTE(52), t, 0.2, { type: 'sine', gain: 0.2, slideTo: NOTE(40) });
          for (let i = 0; i < 4; i++) {
            this._noise(t + 0.1 + i * 0.07, 0.05, { filter: 'bandpass', f0: 1400, q: 2, gain: 0.07 });
          }
          break;
        case 'cushion':
          this._noise(t, 0.07, { filter: 'lowpass', f0: 700, gain: 0.14 });
          break;
        case 'open':
          [60, 67, 72].forEach((n, i) => {
            this._tone(NOTE(n), t + i * 0.06, 0.35, { type: 'triangle', gain: 0.14, rev: true });
          });
          break;
        default:
          break;
      }
    },

    // ---------------------------------------------------------- BGM
    // 五声音阶（C 宫）：C D E G A —— 中式、不刺耳、不会跟音效打架
    _startBgm() {
      if (!this.ctx || this._bgmTimer) return;
      const SCALE = [60, 62, 64, 67, 69, 72, 74, 76, 79, 81];
      // 和弦进行：Am - F - C - G（用五声音阶内的音，避免临时升号）
      const PROG = [
        [57, 60, 64], // Am
        [53, 57, 60], // F
        [48, 55, 64], // C
        [55, 59, 62], // G
      ];
      const stepMs = 260;
      let bar = 0;

      const tick = () => {
        if (!this.ctx || !this.bgmOn) { this._bgmTimer = null; return; }
        const ctx = this.ctx;
        const t = ctx.currentTime + 0.02;
        const chord = PROG[bar % PROG.length];

        // 低音铺底：每两小节换一次
        if (this._bgmStep % 8 === 0) {
          this._tone(NOTE(chord[0] - 12), t, 2.2, {
            type: 'sine', gain: 0.10, atk: 0.35, bus: this.bgmGain,
          });
          this._tone(NOTE(chord[0]), t, 2.0, {
            type: 'triangle', gain: 0.045, atk: 0.4, bus: this.bgmGain,
          });
        }
        // 琶音：五声音阶随机游走，隔步出音
        if (this._bgmStep % 2 === 0) {
          const n = SCALE[(Math.random() * SCALE.length) | 0];
          this._tone(NOTE(n + 12), t, 0.55, {
            type: 'sine', gain: 0.055, atk: 0.01, bus: this.bgmGain, rev: true,
          });
        }
        // 每 4 步一个和弦音点缀
        if (this._bgmStep % 4 === 3) {
          const n = chord[1 + ((Math.random() * 2) | 0)];
          this._tone(NOTE(n + 12), t, 0.9, {
            type: 'triangle', gain: 0.035, atk: 0.08, bus: this.bgmGain, rev: true,
          });
        }

        this._bgmStep++;
        if (this._bgmStep % 8 === 0) bar++;
        this._bgmTimer = setTimeout(tick, stepMs);
      };
      this._bgmTimer = setTimeout(tick, 60);
    },

    stopBgm() {
      if (this._bgmTimer) { clearTimeout(this._bgmTimer); this._bgmTimer = null; }
    },
  };

  window.SFX = S;
})();
