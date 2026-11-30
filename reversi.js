'use strict';
/* 触摸坐标取值：touchend/touchcancel 时 ev.touches 是【空】TouchList（仍是 truthy），
   直接写 ev.touches ? ev.touches[0] : ... 会拿到 undefined 并在读 .clientX 时抛 TypeError，
   表现为「要点两下」甚至点了没反应。必须判 .length。 */
function pickTouch(ev) {
  if (ev.touches && ev.touches.length) return ev.touches[0];
  if (ev.changedTouches && ev.changedTouches.length) return ev.changedTouches[0];
  return ev;
}

/* 翻转棋前端：8x8 棋盘 + 翻子动画 + 合法点提示 */
(function () {
  const SIZE = 8;
  function sfx(n) { try { window.SFX && SFX.sfx(n); } catch (e) {} }

  const UI = {
    cv: null, ctx: null, st: null, seat: 0, onSend: null,
    dpr: 1, pad: 0, cell: 0, ox: 0, oy: 0, viewW: 0, viewH: 0,
    hover: null,
    _flips: [],        // 正在翻的棋子 [{x,y,from,to,t0}]
    _drop: null,       // 落子动画
    _prevBoard: null,

    init(send) {
      this.onSend = send;
      this.cv = document.getElementById('reversiCv');
      this.ctx = this.cv.getContext('2d');
      this._bind();
      this._ro = new ResizeObserver(() => this.resize());
      this._ro.observe(this.cv.parentElement);
      this.resize();
      requestAnimationFrame((t) => this.frame(t));
    },

    reset() {
      this.st = null;
      this._flips = [];
      this._drop = null;
      this._prevBoard = null;
      this.hover = null;
      const tip = document.getElementById('rvTip');
      if (tip) tip.textContent = '等待开局…';
    },

    resize() {
      const box = this.cv.parentElement;
      const w = box.clientWidth, h = box.clientHeight;
      if (!w || !h) return;
      this.dpr = Math.min(2.5, window.devicePixelRatio || 1);
      this.cv.width = Math.round(w * this.dpr);
      this.cv.height = Math.round(h * this.dpr);
      this.cv.style.width = w + 'px';
      this.cv.style.height = h + 'px';
      this.viewW = w; this.viewH = h;

      const side = Math.min(w, h);
      const pad = Math.max(12, Math.round(side * 0.045));
      this.pad = pad;
      this.boardSide = side - pad * 2;
      this.cell = this.boardSide / SIZE;
      this.ox = (w - side) / 2 + pad;
      this.oy = (h - side) / 2 + pad;
    },

    hit(sx, sy) {
      if (!this.cell) return null;
      const gx = Math.floor((sx - this.ox) / this.cell);
      const gy = Math.floor((sy - this.oy) / this.cell);
      if (gx < 0 || gy < 0 || gx >= SIZE || gy >= SIZE) return null;
      return { x: gx, y: gy };
    },

    _legal() {
      const s = this.st;
      if (!s) return [];
      // 优先用「本人」的合法点；服务端 legal 是当前行动方的
      if (s.legalMine && s.legalMine.length) return s.legalMine;
      if (s.turnSeat === this.seat) return s.legal || [];
      return s.legalMine || [];
    },

    _isLegal(x, y) {
      return this._legal().some(m => m.x === x && m.y === y);
    },

    _myTurn() {
      const s = this.st;
      if (!s || s.phase !== 'playing') return false;
      return s.turnSeat === this.seat || (s.turnSeat == null && s.turn === s.yourColor);
    },

    _bind() {
      const cv = this.cv;
      const local = (ev) => {
        const r = cv.getBoundingClientRect();
        const p = pickTouch(ev);
        return { x: p.clientX - r.left, y: p.clientY - r.top };
      };

      cv.addEventListener('mousemove', (ev) => {
        if (!this._myTurn()) { this.hover = null; return; }
        const p = local(ev);
        const c = this.hit(p.x, p.y);
        this.hover = (c && this._isLegal(c.x, c.y)) ? c : null;
      });
      cv.addEventListener('mouseleave', () => { this.hover = null; });

      let downAt = 0, downPos = null;
      cv.addEventListener('mousedown', (ev) => { downAt = Date.now(); downPos = local(ev); });

      const commit = (ev) => {
        if (!this._myTurn()) return;
        const p = local(ev);
        const c = this.hit(p.x, p.y);
        if (!c || !this._isLegal(c.x, c.y)) return;
        this.hover = null;
        this._pending = { x: c.x, y: c.y };
        sfx('tap');
        this.onSend({ t: 'place', x: c.x, y: c.y });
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
        const c = this.hit(p.x, p.y);
        this.hover = (c && this._isLegal(c.x, c.y)) ? c : null;
      }, { passive: false });
      cv.addEventListener('touchend', (ev) => {
        ev.preventDefault();
        this.hover = null;
        commit(ev);
      }, { passive: false });
      cv.addEventListener('touchcancel', () => { this.hover = null; });
    },

    update(s) {
      const prev = this.st;
      this.st = s;
      this._pending = null;   // 官方快照到了，乐观子让位

      // 比对前后棋盘，找出被翻的棋子做动画
      if (prev && prev.board && s.board) {
        const flips = [];
        let placed = null;
        for (let i = 0; i < s.board.length; i++) {
          const a = prev.board[i], b = s.board[i];
          if (a !== b) {
            const x = i % SIZE, y = Math.floor(i / SIZE);
            if (a === 0) placed = { x, y, p: b };
            else flips.push({ x, y, from: a, to: b });
          }
        }
        if (flips.length) {
          const t0 = performance.now();
          for (const f of flips) f.t0 = t0;
          this._flips = this._flips.concat(flips);
          this._drop = placed ? Object.assign(placed, { t0 }) : null;
          sfx('pocket');
        }
      }

      if (s.fx) {
        for (const f of s.fx) {
          if (f.k === 'pass') {
            const nm = s.seatNames || [];
            const seatName = f.seat === s.you ? '你' : (nm[f.seat] || '对手');
            const tip = document.getElementById('rvTip');
            if (tip && s.phase === 'playing') tip.textContent = seatName + ' 没有位置可下，自动跳过';
          }
        }
      }

      if (!prev || prev.phase !== 'over') {
        if (s.phase === 'over') sfx(s.winner === s.you ? 'win' : 'lose');
      }

      this.renderHud(s);
    },

    renderHud(s) {
      const nm = s.seatNames || ['黑方', '白方'];
      const c0 = document.getElementById('rvChip0');
      const c1 = document.getElementById('rvChip1');
      const tip = document.getElementById('rvTip');
      const c = s.counts || { black: 0, white: 0 };
      const bSeat = 0, wSeat = 1;

      const fill = (el, name, isBot, active, cnt, isBlack) => {
        if (!el) return;
        el.classList.toggle('turn', active);
        const b = el.querySelector('b');
        if (b) b.textContent = name;
        const i = el.querySelector('i');
        if (i) i.textContent = (isBlack ? '黑' : '白') + ' ' + cnt + ' 子';
        el.classList.toggle('bot', !!isBot);
      };
      const turnColor = s.turn;
      fill(c0, nm[bSeat], (s.isBot || [])[bSeat], s.phase === 'playing' && turnColor === 1, c.black, true);
      fill(c1, nm[wSeat], (s.isBot || [])[wSeat], s.phase === 'playing' && turnColor === 2, c.white, false);

      // 计数条
      const bar = document.getElementById('rvBar');
      if (bar) {
        const total = c.black + c.white || 1;
        bar.style.setProperty('--black', (c.black / total * 100).toFixed(1) + '%');
      }

      if (!tip) return;
      if (s.phase === 'over') {
        const youWin = s.winner === s.you;
        const tie = c.black === c.white;
        if (tie) tip.textContent = '平局 ' + c.black + ':' + c.white;
        else if (youWin) tip.textContent = '你赢了 ' + (s.yourColor === 1 ? c.black : c.white) + ':' + (s.yourColor === 1 ? c.white : c.black);
        else if (s.winner < 0) tip.textContent = '机器人赢了';
        else tip.textContent = (nm[s.winner] || '对手') + ' 赢了';
      } else if (s.turnSeat === s.you) {
        const n = (s.legal || []).length;
        tip.textContent = n ? '轮到你 · 有 ' + n + ' 个位置可下' : '轮到你，但没位置可下';
      } else {
        tip.textContent = (nm[s.turnSeat] || '对手') + ' 思考中…';
      }
    },

    applyHint() {},

    // 渲染失败绝不能打断 rAF 链，否则画面永远停在崩溃前那一帧（整块画布空白）。
    frame(now) {
      const t = now || performance.now();
      // 不可见就不画：九个 canvas 全在后台空转会把整页帧率拖垮
      if (!this.cv || !this.cv.offsetParent) { requestAnimationFrame((tt) => this.frame(tt)); return; }
      try {
        if (this.st) this.draw(this.st, t);
        else this.drawEmpty();
      } catch (e) {
        if (!this._errShown) {
          this._errShown = true;
          console.error('[reversi.draw]', e);
        }
      }
      requestAnimationFrame((tt) => this.frame(tt));
    },

    drawEmpty() {
      const c = this.ctx, d = this.dpr;
      c.setTransform(d, 0, 0, d, 0, 0);
      c.clearRect(0, 0, this.viewW, this.viewH);
    },

    /* 乐观落子：点下去立刻画出自己的子，不等服务端回包。
       否则一次网络往返内画面毫无反馈，用户会以为没点上而再点第二次。
       服务端快照到达时 _pending 会被清掉，以官方棋盘为准。 */
    _applyPending(s) {
      const p = this._pending;
      if (!s || !p || !s.board) return s;
      const i = p.y * 8 + p.x;
      if (s.board[i]) return s;
      const board = s.board.slice();
      board[i] = s.yourColor || 1;
      return Object.assign({}, s, { board: board });
    },
    draw(s, now) {
      s = this._applyPending(s);
      // 屏还没显示（容器 0×0 → resize 提前返回）时几何量是 undefined，跳过本帧。
      if (!this.cell || !this.boardSide) return;
      const c = this.ctx, d = this.dpr;
      c.setTransform(d, 0, 0, d, 0, 0);
      c.clearRect(0, 0, this.viewW, this.viewH);

      const cell = this.cell, ox = this.ox, oy = this.oy, side = this.boardSide;
      const CX = (x) => ox + x * cell + cell / 2;
      const CY = (y) => oy + y * cell + cell / 2;

      /* ---- 棋盘底：深绿毡面 ---- */
      const bx = ox - this.pad * 0.62, by = oy - this.pad * 0.62;
      const bw = side + this.pad * 1.24, bh = side + this.pad * 1.24;
      const wood = c.createLinearGradient(bx, by, bx + bw, by + bh);
      wood.addColorStop(0, '#3b2a1a');
      wood.addColorStop(0.5, '#2b1e12');
      wood.addColorStop(1, '#1c1309');
      c.fillStyle = wood;
      roundRect(c, bx, by, bw, bh, Math.max(8, cell * 0.28));
      c.fill();

      // 格线略深的绿面
      const felt = c.createLinearGradient(ox, oy, ox + side, oy + side);
      felt.addColorStop(0, '#12654a');
      felt.addColorStop(0.5, '#0e5540');
      felt.addColorStop(1, '#0a4232');
      c.fillStyle = felt;
      c.fillRect(ox, oy, side, side);

      // 棋盘内阴影
      const vg = c.createRadialGradient(ox + side / 2, oy + side / 2, side * 0.24, ox + side / 2, oy + side / 2, side * 0.86);
      vg.addColorStop(0, 'rgba(255,255,255,0.06)');
      vg.addColorStop(1, 'rgba(0,0,0,0.38)');
      c.fillStyle = vg;
      c.fillRect(ox, oy, side, side);

      // 网格
      c.strokeStyle = 'rgba(6,40,30,0.85)';
      c.lineWidth = Math.max(1, cell * 0.035);
      c.beginPath();
      for (let i = 1; i < SIZE; i++) {
        c.moveTo(ox + i * cell, oy);
        c.lineTo(ox + i * cell, oy + side);
        c.moveTo(ox, oy + i * cell);
        c.lineTo(ox + side, oy + i * cell);
      }
      c.stroke();
      c.strokeStyle = 'rgba(210,180,120,0.20)';
      c.lineWidth = Math.max(1.4, cell * 0.05);
      c.strokeRect(ox, oy, side, side);

      /* ---- 合法点提示 ---- */
      if (this._myTurn() && s.phase === 'playing') {
        const legal = this._legal();
        for (const m of legal) {
          const cx = CX(m.x), cy = CY(m.y);
          c.beginPath();
          c.arc(cx, cy, cell * 0.14, 0, Math.PI * 2);
          c.fillStyle = 'rgba(232,195,122,0.42)';
          c.fill();
        }
        if (this.hover) {
          const cx = CX(this.hover.x), cy = CY(this.hover.y);
          c.beginPath();
          c.arc(cx, cy, cell * 0.42, 0, Math.PI * 2);
          c.strokeStyle = 'rgba(232,195,122,0.9)';
          c.lineWidth = Math.max(1.6, cell * 0.06);
          c.stroke();
        }
      }

      /* ---- 棋子 ---- */
      const r = cell * 0.40;
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const v = s.board[y * SIZE + x];
          if (!v) continue;
          // 正在翻的棋子单独画
          let skip = false;
          for (const f of this._flips) {
            if (f.x === x && f.y === y) { skip = true; break; }
          }
          if (skip) continue;
          if (this._drop && this._drop.x === x && this._drop.y === y && this._drop.t0) continue;
          disc(c, CX(x), CY(y), r, v);
        }
      }

      /* ---- 落子动画 ---- */
      if (this._drop && this._drop.t0) {
        const k = Math.min(1, (now - this._drop.t0) / 180);
        if (k >= 1) this._drop = null;
        else {
          const e = 1 - Math.pow(1 - k, 3);
          c.save();
          c.globalAlpha = 0.4 + 0.6 * e;
          disc(c, CX(this._drop.x), CY(this._drop.y), r * (0.5 + 0.5 * e), this._drop.p);
          c.restore();
        }
      }

      /* ---- 翻子动画：3D 翻转（宽度压缩模拟） ---- */
      for (let i = this._flips.length - 1; i >= 0; i--) {
        const f = this._flips[i];
        const k = Math.min(1, (now - f.t0) / 300);
        if (k >= 1) {
          disc(c, CX(f.x), CY(f.y), r, f.to);
          this._flips.splice(i, 1);
          continue;
        }
        // 0..0.5 显示 from 收窄，0.5..1 显示 to 展开
        const half = k < 0.5;
        const w = Math.abs(Math.cos(k * Math.PI));
        const color = half ? f.from : f.to;
        c.save();
        c.translate(CX(f.x), CY(f.y));
        c.scale(Math.max(0.06, w), 1);
        disc(c, 0, 0, r, color);
        c.restore();
      }

      /* ---- 最后一手标记 ---- */
      const lm = s.lastMove;
      if (lm) {
        c.beginPath();
        c.arc(CX(lm.x), CY(lm.y), r * 0.18, 0, Math.PI * 2);
        c.fillStyle = lm.p === 1 ? 'rgba(255,110,90,0.95)' : 'rgba(230,80,60,0.95)';
        c.fill();
      }
    },
  };

  function disc(c, cx, cy, r, p) {
    c.beginPath();
    c.ellipse(cx + r * 0.10, cy + r * 0.16, r * 1.02, r * 0.92, 0, 0, Math.PI * 2);
    c.fillStyle = 'rgba(0,0,0,0.36)';
    c.fill();

    const g = c.createRadialGradient(cx - r * 0.32, cy - r * 0.36, r * 0.08, cx, cy, r * 1.05);
    if (p === 1) {
      g.addColorStop(0, '#5a5a62');
      g.addColorStop(0.32, '#2b2b31');
      g.addColorStop(0.74, '#101014');
      g.addColorStop(1, '#050508');
    } else {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.46, '#f5f3ec');
      g.addColorStop(0.82, '#dad7cb');
      g.addColorStop(1, '#b6b3a6');
    }
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fillStyle = g;
    c.fill();

    c.beginPath();
    c.ellipse(cx - r * 0.32, cy - r * 0.38, r * 0.28, r * 0.20, -0.6, 0, Math.PI * 2);
    c.fillStyle = p === 1 ? 'rgba(255,255,255,0.30)' : 'rgba(255,255,255,0.95)';
    c.fill();

    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.strokeStyle = p === 1 ? 'rgba(0,0,0,0.5)' : 'rgba(120,116,102,0.42)';
    c.lineWidth = Math.max(0.7, r * 0.07);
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

  window.REVERSUI = UI;
})();
