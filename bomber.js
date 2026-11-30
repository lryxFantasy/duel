/* 触摸坐标取值：touchend/touchcancel 时 ev.touches 是【空】TouchList（仍是 truthy），
   直接写 ev.touches ? ev.touches[0] : ... 会拿到 undefined 并在读 .clientX 时抛 TypeError，
   表现为「要点两下」甚至点了没反应。必须判 .length。 */
function pickTouch(ev) {
  if (ev.touches && ev.touches.length) return ev.touches[0];
  if (ev.changedTouches && ev.changedTouches.length) return ev.changedTouches[0];
  return ev;
}
/* 炸弹人对战：window.BOMBERUI
   15x13 网格，伪 2.5D：地面铺砖、砖块/硬墙带立面、炸弹脉动、十字火焰 */
(function () {
  'use strict';

  const TILE = { EMPTY: 0, WALL: 1, BRICK: 2 };

  const UI = {
    cv: null, ctx: null,
    st: null, seat: 0, onSend: null,
    dpr: 1, cell: 0, ox: 0, oy: 0,
    _ro: null, _errShown: false,
    _held: null, _lastMoveAt: 0,
    _q: null,

    init(send) {
      this.cv = document.getElementById('bomberCv');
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
          if (!this._errShown) { this._errShown = true; console.error('[bomber]', e); }
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    },

    reset() { this.st = null; this._q = null; },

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
      const cols = 15, rows = 13, pad = 12;
      const cell = Math.min((w - pad * 2) / cols, (h - pad * 2) / rows);
      this.cell = cell;
      this.ox = (w - cols * cell) / 2;
      this.oy = (h - rows * cell) / 2;
    },

    /* 本地预判：按住方向后服务端每 MOVE_MS 才确认走一格，
       中间那段时间画面完全不动，手感像坏了。这里把最近的输入方向
       折算成一个小的视觉偏移（最多 0.55 格），快照一到就归零。 */
    _predict(p, now) {
      if (!p || !p.alive || !this._held) return p;
      const since = now - (this._lastMoveAt || 0);
      const k = Math.max(0, Math.min(0.55, since / 260));
      if (k <= 0) return p;
      const d = this._held;
      const dx = d === 'left' ? -k : d === 'right' ? k : 0;
      const dy = d === 'up' ? -k : d === 'down' ? k : 0;
      return Object.assign({}, p, { x: p.x + dx, y: p.y + dy });
    },

    update(s) {
      this.st = s;
      this.seat = s.you;
      this.renderHud(s);
    },

    renderHud(s) {
      const nm = s.seatNames || ['你', '对手'];
      const setTxt = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
      const setName = (id, v) => {
        const e = document.getElementById(id);
        if (!e) return;
        const b = e.querySelector('b');
        if (b) b.textContent = v; else e.textContent = v;
      };
      setName('bmChip0', s.you === 0 ? nm[0] : nm[1]);
      setName('bmChip1', s.you === 0 ? nm[1] : nm[0]);
      const sc = document.getElementById('bmScore');
      if (sc) sc.textContent = s.score[s.you] + ' : ' + s.score[1 - s.you];
      const rd = document.getElementById('bmRound');
      if (rd) rd.textContent = '第 ' + s.round + ' 局';
      const tip = document.getElementById('bomberTip');
      if (tip) {
        let txt;
        if (s.phase === 'over') txt = s.winner === s.you ? '你赢了！' : (s.winner < 0 ? '平局' : '这局输了');
        else if (!s.self.alive) txt = '被炸了 · 等下一局';
        else txt = '炸弹 ' + s.self.bombs + ' · 射程 ' + s.self.range + ' · 摇杆移动';
        tip.textContent = txt;
      }
      const bar = document.getElementById('bmTime');
      if (bar) bar.style.width = Math.max(0, Math.min(1, s.timeLeft / 90)) * 100 + '%';
      // 炸弹按钮状态
      const bb = document.getElementById('bmBombBtn');
      if (bb) {
        const live = s.bombs.filter((b) => b.owner === s.you).length;
        bb.classList.toggle('off', live >= s.self.bombs);
      }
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
      const now = performance.now();

      // 背景
      const bg = c.createLinearGradient(0, 0, 0, this.viewH);
      bg.addColorStop(0, '#141019');
      bg.addColorStop(0.55, '#0f0c13');
      bg.addColorStop(1, '#07050a');
      c.fillStyle = bg;
      c.fillRect(0, 0, this.viewW, this.viewH);

      const cols = s.cols, rows = s.rows;
      // 地面：交替明暗方格
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const dark = (x + y) % 2 === 0;
          c.fillStyle = dark ? '#1c2430' : '#182029';
          c.fillRect(X(x), Y(y), cell + 0.5, cell + 0.5);
        }
      }

      // 硬墙 / 砖块
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const v = s.map[y * cols + x];
          if (v === TILE.EMPTY) continue;
          const px = X(x), py = Y(y);
          if (v === TILE.WALL) {
            // 石墙：顶面 + 侧面 + 阴影
            const g = c.createLinearGradient(px, py, px, py + cell);
            g.addColorStop(0, '#5c6470');
            g.addColorStop(0.42, '#3e4550');
            g.addColorStop(1, '#232830');
            c.fillStyle = g;
            c.fillRect(px + 1, py + 1, cell - 2, cell - 2);
            c.strokeStyle = 'rgba(255,255,255,.10)';
            c.lineWidth = 1;
            c.strokeRect(px + 1.5, py + 1.5, cell - 3, cell - 3);
            c.fillStyle = 'rgba(0,0,0,.26)';
            c.fillRect(px + 1, py + cell - cell * 0.17, cell - 2, cell * 0.17);
          } else {
            // 砖块：暖红砖 + 砖缝
            const g = c.createLinearGradient(px, py, px, py + cell);
            g.addColorStop(0, '#a55a3c');
            g.addColorStop(0.5, '#8a452c');
            g.addColorStop(1, '#5f2c1a');
            c.fillStyle = g;
            c.fillRect(px + 1.5, py + 1.5, cell - 3, cell - 3);
            c.strokeStyle = 'rgba(30,12,6,.55)';
            c.lineWidth = 1;
            // 横缝
            c.beginPath();
            c.moveTo(px + 1.5, py + cell * 0.52);
            c.lineTo(px + cell - 1.5, py + cell * 0.52);
            c.stroke();
            // 竖缝交错
            const midY = py + cell * 0.52;
            c.beginPath();
            c.moveTo(px + cell * 0.5, py + 1.5);
            c.lineTo(px + cell * 0.5, midY);
            c.stroke();
            c.beginPath();
            c.moveTo(px + cell * 0.5, midY);
            c.lineTo(px + cell * 0.5, py + cell - 1.5);
            c.stroke();
            c.fillStyle = 'rgba(255,255,255,.10)';
            c.fillRect(px + 1.5, py + 1.5, cell - 3, Math.max(1, cell * 0.06));
          }
        }
      }

      // 道具
      for (const u of s.powerups) {
        const px = X(u.x), py = Y(u.y);
        const bob = Math.sin(now / 320 + u.x + u.y) * cell * 0.05;
        const r = cell * 0.31;
        const cx = px + cell / 2, cy = py + cell / 2 + bob;
        c.save();
        c.shadowColor = 'rgba(255,224,140,.8)';
        c.shadowBlur = cell * 0.5;
        const g = c.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
        g.addColorStop(0, '#fff8e0');
        g.addColorStop(0.55, '#ffd166');
        g.addColorStop(1, '#b07b10');
        c.fillStyle = g;
        c.beginPath(); c.arc(cx, cy, r, 0, Math.PI * 2); c.fill();
        c.restore();
        c.fillStyle = '#3a2408';
        c.font = '800 ' + Math.round(cell * 0.34) + 'px system-ui,sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(u.k === 'bomb' ? 'B' : u.k === 'range' ? 'R' : 'S', cx, cy + 1);
        c.textAlign = 'left'; c.textBaseline = 'alphabetic';
      }

      // 炸弹
      for (const b of s.bombs) {
        const px = X(b.x) + cell / 2, py = Y(b.y) + cell / 2;
        const pulse = 1 + 0.13 * Math.sin(now / (b.fuse < 700 ? 60 : 150));
        const r = cell * 0.31 * pulse;
        c.save();
        c.shadowColor = 'rgba(255,90,60,.85)';
        c.shadowBlur = cell * 0.65;
        const g = c.createRadialGradient(px - r * 0.35, py - r * 0.35, r * 0.1, px, py, r);
        g.addColorStop(0, '#6b7280');
        g.addColorStop(0.5, '#2d3340');
        g.addColorStop(1, '#0d1016');
        c.fillStyle = g;
        c.beginPath(); c.arc(px, py, r, 0, Math.PI * 2); c.fill();
        c.restore();
        // 引信火花
        c.fillStyle = b.fuse < 700 ? '#ff6a4d' : '#ffd166';
        c.beginPath();
        c.arc(px + r * 0.55, py - r * 0.72, Math.max(1.6, cell * 0.06), 0, Math.PI * 2);
        c.fill();
      }

      // 火焰
      for (const f of s.flames) {
        const px = X(f.x), py = Y(f.y);
        const k = Math.min(1, f.life / 480);
        const cx = px + cell / 2, cy = py + cell / 2;
        const grd = c.createRadialGradient(cx, cy, cell * 0.05, cx, cy, cell * 0.62);
        grd.addColorStop(0, 'rgba(255,255,235,' + (0.95 * k) + ')');
        grd.addColorStop(0.35, 'rgba(255,196,90,' + (0.85 * k) + ')');
        grd.addColorStop(0.72, 'rgba(240,96,44,' + (0.6 * k) + ')');
        grd.addColorStop(1, 'rgba(150,30,10,0)');
        c.fillStyle = grd;
        c.fillRect(px, py, cell, cell);
      }

      // 玩家（自己的位置带本地预判，按住方向时画面立刻开始动）
      const pack = [this._predict(s.self, performance.now()), s.foe];
      for (let i = 0; i < 2; i++) {
        const p = pack[i];
        if (!p) continue;
        const mine = i === 0;
        const px = X(p.x) + cell / 2, py = Y(p.y) + cell / 2;
        const bodyR = cell * 0.30;
        c.save();
        if (!p.alive) c.globalAlpha = 0.22;
        // 阴影
        c.fillStyle = 'rgba(0,0,0,.4)';
        c.beginPath();
        c.ellipse(px, py + bodyR * 0.95, bodyR * 0.95, bodyR * 0.4, 0, 0, Math.PI * 2);
        c.fill();
        // 身体
        const g = c.createRadialGradient(px - bodyR * 0.35, py - bodyR * 0.42, bodyR * 0.12, px, py, bodyR);
        if (mine) {
          g.addColorStop(0, '#b9ffe6');
          g.addColorStop(0.5, '#31d69b');
          g.addColorStop(1, '#127a55');
        } else {
          g.addColorStop(0, '#ffd8bd');
          g.addColorStop(0.5, '#ec8046');
          g.addColorStop(1, '#94401a');
        }
        c.fillStyle = g;
        c.beginPath(); c.arc(px, py, bodyR, 0, Math.PI * 2); c.fill();
        // 头（小圆）
        c.fillStyle = mine ? '#d9fff1' : '#ffe6d4';
        c.beginPath(); c.arc(px, py - bodyR * 0.42, bodyR * 0.55, 0, Math.PI * 2); c.fill();
        // 眼睛
        c.fillStyle = '#0a1410';
        const eo = bodyR * 0.2;
        c.beginPath(); c.arc(px - eo, py - bodyR * 0.5, Math.max(1.2, cell * 0.035), 0, Math.PI * 2); c.fill();
        c.beginPath(); c.arc(px + eo, py - bodyR * 0.5, Math.max(1.2, cell * 0.035), 0, Math.PI * 2); c.fill();
        // 无敌闪烁
        if (p.invuln > 0 && Math.floor(now / 110) % 2 === 0) {
          c.strokeStyle = 'rgba(255,255,255,.7)';
          c.lineWidth = 2;
          c.beginPath(); c.arc(px, py, bodyR * 1.3, 0, Math.PI * 2); c.stroke();
        }
        c.restore();
      }

      // 结算遮罩
      if (s.phase === 'over' && s.winner < 0) {
        c.fillStyle = 'rgba(6,4,10,.66)';
        c.fillRect(0, 0, this.viewW, this.viewH);
        c.fillStyle = '#e8c37a';
        c.font = '700 ' + Math.round(Math.min(32, this.viewW * 0.072)) + 'px system-ui,sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('第 ' + s.round + ' 局结束', this.viewW / 2, this.viewH / 2 - 10);
        c.fillStyle = 'rgba(230,240,250,.72)';
        c.font = '500 ' + Math.round(Math.min(16, this.viewW * 0.04)) + 'px system-ui,sans-serif';
        c.fillText(s.score[s.you] + ' : ' + s.score[1 - s.you], this.viewW / 2, this.viewH / 2 + 24);
        c.textAlign = 'left'; c.textBaseline = 'alphabetic';
      }
    },

    _bind() {
      const screen = () => document.getElementById('bomberScreen');
      const send = (d) => { if (this.st && this.st.phase === 'playing') this.onSend({ t: 'move', d }); };

      // 摇杆：按下持续朝该方向走
      const pad = document.getElementById('bmPad');
      if (pad) {
        const at = (ev) => {
          const r = pad.getBoundingClientRect();
          const p = pickTouch(ev);
          const dx = p.clientX - (r.left + r.width / 2);
          const dy = p.clientY - (r.top + r.height / 2);
          if (Math.hypot(dx, dy) < r.width * 0.14) return null;
          return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up');
        };
        const onMove = (ev) => {
          ev.preventDefault();
          const d = at(ev);
          if (!d) return;
          if (d !== this._held || performance.now() - this._lastMoveAt > 90) {
            this._held = d;
            this._lastMoveAt = performance.now();
            send(d);
          }
        };
        pad.addEventListener('touchstart', onMove, { passive: false });
        pad.addEventListener('touchmove', onMove, { passive: false });
        pad.addEventListener('touchend', () => { this._held = null; });
        pad.addEventListener('mousedown', onMove);
        pad.addEventListener('mousemove', (ev) => { if (ev.buttons & 1) onMove(ev); });
        pad.addEventListener('mouseup', () => { this._held = null; });
        pad.addEventListener('mouseleave', () => { this._held = null; });
      }

      const bombBtn = document.getElementById('bmBombBtn');
      if (bombBtn) {
        const put = (ev) => {
          ev.preventDefault();
          if (this.st && this.st.phase === 'playing') this.onSend({ t: 'bomb' });
        };
        bombBtn.addEventListener('touchstart', put, { passive: false });
        bombBtn.addEventListener('mousedown', put);
      }

      // 键盘
      window.addEventListener('keydown', (e) => {
        const map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right' };
        if (!screen().classList.contains('active')) return;
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          if (this.st && this.st.phase === 'playing') this.onSend({ t: 'bomb' });
          return;
        }
        const dir = map[e.key];
        if (!dir) return;
        e.preventDefault();
        send(dir);
      });
    },
  };

  window.BOMBERUI = UI;
})();
