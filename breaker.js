/* 触摸坐标取值：touchend/touchcancel 时 ev.touches 是【空】TouchList（仍是 truthy），
   直接写 ev.touches ? ev.touches[0] : ... 会拿到 undefined 并在读 .clientX 时抛 TypeError，
   表现为「要点两下」甚至点了没反应。必须判 .length。 */
function pickTouch(ev) {
  if (ev.touches && ev.touches.length) return ev.touches[0];
  if (ev.changedTouches && ev.changedTouches.length) return ev.changedTouches[0];
  return ev;
}
/* 打砖块竞速：window.BREAKERUI
   上下分屏：自己的场在上，对手的场在下（缩小、半透明、只读） */
(function () {
  'use strict';

  const UI = {
    cv: null, ctx: null,
    st: null, seat: 0, onSend: null,
    dpr: 1,
    _ro: null, _errShown: false,
    _dragging: false,
    _rect: null,

    init(send) {
      this.cv = document.getElementById('breakerCv');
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
          if (!this._errShown) { this._errShown = true; console.error('[breaker]', e); }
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
      // 竖屏：自己的场大，对手的场在上方小窗
      const vert = h > w * 0.95;
      this.vert = vert;
      const pad = 10;
      if (vert) {
        const foeH = Math.round(h * 0.20);
        this.mine = { x: pad, y: foeH + pad, w: w - pad * 2, h: h - foeH - pad * 2 };
        this.foe = { x: pad, y: pad, w: w - pad * 2, h: foeH - pad };
      } else {
        const halfW = (w - pad * 3) / 2;
        this.mine = { x: pad, y: pad, w: halfW, h: h - pad * 2 };
        this.foe = { x: pad * 2 + halfW, y: pad, w: halfW, h: h - pad * 2 };
      }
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
      setName('bkChip0', s.you === 0 ? nm[0] : nm[1]);
      setName('bkChip1', s.you === 0 ? nm[1] : nm[0]);
      const sc = document.getElementById('bkScore');
      if (sc) sc.textContent = s.score[s.you] + ' : ' + s.score[1 - s.you];
      const rd = document.getElementById('bkRound');
      if (rd) rd.textContent = '第 ' + s.round + ' 局';
      const tip = document.getElementById('breakerTip');
      if (tip) {
        let txt;
        if (s.phase === 'over') txt = s.winner === s.you ? '你赢了！' : (s.winner < 0 ? '平局' : '这局输了');
        else if (s.self.ball.stuck) txt = '球在你板上 · 点一下发球';
        else txt = '剩下 ' + (s.self.total - s.self.cleared) + ' 块 · 命 ' + s.self.lives + ' · 拖动底部控板';
        tip.textContent = txt;
      }
      const bar = document.getElementById('bkTime');
      if (bar) bar.style.width = Math.max(0, Math.min(1, s.timeLeft / 90)) * 100 + '%';
      const me = document.getElementById('bkMine');
      if (me) me.textContent = s.self.cleared + '/' + s.self.total;
      const fe = document.getElementById('bkFoe');
      if (fe) fe.textContent = s.foe.cleared + '/' + s.foe.total;
    },

    _frameOnce() {
      if (!this.cv) return;
      const s = this.st;
      const c = this.ctx, d = this.dpr;
      c.setTransform(d, 0, 0, d, 0, 0);
      c.clearRect(0, 0, this.viewW || 1, this.viewH || 1);
      if (!s || !this.mine) return;

      const bg = c.createLinearGradient(0, 0, 0, this.viewH);
      bg.addColorStop(0, '#0b1220');
      bg.addColorStop(0.6, '#080d16');
      bg.addColorStop(1, '#05080e');
      c.fillStyle = bg;
      c.fillRect(0, 0, this.viewW, this.viewH);

      // 对手小窗
      this._field(c, s.foe, this.foe, false, s);
      // 自己的场
      this._field(c, s.self, this.mine, true, s);

      if (s.phase === 'over' && s.winner < 0) {
        c.fillStyle = 'rgba(4,8,14,.68)';
        c.fillRect(0, 0, this.viewW, this.viewH);
        c.fillStyle = '#e8c37a';
        c.font = '700 ' + Math.round(Math.min(32, this.viewW * 0.07)) + 'px system-ui,sans-serif';
        c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('第 ' + s.round + ' 局结束', this.viewW / 2, this.viewH / 2 - 8);
        c.fillStyle = 'rgba(230,240,250,.7)';
        c.font = '500 ' + Math.round(Math.min(15, this.viewW * 0.038)) + 'px system-ui,sans-serif';
        c.fillText(s.self.cleared + ' : ' + s.foe.cleared, this.viewW / 2, this.viewH / 2 + 24);
        c.textAlign = 'left'; c.textBaseline = 'alphabetic';
      }
    },

    /** 画一个场：砖墙 + 球 + 板（归一化 0..1 → 像素） */
    _field(c, f, R, isMine, s) {
      const X = (u) => R.x + u * R.w;
      const Y = (v) => R.y + v * R.h;
      const SX = (v) => v * R.w;
      const SY = (v) => v * R.h;
      const now = performance.now();

      c.save();
      if (!isMine) c.globalAlpha = 0.62;
      // 场地底
      c.beginPath();
      this._rr(c, R.x, R.y, R.w, R.h, isMine ? 12 : 9);
      c.clip();
      const g = c.createLinearGradient(0, R.y, 0, R.y + R.h);
      g.addColorStop(0, isMine ? '#11182a' : '#0c1120');
      g.addColorStop(1, isMine ? '#070b14' : '#050810');
      c.fillStyle = g;
      c.fillRect(R.x, R.y, R.w, R.h);

      // 网格线（轻）
      c.strokeStyle = 'rgba(120,160,220,.05)';
      c.lineWidth = 1;
      for (let i = 1; i < 6; i++) {
        const y = R.y + (R.h / 6) * i;
        c.beginPath(); c.moveTo(R.x, y); c.lineTo(R.x + R.w, y); c.stroke();
      }

      // 砖块：按行上色（越上越贵）
      const rowColors = [
        ['#ff8fa3', '#c9184a'],
        ['#ffd6a5', '#e8871e'],
        ['#b8f2a0', '#2e9e3e'],
        ['#a5d8ff', '#1c6fb8'],
        ['#d0bfff', '#6b3fc9'],
      ];
      for (const br of f.bricks) {
        const [bx, by, bw, bh, score] = br;
        const row = Math.max(0, Math.min(4, 5 - score));
        const [c1, c2] = rowColors[row];
        const px = X(bx), py = Y(by), pw = SX(bw), ph = SY(bh);
        const grd = c.createLinearGradient(px, py, px, py + ph);
        grd.addColorStop(0, c1);
        grd.addColorStop(1, c2);
        c.fillStyle = grd;
        this._rr(c, px, py, pw, ph, Math.min(3, ph / 2.2));
        c.fill();
        // 顶部高光
        c.fillStyle = 'rgba(255,255,255,.28)';
        c.fillRect(px + 1, py + 1, pw - 2, Math.max(1, ph * 0.16));
      }

      // 球
      if (f.ball) {
        const bx = X(f.ball.x), by = Y(f.ball.y);
        const br = Math.max(2.6, SX(0.021));
        c.save();
        c.shadowColor = isMine ? 'rgba(126,240,194,.9)' : 'rgba(255,180,120,.8)';
        c.shadowBlur = br * 3;
        const bg2 = c.createRadialGradient(bx - br * 0.35, by - br * 0.35, br * 0.1, bx, by, br);
        bg2.addColorStop(0, '#ffffff');
        bg2.addColorStop(0.6, isMine ? '#9cffe0' : '#ffd0a8');
        bg2.addColorStop(1, isMine ? '#25a97c' : '#a05a24');
        c.fillStyle = bg2;
        c.beginPath(); c.arc(bx, by, br, 0, Math.PI * 2); c.fill();
        c.restore();
        // 球贴板时的提示环
        if (f.ball.stuck && isMine) {
          const pr = br * (2.4 + 0.35 * Math.sin(now / 220));
          c.strokeStyle = 'rgba(126,240,194,.55)';
          c.lineWidth = 1.6;
          c.beginPath(); c.arc(bx, by, pr, 0, Math.PI * 2); c.stroke();
        }
      }

      // 板
      const px = X(f.paddleX - 0.1175), pw = SX(0.235);
      const py = Y(0.955), ph = Math.max(3, SY(0.030));
      const pg = c.createLinearGradient(px, py, px, py + ph);
      if (isMine) {
        pg.addColorStop(0, '#a9ffe0');
        pg.addColorStop(0.5, '#35d29b');
        pg.addColorStop(1, '#0e6b4c');
      } else {
        pg.addColorStop(0, '#ffd9bd');
        pg.addColorStop(0.5, '#e2833f');
        pg.addColorStop(1, '#8a4418');
      }
      c.save();
      c.shadowColor = isMine ? 'rgba(53,210,155,.7)' : 'rgba(226,131,63,.55)';
      c.shadowBlur = ph * 1.1;
      c.fillStyle = pg;
      this._rr(c, px, py, pw, ph, ph / 2);
      c.fill();
      c.restore();

      // 命数圆点
      if (isMine) {
        for (let i = 0; i < f.lives; i++) {
          c.fillStyle = 'rgba(126,240,194,.85)';
          c.beginPath();
          c.arc(R.x + 12 + i * 13, R.y + R.h - 13, 4, 0, Math.PI * 2);
          c.fill();
        }
      }
      c.restore();

      // 边框
      c.strokeStyle = isMine ? 'rgba(79,220,174,.34)' : 'rgba(255,255,255,.10)';
      c.lineWidth = isMine ? 1.6 : 1;
      c.beginPath();
      this._rr(c, R.x, R.y, R.w, R.h, isMine ? 12 : 9);
      c.stroke();
    },

    _rr(c, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      c.beginPath();
      c.moveTo(x + r, y);
      c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r);
      c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r);
      c.closePath();
    },

    /** 屏幕坐标 → 归一化板位置 */
    _toU(clientX) {
      const r = this.cv.getBoundingClientRect();
      const x = clientX - r.left;
      const R = this.mine;
      return Math.max(0, Math.min(1, (x - R.x) / R.w));
    },

    _bind() {
      const el = this.cv;
      /* 本地即时跟手：拖动先改自己的 paddleX，不等服务端回包。
         否则一次网络往返（几十毫秒）+ 一个快照周期，手指和板子明显不同步。 */
      const move = (ev) => {
        if (!this.st || this.st.phase !== 'playing') return;
        const p = pickTouch(ev);
        const u = this._toU(p.clientX);
        this.aim = u;
        if (this.st.self) this.st.self.paddleX = Math.max(0.1175, Math.min(1 - 0.1175, u));
        this.onSend({ t: 'paddle', x: u });
      };
      // 触摸：整个下半个画布都能拖板
      el.addEventListener('touchstart', (e) => {
        e.preventDefault();
        this._dragging = true;
        move(e);
        if (this.st && this.st.self.ball.stuck) this.onSend({ t: 'serve' });
      }, { passive: false });
      el.addEventListener('touchmove', (e) => {
        e.preventDefault();
        if (this._dragging) move(e);
      }, { passive: false });
      el.addEventListener('touchend', () => { this._dragging = false; });

      el.addEventListener('mousedown', (e) => {
        this._dragging = true;
        move(e);
        if (this.st && this.st.self.ball.stuck) this.onSend({ t: 'serve' });
      });
      window.addEventListener('mousemove', (e) => {
        if (!this._dragging) return;
        const r = el.getBoundingClientRect();
        if (e.clientX < r.left - 40 || e.clientX > r.right + 40) return;
        move(e);
      });
      window.addEventListener('mouseup', () => { this._dragging = false; });

      // 键盘：左右微调 + 空格发球
      window.addEventListener('keydown', (e) => {
        const scr = document.getElementById('breakerScreen');
        if (!scr || !scr.classList.contains('active')) return;
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          if (this.st && this.st.self.ball.stuck) this.onSend({ t: 'serve' });
          return;
        }
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        if (!this.st) return;
        const cur = this.aim != null ? this.aim : 0.5;
        this.aim = Math.max(0.12, Math.min(0.88, cur + (e.key === 'ArrowLeft' ? -0.07 : 0.07)));
        this.onSend({ t: 'paddle', x: this.aim });
      });
    },
  };

  window.BREAKERUI = UI;
})();
