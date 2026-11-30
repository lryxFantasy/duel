'use strict';
/* 炉心（REACTOR）前端：DOM + CSS 驱动，不用 canvas
   数字每帧刷新，进度条实时对比，点击有涟漪和飘字 */
(function () {
  const $ = (id) => document.getElementById(id);
  const sfx = (n) => { try { window.SFX && SFX.sfx(n); } catch (e) {} };

  /** 数字缩写：1234 → 1.23K，1.2e9 → 1.20B */
  function fmt(n) {
    n = Number(n) || 0;
    if (n < 1000) return (n < 10 ? (Math.round(n * 10) / 10).toString() : Math.floor(n).toString());
    const units = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];
    let i = 0;
    while (n >= 1000 && i < units.length - 1) { n /= 1000; i += 1; }
    return (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)) + units[i];
  }

  function fmtRate(n) {
    n = Number(n) || 0;
    if (n < 10) return (Math.round(n * 10) / 10) + '/秒';
    return fmt(n) + '/秒';
  }

  function mmss(sec) {
    sec = Math.max(0, Math.round(sec));
    const m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' + s : s);
  }

  const UI = {
    st: null,
    seat: 0,
    onSend: null,
    el: {},
    _tierKey: '',
    _upKey: '',
    _lastTap: 0,
    _pulseLock: 0,

    init(send) {
      this.onSend = send;
      this.el = {
        meName: $('rMeName'), meProd: $('rMeProd'), meNum: $('rMeNum'),
        foeName: $('rFoeName'), foeProd: $('rFoeProd'), foeNum: $('rFoeNum'),
        timer: $('rTimer'), fillMe: $('rFillMe'), fillFoe: $('rFillFoe'),
        raceLbl: $('rRaceLbl'), tap: $('rTap'), tapGain: $('rTapGain'),
        ripple: $('rRipple'), list: $('rList'), ups: $('rUps'),
        pulse: $('rPulse'), pulseCd: $('rPulseCd'),
        screen: $('reactorScreen'), me: $('rMe'), foe: $('rFoe'),
      };
      this._bind();
    },

    reset() {
      this.st = null;
      this._tierKey = '';
      this._upKey = '';
      if (this.el.list) this.el.list.innerHTML = '';
      if (this.el.ups) this.el.ups.innerHTML = '';
    },

    _bind() {
      // 点击注能：触摸与鼠标都走 pointerdown，延迟最低
      const tapEl = this.el.tap;
      if (tapEl) {
        tapEl.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          this.doTap(e);
        });
      }
      // 设备 / 升级 用事件委托，列表重建不用重绑
      if (this.el.list) {
        this.el.list.addEventListener('click', (e) => {
          const row = e.target.closest('[data-tier]');
          if (!row) return;
          const tier = Number(row.dataset.tier);
          const mode = e.target.closest('[data-qty]');
          const qty = mode ? mode.dataset.qty : '1';
          sfx('select');
          this.onSend({ t: 'buy', tier, qty: qty === 'max' ? 'max' : Number(qty) });
        });
      }
      if (this.el.ups) {
        this.el.ups.addEventListener('click', (e) => {
          const b = e.target.closest('[data-up]');
          if (!b) return;
          sfx('select');
          this.onSend({ t: 'buyUp', key: b.dataset.up });
        });
      }
      if (this.el.pulse) {
        this.el.pulse.addEventListener('click', () => {
          const now = performance.now();
          if (now - this._pulseLock < 400) return;
          this._pulseLock = now;
          sfx('bomb');
          this.onSend({ t: 'pulse' });
        });
      }
    },

    doTap(e) {
      const s = this.st;
      if (!s || s.phase !== 'playing') return;
      // 本地即时反馈：数字先跳，服务端快照随后校准（避免网络延迟让点击"卡"）
      this._opti = (this._opti || 0) + (s.tapGain || 1);
      this._paintSelf();
      this.ripple(e);
      floatNum(this.el.tap, '+' + fmt(s.tapGain || 1));
      sfx('tap');
      this.onSend({ t: 'tap' });
    },

    ripple(e) {
      const box = this.el.tap;
      if (!box) return;
      const r = box.getBoundingClientRect();
      const x = (e && e.clientX != null ? e.clientX - r.left : r.width / 2);
      const y = (e && e.clientY != null ? e.clientY - r.top : r.height / 2);
      const d = document.createElement('span');
      d.className = 'r-rip';
      d.style.left = x + 'px';
      d.style.top = y + 'px';
      box.appendChild(d);
      setTimeout(() => d.remove(), 620);
    },

    /* ---------------- 渲染 ---------------- */

    update(s) {
      const prev = this.st;
      this.st = s;
      this.seat = s.you;
      this._opti = 0;   // 收到快照就以服务端数字为准
      this.paint(s);
      // 里程碑 / 过载特效
      if (prev && s.fx && s.fx.length) {
        for (const f of s.fx) {
          if (f.k === 'mile') {
            floatNum(this.el.meNum, '里程碑 ×' + f.mult, 'mile');
            sfx('win');
          } else if (f.k === 'pulse' && f.to === s.you) {
            this.el.screen.classList.add('pulsed');
            setTimeout(() => this.el.screen.classList.remove('pulsed'), 900);
            sfx('lose');
          }
        }
      }
    },

    paint(s) {
      const self = s.self, foe = s.foe;
      this._paintSelf();
      if (this.el.foeNum) this.el.foeNum.textContent = fmt(foe.total);
      if (this.el.foeProd) this.el.foeProd.textContent = fmtRate(foe.prod);
      if (this.el.foeName) this.el.foeName.textContent = (s.seatNames && s.seatNames[s.foeSeat]) || '对手';

      // 竞速条：以目标为分母，双方都显示同一条轨道上的相对位置
      const T = s.target || 1e11;
      const pm = Math.min(100, (self.total / T) * 100);
      const pf = Math.min(100, (foe.total / T) * 100);
      if (this.el.fillMe) this.el.fillMe.style.width = pm + '%';
      if (this.el.fillFoe) this.el.fillFoe.style.width = pf + '%';
      if (this.el.raceLbl) {
        const lead = self.total >= foe.total ? '你领先' : '对手领先';
        this.el.raceLbl.textContent = '目标 ' + fmt(T) + ' · ' + lead;
      }

      if (this.el.timer) {
        const b = this.el.timer.querySelector('b');
        if (b) b.textContent = mmss(s.timeLeft);
        this.el.timer.classList.toggle('urgent', s.timeLeft <= 30);
      }
      if (this.el.tapGain) this.el.tapGain.textContent = '+' + fmt(s.tapGain);
      if (this.el.me) this.el.me.classList.toggle('lead', self.total >= foe.total);

      // 被过载时整个页面泛红
      if (this.el.screen) {
        this.el.screen.classList.toggle('debuffed', (self.debuff || 0) > 0);
      }

      // 过载按钮
      if (this.el.pulse) {
        const cd = self.pulseCd || 0;
        const cost = s.pulseCost || 0;
        this.el.pulse.disabled = cd > 0 || cost < 10 || s.phase !== 'playing';
        if (this.el.pulseCd) {
          this.el.pulseCd.textContent = cd > 0 ? Math.ceil(cd) + 's' : (cost < 10 ? '攒火花' : '耗 ' + fmt(cost));
        }
      }

      this.paintTiers(s);
      this.paintUps(s);
    },

    _paintSelf() {
      const s = this.st;
      if (!s) return;
      const shown = s.self.total + (this._opti || 0);
      if (this.el.meNum) this.el.meNum.textContent = fmt(shown);
      if (this.el.meProd) this.el.meProd.textContent = fmtRate(s.self.prod);
      if (this.el.meName) this.el.meName.textContent = (s.seatNames && s.seatNames[s.you]) || '你';
    },

    paintTiers(s) {
      const box = this.el.list;
      if (!box) return;
      // 只有「买得起的前后两档」会变，用轻量签名判断是否需要重建 DOM
      const key = s.tiers.map((t) => [
        t.owned, t.cost > s.self.sparks ? 0 : 1, t.mult, t.next,
      ].join('_')).join('|');
      if (key !== this._tierKey) {
        this._tierKey = key;
        box.innerHTML = s.tiers.map((t, i) => {
          const can = s.self.sparks >= t.cost;
          const near = t.next && t.next <= 4;
          return '<div class="r-item' + (can ? ' can' : '') + (near ? ' near' : '') + '" data-tier="' + i + '">' +
            '<div class="r-itemMain">' +
              '<b class="r-itemName">' + t.name + (t.mult > 1 ? '<u>×' + t.mult + '</u>' : '') + '</b>' +
              '<i class="r-itemOut">' + fmtRate(t.out * t.mult) + ' 每台</i>' +
            '</div>' +
            '<div class="r-itemRight">' +
              '<span class="r-own">' + t.owned + '</span>' +
              '<span class="r-cost">' + fmt(t.cost) + '</span>' +
            '</div>' +
            '<div class="r-itemHint">' + (near ? '再 ' + t.next + ' 台翻倍' : '') + '</div>' +
          '</div>';
        }).join('');
      } else {
        // 只更新数字，避免整表闪烁
        const items = box.children;
        for (let i = 0; i < items.length && i < s.tiers.length; i++) {
          const t = s.tiers[i], it = items[i];
          const can = s.self.sparks >= t.cost;
          it.classList.toggle('can', can);
          const own = it.querySelector('.r-own');
          const cost = it.querySelector('.r-cost');
          if (own) own.textContent = t.owned;
          if (cost) cost.textContent = fmt(t.cost);
        }
      }
    },

    paintUps(s) {
      const box = this.el.ups;
      if (!box) return;
      const key = s.upgrades.map((u) => u.level + '_' + (s.self.sparks >= u.cost ? 1 : 0)).join('|');
      if (key !== this._upKey) {
        this._upKey = key;
        box.innerHTML = s.upgrades.map((u) => {
          const can = s.self.sparks >= u.cost;
          return '<button class="r-up' + (can ? ' can' : '') + '" data-up="' + u.key + '">' +
            '<b>' + u.name + ' Lv' + u.level + '</b>' +
            '<i>' + u.desc + '</i>' +
            '<s>' + fmt(u.cost) + '</s>' +
          '</button>';
        }).join('');
      }
    },
  };

  /** 在元素上方飘一个数字 */
  function floatNum(anchor, text, cls) {
    if (!anchor) return;
    const box = anchor.getBoundingClientRect();
    const d = document.createElement('span');
    d.className = 'r-float' + (cls ? ' ' + cls : '');
    d.textContent = text;
    d.style.left = (box.left + box.width / 2) + 'px';
    d.style.top = (box.top) + 'px';
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 780);
  }

  window.REACTORUI = UI;
})();
