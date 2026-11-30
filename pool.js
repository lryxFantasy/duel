'use strict';
/* 触摸坐标取值：touchend/touchcancel 时 ev.touches 是【空】TouchList（仍是 truthy），
   直接写 ev.touches ? ev.touches[0] : ... 会拿到 undefined 并在读 .clientX 时抛 TypeError，
   表现为「要点两下」甚至点了没反应。必须判 .length。 */
function pickTouch(ev) {
  if (ev.touches && ev.touches.length) return ev.touches[0];
  if (ev.changedTouches && ev.changedTouches.length) return ev.changedTouches[0];
  return ev;
}

/* 台球：Canvas 渲染 + 瞄准 + 力度 + 旋转 + 击球回放 */
(function () {
  const W = 2.54, H = 1.27, R = 0.0286;
  const POCKETS = [
    { x: 0, y: 0, r: 0.062 }, { x: W / 2, y: -0.006, r: 0.058 }, { x: W, y: 0, r: 0.062 },
    { x: 0, y: H, r: 0.062 }, { x: W / 2, y: H + 0.006, r: 0.058 }, { x: W, y: H, r: 0.062 },
  ];

  const COLORS = {
    0: ['#ffffff', '#d8d8d8'],
    1: ['#f5c518', '#c99a00'], 2: ['#2060c0', '#123f86'], 3: ['#cf2b22', '#8f1a14'],
    4: ['#7b3aa6', '#4f2170'], 5: ['#e88326', '#a95812'], 6: ['#1f8a55', '#0f5c37'],
    7: ['#8c2b2b', '#5a1616'], 8: ['#23262b', '#0c0e12'],
    9: ['#f5c518', '#c99a00'], 10: ['#2060c0', '#123f86'], 11: ['#cf2b22', '#8f1a14'],
    12: ['#7b3aa6', '#4f2170'], 13: ['#e88326', '#a95812'], 14: ['#1f8a55', '#0f5c37'],
    15: ['#8c2b2b', '#5a1616'],
  };

  const UI = {
    cv: null, ctx: null,
    st: null,
    seat: 0,
    onSend: null,
    dpr: 1,
    pad: 0,          // 台面外框
    sc: 1, ox: 0, oy: 0,

    // 交互
    aimAngle: 0,
    power: 0,
    dragging: false,
    dragStart: null,
    spin: { x: 0, y: 0 },
    placing: false,
    _powOverride: null,

    // 回放
    replay: null,

    init(send) {
      this.onSend = send;
      this.cv = document.getElementById('poolCv');
      this.ctx = this.cv.getContext('2d');
      this.powFill = document.getElementById('powFill');
      this.spinDot = document.getElementById('spinDot');
      this.spinPad = document.getElementById('spinPad');

      this._bind();
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.cv.parentElement);
      this.resize();
      requestAnimationFrame(() => this.frame());
    },

    reset() {
      this.st = null; this.replay = null; this.dragging = false;
      this.power = 0; this.spin = { x: 0, y: 0 }; this.placing = false;
      this._syncPow();
    },

    _bind() {
      const cv = this.cv;

      const pos = (ev) => {
        const r = cv.getBoundingClientRect();
        const p = pickTouch(ev);
        const sx = p.clientX - r.left;
        const sy = p.clientY - r.top;
        // 反向映射：屏幕 → 桌面坐标（竖屏要把 90° 旋转反解回去）
        let u, v;
        if (this.vert) {
          u = sy - this.blitY;      // 旋转后的「横轴」
          v = this.blitX - sx;      // 旋转后的「纵轴」
        } else {
          u = sx - this.blitX;
          v = sy - this.blitY;
        }
        return { x: (u - this.ox) / this.sc, y: (v - this.oy) / this.sc, sx, sy };
      };

      const canAct = () => {
        const s = this.st;
        return s && s.winner < 0 && s.turn === this.seat && !this.replay;
      };

      const down = (ev) => {
        ev.preventDefault();
        if (!this.st) return;
        const p = pos(ev);
        if (!canAct()) return;

        if (this.st.ballInHand) {
          // 点哪儿放哪儿
          const x = Math.max(R + 0.004, Math.min(W - R - 0.004, p.x));
          const y = Math.max(R + 0.004, Math.min(H - R - 0.004, p.y));
          this.onSend({ t: 'placeCue', x: +x.toFixed(4), y: +y.toFixed(4) });
          return;
        }

        const cue = this.st.balls.find(b => b.id === 0);
        if (!cue || cue.in) return;
        const d = Math.hypot(p.x - cue.x, p.y - cue.y);
        if (d > R * 3.6) return;
        this.dragging = true;
        this.dragStart = { x: cue.x, y: cue.y };
        this.power = 0;
        this._syncPow();
      };

      const move = (ev) => {
        if (!this.dragging) return;
        ev.preventDefault();
        const p = pos(ev);
        const cue = this.st.balls.find(b => b.id === 0);
        if (!cue) return;
        const dx = cue.x - p.x, dy = cue.y - p.y;
        const len = Math.hypot(dx, dy);
        this.aimAngle = Math.atan2(dy, dx);
        // 拖动 0.02 → 0.62m 映射到 0 → 1
        this.power = Math.max(0, Math.min(1, (len - 0.02) / 0.6));
        this._syncPow();
      };

      const up = (ev) => {
        if (!this.dragging) return;
        this.dragging = false;
        const pw = this.power;
        this.power = 0;
        this._syncPow();
        if (pw > 0.03) {
          this.onSend({
            t: 'shoot',
            a: +this.aimAngle.toFixed(5),
            p: +pw.toFixed(4),
            sx: +this.spin.x.toFixed(3),
            sy: +this.spin.y.toFixed(3),
          });
        }
      };

      cv.addEventListener('touchstart', down, { passive: false });
      cv.addEventListener('touchmove', move, { passive: false });
      cv.addEventListener('touchend', up);
      cv.addEventListener('touchcancel', up);
      cv.addEventListener('mousedown', down);
      window.addEventListener('mousemove', move);
      window.addEventListener('mouseup', up);

      // 旋转盘
      const spinMove = (ev) => {
        ev.preventDefault();
        const r = this.spinPad.getBoundingClientRect();
        const p = pickTouch(ev);
        let dx = (p.clientX - (r.left + r.width / 2)) / (r.width / 2);
        let dy = (p.clientY - (r.top + r.height / 2)) / (r.height / 2);
        const L = Math.hypot(dx, dy);
        if (L > 1) { dx /= L; dy /= L; }
        this.spin.x = dx; this.spin.y = -dy;
        this._syncSpin();
      };
      this.spinPad.addEventListener('touchstart', spinMove, { passive: false });
      this.spinPad.addEventListener('touchmove', spinMove, { passive: false });
      this.spinPad.addEventListener('mousedown', (e) => {
        spinMove(e);
        const mm = (ev) => spinMove(ev);
        const mu = () => { window.removeEventListener('mousemove', mm); window.removeEventListener('mouseup', mu); };
        window.addEventListener('mousemove', mm); window.addEventListener('mouseup', mu);
      });
      this.spinPad.addEventListener('dblclick', () => { this.spin = { x: 0, y: 0 }; this._syncSpin(); });
    },

    _syncPow() {
      if (this.powFill) this.powFill.style.height = (this.power * 100).toFixed(0) + '%';
    },
    _syncSpin() {
      if (!this.spinDot) return;
      this.spinDot.style.left = (50 + this.spin.x * 34) + '%';
      this.spinDot.style.top = (50 - this.spin.y * 34) + '%';
    },

    resize() {
      const box = this.cv.parentElement;
      const w = box.clientWidth, h = box.clientHeight;
      if (!w || !h) return;
      this.viewW = w; this.viewH = h;
      this.dpr = Math.min(2.5, window.devicePixelRatio || 1);
      this.cv.width = Math.round(w * this.dpr);
      this.cv.height = Math.round(h * this.dpr);
      this.cv.style.width = w + 'px';
      this.cv.style.height = h + 'px';

      // 竖屏：2:1 的台面横着摆只能占中间一条，把整张台转 90° 纵置，可视长度几乎翻倍
      const vert = h > w * 1.12;
      this.vert = vert;
      box.classList.toggle('vert', vert);

      const margin = 0.055;
      const tw = W + margin * 2, th = H + margin * 2;   // 横向绘制时的包围盒（桌面单位）
      // 竖屏在右侧留出控制条（力度条 + 旋转盘）的位置，别压住台面
      const gutter = vert ? Math.round(Math.min(78, Math.max(52, w * 0.16))) : 0;
      this.gutter = gutter;
      const usableW = w - gutter;

      // 旋转后占位：宽 = th*sc、高 = tw*sc
      const sc = vert
        ? Math.min(usableW / th, h / tw)
        : Math.min(usableW / tw, h / th);
      this.sc = sc;

      // 离屏画布：永远按「横向」绘制，再整张旋转贴到可见画布上。
      // 这样 draw() 里上百处 X/Y/S 绘制代码一行都不用改。
      const A = Math.max(1, Math.round(tw * sc));
      const B = Math.max(1, Math.round(th * sc));
      if (!this.oc) {
        this.oc = document.createElement('canvas');
        this.octx = this.oc.getContext('2d');
      }
      this.oc.width = Math.round(A * this.dpr);
      this.oc.height = Math.round(B * this.dpr);
      this.scrA = A; this.scrB = B;

      // 离屏内部：桌面原点偏移
      this.ox = margin * sc;
      this.oy = margin * sc;

      // 贴图位置（CSS px）。旋转 +90° 后：屏幕x = blitX - 桌面y，屏幕y = blitY + 桌面x
      // ⇒ 旋转后的台面占 x∈[blitX-B, blitX]、y∈[blitY, blitY+A]
      if (vert) {
        // 台面贴右侧控制条左边，横向居中于可用宽度
        this.blitX = gutter + (usableW + B) / 2;
        this.blitY = (h - A) / 2;
      } else {
        this.blitX = (w - A) / 2;
        this.blitY = (h - B) / 2;
      }
    },

    setSeat(s) { this.seat = s; },

    // ---------- 主更新 ----------
    update(s) {
      const prev = this.st;
      this.st = s;
      this.seat = s.you != null ? s.you : this.seat;
      if (prev && prev.balls && s.balls) {
        // 对方回合保持瞄准角
      }
      if (!this.replay && s.turn === this.seat) { /* ok */ }
      this.renderHud(s);
    },

    playShot(msg) {
      // msg: { frames, dt, result, s }
      const frames = msg.frames;
      if (!frames || !frames.length) { this.update(msg.s); return; }
      this.replay = {
        frames, dt: msg.dt || 1 / 60,
        i: 0, t0: performance.now(),
        after: msg.s, result: msg.result,
      };
      try { if (window.SFX) SFX.sfx('cue'); } catch {}
      this.renderHud(msg.s);
    },

    renderHud(s) {
      const you = this.seat;
      const g = s.groups ? s.groups[you] : null;
      const gname = s.open ? '待定组' : (g === 0 ? '全色 1-7' : g === 1 ? '花色 9-15' : '—');
      const grpEls = document.querySelectorAll('.pchip .grp');
      const p0 = document.getElementById('pchip0'), p1 = document.getElementById('pchip1');
      if (p0) {
        p0.classList.toggle('turn', s.turn === you && s.winner < 0);
        const t = p0.querySelector('b'); if (t) t.textContent = s.names ? s.names[0] : '你';
        const i = p0.querySelector('.grp'); if (i) i.textContent = s.open ? '待定' : (s.groups[0] === 0 ? '全色' : s.groups[0] === 1 ? '花色' : '');
      }
      if (p1) {
        const o = (you + 1) % 2;
        p1.classList.toggle('turn', s.turn === o && s.winner < 0);
        const t = p1.querySelector('b'); if (t) t.textContent = s.names ? s.names[1] : '对象';
        const i = p1.querySelector('.grp'); if (i) i.textContent = s.open ? '待定' : (s.groups[o] === 0 ? '全色' : s.groups[o] === 1 ? '花色' : '');
      }
      const msgEl = document.getElementById('poolMsg');
      if (msgEl) msgEl.textContent = s.msg || '';
      const tt = document.getElementById('poolTurn');
      if (tt) {
        const mine = s.turn === you && s.winner < 0;
        tt.textContent = s.winner >= 0 ? '本局结束' : (mine ? '你的回合' : '等待对方…');
        tt.classList.toggle('wait', !mine);
      }
    },

    // ---------- 渲染循环 ----------
    // 渲染异常不能打断 rAF 链（断链后画面永远冻在崩溃前那一帧）。
    frame() {
      // 屏幕不可见时直接跳过绘制（offsetParent 为 null 表示自己或祖先 display:none）。
      // 九个 canvas 若都在后台空转，整页帧率会被拖垮 —— 这是"其他游戏都很卡"的主因。
      if (!this.cv || !this.cv.offsetParent) { requestAnimationFrame(() => this.frame()); return; }
      try { this._frameOnce(); } catch (e) {
        if (!this._errShown) { this._errShown = true; console.error('[pool.draw]', e); }
      }
      requestAnimationFrame(() => this.frame());
    },

    _frameOnce() {
      const now = performance.now();
      const s = this.st;
      if (s) {
        if (this.replay) {
          const r = this.replay;
          const el = (now - r.t0) / 1000;
          const idx = Math.floor(el / r.dt);
          if (idx >= r.frames.length - 1) {
            this.replay = null;
            if (r.after) this.update(r.after);
            if (this._pendingHud) { this._pendingHud = null; }
            // 落袋音：服务端把本杆结果放在 result 上
            if (r.result) {
              const potted = r.result.potted || [];
              if (potted.length) {
                try {
                  for (let k = 0; k < Math.min(potted.length, 4); k++) {
                    setTimeout(() => { try { SFX.sfx('pocket'); } catch {} }, k * 120);
                  }
                } catch {}
              }
            }
          } else {
            r.i = idx;
          }
        }
        this.draw(s, now);
      } else {
        this.drawEmpty();
      }
    },
    drawEmpty() {
      const c = this.ctx, d = this.dpr;
      if (!c) return;
      c.setTransform(d, 0, 0, d, 0, 0);
      c.fillStyle = '#0b1a13';
      c.fillRect(0, 0, this.viewW || 1, this.viewH || 1);
    },

    draw(s, now) {
      const d = this.dpr;
      const A = this.scrA, B = this.scrB;
      const c = this.octx;
      // 屏还没显示（display:none 时容器 0x0，resize 提前返回）→ 离屏画布尚未创建，跳过本帧
      if (!c || !this.oc || !A || !B) return;
      c.setTransform(d, 0, 0, d, 0, 0);
      c.clearRect(0, 0, A, B);

      // 台面坐标 → 离屏画布（永远横向）
      const X = (x) => this.ox + x * this.sc;
      const Y = (y) => this.oy + y * this.sc;
      const S = (v) => v * this.sc;

      // ---- 木质外框 ----
      const rail = 0.075;
      const rx0 = X(-rail), ry0 = Y(-rail), rw = S(W + rail * 2), rh = S(H + rail * 2);
      const grd = c.createLinearGradient(rx0, ry0, rx0, ry0 + rh);
      grd.addColorStop(0, '#4a2d1c');
      grd.addColorStop(.18, '#6b4227');
      grd.addColorStop(.5, '#7a4d2e');
      grd.addColorStop(.85, '#54331f');
      grd.addColorStop(1, '#38200f');
      c.fillStyle = grd;
      rrect(c, rx0, ry0, rw, rh, S(0.03));
      c.fill();

      // 内框暗边
      c.strokeStyle = 'rgba(0,0,0,.5)';
      c.lineWidth = S(0.006);
      rrect(c, rx0 + S(0.006), ry0 + S(0.006), rw - S(0.012), rh - S(0.012), S(0.026));
      c.stroke();

      // ---- 台呢 ----
      const fx = X(0), fy = Y(0), fw = S(W), fh = S(H);
      const fg = c.createRadialGradient(fx + fw / 2, fy + fh / 2, S(0.1), fx + fw / 2, fy + fh / 2, Math.max(fw, fh) * .8);
      fg.addColorStop(0, '#1b7a52');
      fg.addColorStop(.55, '#136342');
      fg.addColorStop(1, '#0c4630');
      c.fillStyle = fg;
      c.fillRect(fx, fy, fw, fh);

      // 台呢细纹
      c.save();
      c.beginPath(); c.rect(fx, fy, fw, fh); c.clip();
      c.globalAlpha = .05;
      c.strokeStyle = '#ffffff'; c.lineWidth = 1;
      for (let i = 0; i < 60; i++) {
        const yy = fy + (i / 60) * fh;
        c.beginPath(); c.moveTo(fx, yy); c.lineTo(fx + fw, yy); c.stroke();
      }
      c.restore();

      // ---- 袋口 ----
      for (const p of POCKETS) {
        const px = X(p.x), py = Y(p.y), pr = S(p.r * 1.06);
        const pg = c.createRadialGradient(px, py, pr * .2, px, py, pr);
        pg.addColorStop(0, '#000000');
        pg.addColorStop(.72, '#050807');
        pg.addColorStop(1, '#0d1a14');
        c.fillStyle = pg;
        c.beginPath(); c.arc(px, py, pr, 0, 7); c.fill();
        // 袋沿高光
        c.strokeStyle = 'rgba(255,255,255,.12)'; c.lineWidth = S(0.005);
        c.beginPath(); c.arc(px, py, pr * .96, Math.PI * 1.05, Math.PI * 1.85); c.stroke();
      }

      // ---- 库边阴影 ----
      const sh = c.createLinearGradient(fx, fy, fx, fy + S(0.03));
      sh.addColorStop(0, 'rgba(0,0,0,.42)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = sh; c.fillRect(fx, fy, fw, S(0.03));
      const sh2 = c.createLinearGradient(fx, fy + fh, fx, fy + fh - S(0.03));
      sh2.addColorStop(0, 'rgba(0,0,0,.42)'); sh2.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = sh2; c.fillRect(fx, fy + fh - S(0.03), fw, S(0.03));
      const sh3 = c.createLinearGradient(fx, fy, fx + S(0.03), fy);
      sh3.addColorStop(0, 'rgba(0,0,0,.38)'); sh3.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = sh3; c.fillRect(fx, fy, S(0.03), fh);
      const sh4 = c.createLinearGradient(fx + fw, fy, fx + fw - S(0.03), fy);
      sh4.addColorStop(0, 'rgba(0,0,0,.38)'); sh4.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = sh4; c.fillRect(fx + fw - S(0.03), fy, S(0.03), fh);

      // 库边菱形标记
      c.fillStyle = 'rgba(255,240,200,.42)';
      const dia = S(0.008);
      const marks = [];
      for (let i = 1; i < 8; i++) { const t = i / 8; marks.push([t * W, -rail * .48]); marks.push([t * W, H + rail * .48]); }
      for (let i = 1; i < 4; i++) { const t = i / 4; marks.push([-rail * .48, t * H]); marks.push([W + rail * .48, t * H]); }
      for (const [mx, my] of marks) {
        c.save();
        c.translate(X(mx), Y(my));
        c.beginPath(); c.moveTo(0, -dia); c.lineTo(dia, 0); c.lineTo(0, dia); c.lineTo(-dia, 0); c.closePath();
        c.fill();
        c.restore();
      }

      // ---- 球 ----
      let balls = s.balls;
      if (this.replay) {
        const f = this.replay.frames[this.replay.i];
        const dict = new Map();
        for (let i = 0; i < f.length; i += 3) dict.set(f[i], [f[i + 1] / 10000, f[i + 2] / 10000]);
        balls = s.balls.map(b => {
          const p = dict.get(b.id);
          return p ? { ...b, x: p[0], y: p[1], in: false } : { ...b, in: true };
        });
        // 回放时该帧消失的球不画
        balls = balls.filter(b => dict.has(b.id) || false);
        // 补全：帧里有的都画
        const out = [];
        for (const [id, p] of dict) {
          const orig = s.balls.find(x => x.id === id);
          out.push({ id, n: orig ? orig.n : id, x: p[0], y: p[1], in: false });
        }
        balls = out;
      }

      // 阴影层
      for (const b of balls) {
        if (b.in) continue;
        const bx = X(b.x), by = Y(b.y), br = S(R);
        c.fillStyle = 'rgba(0,0,0,.34)';
        c.beginPath(); c.ellipse(bx + br * .22, by + br * .3, br * 1.02, br * .92, 0, 0, 7); c.fill();
      }
      for (const b of balls) {
        if (b.in) continue;
        this.drawBall(c, X(b.x), Y(b.y), S(R), b.n);
      }

      // ---- 瞄准辅助 ----
      const canAim = s.turn === this.seat && s.winner < 0 && !this.replay && !s.ballInHand;
      const cue = balls.find(b => b.id === 0 && !b.in);
      if (canAim && cue) {
        const ang = this.dragging ? this.aimAngle : this.aimAngle;
        this.drawAim(c, cue, ang, this.dragging ? this.power : 0, X, Y, S, s);
      }
      // 自由球提示
      if (s.ballInHand && s.turn === this.seat && !this.replay) {
        c.strokeStyle = 'rgba(79,209,165,.55)';
        c.setLineDash([S(0.012), S(0.012)]);
        c.lineWidth = S(0.004);
        c.strokeRect(fx, fy, fw, fh);
        c.setLineDash([]);
      }

      this._blit();
    },

    // 把横向绘制的离屏画布贴到可见画布；竖屏时顺时针转 90°
    _blit() {
      const g = this.ctx, d = this.dpr;
      if (!g) return;
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, this.viewW, this.viewH);
      g.fillStyle = '#08150f';
      g.fillRect(0, 0, this.viewW, this.viewH);

      const A = this.scrA, B = this.scrB;
      if (!A || !B || !this.oc) return;
      // 源矩形用位图像素（离屏画布已按 dpr 放大），目标用 CSS px（当前 transform 已含 dpr）
      const ow = this.oc.width, oh = this.oc.height;

      if (this.vert) {
        // 顺时针 90°：屏幕 (x,y) = (blitX - 桌面y, blitY + 桌面x)
        g.save();
        g.translate(this.blitX, this.blitY);
        g.rotate(Math.PI / 2);
        g.drawImage(this.oc, 0, 0, ow, oh, 0, 0, A, B);
        g.restore();
      } else {
        g.drawImage(this.oc, 0, 0, ow, oh, this.blitX, this.blitY, A, B);
      }
    },

    drawAim(c, cue, ang, power, X, Y, S, s) {
      const cx = X(cue.x), cy = Y(cue.y), br = S(R);
      const dx = Math.cos(ang), dy = Math.sin(ang);

      // 找最近碰撞球
      let best = null;
      for (const b of s.balls) {
        if (b.in || b.id === 0) continue;
        // 射线 vs 半径 2R 的圆
        const ex = b.x - cue.x, ey = b.y - cue.y;
        const proj = ex * dx + ey * dy;
        if (proj <= 0) continue;
        const perp2 = ex * ex + ey * ey - proj * proj;
        const rr = (2 * R) * (2 * R);
        if (perp2 > rr) continue;
        const t = proj - Math.sqrt(rr - perp2);
        if (t < 0) continue;
        if (!best || t < best.t) best = { t, b };
      }

      // 库边距离
      let tWall = Infinity;
      if (dx > 0) tWall = Math.min(tWall, (W - R - cue.x) / dx);
      if (dx < 0) tWall = Math.min(tWall, (R - cue.x) / dx);
      if (dy > 0) tWall = Math.min(tWall, (H - R - cue.y) / dy);
      if (dy < 0) tWall = Math.min(tWall, (R - cue.y) / dy);

      const tEnd = best ? best.t : tWall;
      if (!isFinite(tEnd) || tEnd < 0) return;
      const ex = cue.x + dx * tEnd, ey = cue.y + dy * tEnd;

      // 瞄准线
      c.save();
      c.setLineDash([S(0.014), S(0.012)]);
      c.strokeStyle = 'rgba(255,255,255,.55)';
      c.lineWidth = S(0.0034);
      c.beginPath(); c.moveTo(cx, cy); c.lineTo(X(ex), Y(ey)); c.stroke();
      c.setLineDash([]);

      // 幽灵球
      c.strokeStyle = 'rgba(255,255,255,.75)';
      c.lineWidth = S(0.0028);
      c.beginPath(); c.arc(X(ex), Y(ey), br, 0, 7); c.stroke();

      // 目标球去向预测
      if (best) {
        const b = best.b;
        const gx = b.x - ex, gy = b.y - ey;
        const L = Math.hypot(gx, gy) || 1;
        const ux = gx / L, uy = gy / L;
        // 目标球沿连心线走
        let tt = Infinity;
        for (const p of POCKETS) {
          const px = p.x - b.x, py = p.y - b.y;
          const proj = px * ux + py * uy;
          if (proj <= 0) continue;
          const perp2 = px * px + py * py - proj * proj;
          const lim = p.r + R;
          if (perp2 > lim * lim) continue;
          if (proj < tt) tt = proj;
        }
        if (!isFinite(tt)) {
          if (ux > 0) tt = Math.min(tt, (W - R - b.x) / ux);
          if (ux < 0) tt = Math.min(tt, (R - b.x) / ux);
          if (uy > 0) tt = Math.min(tt, (H - R - b.y) / uy);
          if (uy < 0) tt = Math.min(tt, (R - b.y) / uy);
        }
        if (isFinite(tt) && tt > 0) {
          c.strokeStyle = 'rgba(79,209,165,.72)';
          c.lineWidth = S(0.0032);
          c.setLineDash([S(0.01), S(0.01)]);
          c.beginPath(); c.moveTo(X(b.x), Y(b.y)); c.lineTo(X(b.x + ux * tt), Y(b.y + uy * tt)); c.stroke();
          c.setLineDash([]);
          c.fillStyle = 'rgba(79,209,165,.9)';
          c.beginPath(); c.arc(X(b.x + ux * tt), Y(b.y + uy * tt), S(0.005), 0, 7); c.fill();
        }
      }

      // 球杆
      if (this.dragging && power > 0.02) {
        const back = 0.03 + power * 0.34;
        const stemLen = 1.05;
        const x0 = cue.x - dx * back, y0 = cue.y - dy * back;
        const x1 = x0 - dx * stemLen, y1 = y0 - dy * stemLen;
        const wq = 0.0125, wt = 0.0055;
        const nx = -dy, ny = dx;
        const g = c.createLinearGradient(X(x0), Y(y0), X(x1), Y(y1));
        g.addColorStop(0, '#c8b48c');
        g.addColorStop(.16, '#e8dcc0');
        g.addColorStop(.5, '#8a6a3e');
        g.addColorStop(1, '#3a2412');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(X(x0 + nx * wq), Y(y0 + ny * wq));
        c.lineTo(X(x1 + nx * wt), Y(y1 + ny * wt));
        c.lineTo(X(x1 - nx * wt), Y(y1 - ny * wt));
        c.lineTo(X(x0 - nx * wq), Y(y0 - ny * wq));
        c.closePath(); c.fill();
        // 皮头
        c.fillStyle = '#2b5f8c';
        c.beginPath();
        c.arc(X(x0), Y(y0), S(0.0072), 0, 7);
        c.fill();
      }

      // 力度环
      if (power > 0) {
        c.strokeStyle = 'rgba(240,194,104,' + (0.35 + power * 0.5) + ')';
        c.lineWidth = S(0.005);
        c.beginPath(); c.arc(cx, cy, br * (1.5 + power * 0.9), -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * power);
        c.stroke();
      }
      c.restore();
    },

    drawBall(c, x, y, r, n) {
      const col = COLORS[n] || ['#cccccc', '#888888'];
      const striped = n > 8;

      // 球体
      c.save();
      c.beginPath(); c.arc(x, y, r, 0, 7); c.clip();

      if (n === 0) {
        const g = c.createRadialGradient(x - r * .34, y - r * .38, r * .08, x, y, r * 1.05);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(.55, '#f2f2ef');
        g.addColorStop(1, '#b9b9b2');
        c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
      } else if (striped) {
        // 白底
        const g = c.createRadialGradient(x - r * .34, y - r * .38, r * .08, x, y, r * 1.05);
        g.addColorStop(0, '#ffffff');
        g.addColorStop(.7, '#f0efe9');
        g.addColorStop(1, '#bfbdb3');
        c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
        // 色带
        c.fillStyle = col[1];
        c.fillRect(x - r, y - r * .62, r * 2, r * 1.24);
        const g2 = c.createLinearGradient(x - r, y - r * .62, x - r, y + r * .62);
        g2.addColorStop(0, 'rgba(255,255,255,.34)');
        g2.addColorStop(.4, 'rgba(255,255,255,0)');
        g2.addColorStop(1, 'rgba(0,0,0,.3)');
        c.fillStyle = col[0];
        c.globalAlpha = .88;
        c.fillRect(x - r, y - r * .62, r * 2, r * 1.24);
        c.globalAlpha = 1;
        c.fillStyle = g2;
        c.fillRect(x - r, y - r * .62, r * 2, r * 1.24);
      } else {
        const g = c.createRadialGradient(x - r * .34, y - r * .38, r * .06, x, y, r * 1.06);
        g.addColorStop(0, lighten(col[1], .55));
        g.addColorStop(.42, col[0]);
        g.addColorStop(1, col[1]);
        c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
      }

      // 号码圈
      if (n > 0) {
        const cr = r * .46;
        const cg = c.createRadialGradient(x - cr * .3, y - cr * .3, cr * .1, x, y, cr);
        cg.addColorStop(0, '#ffffff');
        cg.addColorStop(1, '#e2e0d6');
        c.fillStyle = cg;
        c.beginPath(); c.arc(x, y, cr, 0, 7); c.fill();
        c.fillStyle = '#15181c';
        c.font = '700 ' + (cr * 1.28).toFixed(1) + 'px -apple-system,system-ui,sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(String(n), x, y + cr * .04);
      }

      // 高光
      const hg = c.createRadialGradient(x - r * .36, y - r * .4, 0, x - r * .36, y - r * .4, r * .85);
      hg.addColorStop(0, 'rgba(255,255,255,.85)');
      hg.addColorStop(.35, 'rgba(255,255,255,.28)');
      hg.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = hg; c.fillRect(x - r, y - r, r * 2, r * 2);

      // 边缘暗
      const eg = c.createRadialGradient(x, y, r * .68, x, y, r);
      eg.addColorStop(0, 'rgba(0,0,0,0)');
      eg.addColorStop(1, 'rgba(0,0,0,.42)');
      c.fillStyle = eg; c.fillRect(x - r, y - r, r * 2, r * 2);
      c.restore();

      // 轮廓
      c.strokeStyle = 'rgba(0,0,0,.34)';
      c.lineWidth = Math.max(.6, r * .05);
      c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke();
    },
  };

  function lighten(hex, amt) {
    const h = hex.replace('#', '');
    const n = parseInt(h, 16);
    let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    r = Math.min(255, Math.round(r + (255 - r) * amt));
    g = Math.min(255, Math.round(g + (255 - g) * amt));
    b = Math.min(255, Math.round(b + (255 - b) * amt));
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  function rrect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  window.POOLUI = UI;
})();
