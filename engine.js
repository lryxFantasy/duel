'use strict';
/* 单机版内核：从 server/server.js 抽出房间 / 规则 / 机器人 / 协议处理。
   去掉了 HTTP 服务、文件系统、cloudflared 隧道、Origin 护栏、WebSocket 传输——
   这些在浏览器里由 net.js 的本地环路替代。规则代码与联机版完全一致。 */
(function () {
// 浏览器里没有 process.env，给一个空 env 的垫片，原封不动复用服务端常量表达式
const process = { env: {} };
const G = window.GAMES;
const { Ddz } = G.ddz;
const { Pool } = G.pool;
const { Gomoku } = G.gomoku;
const { Reversi } = G.reversi;
const { Connect4 } = G.connect4;
const { Reactor } = G.reactor;
const { Snake } = G.snake;
const { Bomber } = G.bomber;
const { Breaker } = G.breaker;

// 单机模式：没有第二个真人，台球也允许机器人补位
const LOCAL = true;
// 护栏在本地无意义，做同形空实现，保证 handle() 原样复用
const failBan = { fail() { return 0; }, ok() {}, banned() { return 0; }, sweep() {} };
const exempt = () => true;

// ---- 房间类型常量
// 九类房间：斗地主 / 台球 / 五子棋 / 翻转棋 / 四子棋 / 炉心 / 蛇蛇 / 炸弹人 / 打砖块
const KINDS = ['ddz', 'pool', 'gomoku', 'reversi', 'c4', 'reactor', 'snake', 'bomber', 'breaker'];
// 实时街机：不用轮流交棒，靠固定 tick 推进
const ARCADE = ['snake', 'bomber', 'breaker'];
// 换游戏时提示用户用的是哪个名字
const KIND_NAME = {
  ddz: '斗地主', pool: '台球', gomoku: '五子棋', reversi: '翻转棋', c4: '四子棋',
  reactor: '炉心', snake: '蛇蛇对决', bomber: '炸弹人', breaker: '打砖块',
};
// ---- 回合超时
const DDZ_TURN_MS = Number(process.env.DDZ_TURN_MS || 35000);
const POOL_TURN_MS = Number(process.env.POOL_TURN_MS || 60000);
// 棋类：一步 90 秒。下棋要想，给得比斗地主宽。
const BOARD_TURN_MS = Number(process.env.BOARD_TURN_MS || 90000);
// ---- 房间 / 广播 / 机器人 / 建局
// ------------------------------------------------------------ 房间
const rooms = new Map();   // code -> Room
const byToken = new Map(); // token -> {code, seat}

let seq = 0;
function uid(p) { return p + Math.random().toString(36).slice(2, 8) + (seq++).toString(36); }

function code4() {
  const A = 'ACDEFGHJKLMNPQRSTUVWXY3457';
  let s = '';
  for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)];
  return rooms.has(s) ? code4() : s;
}

class Room {
  constructor(code, kind) {
    this.code = code;
    this.kind = kind;          // 'ddz' | 'pool' | 'gomoku' | 'reversi'
    this.players = [null, null];
    this.bot = [false, false];
    this.names = ['玩家1', '玩家2'];
    this.game = null;
    this.created = Date.now();
    this.lastAt = Date.now();
    this.rematch = [false, false];
    this.botTimer = null;
    this.reactorTimer = null;
    this.seq = 0;              // 局号：每次 newGame 递增，前端据此判断「是不是新一局」
  }

  // 斗地主永远是三个人：0/1 号是人（空位即机器人），2 号固定机器人。
  // 棋类：空位即机器人（单人也能下）。
  isBot(seat) {
    if (this.kind === 'ddz') {
      if (seat === 2) return true;
      return !this.players[seat] || this.bot[seat];
    }
    if (this.kind === 'gomoku' || this.kind === 'reversi' || this.kind === 'c4') {
      return this.bot[seat] || !this.players[seat];
    }
    if (ARCADE.includes(this.kind)) return this.bot[seat] || !this.players[seat];
    return this.bot[seat];
  }

  nameOf(seat) {
    if (this.kind === 'ddz' && seat === 2) return '机器人';
    if (!this.players[seat] && (this.kind === 'gomoku' || this.kind === 'reversi' || this.kind === 'c4' || ARCADE.includes(this.kind))) return '机器人';
    return this.names[seat] || (seat === 0 ? '玩家1' : '玩家2');
  }

  ddzNames() {
    return [0, 1, 2].map(s => this.nameOf(s));
  }

  joined() { return this.players.filter(Boolean).length; }

  send(seat, msg) {
    const c = this.players[seat];
    if (c) c.send(msg);
  }

  broadcast(msg) {
    for (let i = 0; i < 2; i++) this.send(i, msg);
  }

  state() {
    return {
      t: 'state',
      kind: this.kind,
      code: this.code,
      names: this.names,
      bot: this.bot,
      rematch: this.rematch,
      game: this.game ? this.game.snapshot : null,
    };
  }
}

// ------------------------------------------------------------ 广播逻辑
function pushDdz(room) {
  const g = room.game;
  const names = room.ddzNames();
  const botFlags = [0, 1, 2].map(s => room.isBot(s));
  for (let s = 0; s < 2; s++) {
    if (!room.players[s]) continue;
    const snap = g.snapshot(s);
    snap.you = s;
    snap.seatNames = names;
    snap.isBot = botFlags;
    room.send(s, { t: 'ddz', s: snap });
  }
  scheduleBots(room);
}

function pushPool(room) {
  const base = room.game.snapshot();
  for (let s = 0; s < 2; s++) {
    if (!room.players[s]) continue;
    room.send(s, { t: 'pool', s: Object.assign({}, base, { you: s, names: room.names, bot: room.bot }) });
  }
  scheduleBots(room);
}

// 棋类（五子棋 / 翻转棋）广播：协议名与房间类型一致
function pushBoard(room) {
  const g = room.game;
  if (!g) return;
  const t = room.kind;                       // 'gomoku' | 'reversi'
  for (let s = 0; s < 2; s++) {
    if (!room.players[s]) continue;
    const snap = g.snapshot(s);
    snap.seatNames = [room.nameOf(0), room.nameOf(1)];
    snap.isBot = [0, 1].map(i => room.isBot(i));
    room.send(s, { t, s: snap });
  }
  scheduleBots(room);
}

// 炉心（增量竞速）：数值在服务端按固定步长推进，两端只收快照
function pushReactor(room) {
  const g = room.game;
  if (!g) return;
  for (let s = 0; s < 2; s++) {
    if (!room.players[s]) continue;
    const snap = g.snapshot(s);
    snap.seatNames = [room.nameOf(0), room.nameOf(1)];
    room.send(s, { t: 'reactor', s: snap });
  }
  g.clearFx();
}

// 增量游戏是「持续产出」而不是「轮流行动」，所以不吃 turn 定时器，
// 而是每条房间起一个固定 tick：推进数值 + 机器人决策，约 6Hz 推快照。
const REACTOR_TICK_MS = Number(process.env.REACTOR_TICK_MS || 160);
const REACTOR_SIM_DT = 0.05;   // 每 tick 模拟多少个 1/20 秒

function startReactorLoop(room) {
  stopReactorLoop(room);
  const g = room.game;
  if (!g) return;
  const id = setInterval(() => {
    const gm = room.game;
    if (!gm || gm.phase === 'over') { finishReactor(room); return; }
    room.reactorAnnounced = false;
    // 机器人按 tick 间隔推进（内部会做点击与购买）
    for (let s = 0; s < 2; s++) if (room.isBot(s)) gm.botStep(s, REACTOR_TICK_MS / 1000);
    gm.tick(REACTOR_TICK_MS / 1000);
    pushReactor(room);
    if (gm.phase === 'over') finishReactor(room);
  }, REACTOR_TICK_MS);
  room.reactorTimer = id;
}

function stopReactorLoop(room) {
  if (room.reactorTimer) { clearInterval(room.reactorTimer); room.reactorTimer = null; }
}

/** 结算：停表 + 推最后一帧 + 广播一次胜负提示（幂等） */
function finishReactor(room) {
  const gm = room.game;
  stopReactorLoop(room);
  if (gm) pushReactor(room);
  if (room.reactorAnnounced) return;
  room.reactorAnnounced = true;
  if (!gm) return;
  const nm = gm.winner >= 0 ? room.nameOf(gm.winner) : '';
  room.broadcast({ t: 'toast', msg: gm.winner === -2 ? '打平了' : (nm ? nm + ' 赢了' : '本局结束') });
}

// ------------------------------------------------------------ 实时街机（蛇蛇 / 炸弹人 / 打砖块）
// 两位玩家同时在场，没有「轮到谁」，所以不吃 turn 定时器：
// 每房间一个固定 tick，服务端推进物理 + 机器人决策，然后按 tick 推快照。
const ARCADE_TICK_MS = Number(process.env.ARCADE_TICK_MS || 33);
const SNAPSHOT_EVERY = 1;      // 每拍都推（30Hz）。原来是 2（10Hz），延迟肉眼可见

function pushArcade(room) {
  const g = room.game;
  if (!g) return;
  const t = room.kind;
  for (let s = 0; s < 2; s++) {
    if (!room.players[s]) continue;
    const snap = g.snapshot(s);
    snap.seatNames = [room.nameOf(0), room.nameOf(1)];
    room.send(s, { t, s: snap });
  }
  g.clearFx();
}

function startArcadeLoop(room) {
  stopArcadeLoop(room);
  if (!room.game) return;
  let n = 0;
  room.arcadeTick = 0;
  const dt = ARCADE_TICK_MS / 1000;
  const id = setInterval(() => {
    const gm = room.game;
    if (!gm) { stopArcadeLoop(room); return; }
    room.arcadeTick = (room.arcadeTick || 0) + 1;
    if (room.kind === 'snake') {
      for (let s = 0; s < 2; s++) if (room.isBot(s)) gm.botStep(s);
      gm.step(dt);
    } else if (room.kind === 'bomber') {
      for (let s = 0; s < 2; s++) if (room.isBot(s)) gm.botStep(s);
      gm.step(dt);
    } else if (room.kind === 'breaker') {
      for (let s = 0; s < 2; s++) if (room.isBot(s)) gm.botStep(s, dt);
      gm.step(dt);
    }
    if (++n % SNAPSHOT_EVERY === 0 || gm.phase === 'over') pushArcade(room);
    if (gm.phase === 'over' && gm.winner >= 0) finishArcade(room);
  }, ARCADE_TICK_MS);
  room.arcadeTimer = id;
}

function stopArcadeLoop(room) {
  if (room.arcadeTimer) { clearInterval(room.arcadeTimer); room.arcadeTimer = null; }
}

/** 一整局（三局两胜）结束：停表 + 推最后一帧 + 广播一次胜负（幂等） */
function finishArcade(room) {
  const gm = room.game;
  stopArcadeLoop(room);
  if (!gm) return;
  pushArcade(room);
  if (room.arcadeAnnounced) return;
  room.arcadeAnnounced = true;
  const nm = gm.winner >= 0 ? room.nameOf(gm.winner) : '';
  room.broadcast({ t: 'toast', msg: nm ? nm + ' 赢了' : '打平了' });
}

// 按房间类型选用对应的广播
function pushAny(room) {
  if (room.kind === 'ddz') pushDdz(room);
  else if (room.kind === 'pool') pushPool(room);
  else if (room.kind === 'reactor') pushReactor(room);
  else if (ARCADE.includes(room.kind)) pushArcade(room);
  else pushBoard(room);
}

// 给某个视角补齐"另外两家剩几张、谁是地主"
Room.prototype.decorateDdz = function (snap, seat) { return snap; };

// ------------------------------------------------------------ 机器人驱动
// 机器人代打 / 真人超时代打共用一个定时器
function scheduleBots(room) {
  if (room.botTimer) { clearTimeout(room.botTimer); room.botTimer = null; }
  const g = room.game;
  if (!g) return;
  const turn = g.turn;
  if (turn == null || g.phase === 'over') return;
  if (room.kind === 'ddz') {
    if (room.isBot(turn)) {
      const delay = 650 + Math.random() * 800;
      room.botTimer = setTimeout(() => { room.botTimer = null; botDdzStep(room); }, delay);
    } else {
      // 真人久不操作 → 自动代打，否则一方挂机整局永远卡死
      room.botTimer = setTimeout(() => { room.botTimer = null; autoDdzStep(room, turn); }, DDZ_TURN_MS);
    }
  } else if (room.kind === 'gomoku' || room.kind === 'reversi' || room.kind === 'c4') {
    // 棋类的 turn 是颜色（1/2），要换算成座位
    const seat = g.turnSeat != null ? g.turnSeat : g.seatOfColor(g.turn);
    if (seat == null || seat < 0 || room.isBot(seat)) {
      const delay = 700 + Math.random() * 700;
      room.botTimer = setTimeout(() => { room.botTimer = null; botBoardStep(room); }, delay);
    } else {
      room.botTimer = setTimeout(() => { room.botTimer = null; autoBoardStep(room); }, BOARD_TURN_MS);
    }
  } else {
    if (room.bot[turn]) {
      const delay = 900 + Math.random() * 1200;
      room.botTimer = setTimeout(() => { room.botTimer = null; botPoolStep(room); }, delay);
    } else {
      room.botTimer = setTimeout(() => { room.botTimer = null; autoPoolStep(room, turn); }, POOL_TURN_MS);
    }
  }
}

// 超时代打：给真人最后一次机会（若期间已推进则直接返回）
function autoDdzStep(room, seat) {
  const g = room.game;
  if (!g || g.phase === 'over') return;
  if (g.turn !== seat) return;          // 期间已经动过了
  if (room.isBot(seat)) { scheduleBots(room); return; }
  if (g.phase === 'bidding') {
    g.bid(seat, 0);                      // 超时视为不叫
    room.send(seat, { t: 'toast', msg: '你太久没叫分，自动「不叫」' });
  } else {
    const mv = g.botMove(seat);
    if (mv && mv.pass) g.pass(seat);
    else if (mv && mv.cards && mv.cards.length) g.play(seat, mv.cards.map(c => c.id));
    room.send(seat, { t: 'toast', msg: '超时了，帮你出了这一手' });
  }
  pushDdz(room);
}

function autoPoolStep(room, seat) {
  const g = room.game;
  if (!g || g.winner >= 0) return;
  if (g.turn !== seat) return;
  if (room.bot[seat]) { scheduleBots(room); return; }
  poolAct(room, seat);
  room.send(seat, { t: 'toast', msg: '超时了，帮你打了一杆' });
}

// ---- 棋类：机器人与超时代打
function botBoardStep(room) {
  const g = room.game;
  if (!g || g.phase !== 'playing') return;
  const before = g.moveCount;
  const r = g.botMove();
  if (r && r.err) { console.error('[board bot]', room.kind, r.err); }
  if (g.moveCount === before) {
    // 机器人也走不动（翻转棋双方都无子的极端局面）→ 收场
    if (room.kind === 'reversi' && g._settleTurn) g._settleTurn();
    if (g.phase !== 'playing') { pushBoard(room); return; }
  }
  pushBoard(room);
  if (g.phase === 'over') room.broadcast({ t: 'toast', msg: '本局结束' });
}

function autoBoardStep(room) {
  const g = room.game;
  if (!g || g.phase !== 'playing') return;
  // 期间已推进则放弃
  const seat = g.turnSeat != null ? g.turnSeat : g.seatOfColor(g.turn);
  if (seat == null || seat < 0) { scheduleBots(room); return; }
  if (room.isBot(seat)) { scheduleBots(room); return; }
  const color = g.turn;
  const p = g.botPick(color);
  if (!p) { scheduleBots(room); return; }
  const before = g.moveCount;
  g.place(seat, p.x, p.y);
  if (g.moveCount === before) { scheduleBots(room); return; }
  room.send(seat, { t: 'toast', msg: '超时了，帮你下了一步' });
  pushBoard(room);
  if (g.phase === 'over') room.broadcast({ t: 'toast', msg: '本局结束' });
}

function botDdzStep(room) {  const g = room.game;
  if (!g || g.phase === 'over') return;
  const seat = g.turn;
  if (!room.isBot(seat)) return;
  if (g.phase === 'bidding') {
    const v = g.botBid(seat);
    const r = g.bid(seat, v);
    pushDdz(room);
    if (r.redeal) room.broadcast({ t: 'toast', msg: '三家都不叫，重新发牌' });
    return;
  }
  const mv = g.botMove(seat);
  if (mv.pass) g.pass(seat); else g.play(seat, mv.cards.map(c => c.id));
  pushDdz(room);
  if (g.phase === 'over') room.broadcast({ t: 'toast', msg: '本局结束' });
}

function botPoolStep(room) {
  const g = room.game;
  if (!g || g.winner >= 0) return;
  const seat = g.turn;
  if (!room.bot[seat]) return;
  poolAct(room, seat);
}

// 真正打一杆（机器人回合与真人超时代打共用）
function poolAct(room, seat) {
  const g = room.game;
  if (g.ballInHand) {
    // 找一个能直线看见目标球的位置
    const spot = pickCueSpot(g, seat);
    g.placeCue(seat, spot.x, spot.y);
  }
  const plan = planShot(g, seat);
  const r = g.shoot(seat, plan.angle, plan.power, plan.sx || 0, plan.sy || 0);
  if (r.err) {
    // 极端情况兜底
    const p2 = planShot(g, seat);
    g.shoot(seat, p2.angle, 0.45, 0, 0);
  }
  pushPool(room);
}

function pickCueSpot(g, seat) {
  const cue = g.balls[0];
  const myG = g.groups[seat];
  const targets = g.balls.filter(b => !b.in && b.n > 0 && (g.open ? b.n !== 8 : (g.groupOf(b.n) === myG)));
  const t = targets[0] || g.balls.find(b => !b.in && b.n === 8) || g.balls.find(b => !b.in && b.n > 0);
  if (!t) return { x: g.balls[0].x, y: g.balls[0].y };
  for (let i = 0; i < 120; i++) {
    const ang = Math.random() * Math.PI * 2;
    const dist = 0.25 + Math.random() * 0.7;
    const x = Math.max(R + 0.02, Math.min(W - R - 0.02, t.x + Math.cos(ang) * dist));
    const y = Math.max(R + 0.02, Math.min(H - R - 0.02, t.y + Math.sin(ang) * dist));
    if (g.overlaps(x, y)) continue;
    if (!clearLine(g, x, y, t)) continue;
    return { x, y };
  }
  return { x: cue.x, y: cue.y };
}

const R = 0.0286, W = 2.54, H = 1.27;

function clearLine(g, x, y, t) {
  for (const b of g.balls) {
    if (b.in || b.id === 0 || b.id === t.id) continue;
    const d = segDist(b.x, b.y, x, y, t.x, t.y);
    if (d < 2 * R * 1.02) return false;
  }
  return true;
}

function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const L = dx * dx + dy * dy || 1;
  const tt = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / L));
  return Math.hypot(px - (x1 + dx * tt), py - (y1 + dy * tt));
}

function planShot(g, seat) {
  const cue = g.balls[0];
  const myG = g.groups[seat];
  let targets = g.balls.filter(b => !b.in && b.n > 0 && (g.open ? b.n !== 8 : g.groupOf(b.n) === myG));
  if (!targets.length) targets = g.balls.filter(b => !b.in && b.n === 8);
  if (!targets.length) targets = g.balls.filter(b => !b.in && b.n > 0);
  if (!targets.length) return { angle: 0, power: 0.3 };

  let best = null;
  for (const t of targets) {
    // 目标球 -> 袋
    for (const p of g.constructor.pockets || POCKETS()) {}
    const pockets = POCKETS();
    for (const p of pockets) {
      const dp = Math.hypot(p.x - t.x, p.y - t.y);
      if (dp > 1.15) continue;
      const angTP = Math.atan2(p.y - t.y, p.x - t.x);
      const gx = t.x - Math.cos(angTP) * 2 * R;
      const gy = t.y - Math.sin(angTP) * 2 * R;
      const angCue = Math.atan2(t.y - cue.y, t.x - cue.x);
      const angGhost = Math.atan2(gy - cue.y, gx - cue.x);
      let cut = Math.abs(((angCue - angTP + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
      cut = Math.PI - cut; // 0 = 直线
      if (cut > 1.15) continue;
      const dCue = Math.hypot(gx - cue.x, gy - cue.y);
      if (dCue < 0.02) continue;
      if (!clearLine(g, cue.x, cue.y, { x: gx, y: gy, id: -1 })) continue;
      const score = Math.cos(cut) * 1.6 - dp * 0.5 - dCue * 0.12;
      if (!best || score > best.score) best = { score, t, p, ang: angGhost, cut, dp, dCue };
    }
  }
  if (!best) {
    // 随便打一杆，至少碰到球
    const t = targets[0];
    return { angle: Math.atan2(t.y - cue.y, t.x - cue.x), power: 0.42 };
  }
  const power = Math.min(0.95, 0.28 + best.dCue * 0.45 + best.dp * 0.32 + best.cut * 0.22);
  return { angle: best.ang, power, sx: (Math.random() - 0.5) * 0.3, sy: -0.15 };
}

function POCKETS() {
  return [
    { x: 0, y: 0 }, { x: W / 2, y: -0.006 }, { x: W, y: 0 },
    { x: 0, y: H }, { x: W / 2, y: H + 0.006 }, { x: W, y: H },
  ];
}

// ------------------------------------------------------------ 建局
function newGame(room) {
  room.rematch = [false, false];
  if (room.kind === 'ddz') {
    const seats = [];
    for (let s = 0; s < 2; s++) if (room.players[s] && !room.bot[s]) seats.push(s);
    room.game = new Ddz({ seats });
  } else if (room.kind === 'pool') {
    room.game = new Pool();
  } else if (room.kind === 'reactor') {
    const seats = [];
    for (let s = 0; s < 2; s++) if (room.players[s] && !room.bot[s]) seats.push(s);
    room.game = new Reactor({ seats });
  } else if (ARCADE.includes(room.kind)) {
    // 实时街机：两人同时在场，空位/机器人位由机器人接手
    const seats = [];
    for (let s = 0; s < 2; s++) if (room.players[s] && !room.bot[s]) seats.push(s);
    const opts = { seats };
    room.game = room.kind === 'snake' ? new Snake(opts)
      : room.kind === 'bomber' ? new Bomber(opts)
      : new Breaker(opts);
  } else {
    // 棋类：真人坐哪个座位就执哪个颜色；空位/机器人位由机器人接手
    const seats = [];
    for (let s = 0; s < 2; s++) if (room.players[s] && !room.bot[s]) seats.push(s);
    const opts = { seats };
    room.game = room.kind === 'gomoku' ? new Gomoku(opts)
      : room.kind === 'reversi' ? new Reversi(opts)
      : new Connect4(opts);
  }
  // 局号单调递增：每次 newGame 都新建实例，实例内的 dealId/matchId 永远从 1 开始，
  // 前端「这是新一局吗」的判断会失效（重开后浮层不消失、棋盘不重置）。
  room.seq += 1;
  if (room.game && 'dealId' in room.game) room.game.dealId = room.seq;
  if (room.game && 'matchId' in room.game) room.game.matchId = room.seq;

  // 增量游戏靠自走 tick，建局即开跑；实时街机同样自走；其它类型确保没有残留定时器
  if (room.kind === 'reactor') startReactorLoop(room);
  else stopReactorLoop(room);
  if (ARCADE.includes(room.kind)) startArcadeLoop(room);
  else stopArcadeLoop(room);
}
// ---- 协议处理
function handle(conn, m) {
  const t = m.t;
  if (t === 'ping') { conn.send({ t: 'pong', ts: m.ts }); return; }

  if (t === 'create') {
    const kind = KINDS.includes(m.kind) ? m.kind : 'ddz';
    const code = code4();
    const room = new Room(code, kind);
    rooms.set(code, room);
    joinSeat(conn, room, 0, m.name);
    conn.send({ t: 'joined', code, seat: 0, kind });
    sendLobby(conn, room);
    return;
  }

  if (t === 'join') {
    const code = String(m.code || '').toUpperCase().trim();
    const ip = conn.ip || 'unknown';
    const room = rooms.get(code);
    if (!room) {
      // 猜错房间码累计到阈值 → 临时封掉这个 IP，挡住枚举
      const ban = exempt(ip) ? 0 : failBan.fail(ip);
      if (ban > 0) { conn.send({ t: 'err', msg: '猜错太多次，' + Math.ceil(ban / 1000) + ' 秒后再试' }); try { conn.close(1008, 'ban'); } catch {} return; }
      conn.send({ t: 'err', msg: '房间不存在或已解散' });
      return;
    }
    const free = room.players[0] ? (room.players[1] ? -1 : 1) : 0;
    if (free < 0) { conn.send({ t: 'err', msg: '房间已满' }); return; }
    if (room.bot[free]) {
      // 房间码是对的（真机位/机器人位都在这个房间里），但要占的是机器人位
      conn.send({ t: 'err', msg: '这个房间是单人对战，让对方关掉机器人再进' });
      return;
    }
    failBan.ok(ip);
    joinSeat(conn, room, free, m.name);
    conn.send({ t: 'joined', code, seat: free, kind: room.kind });
    room.broadcast({ t: 'peer', seat: free, online: true, name: room.nameOf(free) });
    if (room.joined() === 2) {
      room.broadcast({ t: 'toast', msg: '双方就位，开始！' });
      newGame(room);
      pushAny(room);
    } else {
      sendLobby(conn, room);
      room.send(0, lobbyMsg(room, 0));
    }
    return;
  }

  if (t === 'rejoin') {
    const code = String(m.code || '').toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) { conn.send({ t: 'rejoinFail' }); return; }
    const seat = Number(m.seat);
    if (!(seat === 0 || seat === 1)) { conn.send({ t: 'rejoinFail' }); return; }
    joinSeat(conn, room, seat, m.name);
    conn.send({ t: 'joined', code, seat, kind: room.kind, resumed: true });
    room.broadcast({ t: 'peer', seat, online: true, name: room.names[seat] });
    if (room.game) {
      pushAny(room);
    } else sendLobby(conn, room);
    return;
  }

  const room = conn.room;
  if (!room) { conn.send({ t: 'err', msg: '还没进房间' }); return; }
  const seat = conn.seat;

  if (t === 'name') { room.names[seat] = String(m.name || '').slice(0, 12) || room.names[seat]; room.broadcast({ t: 'names', names: room.names }); return; }

  // 同一个房间换游戏：不用退出重建、不用重新输邀请码。
  // 房间码和座位都不变，只把 kind 换掉并立刻开一局新的。
  if (t === 'switchKind') {
    const kind = KINDS.includes(m.kind) ? m.kind : null;
    if (!kind) { conn.send({ t: 'err', msg: '没有这个游戏' }); return; }
    if (kind === room.kind) { broadcastLobby(room); return; }
    // 台球和斗地主对人数要求不同，换过去之前先看人够不够
    if (kind === 'pool' && room.joined() < 2 && !LOCAL) {
      conn.send({ t: 'err', msg: '台球要两个人才能开，先等对方进来' });
      return;
    }
    // 换到不需要机器人的类型时，把机器人位收掉，避免名字还挂着「机器人」
    if (kind === 'pool' && room.bot[1] && !LOCAL) {
      room.bot[1] = false;
      if (room.names[1] === '机器人') room.names[1] = '玩家2';
    }
    stopReactorLoop(room);
    stopArcadeLoop(room);
    room.kind = kind;
    room.game = null;
    if (room.botTimer) { clearTimeout(room.botTimer); room.botTimer = null; }
    // 换游戏即开新局：房间码/座位不变，双方立刻看到新棋盘
    newGame(room);
    broadcastLobby(room);
    pushAny(room);
    room.broadcast({ t: 'toast', msg: '已换成' + KIND_NAME[kind] });
    return;
  }

  if (t === 'addBot') {
    if (room.kind === 'pool' && !LOCAL) { conn.send({ t: 'err', msg: '台球是和真人打的，没有机器人' }); return; }
    if (room.players[1] && !room.bot[1]) { conn.send({ t: 'err', msg: '对方已在房间里' }); return; }
    // 棋类两个人打才有意义，机器人只能补空位；所以这里只允许开/关「单人补位」
    room.bot[1] = !room.bot[1];
    if (room.bot[1]) room.names[1] = '机器人';
    else if (room.names[1] === '机器人') room.names[1] = '玩家2';
    broadcastLobby(room);
    if (room.bot[1]) {
      newGame(room);
      pushAny(room);
    }
    return;
  }

  if (t === 'start') {
    // 斗地主和棋类都可以单人开局（其余位置由机器人补），台球必须两个人
    const soloOk = LOCAL || room.kind !== 'pool';
    const ok = soloOk ? (room.joined() >= 1) : (room.joined() === 2);
    if (!ok) { conn.send({ t: 'err', msg: room.kind === 'pool' ? '台球要两个人才能开' : '还没凑齐人' }); return; }
    newGame(room); broadcastLobby(room);
    pushAny(room);
    return;
  }

  if (t === 'rematch') {
    room.rematch[seat] = true;
    // 斗地主只有一个人（另一个是机器人）时直接重开
    const twoHuman = room.players[1] && !room.bot[1];
    const need = LOCAL ? 1 : ((!twoHuman && room.kind !== 'pool') ? 1 : 2);
    const agreed = room.rematch.filter(Boolean).length;
    if (agreed >= need) {
      newGame(room);
      pushAny(room);
    } else {
      room.broadcast({ t: 'rematch', rematch: room.rematch });
    }
    return;
  }

  if (!room.game) { conn.send({ t: 'err', msg: '对局尚未开始' }); return; }

  if (t === 'bid') {
    if (room.kind !== 'ddz') return;
    const r = room.game.bid(seat, Number(m.v));
    if (r.err) conn.send({ t: 'err', msg: r.err });
    pushDdz(room);
    return;
  }
  if (t === 'play') {
    if (room.kind !== 'ddz') return;
    const r = room.game.play(seat, (m.ids || []).map(Number));
    if (r.err) conn.send({ t: 'err', msg: r.err });
    pushDdz(room);
    return;
  }
  if (t === 'pass') {
    if (room.kind !== 'ddz') return;
    const r = room.game.pass(seat);
    if (r.err) conn.send({ t: 'err', msg: r.err });
    pushDdz(room);
    return;
  }
  if (t === 'hint') {
    if (room.kind !== 'ddz') return;
    const ms = room.game.hint(seat);
    const m0 = ms[0];
    conn.send({ t: 'hintRes', ids: m0 ? m0.cards.map(c => c.id) : [] });
    return;
  }
  if (t === 'shoot') {
    if (room.kind !== 'pool') return;
    const r = room.game.shoot(seat, m.a, m.p, m.sx, m.sy);
    if (r.err) { conn.send({ t: 'err', msg: r.err }); pushPool(room); return; }
    const base = room.game.snapshot();
    for (let s2 = 0; s2 < 2; s2++) {
      room.send(s2, {
        t: 'shot', frames: r.frames, dt: r.dt, result: r.result,
        s: Object.assign({}, base, { you: s2, names: room.names, bot: room.bot }),
      });
    }
    scheduleBots(room);
    return;
  }
  if (t === 'placeCue') {
    if (room.kind !== 'pool') return;
    const r = room.game.placeCue(seat, m.x, m.y);
    if (r.err) { conn.send({ t: 'err', msg: r.err }); return; }
    pushPool(room);
    return;
  }
  if (t === 'place') {
    if (room.kind !== 'gomoku' && room.kind !== 'reversi' && room.kind !== 'c4') return;
    const r = room.game.place(seat, m.x, m.y);
    if (r.err) { conn.send({ t: 'err', msg: r.err }); return; }
    pushBoard(room);
    if (room.game.phase === 'over') room.broadcast({ t: 'toast', msg: '本局结束' });
    return;
  }
  if (t === 'reset') {
    newGame(room);
    pushAny(room);
    return;
  }
  // ---- 实时街机（蛇蛇 / 炸弹人 / 打砖块）----
  if (ARCADE.includes(room.kind)) {
    const g = room.game;
    if (!g) return;
    if (t === 'dir') {
      if (room.kind !== 'snake') return;
      const r = g.input(seat, String(m.d));
      if (r.err) conn.send({ t: 'err', msg: r.err });
      return;
    }
    if (t === 'move') {
      if (room.kind !== 'bomber') return;
      const r = g.move(seat, String(m.d));
      if (r.err) conn.send({ t: 'err', msg: r.err });
      return;
    }
    if (t === 'bomb') {
      if (room.kind !== 'bomber') return;
      const r = g.drop(seat);
      if (r.err) conn.send({ t: 'err', msg: r.err });
      return;
    }
    if (t === 'paddle') {
      if (room.kind !== 'breaker') return;
      const r = g.paddle(seat, Number(m.x));
      if (r.err) conn.send({ t: 'err', msg: r.err });
      return;
    }
    if (t === 'serve') {
      if (room.kind !== 'breaker') return;
      const r = g.serve(seat);
      if (r.err) conn.send({ t: 'err', msg: r.err });
      return;
    }
    return;
  }
  // ---- 炉心（增量竞速）----
  if (room.kind === 'reactor') {
    const g = room.game;
    if (t === 'tap') {
      g.tap(seat);
      if (g.phase === 'over') finishReactor(room);
      return;
    }
    if (t === 'buy') {
      const r = g.buy(seat, Number(m.tier), m.qty === 'max' ? 'max' : Number(m.qty || 1));
      if (r.err) conn.send({ t: 'err', msg: r.err });
      return;
    }
    if (t === 'buyUp') {
      const r = g.buyUp(seat, String(m.key));
      if (r.err) conn.send({ t: 'err', msg: r.err });
      return;
    }
    if (t === 'pulse') {
      const r = g.pulse(seat);
      if (r.err) conn.send({ t: 'err', msg: r.err });
      else room.broadcast({ t: 'toast', msg: room.nameOf(seat) + ' 过载了对手' });
      return;
    }
    return;
  }
}

// ---- 座位与大厅消息
function joinSeat(conn, room, seat, name) {
  const old = room.players[seat];
  if (old && old !== conn) { try { old.send({ t: 'kick', msg: '账号在别处重连' }); } catch {} }
  room.players[seat] = conn;
  conn.room = room;
  conn.seat = seat;
  if (name) room.names[seat] = String(name).slice(0, 12);
  room.lastAt = Date.now();
}

function lobbyMsg(room, seat) {
  const ready = room.kind === 'pool' ? room.joined() === 2 : room.joined() >= 1;
  return {
    t: 'lobby',
    kind: room.kind,
    code: room.code,
    seat,
    names: [0, 1].map(s => room.nameOf(s)),
    bot: room.bot,
    present: room.players.map(p => !!p),
    hasGame: !!room.game,
    ready,
  };
}

function sendLobby(conn, room) {
  conn.send(lobbyMsg(room, conn.seat));
}

function broadcastLobby(room) {
  for (let s = 0; s < 2; s++) if (room.players[s]) room.send(s, lobbyMsg(room, s));
}

window.DUEL = {
  KINDS, ARCADE, KIND_NAME, rooms, handle, lobbyMsg, newGame, pushAny, Room,
};
})();
