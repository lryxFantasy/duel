'use strict';
/* 单机版网络层：接口与联机版 Net 完全一致（on / send / connect / restore / reset / loadName / saveName），
   但 "连接" 是一条内存环路 —— 发出的消息直接进 engine.handle()，服务器推回来的消息立刻派发给 UI。
   这样 app.js 和九个 UI 一行都不用改。 */
(function () {
  const LS = {
    name: 'duel.name',
    room: 'duel.room',
    seat: 'duel.seat',
    kind: 'duel.kind',
  };

  const Net = {
    local: true,
    ws: null,
    ready: false,
    code: null,
    seat: -1,
    kind: null,
    name: '',
    pub: null,
    rtt: 0,
    _handlers: {},
    _q: [],
    _closedByUser: false,
    _pingTimer: null,
    _conn: null,

    on(t, fn) {
      (this._handlers[t] || (this._handlers[t] = [])).push(fn);
      return this;
    },
    _emit(t, d) {
      const a = this._handlers[t];
      if (a) for (const fn of a) { try { fn(d); } catch (e) { console.error(t, e); } }
      const b = this._handlers['*'];
      if (b) for (const fn of b) { try { fn(t, d); } catch (e) { console.error(e); } }
    },

    /** 本地"连接"：建一条假连接，把 engine 推来的消息转成事件 */
    connect() {
      if (this.ready) return;
      const self = this;
      this._conn = {
        room: null,
        seat: -1,
        ip: '127.0.0.1',
        token: null,
        closed: false,
        rl: { hit: () => true, strikes: 0 },
        send(m) { self._recv(m); },
        close() {},
        on() {},
      };
      this.ready = true;
      this._closedByUser = false;
      this._emit('open');
      // 单机版直接给一个房间：不用输邀请码，点哪款就玩哪款
      if (!this.code) this.send({ t: 'create', kind: this.kind || 'ddz', name: this.name });
      while (this._q.length) this._deliver(this._q.shift());
    },

    /** 收到的服务器消息：与联机版 ws.onmessage 同款处理 */
    _recv(m) {
      if (!m || !m.t) return;
      if (m.t === 'joined') {
        this.code = m.code; this.seat = m.seat; this.kind = m.kind;
        try {
          localStorage.setItem(LS.room, m.code);
          localStorage.setItem(LS.seat, String(m.seat));
          localStorage.setItem(LS.kind, m.kind);
        } catch (e) {}
        // 单机：进房后自动补机器人，直接开打
        setTimeout(() => { if (this.ready) this.send({ t: 'addBot' }); }, 30);
        // 单机：房间开好了，但先把人放在大厅里挑游戏，别一进来就被拽进斗地主
        let tries = 0;
        const land = setInterval(() => {
          if (window.App && App.goLobby) { clearInterval(land); try { App.goLobby(); } catch (e) {} return; }
          if (++tries > 120) clearInterval(land);
        }, 50);
      }
      if (m.t === 'rejoinFail') {
        this.code = null; this.seat = -1;
        try { localStorage.removeItem(LS.room); localStorage.removeItem(LS.seat); } catch (e) {}
      }
      this._emit(m.t, m);
    },

    send(o) {
      if (!this.ready || !this._conn) { this._q.push(o); return; }
      this._deliver(o);
    },
    _deliver(o) {
      // 排到微任务里，避免 UI 在处理消息的过程中被同步重入
      queueMicrotask(() => {
        try { window.DUEL.handle(this._conn, o); } catch (e) { console.error('[engine]', e); this._emit('err', { msg: '出错了：' + e.message }); }
      });
    },

    reset() {
      const code = this.code;
      if (code != null && window.DUEL) window.DUEL.rooms.delete(code);
      this.code = null; this.seat = -1; this.kind = null;
      try {
        localStorage.removeItem(LS.room);
        localStorage.removeItem(LS.seat);
        localStorage.removeItem(LS.kind);
      } catch (e) {}
      if (this._conn) { this._conn.room = null; this._conn.seat = -1; }
      this._q.length = 0;
      this._emit('close');
    },

    restore() {
      try {
        const code = localStorage.getItem(LS.room);
        const seat = localStorage.getItem(LS.seat);
        const kind = localStorage.getItem(LS.kind);
        if (code && seat != null) { this.code = code; this.seat = Number(seat); this.kind = kind; return true; }
      } catch (e) {}
      return false;
    },

    loadName() {
      try { return localStorage.getItem(LS.name) || ''; } catch (e) { return ''; }
    },
    saveName(n) {
      this.name = n;
      try { localStorage.setItem(LS.name, n); } catch (e) {}
    },
  };

  window.Net = Net;
})();
