/* 蛇蛇对决：window.SNAKEUI
   19x15 网格，霓虹赛道风；方向键 / 滑动手势都能转向 */
/* 触摸坐标取值：touchend/touchcancel 时 ev.touches 是【空】TouchList（仍是 truthy），
   直接写 ev.touches ? ev.touches[0] : ... 会拿到 undefined 并在读 .clientX 时抛 TypeError，
   表现为「要点两下」甚至点了没反应。必须判 .length。 */
function pickTouch(ev) {
  if (ev.touches && ev.touches.length) return ev.touches[0];
  if (ev.changedTouches && ev.changedTouches.length) return ev.changedTouches[0];
  return ev;
}
(function () {
  'use strict';
  const cv = () => document.getElementById('snakeCv');

  const UI = {
    cv: null, ctx: null,
    st: null, seat: 0, onSend: null,
    dpr: 1, cell: 0, ox: 0, oy: 0,
    _ro: null, _errShown: false,
    _touch: null,
    _pendingDir: null,   // 本地即时转向，服务端确认后由 p.dir 接管
    _t0: performance.now(),

    init(send) {
      this.cv = cv();
      if (!this.cv) return;
      this.ctx = this.cv.getContext('2d');
      this.onSend = send;
      this._bind();
      if (window.ResizeObserver) {
        this._ro = new ResizeObserver(() => this.resize());
        this._ro.observe(this.cv.parentElement);
      }
      this.resize();
      const loop = () => {
        if (!this.cv || !this.cv.offsetParent) { requestAnimationFrame(loop); return; }
        try { this._frameOnce(); } catch (e) {
          if (!this._errShown) { this._errShown = true; console.error('[snake]', e); }
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    },

    reset() { this.st = null; },

    resize() {
      if (!this.cv) return;
      const box = this.cv.parentElement;
      const w = box.clientWidth, h = box.clientHeight;
      if (!w || !h) return;
      this.dpr = Math.min(2.5, window.devicePixelRatio || 1);
      this.cv.width = Math.round(w * this.dpr);
      this.cv.height = Math.round(h * this.dpr);
      this.cv.style.width = w + 'px';
      this.cv.style.height = h + 'px';
      this.viewW = w; this.viewH = h;
      const cols = 19, rows = 15;
      const pad = 14;
      const cell = Math.min((w - pad * 2) / cols, (h - pad * 2) / rows);
      this.cell = cell;
      this.ox = (w - cols * cell) / 2;
      this.oy = (h - rows * cell) / 2;
    },

    update(s) {
      const prev = this.st;
      this.st = s;
      this.seat = s.you;
      // 服务端已采纳这个方向 → 本地暂存作废
      if (this._pendingDir && s.self && s.self.dir === this._pendingDir) this._pendingDir = null;
      if (prev && prev.matchId !== s.matchId) this._flashRound(s);
      this.renderHud(s);
    },

    _flashRound(s) { /* 局号变化时不做特殊处理，画面自然会重置 */ },

    renderHud(s) {
      const nm = s.seatNames || ['你', '对手'];
      const me = s.self, foe = s.foe;
      const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
      const mine = s.you === 0 ? nm[0] : nm[1];
      const other = s.you === 0 ? nm[1] : nm[0];
      const setName = (id, v) => {
        const e = document.getElementById(id);
        if (!e) return;
        const b = e.querySelector('b');
        if (b) b.textContent = v; else e.textContent = v;
      };
      setName('snChip0', mine);
      setName('snChip1', other);
      const sc = document.getElementById('snScore');
      if (sc) sc.textContent = s.score[s.you] + ' : ' + s.score[1 - s.you];
      const rd = document.getElementById('snRound');
      if (rd) rd.textContent = '第 ' + s.round + ' 局';
      const tip = document.getElementById('snakeTip');
      if (tip) {
        let txt;
        if (s.phase === 'over') {
          txt = s.winner === s.you ? '你赢了！' : (s.winner < 0 ? '平局' : '这局输了');
        } else if (!me.alive) {
          txt = '出局了 · 等下一局';
        } else if (!foe.alive) {
          txt = '对手出局 · 你先活着';
        } else {
          txt = '长度 ' + me.len + ' · 方向键或滑动转向';
        }
        tip.textContent = txt;
      }
      // 计时条
      const bar = document.getElementById('snTime');
      if (bar) bar.style.width = Math.max(0, Math.min(1, s.timeLeft / 60)) * 100 + '%';
    },

    /* 平滑渲染：服务端 30Hz 推快照，但蛇是一格一格跳的（STEP_MS 175ms）。
       直接把快照画出来 = 每 175ms 闪一格，再加网络往返，看起来又卡又延迟。
       这里把上一帧位置记下来，按「本格已走过的比例」向目标插值，
       视觉上是连续滑行，手指按下去的反馈也和画面同步。 */
    _bodies() {
      const s = this.st;
      if (!s) return null;
      const now = performance.now();
      // 服务端给出「本格已累积多少毫秒 / 本格总共多少毫秒」，但快照 22Hz 才来一次，
      // 中间 accK 是台阶状的（22Hz 跳变）。这里用本地时间在两次快照之间补间，
      // 让 k 连续增长 —— 否则蛇身会在两个位置之间来回跳，看起来就是"卡"。
      const step = s.stepMs || 175;
      const accBase = typeof s.stepAcc === 'number' ? s.stepAcc : 0;
      const now0 = performance.now();
      if (!this._accT || this._accMc !== s.moveCount) {
        this._accT = now0;
        this._accMc = s.moveCount;
        this._accBase = accBase;
      }
      // 本地补间：从最后一次快照的 accBase 起，按本地流逝时间往前推，到 step 就封顶
      const k = Math.max(0, Math.min(1, (this._accBase + (now0 - this._accT)) / step));
      if (!this._anim || this._anim.matchId !== s.matchId || this._anim.round !== s.round) {
        this._anim = { matchId: s.matchId, round: s.round, t: now, prev: null };
      }
      const mc = s.moveCount;
      if (this._anim.mc !== mc) {
        this._anim.prev = this._prevBodies || null;
        this._anim.mc = mc;
        this._anim.t = now;
      }
      this._prevBodies = {
        self: (s.self.body || []).map(b => [b[0], b[1]]),
        foe: (s.foe.body || []).map(b => [b[0], b[1]]),
      };
      const lerpBody = (cur, prev) => {
        if (!prev || !prev.length) return cur.map(b => [b[0], b[1]]);
        return cur.map((b, i) => {
          const pb = prev[Math.min(i, prev.length - 1)] || b;
          return [pb[0] + (b[0] - pb[0]) * k, pb[1] + (b[1] - pb[1]) * k];
        });
      };
      return {
        self: lerpBody(this._prevBodies.self, this._anim.prev && this._anim.prev.self),
        foe: lerpBody(this._prevBodies.foe, this._anim.prev && this._anim.prev.foe),
      };
    },

    _frameOnce() {
      if (!this.cv || !this.cell) return;
      const s = this.st;
      const c = this.ctx, d = this.dpr;
      c.setTransform(d, 0, 0, d, 0, 0);
      c.clearRect(0, 0, this.viewW || 1, this.viewH || 1);
      if (!s) return;
      const cell = this.cell, ox = this.ox, oy = this.oy;
      const X = (gx) => ox + gx * cell;
      const Y = (gy) => oy + gy * cell;
      if (!this._rrect) {
        this._rrect = (ctx, x, y, w, h, r) => {
          const rr = Math.min(r, w / 2, h / 2);
          ctx.beginPath();
          ctx.moveTo(x + rr, y);
          ctx.arcTo(x + w, y, x + w, y + h, rr);
          ctx.arcTo(x + w, y + h, x, y + h, rr);
          ctx.arcTo(x, y + h, x, y, rr);
          ctx.arcTo(x, y, x + w, y, rr);
          ctx.closePath();
        };
      }
      const now = performance.now();

      // 机台底：顶部冷光 + 底部暖反光，别让空出来的区域变成纯黑
      const bg = c.createLinearGradient(0, 0, 0, this.viewH);
      bg.addColorStop(0, '#12303c');
      bg.addColorStop(0.32, '#0d2230');
      bg.addColorStop(0.72, '#0a1822');
      bg.addColorStop(1, '#0b131a');
      c.fillStyle = bg;
      c.fillRect(0, 0, this.viewW, this.viewH);
      const halo = c.createRadialGradient(this.viewW / 2, this.viewH * 0.42, cell * 2, this.viewW / 2, this.viewH * 0.42, this.viewH * 0.72);
      halo.addColorStop(0, 'rgba(46,140,120,.20)');
      halo.addColorStop(1, 'rgba(8,20,26,0)');
      c.fillStyle = halo;
      c.fillRect(0, 0, this.viewW, this.viewH);
      // 细扫描线（机台纹理）
      c.fillStyle = 'rgba(150,220,210,.022)';
      for (let y = 0; y < this.viewH; y += 4) c.fillRect(0, y, this.viewW, 1);

      const W = s.cols * cell, H = s.rows * cell;
      // 棋盘金属边框（先画外圈，棋盘本体盖在上面）
      const pad = Math.max(6, cell * 0.28);
      const bx = X(0) - pad, by = Y(0) - pad, bw = W + pad * 2, bh = H + pad * 2;
      c.save();
      c.shadowColor = 'rgba(79,220,174,.45)';
      c.shadowBlur = cell * 1.1;
      const bez = c.createLinearGradient(bx, by, bx, by + bh);
      bez.addColorStop(0, 'rgba(120,250,215,.30)');
      bez.addColorStop(0.5, 'rgba(42,120,105,.28)');
      bez.addColorStop(1, 'rgba(120,250,215,.22)');
      c.fillStyle = bez;
      this._rrect(c, bx, by, bw, bh, pad * 1.2);
      c.fill();
      c.restore();
      // 棋盘内部底色（比机台更深，形成凹槽）
      const inner = c.createLinearGradient(X(0), Y(0), X(0), Y(0) + H);
      inner.addColorStop(0, '#061019');
      inner.addColorStop(1, '#040a0e');
      c.fillStyle = inner;
      this._rrect(c, X(0), Y(0), W, H, pad * 0.5);
      c.fill();

      // 网格点阵
      c.fillStyle = 'rgba(110,230,195,.16)';
      for (let y = 0; y < s.rows; y++) {
        for (let x = 0; x < s.cols; x++) {
          c.fillRect(X(x) + cell / 2 - 1, Y(y) + cell / 2 - 1, 2, 2);
        }
      }
      // 棋盘内描边
      c.strokeStyle = 'rgba(79,220,174,.34)';
      c.lineWidth = 1.5;
      this._rrect(c, X(0) + 1, Y(0) + 1, W - 2, H - 2, pad * 0.5);
      c.stroke();
      // 四角装饰
      const cl = Math.min(cell * 1.4, 26);
      c.strokeStyle = 'rgba(150,255,225,.55)';
      c.lineWidth = 3;
      [[bx, by, 1, 1], [bx + bw, by, -1, 1], [bx, by + bh, 1, -1], [bx + bw, by + bh, -1, -1]].forEach(([cx0, cy0, sx, sy]) => {
        c.beginPath();
        c.moveTo(cx0, cy0 + sy * cl);
        c.lineTo(cx0, cy0);
        c.lineTo(cx0 + sx * cl, cy0);
        c.stroke();
      });

      // 果子
      for (const f of s.food) {
        const cx = X(f.x) + cell / 2, cy = Y(f.y) + cell / 2;
        const r = cell * (f.gold ? 0.34 : 0.27);
        const pulse = 0.85 + 0.15 * Math.sin(now / 220 + f.x);
        const gr = c.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r * pulse);
        if (f.gold) {
          gr.addColorStop(0, '#fff6cf');
          gr.addColorStop(0.5, '#ffd166');
          gr.addColorStop(1, '#c98a10');
        } else {
          gr.addColorStop(0, '#ffd0d0');
          gr.addColorStop(0.5, '#f4574d');
          gr.addColorStop(1, '#9c1a12');
        }
        c.fillStyle = gr;
        c.shadowColor = f.gold ? 'rgba(255,209,102,.9)' : 'rgba(244,87,77,.75)';
        c.shadowBlur = cell * (f.gold ? 0.9 : 0.55);
        c.beginPath();
        c.arc(cx, cy, r * pulse, 0, Math.PI * 2);
        c.fill();
        c.shadowBlur = 0;
      }

      // 两条蛇
      const colors = [
        { head: '#7ef0c2', body: '#1fbf83', glow: 'rgba(31,191,131,.65)' },
        { head: '#ffc59a', body: '#e8813a', glow: 'rgba(232,129,58,.6)' },
      ];
      const smooth = this._bodies();
      for (let s2 = 0; s2 < 2; s2++) {
        const p = s2 === s.you ? s.self : s.foe;
        if (!p || !p.body || !p.body.length) continue;
        const sbody = (smooth && (s2 === s.you ? smooth.self : smooth.foe)) || p.body;
        const col = colors[s2 === s.you ? 0 : 1];
        const alpha = p.alive ? 1 : 0.3;
        c.globalAlpha = alpha;
        // 身体（从尾到头，渐暗）
        for (let i = p.body.length - 1; i >= 0; i--) {
          const [bx, by] = sbody[i] || p.body[i];
          const t = i / Math.max(1, p.body.length - 1);
          const inset = cell * (0.09 + 0.06 * t);
          const r = cell * 0.42;
          c.fillStyle = col.body;
          c.globalAlpha = alpha * (1 - t * 0.45);
          this._round(c, X(bx) + inset, Y(by) + inset, cell - inset * 2, cell - inset * 2, Math.min(r, (cell - inset * 2) / 2));
          c.fill();
        }
        // 头
        const [hx, hy] = sbody[0] || p.body[0];
        c.globalAlpha = alpha;
        const inset = cell * 0.06;
        c.fillStyle = col.head;
        c.shadowColor = col.glow;
        c.shadowBlur = p.alive ? cell * 0.7 : 0;
        this._round(c, X(hx) + inset, Y(hy) + inset, cell - inset * 2, cell - inset * 2, cell * 0.34);
        c.fill();
        c.shadowBlur = 0;
        // 眼睛（按方向）
        const eye = cell * 0.11;
        const dir = (s2 === s.you && this._pendingDir) || p.dir || 'right';
        let ex1, ey1, ex2, ey2;
        const mx = X(hx) + cell / 2, my = Y(hy) + cell / 2;
        const off = cell * 0.17;
        if (dir === 'left' || dir === 'right') {
          const sx = dir === 'right' ? off : -off;
          ex1 = mx + sx; ey1 = my - off; ex2 = mx + sx; ey2 = my + off;
        } else {
          const sy = dir === 'down' ? off : -off;
          ex1 = mx - off; ey1 = my + sy; ex2 = mx + off; ey2 = my + sy;
        }
        c.fillStyle = '#04120c';
        c.beginPath(); c.arc(ex1, ey1, eye, 0, Math.PI * 2); c.fill();
        c.beginPath(); c.arc(ex2, ey2, eye, 0, Math.PI * 2); c.fill();
      }
      c.globalAlpha = 1;

      // 局间提示
      if (s.phase === 'over' && s.winner < 0) {
        c.fillStyle = 'rgba(4,10,8,.62)';
        c.fillRect(0, 0, this.viewW, this.viewH);
        c.fillStyle = '#e8c37a';
        c.font = '700 ' + Math.round(Math.min(34, this.viewW * 0.075)) + 'px system-ui,sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('第 ' + s.round + ' 局结束', this.viewW / 2, this.viewH / 2 - 12);
        c.fillStyle = 'rgba(230,240,250,.7)';
        c.font = '500 ' + Math.round(Math.min(16, this.viewW * 0.04)) + 'px system-ui,sans-serif';
        c.fillText(s.score[s.you] + ' : ' + s.score[1 - s.you], this.viewW / 2, this.viewH / 2 + 24);
        c.textAlign = 'left'; c.textBaseline = 'alphabetic';
      }
    },

    _round(c, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
    },

    /* 转向：本地立刻亮起（眼睛/头朝那边），同时发消息。
       服务端确认后 update() 会把 _pendingDir 清掉，交给 p.dir。 */
    _sendDir(d) {
      if (!d) return;
      if (this._pendingDir === d) return;
      this._pendingDir = d;
      if (this.onSend) this.onSend({ t: 'dir', d: d });
    },

    _bind() {
      // 键盘
      window.addEventListener('keydown', (e) => {
        const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right' };
        const dir = map[e.key];
        if (!dir) return;
        if (document.getElementById('snakeScreen').classList.contains('active')) {
          e.preventDefault();
          this._sendDir(dir);
        }
      });
      // 触摸滑动
      const el = this.cv;
      el.addEventListener('touchstart', (e) => {
        const t = pickTouch(e);
        this._touch = { x: t.clientX, y: t.clientY };
      }, { passive: true });
      el.addEventListener('touchmove', (e) => {
        if (!this._touch) return;
        e.preventDefault();
        const t = pickTouch(e);
        const dx = t.clientX - this._touch.x, dy = t.clientY - this._touch.y;
        if (Math.hypot(dx, dy) < 26) return;
        const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        this._sendDir(dir);
        this._touch = { x: t.clientX, y: t.clientY };
      }, { passive: false });
      el.addEventListener('touchend', () => { this._touch = null; });
      // 鼠标：点四方向区
      el.addEventListener('mousedown', (e) => {
        const r = el.getBoundingClientRect();
        const dx = e.clientX - r.left - r.width / 2;
        const dy = e.clientY - r.top - r.height / 2;
        if (Math.hypot(dx, dy) < 18) return;
        const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        this._sendDir(dir);
      });
    },
  };

  window.SNAKEUI = UI;
})();
