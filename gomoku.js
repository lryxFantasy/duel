'use strict';
/* 触摸坐标取值：touchend/touchcancel 时 ev.touches 是【空】TouchList（仍是 truthy），
   直接写 ev.touches ? ev.touches[0] : ... 会拿到 undefined 并在读 .clientX 时抛 TypeError，
   表现为「要点两下」甚至点了没反应。必须判 .length。 */
function pickTouch(ev) {
  if (ev.touches && ev.touches.length) return ev.touches[0];
  if (ev.changedTouches && ev.changedTouches.length) return ev.changedTouches[0];
  return ev;
}

/* 五子棋前端渲染：Canvas 棋盘 + 木纹 + 立体棋子
   交互：点空格落子；自己回合才有准星光标 */
(function () {
  const SIZE = 15;
  const STAR = [[3, 3], [3, 11], [11, 3], [11, 11], [7, 7]];

  function sfx(n) { try { window.SFX && SFX.sfx(n); } catch (e) {} }

  const UI = {
    cv: null, ctx: null, st: null, seat: 0, onSend: null,
    dpr: 1, pad: 0, cell: 0, ox: 0, oy: 0, viewW: 0, viewH: 0,
    hover: null,
    _anim: [],          // 正在播放的落子动画
    _lastMove: null,
    _winLine: null,
    _winT: 0,

    init(send) {
      this.onSend = send;
      this.cv = document.getElementById('gomokuCv');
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
      this.hover = null;
      this._lastMove = null;
      this._winLine = null;
      const tip = document.getElementById('gomokuTip');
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

      // 棋盘正方形，留出坐标边距
      const side = Math.min(w, h);
      const pad = Math.max(14, Math.round(side * 0.055));
      this.pad = pad;
      this.boardSide = side - pad * 2;
      this.cell = this.boardSide / (SIZE - 1);
      this.ox = (w - side) / 2 + pad;
      this.oy = (h - side) / 2 + pad;
    },

    /** 屏幕坐标 → 棋盘交点（越界返回 null） */
    hit(sx, sy) {
      if (!this.cell) return null;
      const gx = Math.round((sx - this.ox) / this.cell);
      const gy = Math.round((sy - this.oy) / this.cell);
      if (gx < 0 || gy < 0 || gx >= SIZE || gy >= SIZE) return null;
      // 离交点太远算没点中
      const dx = sx - (this.ox + gx * this.cell);
      const dy = sy - (this.oy + gy * this.cell);
      if (Math.hypot(dx, dy) > this.cell * 0.62) return null;
      return { x: gx, y: gy };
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
        if (!this._myTurn()) { if (this.hover) { this.hover = null; } return; }
        const p = local(ev);
        const c = this.hit(p.x, p.y);
        if (c && this.st.board[c.y * SIZE + c.x] === 0) this.hover = c;
        else this.hover = null;
      });
      cv.addEventListener('mouseleave', () => { this.hover = null; });

      let downAt = 0, downPos = null;
      cv.addEventListener('mousedown', (ev) => { downAt = Date.now(); downPos = local(ev); });

      const commit = (ev) => {
        if (!this._myTurn()) return;
        const p = local(ev);
        const c = this.hit(p.x, p.y);
        if (!c) return;
        if (this.st.board[c.y * SIZE + c.x] !== 0) return;
        this.hover = null;
        this._pending = c;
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
        this.hover = this.hit(p.x, p.y);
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
      this.seat = s.you;
      this._pending = null;   // 官方快照到了，乐观子让位

      // 新落子 → 播落子动画
      if (s.lastMove && (!prev || !prev.lastMove || s.lastMove.x !== prev.lastMove.x || s.lastMove.y !== prev.lastMove.y || s.moveCount !== prev.moveCount)) {
        this._anim.push({ x: s.lastMove.x, y: s.lastMove.y, p: s.lastMove.p, t0: 0, scale: 0 });
        if (s.lastMove.seat !== s.you) sfx('cue');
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
      const nm = s.seatNames || ['黑方', '白方'];
      const chip0 = document.getElementById('gmChip0');
      const chip1 = document.getElementById('gmChip1');
      const tip = document.getElementById('gomokuTip');
      const youBlack = s.yourColor === 1;

      const fill = (el, name, isBot, active, color, taken) => {
        if (!el) return;
        el.classList.toggle('turn', active);
        const b = el.querySelector('b');
        if (b) b.textContent = name;
        const i = el.querySelector('i');
        if (i) i.textContent = (color === 1 ? '黑' : '白') + ' · ' + taken + ' 手';
        el.classList.toggle('bot', !!isBot);
      };

      const bCount = s.board.filter(v => v === 1).length;
      const wCount = s.board.filter(v => v === 2).length;
      const turnColor = s.turn;
      fill(chip0, nm[0], (s.isBot || [])[0], s.phase === 'playing' && turnColor === 1, 1, youBlack ? bCount : bCount);
      fill(chip1, nm[1], (s.isBot || [])[1], s.phase === 'playing' && turnColor === 2, 2, wCount);

      if (!tip) return;
      if (s.phase === 'over') {
        if (s.winner === -2) tip.textContent = '平局，棋盘满了';
        else if (s.winner === s.you) tip.textContent = '你赢了！';
        else if (s.winner < 0) tip.textContent = '机器人赢了';
        else tip.textContent = (nm[s.winner] || '对手') + ' 赢了';
      } else if (s.turnSeat === s.you) {
        tip.textContent = '轮到你 · 执' + (youBlack ? '黑先行' : '白后手');
      } else {
        tip.textContent = (nm[s.turnSeat] || '对手') + ' 思考中…';
      }
    },

    applyHint() {},

    // 渲染失败绝不能打断 requestAnimationFrame 链：一旦断链，画面永远停在
    // 崩溃前那一帧（表现为整块画布空白），而后续数据其实已经正常更新。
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
          console.error('[gomoku.draw]', e);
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
      const i = p.y * SIZE + p.x;
      if (s.board[i]) return s;
      const board = s.board.slice();
      board[i] = s.yourColor || 1;
      return Object.assign({}, s, { board: board });
    },
    draw(s, now) {
      s = this._applyPending(s);
      // 屏还没显示（display:none 时容器 0×0，resize 提前返回）→ 几何量还是 undefined，
      // 直接拿去 createLinearGradient 会抛 non-finite。跳过本帧等 resize。
      if (!this.cell || !this.boardSide) return;
      const c = this.ctx, d = this.dpr;
      c.setTransform(d, 0, 0, d, 0, 0);
      c.clearRect(0, 0, this.viewW, this.viewH);

      const cell = this.cell, ox = this.ox, oy = this.oy;
      const side = this.boardSide;
      const X = (x) => ox + x * cell;
      const Y = (y) => oy + y * cell;
      const P = this.pad;

      /* ---- 木板：暖色渐变 + 木纹 ---- */
      const bx = ox - P * 0.72, by = oy - P * 0.72;
      const bw = side + P * 1.44, bh = side + P * 1.44;
      const wood = c.createLinearGradient(bx, by, bx + bw, by + bh);
      wood.addColorStop(0, '#e0b169');
      wood.addColorStop(0.26, '#d3a054');
      wood.addColorStop(0.52, '#c8934a');
      wood.addColorStop(0.78, '#d8a75c');
      wood.addColorStop(1, '#bd8a42');
      c.fillStyle = wood;
      roundRect(c, bx, by, bw, bh, Math.max(8, cell * 0.34));
      c.fill();

      // 木纹
      c.save();
      roundRect(c, bx, by, bw, bh, Math.max(8, cell * 0.34));
      c.clip();
      c.globalAlpha = 0.10;
      for (let i = 0; i < 26; i++) {
        const y0 = by + (bh / 26) * i + Math.sin(i * 1.7) * 3;
        c.strokeStyle = i % 2 ? '#7d531f' : '#f6dfb4';
        c.lineWidth = 1.1;
        c.beginPath();
        c.moveTo(bx, y0);
        for (let k = 0; k <= 8; k++) {
          const xx = bx + (bw / 8) * k;
          c.lineTo(xx, y0 + Math.sin(k * 0.9 + i) * 2.6);
        }
        c.stroke();
      }
      c.globalAlpha = 1;
      c.restore();

      // 内阴影（板面下沉感）
      c.save();
      roundRect(c, bx, by, bw, bh, Math.max(8, cell * 0.34));
      c.clip();
      const vg = c.createRadialGradient(ox + side / 2, oy + side / 2, side * 0.18, ox + side / 2, oy + side / 2, side * 0.82);
      vg.addColorStop(0, 'rgba(255,240,210,0.16)');
      vg.addColorStop(0.7, 'rgba(120,76,26,0.05)');
      vg.addColorStop(1, 'rgba(76,44,10,0.30)');
      c.fillStyle = vg;
      c.fillRect(bx, by, bw, bh);
      c.restore();

      /* ---- 网格 ---- */
      c.strokeStyle = 'rgba(74,48,16,0.72)';
      c.lineWidth = Math.max(1, cell * 0.028);
      c.beginPath();
      for (let i = 0; i < SIZE; i++) {
        c.moveTo(X(0), Y(i)); c.lineTo(X(SIZE - 1), Y(i));
        c.moveTo(X(i), Y(0)); c.lineTo(X(i), Y(SIZE - 1));
      }
      c.stroke();

      // 外框加粗
      c.lineWidth = Math.max(1.6, cell * 0.05);
      c.strokeStyle = 'rgba(58,36,10,0.9)';
      c.strokeRect(X(0), Y(0), side, side);

      /* ---- 星位 ---- */
      c.fillStyle = 'rgba(52,32,8,0.9)';
      const sr = Math.max(1.8, cell * 0.10);
      for (const [sx, sy] of STAR) {
        c.beginPath();
        c.arc(X(sx), Y(sy), sr, 0, Math.PI * 2);
        c.fill();
      }

      // 坐标（边缘小字，克制）
      c.fillStyle = 'rgba(70,44,12,0.55)';
      c.font = '600 ' + Math.max(8, Math.round(cell * 0.32)) + 'px ui-monospace,SFMono-Regular,Menlo,monospace';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      for (let i = 0; i < SIZE; i++) {
        c.fillText(String.fromCharCode(65 + i), X(i), oy - P * 0.42);
        c.fillText(String(i + 1), ox - P * 0.42, Y(i));
      }

      /* ---- 棋子 ---- */
      const r = cell * 0.44;
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          const v = s.board[y * SIZE + x];
          if (!v) continue;
          // 动画中的这一颗单独在下面画
          if (this._anim.length) {
            const a = this._anim[this._anim.length - 1];
            if (a.x === x && a.y === y) continue;
          }
          stone(c, X(x), Y(y), r, v);
        }
      }

      /* ---- 落子动画 ---- */
      for (let i = this._anim.length - 1; i >= 0; i--) {
        const a = this._anim[i];
        if (!a.t0) a.t0 = now;
        const k = Math.min(1, (now - a.t0) / 170);
        if (k >= 1) {
          stone(c, X(a.x), Y(a.y), r, a.p);
          this._anim.splice(i, 1);
          continue;
        }
        // 缩放 + 微下落
        const e = 1 - Math.pow(1 - k, 3);
        const sc = 0.35 + 0.65 * e;
        const drop = (1 - e) * -cell * 0.5;
        c.save();
        c.globalAlpha = 0.25 + 0.75 * e;
        stone(c, X(a.x), Y(a.y) + drop, r * sc, a.p);
        c.restore();
      }

      /* ---- 最后一手标记 ---- */
      const lm = s.lastMove;
      if (lm && s.phase === 'playing') {
        c.beginPath();
        c.arc(X(lm.x), Y(lm.y), r * 0.30, 0, Math.PI * 2);
        c.fillStyle = lm.p === 1 ? 'rgba(255,90,74,0.95)' : 'rgba(210,60,48,0.95)';
        c.fill();
      }

      /* ---- 胜利五连高亮 ---- */
      if (this._winLine) {
        if (!this._winT) this._winT = now;
        const pulse = 0.55 + 0.45 * Math.sin((now - this._winT) / 260);
        const a = this._winLine[0], b = this._winLine[this._winLine.length - 1];
        c.save();
        c.strokeStyle = 'rgba(255,206,110,' + (0.55 + pulse * 0.35) + ')';
        c.lineWidth = Math.max(2.5, cell * 0.14);
        c.lineCap = 'round';
        c.shadowColor = 'rgba(255,190,80,0.85)';
        c.shadowBlur = cell * 0.55;
        c.beginPath();
        c.moveTo(X(a[0]), Y(a[1]));
        c.lineTo(X(b[0]), Y(b[1]));
        c.stroke();
        c.restore();
      }

      /* ---- 准星（自己回合、悬停空格） ---- */
      if (this.hover && this._myTurn()) {
        const v = this.st.yourColor === 2 ? 2 : 1;
        c.save();
        c.globalAlpha = 0.42;
        stone(c, X(this.hover.x), Y(this.hover.y), r, v);
        c.restore();
        c.beginPath();
        c.arc(X(this.hover.x), Y(this.hover.y), r * 1.35, 0, Math.PI * 2);
        c.strokeStyle = 'rgba(255,255,255,0.5)';
        c.lineWidth = Math.max(1.2, cell * 0.035);
        c.stroke();
      }
    },
  };

  /** 画一颗棋子：径向渐变 + 左上高光 + 投影 */
  function stone(c, cx, cy, r, p) {
    // 投影
    c.beginPath();
    c.ellipse(cx + r * 0.16, cy + r * 0.22, r * 1.02, r * 0.92, 0, 0, Math.PI * 2);
    c.fillStyle = 'rgba(48,26,6,0.34)';
    c.fill();

    const g = c.createRadialGradient(cx - r * 0.34, cy - r * 0.38, r * 0.10, cx, cy, r * 1.06);
    if (p === 1) {
      g.addColorStop(0, '#6d6d74');
      g.addColorStop(0.30, '#3a3a41');
      g.addColorStop(0.72, '#141419');
      g.addColorStop(1, '#07070a');
    } else {
      g.addColorStop(0, '#ffffff');
      g.addColorStop(0.42, '#f4f2ea');
      g.addColorStop(0.80, '#d8d5c9');
      g.addColorStop(1, '#b3b0a3');
    }
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.fillStyle = g;
    c.fill();

    // 高光
    c.beginPath();
    c.ellipse(cx - r * 0.34, cy - r * 0.40, r * 0.30, r * 0.22, -0.6, 0, Math.PI * 2);
    c.fillStyle = p === 1 ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.95)';
    c.fill();

    // 底缘暗边
    c.beginPath();
    c.arc(cx, cy, r, 0, Math.PI * 2);
    c.strokeStyle = p === 1 ? 'rgba(0,0,0,0.55)' : 'rgba(120,116,102,0.45)';
    c.lineWidth = Math.max(0.7, r * 0.075);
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

  window.GOMOKUUI = UI;
})();
