'use strict';
/* 触摸坐标取值：touchend/touchcancel 时 ev.touches 是【空】TouchList（仍是 truthy），
   直接写 ev.touches ? ev.touches[0] : ... 会拿到 undefined 并在读 .clientX 时抛 TypeError，
   表现为「要点两下」甚至点了没反应。必须判 .length。 */
function pickTouch(ev) {
  if (ev.touches && ev.touches.length) return ev.touches[0];
  if (ev.changedTouches && ev.changedTouches.length) return ev.changedTouches[0];
  return ev;
}

/* 四子棋前端渲染：Canvas 蓝色立体棋盘 + 坠落动画
   交互：点一列落子；自己回合显示列高亮 + 悬停幽灵棋子 */
(function () {
  const COLS = 7;
  const ROWS = 6;

  function sfx(n) { try { window.SFX && SFX.sfx(n); } catch (e) {} }

  const UI = {
    cv: null, ctx: null, st: null, seat: 0, onSend: null,
    dpr: 1, cell: 0, ox: 0, oy: 0, viewW: 0, viewH: 0,
    bw: 0, bh: 0,
    hoverCol: -1,
    _anim: [],
    _pending: null,
    _winLine: null,
    _winT: 0,

    init(send) {
      this.onSend = send;
      this.cv = document.getElementById('c4Cv');
      if (!this.cv) return;
      this.ctx = this.cv.getContext('2d');
      this._bind();
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.cv.parentElement);
      this.resize();
      requestAnimationFrame((t) => this.frame(t));
    },

    reset() {
      this.st = null;
      this._anim = [];
      this._pending = null;
      this.hoverCol = -1;
      this._winLine = null;
      const tip = document.getElementById('c4Tip');
      if (tip) tip.textContent = '等待开局…';
    },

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

      const padX = Math.max(8, Math.round(w * 0.02));
      const padY = Math.max(8, Math.round(h * 0.02));
      const availW = w - padX * 2, availH = h - padY * 2;
      const cell = Math.min(availW / COLS, availH / ROWS);
      this.cell = cell;
      this.bw = cell * COLS;
      this.bh = cell * ROWS;
      this.ox = (w - this.bw) / 2;
      this.oy = (h - this.bh) / 2;
    },

    hitCol(sx, sy) {
      if (!this.cell) return -1;
      const cx = (sx - this.ox) / this.cell;
      const cy = (sy - this.oy) / this.cell;
      if (cy < 0 || cy > ROWS || cx < 0 || cx >= COLS) return -1;
      return Math.floor(cx);
    },

    _myTurn() {
      const s = this.st;
      if (!s || s.phase !== 'playing') return false;
      return s.turnSeat === this.seat || (s.turnSeat == null && s.turn === s.yourColor);
    },

    _droppable(col) {
      const s = this.st;
      if (!s || col < 0) return false;
      return (s.drops || []).indexOf(col) >= 0;
    },

    _bind() {
      const cv = this.cv;
      const local = (ev) => {
        const r = cv.getBoundingClientRect();
        const p = pickTouch(ev);
        return { x: p.clientX - r.left, y: p.clientY - r.top };
      };

      cv.addEventListener('mousemove', (ev) => {
        if (!this._myTurn()) { this.hoverCol = -1; return; }
        const p = local(ev);
        const col = this.hitCol(p.x, p.y);
        this.hoverCol = this._droppable(col) ? col : -1;
      });
      cv.addEventListener('mouseleave', () => { this.hoverCol = -1; });

      let downAt = 0, downPos = null;
      cv.addEventListener('mousedown', (ev) => { downAt = Date.now(); downPos = local(ev); });

      const commit = (ev) => {
        if (!this._myTurn()) return;
        const p = local(ev);
        const col = this.hitCol(p.x, p.y);
        if (col < 0 || !this._droppable(col)) return;
        this.hoverCol = -1;
        this._pending = col;
        sfx('tap');
        this.onSend({ t: 'place', x: col, y: 0 });
      };

      cv.addEventListener('mouseup', (ev) => {
        if (Date.now() - downAt > 700) return;
        const p = local(ev);
        if (downPos && Math.hypot(p.x - downPos.x, p.y - downPos.y) > 18) return;
        commit(ev);
      });

      cv.addEventListener('touchstart', (ev) => {
        if (!this._myTurn()) return;
        ev.preventDefault();
        const p = local(ev);
        const col = this.hitCol(p.x, p.y);
        this.hoverCol = this._droppable(col) ? col : -1;
      }, { passive: false });

      cv.addEventListener('touchend', (ev) => {
        ev.preventDefault();
        this.hoverCol = -1;
        commit(ev);
      }, { passive: false });
      cv.addEventListener('touchcancel', () => { this.hoverCol = -1; });
    },

    update(s) {
      const prev = this.st;
      this.st = s;
      this.seat = s.you;
      this._pending = null;

      const lm = s.lastMove;
      if (lm && s.moveCount > (prev ? prev.moveCount : 0)) {
        this._anim.push({ x: lm.x, y: lm.y, p: lm.p, t0: 0 });
        if (lm.seat !== s.you) sfx('cue');
      }
      if (s.winLine && (!prev || !prev.winLine)) {
        this._winLine = s.winLine;
        this._winT = 0;
        sfx('win');
      }
      if (!s.winLine) this._winLine = null;

      this.renderHud(s);
    },

    renderHud(s) {
      const nm = s.seatNames || ['红方', '黄方'];
      const chip0 = document.getElementById('c4Chip0');
      const chip1 = document.getElementById('c4Chip1');
      const tip = document.getElementById('c4Tip');

      const fill = (el, name, isBot, active, color) => {
        if (!el) return;
        el.classList.toggle('turn', active);
        el.classList.toggle('bot', !!isBot);
        const b = el.querySelector('b');
        if (b) b.textContent = name;
        const i = el.querySelector('i');
        if (i) i.textContent = (color === 1 ? '红' : '黄') + (color === 1 ? ' · 先手' : ' · 后手');
      };

      fill(chip0, nm[0], (s.isBot || [])[0], s.phase === 'playing' && s.turn === 1, 1);
      fill(chip1, nm[1], (s.isBot || [])[1], s.phase === 'playing' && s.turn === 2, 2);

      if (!tip) return;
      if (s.phase === 'over') {
        if (s.winner === -2) tip.textContent = '平局，棋盘满了';
        else if (s.winner === s.you) tip.textContent = '你赢了！四子连线';
        else if (s.winner < 0) tip.textContent = '机器人赢了';
        else tip.textContent = (nm[s.winner] || '对手') + ' 赢了';
      } else if (s.turnSeat === s.you) {
        tip.textContent = '轮到你 · 点一列落子';
      } else {
        tip.textContent = (nm[s.turnSeat] || '对手') + ' 思考中…';
      }
    },

    applyHint() {},

    // 渲染异常不能打断 rAF 链，否则画面永远冻在崩溃前那一帧。
    frame(now) {
      const t = now || performance.now();
      // 不可见就不画：九个 canvas 全在后台空转会把整页帧率拖垮
      if (!this.cv || !this.cv.offsetParent) { requestAnimationFrame((tt) => this.frame(tt)); return; }
      try {
        if (this.st) this.draw(this.st, t);
        else this.drawEmpty();
      } catch (e) {
        if (!this._errShown) { this._errShown = true; console.error('[c4.draw]', e); }
      }
      requestAnimationFrame((tt) => this.frame(tt));
    },

    drawEmpty() {
      const c = this.ctx;
      if (!c) return;
      const d = this.dpr;
      c.setTransform(d, 0, 0, d, 0, 0);
      c.clearRect(0, 0, this.viewW, this.viewH);
    },

    /* 乐观落子：点下去立刻画出自己的子，不等服务端回包。
       否则一次网络往返内画面毫无反馈，用户会以为没点上而再点第二次。
       服务端快照到达时 _pending 会被清掉，以官方棋盘为准。 */
    _applyPending(s) {
      const p = this._pending;
      if (!s || !p || !s.board) return s;
      // 四子棋 _pending 里存的是列号（x），重力落点要自己算：从底往上找第一个空位
      const col = p.x;
      let row = -1;
      for (let y = s.rows - 1; y >= 0; y--) {
        if (!s.board[y * COLS + col]) { row = y; break; }
      }
      if (row < 0) return s;
      const i = row * COLS + col;
      if (s.board[i]) return s;
      const board = s.board.slice();
      board[i] = 1;
      return Object.assign({}, s, { board: board });
    },
    draw(s, now) {
      s = this._applyPending(s);
      const c = this.ctx;
      if (!c) return;
      const d = this.dpr;
      c.setTransform(d, 0, 0, d, 0, 0);
      c.clearRect(0, 0, this.viewW, this.viewH);

      const cell = this.cell, ox = this.ox, oy = this.oy;
      const bw = this.bw, bh = this.bh;
      const r = cell * 0.40;
      const X = (x) => ox + x * cell + cell / 2;
      const Y = (y) => oy + y * cell + cell / 2;

      /* ---- 底板 ---- */
      const rr = Math.max(10, cell * 0.22);
      c.save();
      c.shadowColor = 'rgba(0,0,0,0.55)';
      c.shadowBlur = cell * 0.30;
      c.shadowOffsetY = cell * 0.10;
      const bg = c.createLinearGradient(ox, oy, ox + bw, oy + bh);
      bg.addColorStop(0, '#2f6fd0');
      bg.addColorStop(0.42, '#2457ab');
      bg.addColorStop(1, '#173a7a');
      c.fillStyle = bg;
      roundRect(c, ox, oy, bw, bh, rr);
      c.fill();
      c.restore();

      /* ---- 板面高光 + 内阴影 ---- */
      c.save();
      roundRect(c, ox, oy, bw, bh, rr);
      c.clip();
      const hl = c.createLinearGradient(ox, oy, ox, oy + bh * 0.55);
      hl.addColorStop(0, 'rgba(255,255,255,0.20)');
      hl.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = hl;
      c.fillRect(ox, oy, bw, bh * 0.55);
      const vg = c.createRadialGradient(ox + bw / 2, oy + bh / 2, bh * 0.16,
        ox + bw / 2, oy + bh / 2, bh * 0.86);
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, 'rgba(0,10,40,0.34)');
      c.fillStyle = vg;
      c.fillRect(ox, oy, bw, bh);
      c.restore();

      /* ---- 孔洞 ---- */
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const cx = X(x), cy = Y(y);
          const hg = c.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.2, cx, cy, r * 1.06);
          hg.addColorStop(0, 'rgba(0,0,0,0.10)');
          hg.addColorStop(0.72, 'rgba(4,12,32,0.52)');
          hg.addColorStop(1, 'rgba(10,26,58,0.86)');
          c.beginPath();
          c.arc(cx, cy, r * 1.06, 0, Math.PI * 2);
          c.fillStyle = hg;
          c.fill();
        }
      }

      /* ---- 棋子 ---- */
      for (let y = 0; y < ROWS; y++) {
        for (let x = 0; x < COLS; x++) {
          const v = s.board[y * COLS + x];
          if (!v) continue;
          let skip = false;
          for (let k = 0; k < this._anim.length; k++) {
            if (this._anim[k].x === x && this._anim[k].y === y) skip = true;
          }
          if (skip) continue;
          disc(c, X(x), Y(y), r, v);
        }
      }

      /* ---- 坠落动画 ---- */
      for (let i = this._anim.length - 1; i >= 0; i--) {
        const a = this._anim[i];
        if (!a.t0) a.t0 = now;
        const k = Math.min(1, (now - a.t0) / 240);
        const e = k * k;
        const startY = oy + cell / 2 - cell * 0.9;
        const endY = Y(a.y);
        const cy = startY + (endY - startY) * e;
        if (k >= 1) {
          disc(c, X(a.x), endY, r, a.p);
          this._anim.splice(i, 1);
          continue;
        }
        c.save();
        c.globalAlpha = 0.55 + 0.45 * k;
        disc(c, X(a.x), cy, r, a.p);
        c.restore();
      }

      /* ---- 最后一手标记 ---- */
      const lm = s.lastMove;
      if (lm && s.phase === 'playing') {
        c.beginPath();
        const tx = X(lm.x), ty = Y(lm.y) - r * 1.30;
        c.moveTo(tx, ty + cell * 0.10);
        c.lineTo(tx - cell * 0.11, ty);
        c.lineTo(tx + cell * 0.11, ty);
        c.closePath();
        c.fillStyle = 'rgba(255,255,255,0.85)';
        c.fill();
      }

      /* ---- 胜利四连高亮 ---- */
      if (this._winLine) {
        if (!this._winT) this._winT = now;
        const pulse = 0.55 + 0.45 * Math.sin((now - this._winT) / 260);
        c.save();
        c.strokeStyle = 'rgba(255,242,190,' + (0.60 + pulse * 0.40) + ')';
        c.lineWidth = Math.max(2.6, cell * 0.10);
        c.shadowColor = 'rgba(255,225,120,0.9)';
        c.shadowBlur = cell * 0.42;
        c.lineCap = 'round';
        for (let i = 0; i < this._winLine.length; i++) {
          const wx = this._winLine[i][0], wy = this._winLine[i][1];
          c.beginPath();
          c.arc(X(wx), Y(wy), r * 1.02, 0, Math.PI * 2);
          c.stroke();
        }
        c.restore();
      }

      /* ---- 准星列 + 幽灵棋子 ---- */
      if (this._myTurn() && this.hoverCol >= 0) {
        const col = this.hoverCol;
        c.save();
        c.fillStyle = 'rgba(255,255,255,0.09)';
        roundRect(c, ox + col * cell, oy, cell, bh, cell * 0.16);
        c.fill();
        c.restore();
        let ry = -1;
        for (let y = ROWS - 1; y >= 0; y--) {
          if (s.board[y * COLS + col] === 0) { ry = y; break; }
        }
        if (ry >= 0) {
          c.save();
          c.globalAlpha = 0.45;
          disc(c, X(col), Y(ry), r, s.yourColor || 1);
          c.restore();
        }
      }
    },
  };

  /** 画一颗棋子 */
  function disc(c, cx, cy, r, p) {
    c.beginPath();
    c.ellipse(cx + r * 0.10, cy + r * 0.16, r * 0.98, r * 0.94, 0, 0, Math.PI * 2);
    c.fillStyle = 'rgba(0,8,26,0.42)';
    c.fill();

    const g = c.createRadialGradient(cx - r * 0.32, cy - r * 0.36, r * 0.10, cx, cy, r * 1.02);
    if (p === 1) {
      g.addColorStop(0, '#ff8a72');
      g.addColorStop(0.34, '#e8442c');
      g.addColorStop(0.74, '#b81f10');
      g.addColorStop(1, '#7a0f05');
    } else {
      g.addColorStop(0, '#fff3b0');
      g.addColorStop(0.34, '#f7ce3e');
      g.addColorStop(0.74, '#d9a316');
      g.addColorStop(1, '#9c6f06');
    }
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fillStyle = g;
    c.fill();

    c.beginPath();
    c.arc(cx, cy, r * 0.80, 0, Math.PI * 2);
    c.strokeStyle = p === 1 ? 'rgba(120,12,2,0.35)' : 'rgba(140,95,4,0.32)';
    c.lineWidth = Math.max(1, r * 0.12);
    c.stroke();

    c.beginPath();
    c.ellipse(cx - r * 0.30, cy - r * 0.36, r * 0.28, r * 0.20, -0.6, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255,255,255,0.62)';
    c.fill();

    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.strokeStyle = 'rgba(0,0,0,0.32)';
    c.lineWidth = Math.max(0.7, r * 0.06);
    c.stroke();
  }

  function roundRect(c, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    c.beginPath();
    c.moveTo(x + rr, y);
    c.arcTo(x + w, y, x + w, y + h, rr);
    c.arcTo(x + w, y + h, x, y + h, rr);
    c.arcTo(x, y + h, x, y, rr);
    c.arcTo(x, y, x + w, y, rr);
    c.closePath();
  }

  window.C4UI = UI;
})();
