'use strict';
/* 应用主控：路由、状态机、事件绑定 */
(function () {
  const $ = (id) => document.getElementById(id);

  const KIND_LABEL = {
    ddz: '斗地主', pool: '台球', gomoku: '五子棋', reversi: '翻转棋', c4: '四子棋',
    reactor: '炉心', snake: '蛇蛇对决', bomber: '炸弹人', breaker: '打砖块',
  };

  /* 每个游戏怎么玩：卡片长按 / 「? 玩法」按钮打开 */
  const HELP = {
    ddz: {
      name: '斗地主', tag: '三人局 · 17 张牌 · 叫分抢地主',
      steps: [
        '叫分：轮到你时点 1/2/3 分，叫得最高的人是地主，多拿 3 张底牌。都不叫就重发。',
        '出牌：点牌选中（会抬起），再点「出牌」。要压过上一手，或点「不要」过。「提示」会自动帮你挑能压过的最小牌。',
        '牌型：单张、对子、三张、三带一、三带二、顺子（5 张以上连号）、连对（3 对以上）、飞机（连续三张）、四带二、炸弹（四张同点）、王炸（双王）。',
        '炸弹和王炸能压任何牌型，倍数翻倍。先出完牌的一方赢，农民两人任意一人出完即农民赢。',
      ],
      tip: '一个人也能玩：房间里点「加机器人对战」，两个 AI 陪你打。',
    },
    pool: {
      name: '台球', tag: '8 球 · 真实物理 · 两人对战',
      steps: [
        '瞄准：手指按住白球往后拖，拖得越远力度越大，松手击球。虚线是球的路线，透明球是撞击点。',
        '旋转：右下角圆盘调击球点（上=高杆跟进，下=低杆回缩，左右=加塞）。双击圆盘复位。',
        '分组：第一颗落袋的球决定你的花色（全色 1-7 / 花色 9-15）。打完自己组再打 8 号球。',
        '犯规：白球没碰到任何球、白球落袋、先碰对方球 → 对方获得自由球，可以拖动白球摆位置。',
      ],
      tip: '台球必须两个真人，不能加机器人。',
    },
    gomoku: {
      name: '五子棋', tag: '15×15 · 无禁手 · 先连五者胜',
      steps: [
        '黑先白后，轮流在交叉点落子。',
        '横、竖、斜任意方向先连成五颗同色子即获胜。',
        '点交叉点落子，落子后不可移动。',
        '机器人会堵你的活三、冲四，也会自己做双三。',
      ],
      tip: '一个人也能玩：加机器人即可。',
    },
    reversi: {
      name: '翻转棋', tag: '8×8 · 夹住就翻 · 子多者胜',
      steps: [
        '黑先。你只能下在能「夹住」对方棋子的位置（棋盘上用金点标出）。',
        '落子后，被夹在中间的一条或多条对方棋子全部翻成你的颜色。',
        '如果当前方没有合法位置，会自动跳过（pass）。',
        '棋盘下满或双方都无法落子时，子多的一方获胜。',
      ],
      tip: '抢四个角最关键 —— 角上的子永远翻不掉。',
    },
    c4: {
      name: '四子棋', tag: '7×6 · 重力落子 · 连四者胜',
      steps: [
        '红方先手。点某一列，棋子会落到底部空位。',
        '横、竖、斜任意方向先连成四颗同色即获胜。',
        '列满了就不能再下那一列。',
        '机器人会同时算自己的四连和你的四连，记得别只盯着进攻。',
      ],
      tip: '中间列最值钱 —— 从中间出发能凑出最多的斜线。',
    },
    reactor: {
      name: '炉心', tag: '增量竞速 · 数字指数增长 · 先到 1e11',
      steps: [
        '点中间的大按钮「注能」攒火花，攒够就买设备。设备会自动产能。',
        '六档设备从线圈到奇点，越贵产量越高。持有量达到 10/25/50/100/150 台时，该档产量翻倍 —— 这是变强的关键。',
        '两个升级：注能威力（点击收益 ×2）、全局倍率（所有产量 +30%）。',
        '花 25% 火花可以给对方上「过载」：他的产量降到 55%，持续 12 秒。冷却 22 秒，看准时机用。',
        '谁先把总火花推到 1e11（100B）谁赢，或者 5 分钟到时比大小。',
      ],
      tip: '第一优先永远是凑里程碑翻倍，不要平均撒钱。',
    },
    snake: {
      name: '蛇蛇对决', tag: '19×15 · 三局两胜 · 撞上就死',
      steps: [
        '转向：在画布上下左右滑动，或用键盘方向键 / WASD。',
        '吃果子变长（金果 +3 节）。撞墙、撞自己、撞对方都算死。',
        '一方死掉另一方得一分，先拿两分赢下整场。',
        '速度会随吃果子数量慢慢加快，越到后面越考验预判。',
      ],
      tip: '别贪最后一口 —— 先保证活着比多长两节重要。',
    },
    bomber: {
      name: '炸弹人', tag: '15×13 · 三局两胜 · 炸掉对方',
      steps: [
        '移动：左下角摇杆按住拖动，或用键盘方向键。',
        '放弹：右下角红色按钮（或空格）。炸弹 2.3 秒后炸成十字火焰，范围 2 格。',
        '火焰能炸开砖块，砖块里可能掉道具：B=多一颗弹、R=范围 +1、S=移速 +1。',
        '炸到对方得分，先拿两分赢。小心别把自己困死。',
      ],
      tip: '炸完砖块先撤，别站在原地等火。',
    },
    breaker: {
      name: '打砖块', tag: '7×5 砖阵 · 三局两胜 · 先清完者胜',
      steps: [
        '控板：手指在画布上左右拖动，或用键盘左右键。',
        '发球：点击画布（或空格）把球打出去。',
        '球击中板的不同位置会改变反弹角度 —— 想打斜线就故意用板的边缘接球。',
        '每打掉一块球会略微加速。你有 3 条命，掉光了这局就输。',
      ],
      tip: '球快的时候提前把板移到落点，别追着球跑。',
    },
  };

  const App = {
    kind: 'ddz',
    screen: 'lobby',
    browsing: false,       // 在房间里但正停在大厅挑游戏：此时别被对局快照强行拽回牌桌
    myName: '',
    seat: 0,
    roomKind: null,
    overShown: false,
    _lastDdzOver: false,
    _lastPoolOver: false,
    pendingKind: null,

    show(name) {
      if (this.screen === name) return;
      document.querySelectorAll('.screen').forEach(s => s.classList.remove('active'));
      const el = $(name);
      if (el) el.classList.add('active');
      this.screen = name;
      // 只要真的进了对局屏，就不再算"在大厅挑游戏"
      if (this.isGameScreen(name)) {
        this.browsing = false;
        // 在大厅期间被拦下的结束浮层，回到牌桌时补弹
        if (this._pendingOver) {
          const o = this._pendingOver; this._pendingOver = null;
          setTimeout(() => this.overlay(o.title, o.text, o.ok, o.win), 80);
        }
      }
      const bf = $('backFloat');
      if (bf) bf.classList.toggle('show', this.isGameScreen(name));
      this.paintFS();
      if (name === 'poolScreen' && window.POOLUI) setTimeout(() => POOLUI.resize(), 30);
      if (name === 'gomokuScreen' && window.GOMOKUUI) setTimeout(() => GOMOKUUI.resize(), 30);
      if (name === 'reversiScreen' && window.REVERSUI) setTimeout(() => REVERSUI.resize(), 30);
      if (name === 'c4Screen' && window.C4UI) setTimeout(() => C4UI.resize(), 30);
      if (name === 'snakeScreen' && window.SNAKEUI) setTimeout(() => SNAKEUI.resize(), 30);
      if (name === 'bomberScreen' && window.BOMBERUI) setTimeout(() => BOMBERUI.resize(), 30);
      if (name === 'breakerScreen' && window.BREAKERUI) setTimeout(() => BREAKERUI.resize(), 30);
      if (name === 'reactorScreen' && window.REACTORUI) setTimeout(() => REACTORUI.resize && REACTORUI.resize(), 30);
      this.paintRoomBar();
    },

    /** 大厅顶部条：房间还在时显示邀请码 + 「回到牌桌」，这样换游戏不用退房 */
    paintRoomBar() {
      const bar = $('roomBar');
      if (!bar) return;
      const inRoom = Net.code != null && Net.seat >= 0;
      bar.hidden = !inRoom;
      if (!inRoom) return;
      const c = $('rbCode');
      if (c) c.textContent = Net.code;
      const hint = $('secHint');
      if (hint) hint.textContent = '点任意一款直接换局（房间 ' + Net.code + ' 不变）';
      const back = $('rbBack');
      if (back) back.hidden = !this.roomKind;
    },

    /** 回大厅但保留房间 —— 这是"一个房间一直玩、随时换游戏"的入口 */
    goLobby() {
      this.hideOverlay();
      this._pendingOver = null;
      this.browsing = true;
      this.show('lobby');
      this.paintRoomBar();
    },

    /** 对局快照想切屏时统一走这里：正在大厅挑游戏就别拽回去 */
    autoShow(name) {
      if (this.browsing) return false;
      if (this.screen !== name) this.show(name);
      return true;
    },

    /** 哪些屏算"对局中"：显示返回按钮、断线提示、全屏浮动入口 */
    isGameScreen(name) {
      return name === 'ddzScreen' || name === 'poolScreen'
        || name === 'gomokuScreen' || name === 'reversiScreen' || name === 'c4Screen'
        || name === 'reactorScreen'
        || name === 'snakeScreen' || name === 'bomberScreen' || name === 'breakerScreen';
    },

    /** 房间类型 → 屏幕 id */
    screenOfKind(kind) {
      if (kind === 'pool') return 'poolScreen';
      if (kind === 'gomoku') return 'gomokuScreen';
      if (kind === 'reversi') return 'reversiScreen';
      if (kind === 'c4') return 'c4Screen';
      if (kind === 'reactor') return 'reactorScreen';
      if (kind === 'snake') return 'snakeScreen';
      if (kind === 'bomber') return 'bomberScreen';
      if (kind === 'breaker') return 'breakerScreen';
      return 'ddzScreen';
    },

    toast(msg, ms) {
      const t = $('toast');
      t.textContent = msg;
      t.classList.add('show');
      clearTimeout(this._tt);
      this._tt = setTimeout(() => t.classList.remove('show'), ms || 1900);
    },

    overlay(title, text, ok, win) {
      // 用户回大厅挑游戏时，后台对局结束不能弹浮层盖住大厅。
      // 浮层是全屏遮罩 z-index 60 —— 盖上去之后卡片、按钮全点不到，
      // 用户看到的现象就是「主页面点不动、划不动」。
      if (this.browsing) { this._pendingOver = { title, text, ok, win }; return; }
      $('ovTitle').textContent = title;
      $('ovTitle').className = win ? 'win' : 'lose';
      $('ovText').innerHTML = text;
      // 浮层卡片自身也带上胜负气质（金色 / 冷灰）
      const card = document.querySelector('#overlay .ov-card');
      if (card) {
        card.classList.toggle('win', !!win);
        card.classList.toggle('lose', !win);
      }
      $('overlay').classList.add('show');
      this.overShown = true;
    },
    hideOverlay() { $('overlay').classList.remove('show'); this.overShown = false; },

    // ---------------------------------------------------------- 启动
    boot() {
      const nm = Net.loadName();
      this.myName = nm || ('玩家' + (100 + Math.floor(Math.random() * 899)));
      $('myName').value = nm || '';
      Net.name = this.myName;

      this.bindSound();
      this.bindInstall();
      this.bindFullscreen();
      this.bindLobby();
      this.bindWaiting();
      this.bindOverlay();
      DDZUI.init((m) => Net.send(m));
      POOLUI.init((m) => Net.send(m));
      GOMOKUUI.init((m) => Net.send(m));
      REVERSUI.init((m) => Net.send(m));
      C4UI.init((m) => Net.send(m));
      if (window.REACTORUI) REACTORUI.init((m) => Net.send(m));
      if (window.SNAKEUI) SNAKEUI.init((m) => Net.send(m));
      if (window.BOMBERUI) BOMBERUI.init((m) => Net.send(m));
      if (window.BREAKERUI) BREAKERUI.init((m) => Net.send(m));
      this.bindNet();
      Net.connect();

      // 尝试续接
      if (Net.restore()) {
        const savedKind = Net.kind;
        this.kind = savedKind || 'ddz';
      }

      // 返回按钮
      // 棋类重开
      ['rematchGm', 'rematchRv', 'rematchC4', 'rematchReactor', 'rematchSnake', 'rematchBomber', 'rematchBreaker'].forEach((id) => {
        const b = $(id);
        if (!b) return;
        b.addEventListener('click', () => {
          if (window.SFX) SFX.sfx('tap');
          Net.send({ t: 'rematch' });
          this.hideOverlay();
        });
      });

      $('backFloat').addEventListener('click', () => {
        if (this.isGameScreen(this.screen)) this.goLobby();
      });
    },

    // ---------------------------------------------------------- 声音
    bindSound() {
      const sfxBtn = $('sfxToggle'), bgmBtn = $('bgmToggle');
      const wantSfx = localStorage.getItem('duel.sfx') !== '0';
      const wantBgm = localStorage.getItem('duel.bgm') !== '0';

      const paint = () => {
        sfxBtn.classList.toggle('on', SFX.enabled);
        bgmBtn.classList.toggle('on', SFX.bgmOn);
        sfxBtn.querySelector('.sndIco').textContent = SFX.enabled ? '🔊' : '🔇';
        bgmBtn.querySelector('.sndIco').textContent = SFX.bgmOn ? '🎵' : '🎵';
      };

      // 先把存下来的开关状态落到引擎（还没 AudioContext 时只是记标志）
      SFX.setEnabled(wantSfx);
      SFX.setBgm(wantBgm);
      paint();

      // 浏览器要求用户手势后才能出声：第一次交互解锁并开始 BGM
      let unlocked = false;
      const unlock = () => {
        if (unlocked) return;
        unlocked = true;
        SFX.unlock();
        SFX.setEnabled(wantSfx);
        SFX.setBgm(wantBgm);
        paint();
        window.removeEventListener('pointerdown', unlock);
        window.removeEventListener('keydown', unlock);
      };
      window.addEventListener('pointerdown', unlock);
      window.addEventListener('keydown', unlock);

      sfxBtn.addEventListener('click', () => {
        unlock();
        const v = !SFX.enabled;
        SFX.setEnabled(v);
        localStorage.setItem('duel.sfx', v ? '1' : '0');
        paint();
        if (v) SFX.sfx('tap');
        this.toast(v ? '音效已开' : '音效已关', 1200);
      });
      bgmBtn.addEventListener('click', () => {
        unlock();
        const v = !SFX.bgmOn;
        SFX.setBgm(v);
        localStorage.setItem('duel.bgm', v ? '1' : '0');
        paint();
        this.toast(v ? '音乐已开' : '音乐已关', 1200);
      });
    },

    // ---------------------------------------------------------- 装到桌面
    bindInstall() {
      const btn = $('installBtn'), tip = $('iosTip');
      const ua = navigator.userAgent || '';
      const isIOS = /iphone|ipad|ipod/i.test(ua);
      const standalone = window.matchMedia('(display-mode: standalone)').matches
        || window.navigator.standalone === true;

      // 已经是装好的 App，什么都不用显示
      if (standalone) return;

      const viaSafari = isIOS && /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);

      // 默认就显示入口：beforeinstallprompt 不是每个浏览器/环境都会触发，
      // 只靠它会让用户根本看不到安装按钮（实测 Edge headless 不触发）。
      if (btn) btn.hidden = false;
      // iOS Safari 不支持 beforeinstallprompt，只能给文字引导
      if (viaSafari && tip) tip.hidden = false;

      let prompt = null;
      window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        prompt = e;
      });

      if (btn) {
        btn.addEventListener('click', async () => {
          if (window.SFX && SFX.sfx) SFX.sfx('tap');
          if (!prompt) {
            // 没有原生安装提示：给具体到平台的手动路径
            if (isIOS) this.toast(viaSafari ? '点底部「分享」→「添加到主屏幕」' : '先在 Safari 里打开本页再安装', 4000);
            else this.toast('点浏览器右上角菜单 →「安装应用」或「添加到主屏幕」', 4000);
            return;
          }
          btn.hidden = true;
          prompt.prompt();
          const r = await prompt.userChoice.catch(() => ({}));
          prompt = null;
          if (r && r.outcome === 'accepted') this.toast('已添加到桌面', 2200);
          else btn.hidden = false;
        });
      }

      window.addEventListener('appinstalled', () => {
        if (btn) btn.hidden = true;
        if (tip) tip.hidden = true;
        this.toast('装好了，桌面找「双人游戏」', 2600);
      });
    },

    // ---------------------------------------------------------- 全屏
    isFS() {
      return !!(document.fullscreenElement || document.webkitFullscreenElement);
    },

    async toggleFS(force) {
      const want = force === undefined ? !this.isFS() : !!force;
      try {
        if (want) {
          const el = document.documentElement;
          const fn = el.requestFullscreen || el.webkitRequestFullscreen;
          if (!fn) { this.toast('这个浏览器不支持全屏，试试装到桌面', 2600); return; }
          // iOS Safari 老版本用 webkit 前缀且必须在用户手势里同步调用
          await fn.call(el, { navigationUI: 'hide' }).catch(() => fn.call(el));
        } else {
          const fn = document.exitFullscreen || document.webkitExitFullscreen;
          if (fn) await fn.call(document).catch(() => {});
        }
      } catch (e) {
        this.toast('全屏被浏览器拦下了，试试装到桌面', 2400);
      }
      this.paintFS();
    },

    paintFS() {
      const on = this.isFS();
      const b = $('fsToggle'), f = $('fsFloat');
      if (b) {
        b.classList.toggle('on', on);
        const ico = b.querySelector('.sndIco'), tx = b.querySelector('.sndTx');
        if (ico) ico.textContent = on ? '⛶' : '⛶';
        if (tx) tx.textContent = on ? '退出全屏' : '全屏';
      }
      if (f) f.classList.toggle('show', !on && this.isGameScreen(this.screen));
      // 全屏切换会改变可用高度 → 让台球重算画布尺寸
      if (window.POOLUI) setTimeout(() => POOLUI.resize(), 60);
    },

    bindFullscreen() {
      const b = $('fsToggle'), f = $('fsFloat');
      if (b) b.addEventListener('click', () => { if (window.SFX) SFX.sfx('tap'); this.toggleFS(); });
      if (f) f.addEventListener('click', () => this.toggleFS(true));

      const onChange = () => this.paintFS();
      document.addEventListener('fullscreenchange', onChange);
      document.addEventListener('webkitfullscreenchange', onChange);

      // 台球页「横屏」按钮：全屏 + 尝试锁定横屏（安卓支持，iOS 不支持就只做全屏）
      const rot = $('rotBtn');
      if (rot) {
        rot.addEventListener('click', async () => {
          if (window.SFX) SFX.sfx('tap');
          if (!this.isFS()) await this.toggleFS(true);
          const scr = screen.orientation;
          try {
            if (scr && scr.lock) {
              await scr.lock('landscape');
              this.toast('已切到横屏', 1600);
              return;
            }
          } catch (e) { /* 桌面浏览器/iOS 不支持，落到提示 */ }
          this.toast('把手机横过来放，台面会自动变宽', 2600);
        });
      }

      // 竖屏锁定状态在 iOS 上没法读，用尺寸变化尽力同步
      this.paintFS();
    },

    bindLobby() {
      document.querySelectorAll('.gcard').forEach(c => {
        c.addEventListener('click', () => {
          document.querySelectorAll('.gcard').forEach(x => x.classList.remove('on'));
          c.classList.add('on');
          this.kind = c.dataset.kind;
          // 已经在房间里 → 直接换游戏，房间码和座位都不变，不用再输邀请码
          if (Net.code != null && Net.seat >= 0) {
            if (window.SFX) { try { SFX.sfx('tap'); } catch {} }
            this.browsing = false;   // 点了卡就是要玩这一款
            this._pendingOver = null;
            Net.send({ t: 'switchKind', kind: c.dataset.kind });
            this.toast('正在换成' + KIND_LABEL[c.dataset.kind]);
          }
        });
        // 长按/右键看玩法
        c.addEventListener('contextmenu', (e) => { e.preventDefault(); this.showHelp(c.dataset.kind); });
      });
      // 默认选中
      const first = document.querySelector('.gcard[data-kind="ddz"]');
      if (first) first.classList.add('on');
      // 长按看说明书
      document.querySelectorAll('.gcard').forEach((c) => {
        let tm = null;
        c.addEventListener('touchstart', () => {
          tm = setTimeout(() => { tm = null; this.showHelp(c.dataset.kind); }, 480);
        }, { passive: true });
        const clear = () => { if (tm) { clearTimeout(tm); tm = null; } };
        c.addEventListener('touchend', clear);
        c.addEventListener('touchmove', clear);
        c.addEventListener('touchcancel', clear);
      });

      $('createBtn').addEventListener('click', () => {
        this.myName = ($('myName').value || '').trim() || this.myName;
        Net.saveName(this.myName); Net.name = this.myName;
        Net.send({ t: 'create', kind: this.kind, name: this.myName });
      });

      $('joinBtn').addEventListener('click', () => {
        const code = ($('codeIn').value || '').trim().toUpperCase();
        if (code.length < 4) { this.toast('请输入 4 位邀请码'); return; }
        this.myName = ($('myName').value || '').trim() || this.myName;
        Net.saveName(this.myName); Net.name = this.myName;
        Net.send({ t: 'join', code, name: this.myName });
      });

      $('codeIn').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('joinBtn').click(); });

      $('myName').addEventListener('change', () => {
        const n = ($('myName').value || '').trim();
        if (!n) return;
        this.myName = n; Net.saveName(n); Net.name = n;
        if (Net.code) Net.send({ t: 'name', name: n });
      });

      // 房间条：回到牌桌 / 退出房间
      if ($('rbBack')) $('rbBack').addEventListener('click', () => {
        if (this.roomKind) this.show(this.screenOfKind(this.roomKind));
        else this.toast('还没开局');
      });
      if ($('rbQuit')) $('rbQuit').addEventListener('click', () => this.leave());
      if ($('helpBtn')) $('helpBtn').addEventListener('click', () => this.showHelp(this.kind));

      // 邀请链接带 ?code=XXXX —— 对方点开就自动填好邀请码
      try {
        const q = new URLSearchParams(location.search);
        const c = (q.get('code') || '').trim().toUpperCase();
        if (/^[A-Z0-9]{4}$/.test(c)) {
          $('codeIn').value = c;
          setTimeout(() => this.toast('邀请码已填好，点「加入」'), 700);
          q.delete('code');
          const rest = q.toString();
          history.replaceState(null, '', location.pathname + (rest ? '?' + rest : ''));
        }
      } catch {}

      this.bindPub();
      this.bindHelp();
    },

    // ---------------------------------------------------------- 玩法说明
    bindHelp() {
      const close = $('hsClose');
      if (close) close.addEventListener('click', () => { $('helpSheet').hidden = true; });
      const sheet = $('helpSheet');
      if (sheet) sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.hidden = true; });
    },

    showHelp(kind) {
      const h = HELP[kind] || HELP.ddz;
      const sheet = $('helpSheet');
      if (!sheet) return;
      $('hsTitle').textContent = h.name;
      $('hsTag').textContent = h.tag;
      $('hsTip').textContent = h.tip || '';
      const ol = $('hsSteps');
      ol.innerHTML = '';
      h.steps.forEach((s) => {
        const li = document.createElement('li');
        li.textContent = s;
        ol.appendChild(li);
      });
      sheet.hidden = false;
      if (window.SFX) { try { SFX.sfx('tap'); } catch {} }
    },

    // ---------------------------------------------------------- 公网地址
    bindPub() {
      const copy = async (txt, okMsg) => {
        try {
          if (navigator.clipboard) { await navigator.clipboard.writeText(txt); this.toast(okMsg); return; }
        } catch {}
        const ta = document.createElement('textarea');
        ta.value = txt; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); this.toast(okMsg); } catch {}
        ta.remove();
      };

      $('pubCopy').addEventListener('click', () => {
        copy($('pubUrl').textContent, '公网地址已复制');
      });

      $('pubShare').addEventListener('click', async () => {
        const url = $('pubUrl').textContent;
        if (navigator.share) {
          try { await navigator.share({ title: '双人小游戏', text: '来玩！' + url, url }); return; } catch {}
        }
        copy(url, '已复制，发给对方即可');
      });

      const paint = (url) => {
        const box = $('pubBox');
        if (!url) { box.hidden = true; return; }
        $('pubUrl').textContent = url;
        box.hidden = false;
        if (navigator.share) $('pubShare').hidden = false;
        // 二维码由服务端 /qr 现算，地址一变就换图
        const img = $('pubQr');
        if (img && this._qrUrl !== url) {
          this._qrUrl = url;
          img.onload = () => { img.hidden = false; const t = $('pubTip'); if (t) t.hidden = false; };
          img.onerror = () => { img.hidden = true; const t = $('pubTip'); if (t) t.hidden = true; };
          img.src = '/qr?u=' + encodeURIComponent(url) + '&s=8';
        }
        // 公网地址变了，等待页的邀请码也要换域名
        const cs = document.getElementById('codeShow');
        if (cs && cs.textContent && cs.textContent !== '----') this.paintInvite(cs.textContent);
      };
      this._paintPub = paint;

      Net.on('pub', paint);
      if (Net.pub) paint(Net.pub);

      // 隧道可能比首屏慢，轮询 /ip 兜底
      let tries = 0;
      const poll = () => {
        if (Net.pub || tries++ > 30) return;
        fetch('/ip', { cache: 'no-store' })
          .then(r => r.json())
          .then(d => { if (d && d.pub) paint(d.pub); else setTimeout(poll, 1500); })
          .catch(() => setTimeout(poll, 2500));
      };
      setTimeout(poll, 1200);
    },

    bindWaiting() {
      $('copyBtn').addEventListener('click', () => {
        const code = $('codeShow').textContent;
        const link = location.origin + '/?code=' + encodeURIComponent(code);
        const txt = '来玩！打开 ' + link + ' 直接进（邀请码 ' + code + '）';
        const done = () => this.toast('邀请链接已复制，发微信即可');
        if (navigator.clipboard) {
          navigator.clipboard.writeText(txt).then(done, () => this.toast('邀请码：' + code));
        } else this.toast('邀请码：' + code);
      });
      // 截图用的快捷：长按二维码复制链接
      const iq = $('invQr');
      if (iq) iq.addEventListener('click', () => $('copyBtn').click());
      $('addBotBtn').addEventListener('click', () => Net.send({ t: 'addBot' }));
      $('startBtn').addEventListener('click', () => Net.send({ t: 'start' }));
      $('leaveBtn').addEventListener('click', () => this.leave());
    },

    // 邀请二维码：把「公网地址 + 邀请码」编成一张图，对方扫一下就进房
    paintInvite(code) {
      const box = $('invBox'), img = $('invQr');
      if (!box || !img || !code || code === '----') { if (box) box.hidden = true; return; }
      const base = Net.pub || location.origin;
      const link = base + '/?code=' + encodeURIComponent(code);
      if (this._invKey === link) return;
      this._invKey = link;
      img.onload = () => { box.hidden = false; };
      img.onerror = () => { box.hidden = true; };
      img.src = '/qr?u=' + encodeURIComponent(link) + '&s=8';
    },

    bindOverlay() {
      $('ovMain').addEventListener('click', () => {
        this.hideOverlay();
        Net.send({ t: 'rematch' });
      });
      // 「回大厅」不再是退房 —— 房间保留，可以在这个房间里继续换别的游戏玩
      $('ovBack').addEventListener('click', () => this.goLobby());
      const rp = $('rematchPool');
      if (rp) rp.addEventListener('click', () => Net.send({ t: 'rematch' }));

      // 全局按钮点击音
      document.addEventListener('pointerdown', (e) => {
        const b = e.target.closest('.btn-p,.btn-g,.btn-t,.act,.bid,.mini,.gcard,.sndBtn,.helpBtn,.hsClose');
        if (b && window.SFX) { try { SFX.sfx('tap'); } catch {} }
      }, true);
    },

    // 退出房间（真正离开，清掉房间信息；下次要重新建房/输码）
    leave() {
      Net.reset();
      DDZUI.reset(); POOLUI.reset();
      this.hideOverlay();
      this.roomKind = null;
      this.show('lobby');
      this.paintRoomBar();
      setTimeout(() => Net.connect(), 60);
    },

    // ---------------------------------------------------------- 网络事件
    bindNet() {
      Net.on('hello', () => {
        if (Net.code != null && Net.seat >= 0) {
          // 已恢复，等待 joined
        }
      });

      Net.on('joined', (m) => {
        this.seat = m.seat;
        this.roomKind = m.kind;
        DDZUI.setSeat(m.seat);
        POOLUI.setSeat(m.seat);
        if (window.GOMOKUUI) GOMOKUUI.seat = m.seat;
        if (window.REVERSUI) REVERSUI.seat = m.seat;
        if (window.C4UI) C4UI.seat = m.seat;
        if (window.SNAKEUI) SNAKEUI.seat = m.seat;
        if (window.BOMBERUI) BOMBERUI.seat = m.seat;
        if (window.BREAKERUI) BREAKERUI.seat = m.seat;
        if (m.resumed) {
          this.toast('已重连');
          this.show(this.screenOfKind(m.kind));
        }
      });

      Net.on('rejoinFail', () => {
        if (this.screen !== 'lobby') {
          this.toast('房间已解散');
          this.roomKind = null;
          this.show('lobby');
        }
      });

      Net.on('lobby', (m) => {
        this.roomKind = m.kind;
        $('codeShow').textContent = m.code;
        this.paintInvite(m.code);
        const list = $('seatList');
        const nm = m.names || ['玩家1', '玩家2'];
        list.innerHTML = '';
        for (let i = 0; i < 2; i++) {
          const d = document.createElement('div');
          const present = m.present ? m.present[i] : true;
          d.className = 'seatRow' + (present || m.bot[i] ? '' : ' empty') + (i === m.seat ? ' me' : '');
          const av = document.createElement('span'); av.className = 'av';
          av.textContent = m.bot[i] ? '机' : (i === 0 ? 'A' : 'B');
          const b = document.createElement('b');
          b.textContent = present || m.bot[i] ? (nm[i] || (i === 0 ? '玩家1' : '玩家2')) : '等待加入…';
          const tg = document.createElement('span'); tg.className = 'tag';
          tg.textContent = i === m.seat ? '你' : (m.bot[i] ? '机器人' : (present ? '已就位' : '空位'));
          d.append(av, b, tg);
          list.appendChild(d);
        }
        const noHuman2 = !(m.present && m.present[1]);
        $('addBotBtn').classList.toggle('show', m.kind !== 'pool' && noHuman2);
        $('addBotBtn').textContent = m.bot[1] ? '移除机器人' : '加机器人对战';
        const ready = (m.present && m.present[0] && m.present[1])
          || (m.kind !== 'pool' && m.bot[1] && m.present && m.present[0]);
        $('startBtn').classList.toggle('show', !!ready);
        $('waitTitle').textContent = ready ? '都已就位' : '房间已创建';
        // 已有对局时由对应的快照决定进哪个屏（换游戏时不闪一下等待页）
        if (!m.hasGame && (this.screen === 'lobby' || this.screen === 'waiting')) this.show('waiting');
        this.paintRoomBar();
      });

      Net.on('peer', (m) => {
        if (m.online === false) this.toast((m.name || '对方') + ' 断开了');
      });

      Net.on('names', (m) => {
        DDZUI._seatNames = m.names;
      });

      Net.on('ddz', (m) => {
        const s = m.s;
        if (this.roomKind !== 'ddz') this.roomKind = 'ddz';
        this.autoShow('ddzScreen');
        // 新一局（重开/换人）自动收起结束浮层
        if (s.dealId !== this._appDeal) {
          this._appDeal = s.dealId;
          if (this.overShown) this.hideOverlay();
          this._lastDdzOver = false;
        }
        DDZUI.update(s);
        this.checkDdzOver(s);
      });

      Net.on('hintRes', (m) => {
        if (m.ids && m.ids.length) DDZUI.applyHint(m.ids);
        else this.toast('没有能出的牌');
      });

      Net.on('pool', (m) => {
        const s = m.s;
        if (this.roomKind !== 'pool') this.roomKind = 'pool';
        this.autoShow('poolScreen');
        // 重开：满台球且无胜者 → 收起浮层
        if (s.winner < 0 && this.overShown) { this.hideOverlay(); this._lastPoolOver = false; }
        else if (s.winner < 0) this._lastPoolOver = false;
        POOLUI.update(s);
        this.checkPoolOver(s);
      });

      Net.on('shot', (m) => {
        this.autoShow('poolScreen');
        POOLUI.playShot(m);
        if (m.result && m.result.msg) {
          const r = m.result;
          setTimeout(() => {
            if (r.foul) this.toast('犯规：' + r.msg, 2400);
            else if (r.potted && r.potted.length) this.toast('进球 ' + r.potted.join(' '), 1800);
          }, 260);
        }
      });

      Net.on('gomoku', (m) => {
        const s = m.s;
        if (this.roomKind !== 'gomoku') this.roomKind = 'gomoku';
        this.autoShow('gomokuScreen');
        if (s.dealId !== this._gmDeal) {
          this._gmDeal = s.dealId;
          if (this.overShown) this.hideOverlay();
          this._lastGmOver = false;
        }
        GOMOKUUI.update(s);
        this.checkBoardOver(s, 'gomoku');
      });

      Net.on('reversi', (m) => {
        const s = m.s;
        if (this.roomKind !== 'reversi') this.roomKind = 'reversi';
        this.autoShow('reversiScreen');
        if (s.dealId !== this._rvDeal) {
          this._rvDeal = s.dealId;
          if (this.overShown) this.hideOverlay();
          this._lastRvOver = false;
        }
        REVERSUI.update(s);
        this.checkBoardOver(s, 'reversi');
      });

      Net.on('c4', (m) => {
        const s = m.s;
        if (this.roomKind !== 'c4') this.roomKind = 'c4';
        this.autoShow('c4Screen');
        if (s.dealId !== this._c4Deal) {
          this._c4Deal = s.dealId;
          if (this.overShown) this.hideOverlay();
          this._lastC4Over = false;
          if (window.C4UI) C4UI.reset();
        }
        C4UI.update(s);
        this.checkBoardOver(s, 'c4');
      });

      Net.on('reactor', (m) => {
        const s = m.s;
        if (this.roomKind !== 'reactor') this.roomKind = 'reactor';
        this.autoShow('reactorScreen');
        // 增量游戏没有 dealId，用 matchId 判断是否新局
        if (s.matchId !== this._rxMatch) {
          this._rxMatch = s.matchId;
          if (this.overShown) this.hideOverlay();
          this._lastRxOver = false;
          if (window.REACTORUI) REACTORUI.reset();
        }
        if (window.REACTORUI) REACTORUI.update(s);
        this.checkReactorOver(s);
      });

      // ---- 实时街机：蛇蛇 / 炸弹人 / 打砖块 ----
      ['snake', 'bomber', 'breaker'].forEach((kind) => {
        Net.on(kind, (m) => {
          const s = m.s;
          if (this.roomKind !== kind) this.roomKind = kind;
          const scr = this.screenOfKind(kind);
          this.autoShow(scr);
          const key = '_arc_' + kind;
          if (s.matchId !== this[key]) {
            this[key] = s.matchId;
            if (this.overShown) this.hideOverlay();
            this['_last_' + kind + 'Over'] = false;
            const ui = kind === 'snake' ? window.SNAKEUI : kind === 'bomber' ? window.BOMBERUI : window.BREAKERUI;
            if (ui && ui.reset) ui.reset();
          }
          const ui2 = kind === 'snake' ? window.SNAKEUI : kind === 'bomber' ? window.BOMBERUI : window.BREAKERUI;
          if (ui2) ui2.update(s);
          this.checkArcadeOver(s, kind);
        });
      });

      Net.on('rematch', (m) => {
        const other = m.rematch && !m.rematch[this.seat];
        if (other && !this.overShown) this.toast('对方想再来一局');
      });

      Net.on('toast', (m) => this.toast(m.msg));
      Net.on('err', (m) => this.toast(m.msg || '出错了'));
      Net.on('kick', (m) => { this.toast(m.msg || '已被断开'); this.leave(); });
      Net.on('close', () => {
        if (this.isGameScreen(this.screen)) this.toast('网络断开，正在重连…');
      });
      Net.on('open', () => {
        if (this._everOpen && this.isGameScreen(this.screen)) this.toast('已重连');
        this._everOpen = true;
      });
    },

    checkDdzOver(s) {
      if (s.phase !== 'over') { this._lastDdzOver = false; return; }
      if (this._lastDdzOver) return;
      this._lastDdzOver = true;
      const iAmLord = s.landlord === s.you;
      const lordWin = s.winnerSide === 'lord';
      const win = iAmLord ? lordWin : !lordWin;
      const nm = s.seatNames || ['玩家', '对象', '机器人'];
      const lordName = nm[s.landlord] || '地主';
      const pieces = [];
      if (s.spring === 'spring') pieces.push('春天 ×2');
      if (s.spring === 'anti') pieces.push('反春 ×2');
      pieces.push('地主：' + lordName);
      pieces.push('底分 ' + s.base + ' × 倍数 ' + s.mult);
      const txt = pieces.join('<br>');
      try { SFX.sfx(win ? 'win' : 'lose'); } catch {}
      this.overlay(win ? '你赢了' : '这局输了', txt, true, win);
    },

    /** 五子棋 / 翻转棋收尾 */
    checkBoardOver(s, kind) {
      const flag = kind === 'gomoku' ? '_lastGmOver' : (kind === 'reversi' ? '_lastRvOver' : '_lastC4Over');
      if (s.phase !== 'over') { this[flag] = false; return; }
      if (this[flag]) return;
      this[flag] = true;
      const win = s.winner === s.you;
      const draw = s.winner === -2;
      const nm = s.seatNames || (kind === 'c4' ? ['红方', '黄方'] : ['黑方', '白方']);
      let txt;
      if (kind === 'gomoku') {
        txt = draw ? '棋盘下满了，平局' : ('执黑：' + nm[0] + '<br>执白：' + nm[1] + '<br>共 ' + s.moveCount + ' 手');
      } else if (kind === 'reversi') {
        const c = s.counts || { black: 0, white: 0 };
        txt = '黑 ' + c.black + ' 子 · 白 ' + c.white + ' 子<br>共 ' + s.moveCount + ' 手';
      } else {
        txt = nm[0] + ' 对 ' + nm[1] + '<br>共 ' + s.moveCount + ' 手';
      }
      try { SFX.sfx(win ? 'win' : (draw ? 'tap' : 'lose')); } catch (e) {}
      this.overlay(draw ? '平局' : (win ? '你赢了' : '这局输了'), txt, true, win);
    },

    /** 实时街机收尾（蛇蛇 / 炸弹人 / 打砖块共用结构） */
    checkArcadeOver(s, kind) {
      const flag = '_last_' + kind + 'Over';
      if (s.phase !== 'over') { this[flag] = false; return; }
      if (this[flag]) return;
      this[flag] = true;
      const win = s.winner === s.you;
      const draw = s.winner === -2;
      const nm = s.seatNames || ['你', '对手'];
      const foe = s.you === 0 ? 1 : 0;
      const sc = s.score || [0, 0];
      let txt = '比分 ' + sc[s.you] + ' : ' + sc[foe] + '（' + nm[s.you] + ' vs ' + nm[foe] + '）';
      if (kind === 'snake') {
        const why = s.roundWhy === 'wall' ? '撞墙' : s.roundWhy === 'self' ? '撞到自己' : s.roundWhy === 'head' ? '头对头' : s.roundWhy === 'body' ? '撞到对方' : null;
        if (draw) txt += '<br>时间到，这一局谁也没吃掉谁';
        else if (why) txt += '<br>最后一局：' + (s.roundWinner === s.you ? nm[foe] : '你') + why;
      } else if (kind === 'bomber') {
        if (draw) txt += '<br>时间到，两块阵地都没被炸平';
        else txt += '<br>最后一局：' + (s.roundWinner === s.you ? '你' : nm[foe]) + ' 活了下来';
      } else {
        const mine = s.self ? s.self.cleared : 0, theirs = s.foe ? s.foe.cleared : 0;
        txt += '<br>打掉 ' + mine + ' : ' + theirs + ' 块';
      }
      try { SFX.sfx(draw ? 'tap' : (win ? 'win' : 'lose')); } catch (e) {}
      this.overlay(draw ? '平局' : (win ? '你赢了' : '这局输了'), txt, true, win);
    },

    checkPoolOver(s) {
      if (!(s.winner >= 0)) { this._lastPoolOver = false; return; }
      if (this._lastPoolOver) return;
      this._lastPoolOver = true;
      const win = s.winner === s.you;
      try { SFX.sfx(win ? 'win' : 'lose'); } catch {}
      this.overlay(win ? '你赢了' : '这局输了', s.msg || '', true, win);
    },

    checkReactorOver(s) {
      if (s.phase !== 'over') { this._lastRxOver = false; return; }
      if (this._lastRxOver) return;
      this._lastRxOver = true;
      const win = s.winner === s.you;
      const draw = s.winner === -2;
      const nm = s.seatNames || ['你', '对手'];
      const f = (n) => {
        n = Number(n) || 0;
        if (n < 1000) return String(Math.floor(n));
        const u = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi'];
        let i = 0;
        while (n >= 1000 && i < u.length - 1) { n /= 1000; i += 1; }
        return (n >= 100 ? n.toFixed(0) : n >= 10 ? n.toFixed(1) : n.toFixed(2)) + u[i];
      };
      const mine = f(s.self.total), theirs = f(s.foe.total);
      let txt = '你 ' + mine + ' · ' + nm[s.foeSeat] + ' ' + theirs;
      if (draw) txt += '<br>到时间了，谁也没堆满';
      else if (!win) txt += '<br>对手先把数字堆到了 ' + f(s.target);
      try { SFX.sfx(draw ? 'tap' : (win ? 'win' : 'lose')); } catch (e) {}
      this.overlay(draw ? '平局' : (win ? '你赢了' : '这局输了'), txt, true, win);
    },
  };

  window.App = App;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => App.boot());
  else App.boot();
})();
