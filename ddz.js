'use strict';
/* 斗地主界面：牌桌渲染 / 选牌 / 出牌 / 叫分 / 特效 / 音效 */
(function () {
  const RANK = { 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2' };
  const SUITS = ['♠', '♥', '♣', '♦', '', ''];

  function sfx(n) { try { if (window.SFX) SFX.sfx(n); } catch {} }

  function cardEl(c, cls) {
    const d = document.createElement('div');
    const red = (c.s === 1 || c.s === 3) && c.r < 16;
    d.className = 'card' + (c.r >= 16 ? ' joker' : '') + (red ? ' red' : '') + (cls ? ' ' + cls : '');
    d.dataset.id = c.id;
    d.dataset.rk = c.r;
    if (c.r >= 16) {
      const big = c.r === 17 ? '大王' : '小王';
      d.innerHTML =
        '<div class="cnr tl"><b class="jkT">' + big + '</b></div>' +
        '<div class="big jk">🃏</div>' +
        '<div class="cnr br"><b class="jkT">' + big + '</b></div>';
    } else {
      const lb = RANK[c.r];
      const st = SUITS[c.s];
      d.innerHTML =
        '<div class="cnr tl"><b>' + lb + '</b><i>' + st + '</i></div>' +
        '<div class="big">' + st + '</div>' +
        '<div class="cnr br"><b>' + lb + '</b><i>' + st + '</i></div>';
    }
    return d;
  }

  function backEl(cls) {
    const d = document.createElement('div');
    d.className = 'card back' + (cls ? ' ' + cls : '');
    return d;
  }

  const UI = {
    st: null,
    sel: new Set(),
    seat: 0,
    onSend: null,
    _handKey: '',
    _lastFxSig: '',
    _lastDeal: -1,
    _lastTrick: -1,
    _passed: [-1, -1, -1],   // 座位 -> 该座在哪个 trickId 说了「不要」
    _bidShown: false,

    init(send) {
      this.onSend = send;
      const $ = (id) => document.getElementById(id);
      this.el = {
        chipL: $('chipL'), chipR: $('chipR'),
        base: $('ddzBase'), mult: $('ddzMult'),
        bottom: $('bottomCards'),
        pzL: $('pzL'), pzC: $('pzC'), pzR: $('pzR'),
        tip: $('ddzTip'),
        bidBar: $('bidBar'),
        hand: $('handScroll'),
        actBar: $('actBar'),
        playBtn: $('playBtn'), passBtn: $('passBtn'), hintBtn: $('hintBtn'),
        fx: $('fxLayer'),
        screen: $('ddzScreen'),
      };

      this.el.bidBar.querySelectorAll('.bid').forEach(b => {
        b.addEventListener('click', () => {
          sfx('bid');
          this.onSend({ t: 'bid', v: Number(b.dataset.bid) });
          this.el.bidBar.classList.remove('show');
        });
      });

      this.el.playBtn.addEventListener('click', () => {
        if (!this.sel.size) return;
        if (this._sending) return;                 // 连点保护：一次快照只认一次提交
        this._sending = true;
        const ids = [...this.sel];
        // 立刻清空选择：服务端确认后 hand 会变，残留的 id 会让下次提交报「牌不在手上」
        this.sel.clear();
        this._handKey = '';
        this.renderHand();
        this.el.playBtn.disabled = true;
        this.onSend({ t: 'play', ids });
      });
      this.el.passBtn.addEventListener('click', () => {
        sfx('pass');
        this.sel.clear();
        this._handKey = '';
        this.renderHand();
        this.onSend({ t: 'pass' });
      });
      this.el.hintBtn.addEventListener('click', () => { sfx('tick'); this.onSend({ t: 'hint' }); });

      // 转屏 / 改窗口 / 全屏切换后可用宽度变了，必须重算手牌叠距
      // （_handKey 只跟牌和选择有关，不会因宽度变化自动失效）
      let rt = 0;
      const onResize = () => {
        clearTimeout(rt);
        rt = setTimeout(() => { this._handKey = ''; this.renderHand(); }, 90);
      };
      window.addEventListener('resize', onResize);
      window.addEventListener('orientationchange', onResize);
      if (window.visualViewport) window.visualViewport.addEventListener('resize', onResize);
    },

    setSeat(s) { this.seat = s; },

    applyHint(ids) {
      this.sel = new Set(ids);
      this._handKey = '';
      this.renderHand();
      if (this.el.playBtn) this.el.playBtn.disabled = this.sel.size === 0;
      sfx('select');
    },

    reset() {
      this.sel.clear();
      this._handKey = '';
      this._passed = [-1, -1, -1];
      this._lastFxSig = '';
      this._lastDeal = -1;
      this._lastTrick = -1;
      this._bidShown = false;
      this.st = null;
      if (this.el && this.el.fx) this.el.fx.innerHTML = '';
    },

    update(s) {
      this.st = s;
      this.seat = s.you;
      this.pruneSel(s);          // 手牌变了就把已不在手上的选择剔掉
      this.consume(s);
      if (this._sending) this._sending = false;   // 收到新快照，允许再次提交
      this.render(s);
    },

    // 选择里混进了「已经打出去 / 被服务端代打掉」的牌，会导致提交时
    // 服务端报「牌不在手上」。每次快照都跟当前手牌求一次交集。
    pruneSel(s) {
      if (!this.sel.size) return;
      const ids = new Set((s.hand || []).map((c) => c.id));
      let dropped = false;
      for (const id of [...this.sel]) {
        if (!ids.has(id)) { this.sel.delete(id); dropped = true; }
      }
      if (dropped) this._handKey = '';
    },

    /* ---------------------------------------------------- 特效 */
    consume(s) {
      // 新一局发的牌
      if (s.dealId !== this._lastDeal) {
        const first = this._lastDeal < 0;
        this._lastDeal = s.dealId;
        this.sel.clear();
        this._handKey = '';
        this._passed = [-1, -1, -1];
        if (!first) sfx('deal');
      }
      if (s.trickId !== this._lastTrick) {
        this._lastTrick = s.trickId;
        // 新一手：清掉「不要」标记与选择
        this._passed = [-1, -1, -1];
        if (this.sel.size) { this.sel.clear(); this._handKey = ''; }
      }

      const sig = s.dealId + '|' + JSON.stringify(s.fx || []);
      if (sig === this._lastFxSig) return;
      this._lastFxSig = sig;

      for (const f of (s.fx || [])) {
        if (!f) continue;
        if (f.k === 'pass') {
          this._passed[f.seat] = s.trickId;
        } else if (f.k === 'play') {
          this._passed[f.seat] = -1;
          sfx('play');
        } else if (f.k === 'bomb') {
          this._passed[f.seat] = -1;
          this.playBomb('炸弹');
          sfx('bomb');
        } else if (f.k === 'rocket') {
          this._passed[f.seat] = -1;
          this.playBomb('王炸');
          sfx('rocket');
        } else if (f.k === 'landlord') {
          sfx('landlord');
          this.floatText('地主出现', 1100, 24);
        } else if (f.k === 'newtrick') {
          sfx('tick');
        }
      }
    },

    playBomb(txt) {
      const layer = this.el.fx;
      if (!layer) return;
      const b = document.createElement('div');
      b.className = 'fxBomb';
      layer.appendChild(b);
      const t = document.createElement('div');
      t.className = 'fxText';
      t.textContent = txt;
      layer.appendChild(t);
      const sc = this.el.screen;
      if (sc) {
        sc.animate(
          [{ transform: 'translateX(0)' }, { transform: 'translateX(-9px)' },
           { transform: 'translateX(8px)' }, { transform: 'translateX(-5px)' },
           { transform: 'translateX(3px)' }, { transform: 'translateX(0)' }],
          { duration: 420, easing: 'ease-out' }
        );
      }
      setTimeout(() => { b.remove(); t.remove(); }, 1100);
    },

    floatText(txt, ms, size) {
      const layer = this.el.fx;
      if (!layer) return;
      const t = document.createElement('div');
      t.className = 'fxText';
      t.textContent = txt;
      if (size) t.style.fontSize = size + 'px';
      layer.appendChild(t);
      setTimeout(() => t.remove(), ms || 1000);
    },

    /* ---------------------------------------------------- 渲染 */
    render(s) {
      const el = this.el;
      const you = s.you;
      const nm = s.seatNames || ['玩家', '对象', '机器人'];
      const up = (you + 2) % 3, down = (you + 1) % 3;

      this.fillChip(el.chipL, nm[up], s.counts[up], s.landlord === up, s.turn === up, '上');
      this.fillChip(el.chipR, nm[down], s.counts[down], s.landlord === down, s.turn === down, '下');

      el.base.textContent = '底分 ' + (s.base || 1);
      el.mult.textContent = '×' + (s.mult || 1);

      // 底牌
      const bk = (s.dealId || 0) + ':' + (s.bottom ? s.bottom.map(c => c.id).join(',') : 'hidden');
      if (bk !== this._bk) {
        this._bk = bk;
        el.bottom.innerHTML = '';
        if (s.bottom) for (const c of s.bottom) el.bottom.appendChild(cardEl(c, 'xs'));
        else for (let i = 0; i < 3; i++) el.bottom.appendChild(backEl('xs'));
      }

      // 出牌区
      this.renderPlayZone(s, you);

      // 提示语
      el.tip.textContent = this.tipText(s, nm, you);

      // 叫分
      const canBid = s.phase === 'bidding' && s.turn === you;
      el.bidBar.classList.toggle('show', canBid);
      if (canBid) {
        const best = s.bid.best || 0;
        el.bidBar.querySelectorAll('.bid').forEach(b => {
          const v = Number(b.dataset.bid);
          b.disabled = v > 0 && v <= best;
        });
      }

      this.renderHand();

      // 操作条
      const canAct = s.phase === 'playing' && s.turn === you;
      el.actBar.classList.toggle('show', canAct);
      if (canAct) {
        const free = !s.lastPlay || s.lastSeat === you || s.lastSeat < 0;
        el.passBtn.disabled = !!free;
        el.playBtn.disabled = this.sel.size === 0;
      }
    },

    tipText(s, nm, you) {
      if (s.phase === 'bidding') {
        if (s.turn === you) return '轮到你叫分';
        if (s.bid.best > 0) return nm[s.bid.seat] + ' 叫了 ' + s.bid.best + ' 分';
        return s.bid.count ? '等待叫分…' : '叫地主';
      }
      if (s.phase === 'playing') {
        if (s.turn === you) {
          const need = s.lastPlay && s.lastSeat !== you;
          if (need) return '轮到你 · 要大过 ' + nm[s.lastSeat];
          return '轮到你出牌 · 你是' + (s.landlord === you ? '地主' : '农民');
        }
        return nm[s.turn] + ' 出牌中…';
      }
      if (s.phase === 'over') return s.winnerSide === 'lord' ? '地主赢了' : '农民赢了';
      return '';
    },

    renderPlayZone(s, you) {
      const el = this.el;
      const lp = s.lastPlay ? s.lastPlay.cards.map(c => c.id).join('.') : 'none';
      const lk = (s.dealId || 0) + '|' + lp + '|' + (s.lastPlay ? s.lastPlay.seat : -1) + '|' +
        this._passed.join(',') + '|' + s.trickId;
      if (lk === this._lk) return;
      this._lk = lk;

      el.pzL.innerHTML = ''; el.pzC.innerHTML = ''; el.pzR.innerHTML = '';
      el.pzL.style.gridColumn = ''; el.pzC.style.gridColumn = ''; el.pzR.style.gridColumn = '';

      const zoneOf = (seat) => {
        const rel = (seat - you + 3) % 3;
        return rel === 0 ? el.pzC : (rel === 1 ? el.pzR : el.pzL);
      };

      if (s.lastPlay) {
        const z = zoneOf(s.lastPlay.seat);
        for (const c of s.lastPlay.cards) z.appendChild(cardEl(c, 'sm'));
        if (z === el.pzC) el.pzC.style.gridColumn = '1 / -1';
      }

      // 谁说了「不要」
      if (s.phase === 'playing') {
        for (let seat = 0; seat < 3; seat++) {
          if (seat === you) continue;
          if (this._passed[seat] !== s.trickId) continue;
          if (s.lastPlay && s.lastPlay.seat === seat) continue;
          const z = zoneOf(seat);
          const t = document.createElement('span');
          t.className = 'passTag';
          t.textContent = '不要';
          z.appendChild(t);
          if (z === el.pzC) el.pzC.style.gridColumn = '1 / -1';
        }
      }
    },

    fillChip(el, name, cnt, isLord, isTurn, tag) {
      if (!el) return;
      el.classList.toggle('turn', !!isTurn);
      el.classList.toggle('lord', !!isLord);
      el.querySelector('.av').textContent = isLord ? '👑' : tag;
      el.querySelector('b').textContent = name || tag;
      el.querySelector('i').textContent = cnt + ' 张';
    },

    renderHand() {
      const s = this.st; if (!s) return;
      const cards = s.hand || [];
      const box = this.el.hand;
      // 去重键必须含容器宽度：转屏/全屏/改窗口后可用宽度变了，
      // 只按牌和选择去重会让叠距停在旧值上（320 窄屏曾因此整排溢出 904px）
      const key = (s.dealId || 0) + '#' + cards.map(c => c.id).join(',') +
        '|' + [...this.sel].sort((a, b) => a - b).join(',') +
        '@' + (box.clientWidth || 0);
      if (key === this._handKey) return;
      this._handKey = key;
      box.innerHTML = '';
      const sorted = cards.slice().sort((a, b) => (b.r - a.r) || (a.s - b.s));

      // 关键：张数多时必须把牌叠起来，否则 flex 居中会让最左边的牌溢出被裁掉
      const pad = 20;                       // 与 .handScroll 的左右 padding 对应
      const avail = (box.clientWidth || 360) - pad;
      // 真实牌宽：--card-w 是 clamp()，getPropertyValue 解析不出数值，直接量一个探针元素
      let cw = 60;
      const probe = cardEl(sorted[0] || { id: -1, r: 3, s: 0 }, '');
      probe.style.visibility = 'hidden';
      probe.style.position = 'absolute';
      box.appendChild(probe);
      cw = probe.getBoundingClientRect().width || 60;
      probe.remove();

      const n = sorted.length || 1;
      let ml = 0;
      if (n > 1) {
        const need = n * cw;                 // 完全不重叠需要的宽度
        if (need > avail) ml = (avail - need) / (n - 1);
        // 重叠上限：最多盖掉 74%，保证露出牌面
        ml = Math.max(-(cw * 0.74), ml);
        ml = Math.round(ml);
      }
      box.style.setProperty('--ml', ml + 'px');

      for (const c of sorted) {
        const on = this.sel.has(c.id);
        const el = cardEl(c, on ? 'sel' : '');
        el.addEventListener('click', () => {
          if (!this.st || this.st.phase !== 'playing' || this.st.turn !== this.seat) {
            return;
          }
          if (this.sel.has(c.id)) { this.sel.delete(c.id); sfx('unselect'); }
          else { this.sel.add(c.id); sfx('select'); }
          this._handKey = '';
          this.renderHand();
          if (this.el.playBtn) this.el.playBtn.disabled = this.sel.size === 0;
        });
        box.appendChild(el);
      }

      // 量一遍实际排布，溢出了就继续加压（不同机型 rounding 会差几个像素）
      let guard = 0;
      while (box.scrollWidth > box.clientWidth + 1 && guard++ < 24 && ml > -(cw * 0.88)) {
        ml -= 2;
        box.style.setProperty('--ml', ml + 'px');
      }
      box.scrollLeft = 0;
    },
  };

  window.DDZUI = UI;
})();
