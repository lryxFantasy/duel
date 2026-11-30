'use strict';
/* 九个游戏引擎（原 games/*.js，模块化垫片后浏览器内直接跑） */
window.GAMES = {};

/* ===== games/ddz.js ===== */
(function () {
  const module = { exports: {} };
  const process = { env: {} };   // reactor.js 里读 REACTOR_TARGET / REACTOR_SEC，浏览器里给空 env
'use strict';
/**
 * 斗地主规则引擎（服务端权威）
 *
 * 牌型：single pair triple triple1 triple2 straight pairs plane plane1 plane2
 *       four2 four4 bomb rocket
 *
 * rank: 3..15（15 = 2），16 = 小王，17 = 大王
 * 顺子/连对/飞机不含 2 与王（rank <= 14）
 */

const RANKS = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const LABEL = {
  3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10',
  11: 'J', 12: 'Q', 13: 'K', 14: 'A', 15: '2', 16: '小王', 17: '大王',
};
const SUIT = ['♠', '♥', '♣', '♦'];
const TYPE_NAME = {
  single: '单张', pair: '对子', triple: '三张', triple1: '三带一', triple2: '三带二',
  straight: '顺子', pairs: '连对', plane: '飞机', plane1: '飞机带单', plane2: '飞机带对',
  four2: '四带二', four4: '四带两对', bomb: '炸弹', rocket: '王炸',
};

function makeDeck() {
  const d = [];
  let id = 0;
  for (const r of RANKS) for (let s = 0; s < 4; s++) d.push({ id: id++, r, s });
  d.push({ id: id++, r: 16, s: 4 });
  d.push({ id: id++, r: 17, s: 5 });
  return d;
}

function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    const t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

const isConsec = (rs) => {
  for (let i = 1; i < rs.length; i++) if (rs[i] !== rs[i - 1] + 1) return false;
  return true;
};

function countMap(cards) {
  const m = new Map();
  for (const c of cards) m.set(c.r, (m.get(c.r) || 0) + 1);
  return m;
}

/**
 * 找飞机主牌：k 个连续点数各取三张，wing = 0 纯飞机 / 1 带单 / 2 带对
 * 返回主牌最大点数，找不到返回 null
 */
function findPlane(cnt, k, wing) {
  for (let s = 3; s + k - 1 <= 14; s++) {
    let ok = true;
    for (let i = 0; i < k; i++) if ((cnt.get(s + i) || 0) < 3) { ok = false; break; }
    if (!ok) continue;

    const rem = new Map();
    for (const [r, c] of cnt) {
      const core = (r >= s && r <= s + k - 1) ? 3 : 0;
      const left = c - core;
      if (left > 0) rem.set(r, left);
    }

    if (wing === 0) {
      if (rem.size === 0) return s + k - 1;
      continue;
    }
    if (wing === 1) {
      let total = 0, good = true;
      for (const [, c] of rem) { if (c > 1) { good = false; break; } total += c; }
      if (good && total === k) return s + k - 1;
    } else {
      let pairs = 0, good = true;
      for (const [, c] of rem) { if (c !== 2) { good = false; break; } pairs++; }
      if (good && pairs === k) return s + k - 1;
    }
  }
  return null;
}

function classify(cards) {
  const n = cards.length;
  if (!n) return null;
  const cnt = countMap(cards);
  const ranks = [...cnt.keys()].sort((a, b) => a - b);
  const m = ranks.length;
  const g = ranks.map((r) => cnt.get(r));

  // 王炸
  if (n === 2 && cnt.get(16) === 1 && cnt.get(17) === 1) return { type: 'rocket', len: 1, rank: 100 };

  // 单点：单 / 对 / 三 / 炸
  if (m === 1) {
    const r = ranks[0];
    if (r >= 16) return n === 1 ? { type: 'single', len: 1, rank: r } : null;
    if (n === 1) return { type: 'single', len: 1, rank: r };
    if (n === 2) return { type: 'pair', len: 1, rank: r };
    if (n === 3) return { type: 'triple', len: 1, rank: r };
    if (n === 4) return { type: 'bomb', len: 1, rank: r };
    return null;
  }

  const maxR = ranks[m - 1];
  const seqable = maxR <= 14;

  if (m === n && n >= 5 && seqable && isConsec(ranks)) return { type: 'straight', len: n, rank: maxR };
  if (m >= 3 && g.every((c) => c === 2) && seqable && isConsec(ranks)) return { type: 'pairs', len: m, rank: maxR };
  if (m >= 2 && g.every((c) => c === 3) && seqable && isConsec(ranks)) return { type: 'plane', len: m, rank: maxR };

  // 三带一 / 三带二
  if (n === 4 && m === 2) {
    const ti = g.indexOf(3);
    if (ti >= 0) {
      const other = g[1 - ti];
      if (other === 1) return { type: 'triple1', len: 1, rank: ranks[ti] };
    }
  }
  if (n === 5 && m === 2) {
    const ti = g.indexOf(3);
    if (ti >= 0) {
      const other = g[1 - ti];
      if (other === 2) return { type: 'triple2', len: 1, rank: ranks[ti] };
    }
  }

  // 四带二（两单，两单同点也算）
  if (n === 6) {
    const fi = g.indexOf(4);
    if (fi >= 0) {
      const rest = g.filter((_, i) => i !== fi);
      if (rest.length === 2 && rest[0] === 1 && rest[1] === 1) return { type: 'four2', len: 1, rank: ranks[fi] };
      if (rest.length === 1 && rest[0] === 2) return { type: 'four2', len: 1, rank: ranks[fi] };
    }
  }

  // 四带两对
  if (n === 8 && m === 3) {
    const fi = g.indexOf(4);
    if (fi >= 0) {
      const rest = g.filter((_, i) => i !== fi);
      if (rest.length === 2 && rest[0] === 2 && rest[1] === 2) return { type: 'four4', len: 1, rank: ranks[fi] };
    }
  }

  // 飞机带单 / 带对
  if (n >= 8 && n % 4 === 0) {
    const r = findPlane(cnt, n / 4, 1);
    if (r != null) return { type: 'plane1', len: n / 4, rank: r };
  }
  if (n >= 10 && n % 5 === 0) {
    const r = findPlane(cnt, n / 5, 2);
    if (r != null) return { type: 'plane2', len: n / 5, rank: r };
  }

  return null;
}

const NO_LEN = new Set(['triple1', 'triple2', 'four2', 'four4', 'single', 'pair', 'triple', 'bomb']);

function beats(a, b) {
  if (!a) return false;
  if (!b) return true;
  if (a.type === 'rocket') return true;
  if (b.type === 'rocket') return false;
  if (a.type === 'bomb') return b.type !== 'bomb' || a.rank > b.rank;
  if (b.type === 'bomb') return false;
  if (a.type !== b.type) return false;
  if (!NO_LEN.has(a.type) && a.len !== b.len) return false;
  return a.rank > b.rank;
}

/** 从可用牌里挑 count 组、每组 size 张的带牌，优先不拆炸弹、优先点数小 */
function pickKickers(by, ranks, nFn, usedRanks, count, size) {
  const cand = ranks.filter((r) => !usedRanks.has(r) && nFn(r) >= size);
  cand.sort((a, b) => {
    const na = nFn(a), nb = nFn(b);
    const rank = (c) => (c === size ? 0 : (c === 4 ? 3 : 1));
    const sa = rank(na), sb = rank(nb);
    if (sa !== sb) return sa - sb;
    return a - b;
  });
  const need = count * size;
  const picked = [];
  for (const r of cand) {
    if (picked.length >= need) break;
    picked.push(...by.get(r).slice(0, size));
  }
  return picked.length >= need ? picked.slice(0, need) : null;
}

/**
 * 生成所有合法应手（prev 为 null 时生成所有可主动出的牌型）
 * 带牌只挑一种最省的选择：带牌不影响可压性，只影响手牌质量
 */
function genMoves(hand, prev) {
  const by = new Map();
  for (const c of hand) {
    if (!by.has(c.r)) by.set(c.r, []);
    by.get(c.r).push(c);
  }
  const ranks = [...by.keys()].sort((a, b) => a - b);
  const nFn = (r) => (by.get(r) || []).length;
  const take = (r, k) => by.get(r).slice(0, k);

  const out = [];
  const seen = new Set();
  const push = (cards) => {
    if (!cards || !cards.length) return;
    const cb = classify(cards);
    if (!cb || !beats(cb, prev)) return;
    const key = cb.type + '|' + cb.len + '|' + cards.map((c) => c.id).sort((a, b) => a - b).join(',');
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ cards, combo: cb });
  };

  // 单 / 对 / 三 / 炸 / 王炸
  for (const r of ranks) push(take(r, 1));
  for (const r of ranks) if (nFn(r) >= 2) push(take(r, 2));
  for (const r of ranks) if (nFn(r) >= 3) push(take(r, 3));
  for (const r of ranks) if (nFn(r) === 4) push(take(r, 4));
  if (nFn(16) && nFn(17)) push([...take(16, 1), ...take(17, 1)]);

  // 三带一 / 三带二
  for (const r of ranks) if (nFn(r) >= 3) {
    const core = take(r, 3);
    const used = new Set([r]);
    const k1 = pickKickers(by, ranks, nFn, used, 1, 1);
    if (k1) push([...core, ...k1]);
    const k2 = pickKickers(by, ranks, nFn, used, 1, 2);
    if (k2) push([...core, ...k2]);
  }

  // 顺子
  for (let len = 5; len <= 12; len++) {
    for (let s = 3; s + len - 1 <= 14; s++) {
      let ok = true;
      for (let i = 0; i < len; i++) if (!nFn(s + i)) { ok = false; break; }
      if (!ok) continue;
      const cs = [];
      for (let i = 0; i < len; i++) cs.push(...take(s + i, 1));
      push(cs);
    }
  }

  // 连对
  for (let len = 3; len <= 10; len++) {
    for (let s = 3; s + len - 1 <= 14; s++) {
      let ok = true;
      for (let i = 0; i < len; i++) if (nFn(s + i) < 2) { ok = false; break; }
      if (!ok) continue;
      const cs = [];
      for (let i = 0; i < len; i++) cs.push(...take(s + i, 2));
      push(cs);
    }
  }

  // 飞机 / 飞机带单 / 飞机带对
  for (let k = 2; k <= 6; k++) {
    for (let s = 3; s + k - 1 <= 14; s++) {
      let ok = true;
      for (let i = 0; i < k; i++) if (nFn(s + i) < 3) { ok = false; break; }
      if (!ok) continue;
      const used = new Set();
      const core = [];
      for (let i = 0; i < k; i++) { used.add(s + i); core.push(...take(s + i, 3)); }
      push(core);
      const w1 = pickKickers(by, ranks, nFn, used, k, 1);
      if (w1) push([...core, ...w1]);
      const w2 = pickKickers(by, ranks, nFn, used, k, 2);
      if (w2) push([...core, ...w2]);
    }
  }

  // 四带二（两单 / 一对）/ 四带两对
  for (const r of ranks) if (nFn(r) === 4) {
    const core = take(r, 4);
    const used = new Set([r]);
    const k1 = pickKickers(by, ranks, nFn, used, 2, 1);
    if (k1) push([...core, ...k1]);
    const pr = ranks.filter((x) => x !== r && nFn(x) >= 2).sort((a, b) => a - b)[0];
    if (pr != null) push([...core, ...take(pr, 2)]);
    const k2 = pickKickers(by, ranks, nFn, used, 2, 2);
    if (k2) push([...core, ...k2]);
  }

  return out;
}

/** 给提示排序：先非炸弹，再点数小，再张数多 */
function sortMoves(ms) {
  const bomb = (m) => (m.combo.type === 'bomb' || m.combo.type === 'rocket') ? 1 : 0;
  return ms.slice().sort((a, b) =>
    (bomb(a) - bomb(b)) ||
    (a.combo.rank - b.combo.rank) ||
    (b.cards.length - a.cards.length));
}

const NAMES = ['你', '对象', '机器人'];

/**
 * 手数估算：一副牌最少要几手才能打光。
 * 机器人靠它做决策 —— 出完某手牌后剩余手数越少越好。
 *
 * 贪心：先取最长的顺子/连对/飞机，再取三张、对子、单张。
 * 只是估值，不必最优，但要能体现「别拆结构」这件事。
 */
function handCost(cards) {
  if (!cards || !cards.length) return 0;
  const n = new Map();
  for (const c of cards) n.set(c.r, (n.get(c.r) || 0) + 1);

  const has = (r) => (n.get(r) || 0) > 0;
  const takeR = (r, k) => {
    const left = (n.get(r) || 0) - k;
    if (left <= 0) n.delete(r); else n.set(r, left);
  };
  let cost = 0;

  // 王炸算一手
  if (has(16) && has(17)) { takeR(16, 1); takeR(17, 1); cost++; }

  // 顺子：从长到短贪心（rank 3..14，2 和王不进顺子）
  const runLen = () => {
    let best = 0, bestS = -1;
    let len = 0, s = -1;
    for (let r = 3; r <= 14; r++) {
      if (has(r)) { if (len === 0) s = r; len++; if (len > best) { best = len; bestS = s; } }
      else { len = 0; s = -1; }
    }
    return { len: best, s: bestS };
  };
  for (;;) {
    const { len, s } = runLen();
    if (len < 5) break;
    for (let i = 0; i < len; i++) takeR(s + i, 1);
    // 顺子 ≥5 张算一手，但要跟带牌一起看：粗略按 1 手计
    cost++;
  }

  // 连对：连续 ≥3 对
  const pairRunLen = () => {
    let best = 0, bestS = -1, len = 0, s = -1;
    for (let r = 3; r <= 14; r++) {
      if ((n.get(r) || 0) >= 2) { if (len === 0) s = r; len++; if (len > best) { best = len; bestS = s; } }
      else { len = 0; s = -1; }
    }
    return { len: best, s: bestS };
  };
  for (;;) {
    const { len, s } = pairRunLen();
    if (len < 3) break;
    for (let i = 0; i < len; i++) takeR(s + i, 2);
    cost++;
  }

  // 三张：带牌一起算一手
  for (const [r, k] of [...n.entries()]) {
    if (k >= 3) {
      takeR(r, k >= 4 ? 4 : 3);
      cost++;
      // 顺手带一张单牌出去
      const single = [...n.entries()].find(([, v]) => v === 1);
      if (single) takeR(single[0], 1);
    }
  }

  // 剩下按对子、单张计
  let pairs = 0, singles = 0;
  for (const [, k] of n.entries()) {
    pairs += Math.floor(k / 2);
    singles += k % 2;
  }
  return cost + pairs + singles;
}

class Ddz {
  constructor(opts = {}) {
    this.seats = (opts.seats || [0, 1]).slice();
    this.hands = [[], [], []];
    this.bottom = [];
    this.dealId = 0;
    this.trickId = 0;
    this.reset();
    this.deal();
  }

  reset() {
    this.phase = 'bidding';
    this.turn = 0;
    this.bidBest = 0;
    this.bidBestSeat = -1;
    this.bidCount = 0;
    this.landlord = -1;
    this.lastPlay = null;
    this.lastSeat = -1;
    this.passCount = 0;
    this.mult = 1;
    this.base = 1;
    this.winner = -1;
    this.winnerSide = null;
    this.lordWin = null;
    this.spring = null;
    this.playCounts = [0, 0, 0];
    this.fx = [];
    this.history = [];
  }

  deal() {
    this.reset();
    const deck = shuffle(makeDeck());
    for (let i = 0; i < 3; i++) this.hands[i] = deck.slice(i * 17, i * 17 + 17);
    for (const h of this.hands) h.sort((a, b) => a.r - b.r || a.s - b.s);
    this.bottom = deck.slice(51).sort((a, b) => a.r - b.r);
    this.dealId++;
    this.trickId = 0;
    // 首叫从随机座位开始
    this.turn = (Math.random() * 3) | 0;
  }

  next(s) { return (s + 1) % 3; }
  isBot(seat) { return !this.seats.includes(seat); }
  setSeats(seats) { this.seats = seats.slice(); }

  botBid(seat) {
    const h = this.hands[seat];
    let score = 0;
    const cnt = countMap(h);
    if (cnt.get(17)) score += 3;
    if (cnt.get(16)) score += 2;
    if (cnt.get(16) && cnt.get(17)) score += 3;
    for (const [, c] of cnt) if (c === 4) score += 3;
    if ((cnt.get(15) || 0) >= 2) score += 2;
    if (cnt.get(15)) score += 1;
    if ((cnt.get(14) || 0) >= 2) score += 1;
    let best = 0;
    if (score >= 8) best = 3; else if (score >= 5) best = 2; else if (score >= 3) best = 1;
    return best > this.bidBest ? best : 0;
  }

  bid(seat, v) {
    if (this.phase !== 'bidding') return { err: '现在不能叫分' };
    if (seat !== this.turn) return { err: '还没轮到你' };
    if (v < 0 || v > 3) return { err: '无效叫分' };
    if (v > 0 && v <= this.bidBest) return { err: '必须叫得更高' };
    this.fx = [];
    if (v > 0) {
      this.bidBest = v;
      this.bidBestSeat = seat;
      this.fx.push({ k: 'bid', seat, v });
    }
    this.bidCount++;
    this.turn = this.next(seat);
    if (v === 3 || this.bidCount >= 3) {
      if (this.bidBestSeat < 0) { this.deal(); return { redeal: true }; }
      this.startPlay(this.bidBestSeat);
    }
    return { ok: true };
  }

  startPlay(landlord) {
    this.landlord = landlord;
    this.hands[landlord] = this.hands[landlord]
      .concat(this.bottom)
      .sort((a, b) => a.r - b.r || a.s - b.s);
    this.base = this.bidBest;
    this.phase = 'playing';
    this.turn = landlord;
    this.lastPlay = null;
    this.lastSeat = -1;
    this.passCount = 0;
    this.trickId++;
    this.fx.push({ k: 'landlord', seat: landlord });
  }

  play(seat, ids) {
    if (this.phase !== 'playing') return { err: '现在不能出牌' };
    if (seat !== this.turn) return { err: '还没轮到你' };
    if (!ids || !ids.length) return { err: '请选择牌' };

    const hand = this.hands[seat];
    const uniq = [...new Set(ids)];
    if (uniq.length !== ids.length) return { err: '重复选择' };
    const cards = [];
    for (const id of uniq) {
      const c = hand.find((x) => x.id === id);
      if (!c) return { err: '牌不在手上' };
      cards.push(c);
    }

    const cb = classify(cards);
    if (!cb) return { err: '不是合法牌型' };
    const prev = (this.lastPlay && this.lastSeat !== seat) ? this.lastPlay.combo : null;
    if (!beats(cb, prev)) {
      return { err: prev ? ('管不上（对方是' + TYPE_NAME[prev.type] + '）') : '管不上' };
    }

    this.fx = [];
    const used = new Set(cards.map((c) => c.id));
    this.hands[seat] = hand.filter((c) => !used.has(c.id));
    this.playCounts[seat]++;
    this.lastPlay = { seat, combo: cb, cards: cards.map((c) => ({ id: c.id, r: c.r, s: c.s })) };
    this.lastSeat = seat;
    this.passCount = 0;
    this.history.push({ seat, cards: cards.map((c) => c.r) });

    if (cb.type === 'bomb' || cb.type === 'rocket') {
      this.mult *= 2;
      this.fx.push({ k: cb.type === 'rocket' ? 'rocket' : 'bomb', seat });
    } else {
      this.fx.push({ k: 'play', seat, type: cb.type });
    }

    if (this.hands[seat].length === 0) {
      this.finish(seat);
      return { ok: true };
    }
    this.turn = this.next(seat);
    return { ok: true };
  }

  pass(seat) {
    if (this.phase !== 'playing') return { err: '现在不能过' };
    if (seat !== this.turn) return { err: '还没轮到你' };
    if (!this.lastPlay) return { err: '你要先出牌' };
    this.fx = [{ k: 'pass', seat }];
    this.passCount++;
    this.turn = this.next(seat);
    if (this.passCount >= 2) {
      this.turn = this.lastPlay.seat;
      this.lastPlay = null;
      this.lastSeat = -1;
      this.passCount = 0;
      this.trickId++;
      this.fx.push({ k: 'newtrick', seat: this.turn });
    }
    return { ok: true };
  }

  finish(winnerSeat) {
    this.phase = 'over';
    const llWin = winnerSeat === this.landlord;
    this.lordWin = llWin;
    this.winner = winnerSeat;
    this.winnerSide = llWin ? 'lord' : 'peasant';

    const peasants = [0, 1, 2].filter((s) => s !== this.landlord);
    if (llWin) {
      if (this.playCounts[peasants[0]] === 0 && this.playCounts[peasants[1]] === 0) {
        this.mult *= 2;
        this.spring = 'spring';
      }
    } else if (this.playCounts[this.landlord] <= 1) {
      this.mult *= 2;
      this.spring = 'anti';
    }
    this.fx.push({ k: 'over', llWin, seat: winnerSeat });
  }

  hint(seat) {
    const prev = (this.lastPlay && this.lastSeat !== seat) ? this.lastPlay.combo : null;
    return sortMoves(genMoves(this.hands[seat], prev));
  }

  // ---------------------------------------------------------------- 机器人
  /**
   * botMove 的核心不再是「出最小的能压的牌」，而是：
   *   对每个候选，算出「打完之后还要几手才能走完」，选手数最少的。
   * 手数估算见 handCost()。这样机器人会保留结构（顺子/连对/飞机不拆散），
   * 也不会为了顶一张小牌把 2 和王全打光。
   */
  botMove(seat) {
    const hand = this.hands[seat];
    const prev = (this.lastPlay && this.lastSeat !== seat) ? this.lastPlay.combo : null;
    const moves = genMoves(hand, prev);
    if (!moves.length) return { pass: true };

    const ll = this.landlord;
    const isLL = seat === ll;
    const isBomb = (m) => m.combo.type === 'bomb' || m.combo.type === 'rocket';
    const rk = (m) => m.combo.rank;
    const restOf = (m) => hand.filter((c) => !m.cards.includes(c));

    // 能一次走完，立刻走
    const fin = moves.find((m) => m.cards.length === hand.length);
    if (fin) return { cards: fin.cards };

    const enemies = isLL ? [0, 1, 2].filter((x) => x !== seat) : [ll];
    const enemyMin = Math.min(...enemies.map((s) => this.hands[s].length));
    const partnerLed = !isLL && prev && this.lastSeat !== ll && this.lastSeat !== seat;

    // 队友领出：一般不去压（农民互压是最大的送分行为）。
    // 例外一：压完只剩一手，抢控制权马上走完。
    // 例外二：队友还一大堆牌、我手上已经很少了 —— 我来接管更快走完。
    if (partnerLed) {
      const mateN = this.hands[this.lastSeat].length;
      const quick = moves.filter((m) => !isBomb(m) && hand.length - m.cards.length <= 1);
      if (quick.length) {
        quick.sort((a, b) => rk(a) - rk(b));
        return { cards: quick[0].cards };
      }
      // 队友牌明显比我多、我这手又不贵，就接手
      const canTake = moves.filter((m) => !isBomb(m) && rk(m) < 15).sort((a, b) => rk(a) - rk(b))[0];
      if (canTake && mateN > hand.length + 4 && hand.length <= 8) {
        return { cards: canTake.cards };
      }
      return { pass: true };
    }

    // ---------------- 领出 ----------------
    if (!prev) {
      // 手牌还多时不用炸弹开路；只剩几手了才用来清场
      const cand = moves.filter((m) => !isBomb(m) || hand.length <= 5);
      const list = cand.length ? cand : moves;
      let best = null, bestScore = Infinity;
      for (const m of list) {
        const cost = handCost(restOf(m));
        // 手数是第一位；同手数时出小牌、把大牌留到最后控场
        let s = cost * 12 + rk(m) * 0.9 - m.cards.length * 0.12;
        if (isBomb(m)) s += 55;
        if (s < bestScore) { bestScore = s; best = m; }
      }
      return { cards: best.cards };
    }

    // ---------------- 跟牌 ----------------
    const normal = moves.filter((m) => !isBomb(m));
    normal.sort((a, b) => (rk(a) - rk(b)) || (a.cards.length - b.cards.length));

    if (normal.length) {
      const cheapest = normal[0];
      const left = hand.length - cheapest.cards.length;

      // 跟完就快走完了，无条件跟
      if (left <= 2) return { cards: cheapest.cards };

      // 对手只剩一两张，必须顶住，不能让它报单
      if (enemyMin <= 2) return { cards: cheapest.cards };

      // 农民顶地主：地主牌不多了就不能放它一路走，该压就压
      const vsLord = !isLL && this.lastSeat === ll;
      if (vsLord && enemyMin <= 8) return { cards: cheapest.cards };

      // 农民对地主：只要不动用 2/王，能压就压 —— 不阻断它就会一路走完
      if (vsLord && rk(cheapest) < 15) return { cards: cheapest.cards };

      // 拿 2/王 去压别人出的中小牌，手上还一大把，纯亏 → 过
      if (rk(cheapest) >= 15 && hand.length > 8 && prev.rank <= 12) return { pass: true };

      // 跟完之后反而更零碎（拆了顺子/连对），且牌还多、对手也不急，也没必要顶
      const before = handCost(hand);
      const after = handCost(restOf(cheapest));
      if (after > before && hand.length > 6 && prev.rank <= 12 && enemyMin > 4) {
        // 找一手「不破坏结构」的跟法
        const safe = normal.find((m) => handCost(restOf(m)) <= before && rk(m) < 15);
        if (safe) return { cards: safe.cards };
        return { pass: true };
      }
      return { cards: cheapest.cards };
    }

    // 只剩炸弹能压
    const bombs = moves.filter(isBomb).sort((a, b) => rk(a) - rk(b));
    if (bombs.length) {
      const b = bombs[0];
      const rest = restOf(b);
      if (enemyMin <= 2 || hand.length <= 6 || handCost(rest) <= 1) return { cards: b.cards };
      // 地主手牌少到危险线，炸了抢控制权
      if (isLL && enemyMin <= 4) return { cards: b.cards };
    }
    return { pass: true };
  }

  snapshot(seat) {
    const isOver = this.phase === 'over';
    return {
      dealId: this.dealId,
      trickId: this.trickId,
      phase: this.phase,
      turn: this.turn,
      seats: this.seats,
      you: seat,
      landlord: this.landlord,
      base: this.base,
      mult: this.mult,
      hand: this.hands[seat].map((c) => ({ id: c.id, r: c.r, s: c.s })),
      counts: this.hands.map((h) => h.length),
      bottom: (this.landlord >= 0 || isOver) ? this.bottom.map((c) => ({ id: c.id, r: c.r, s: c.s })) : null,
      bid: { best: this.bidBest, seat: this.bidBestSeat, count: this.bidCount },
      lastPlay: this.lastPlay
        ? { seat: this.lastPlay.seat, cards: this.lastPlay.cards, combo: this.lastPlay.combo }
        : null,
      lastSeat: this.lastSeat,
      winner: this.winner,
      winnerSide: this.winnerSide,
      spring: this.spring,
      playCounts: this.playCounts,
      fx: this.fx,
      isBot: [0, 1, 2].map((s) => this.isBot(s)),
      history: this.history.slice(-8),
    };
  }
}

module.exports = {
  Ddz, classify, beats, genMoves, sortMoves, makeDeck, countMap, handCost,
  LABEL, SUIT, TYPE_NAME, NAMES,
};

  window.GAMES["ddz"] = module.exports;
})();

/* ===== games/pool.js ===== */
(function () {
  const module = { exports: {} };
  const process = { env: {} };   // reactor.js 里读 REACTOR_TARGET / REACTOR_SEC，浏览器里给空 env
'use strict';
// 台球：2D 刚体物理 + 8 球规则（服务端权威，整杆快进模拟）

const R = 0.0286;            // 球半径 28.6mm（57mm 球）
const W = 2.54, H = 1.27;    // 9 尺台面 2540 x 1270 mm
const MAXV = 7.6;            // 最大初速 m/s
const FRICTION = 0.34;       // 滚动摩擦减速度 m/s^2
const E_BALL = 0.94;         // 球球恢复系数
const E_CUSH = 0.76;         // 库边恢复系数
const CUSH_FRICTION = 0.22;
const STOP_V = 0.012;
const DT = 1 / 480;
const MAXT = 22;

const POCKETS = [
  { x: 0, y: 0, r: 0.062 },
  { x: W / 2, y: -0.006, r: 0.058 },
  { x: W, y: 0, r: 0.062 },
  { x: 0, y: H, r: 0.062 },
  { x: W / 2, y: H + 0.006, r: 0.058 },
  { x: W, y: H, r: 0.062 },
];

function rack() {
  const balls = [];
  balls.push({ id: 0, n: 0, x: W * 0.25, y: H / 2, vx: 0, vy: 0, sx: 0, sy: 0, in: false });
  // 标准 8 球摆架：8 号在三角中心，两个底角一实一花
  const order = [1, 11, 3, 8, 5, 13, 2, 9, 7, 14, 6, 10, 4, 15, 12];
  const dx = R * 2 * 0.8660, dy = R * 2;
  const apex = { x: W * 0.72, y: H / 2 };
  let i = 0;
  for (let col = 0; col < 5; col++) {
    for (let row = 0; row <= col; row++) {
      const n = order[i++];
      balls.push({
        id: n, n,
        x: apex.x + col * dx,
        y: apex.y - col * dy / 2 + row * dy,
        vx: 0, vy: 0, sx: 0, sy: 0, in: false,
      });
    }
  }
  return balls;
}

function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
  const cx = x1 + dx * t, cy = y1 + dy * t;
  return Math.hypot(px - cx, py - cy);
}

class Pool {
  constructor() {
    this.reset();
  }

  reset() {
    this.balls = rack();
    this.turn = 0;
    this.phase = 'aim';
    this.groups = [null, null];   // 0 = solids 1-7, 1 = stripes 9-15
    this.open = true;
    this.ballInHand = false;
    this.shots = [0, 0];
    this.pottedThisShot = [];
    this.msg = '开球';
    this.breakDone = false;
    this.winner = -1;
    this.lastEvent = [];
  }

  snapshot() {
    return {
      balls: this.balls.map(b => ({ id: b.id, n: b.n, x: +b.x.toFixed(4), y: +b.y.toFixed(4), in: b.in })),
      turn: this.turn,
      phase: this.phase,
      groups: this.groups,
      open: this.open,
      ballInHand: this.ballInHand,
      msg: this.msg,
      winner: this.winner,
      shots: this.shots,
    };
  }

  potted() {
    return this.balls.filter(b => b.in).map(b => b.n).sort((a, b) => a - b);
  }

  // 模拟一杆，返回关键帧
  shoot(seat, angle, power, spinX, spinY) {
    if (this.phase === 'over') return { err: '对局已结束' };
    if (seat !== this.turn) return { err: '还没轮到你' };
    const cue = this.balls[0];
    if (cue.in) return { err: '白球落袋' };

    // 白球必须静止
    for (const b of this.balls) if (!b.in && (b.vx * b.vx + b.vy * b.vy) > 1e-6) return { err: '球还在动' };

    const p = Math.max(0.06, Math.min(1, power));
    const a = Number(angle) || 0;
    const sx = Math.max(-1, Math.min(1, spinX || 0));
    const sy = Math.max(-1, Math.min(1, spinY || 0));

    this.phase = 'sim';
    this.lastEvent = [];
    this.pottedThisShot = [];

    cue.vx = Math.cos(a) * MAXV * p;
    cue.vy = Math.sin(a) * MAXV * p;
    cue.sx = sx; cue.sy = sy;

    const frames = [];
    const firstHit = { n: -1 };
    const pocketed = [];
    let t = 0;
    let nextCap = 0;
    const CAP = 1 / 60;

    const cueStart = { x: cue.x, y: cue.y };
    const cueP = { x: cue.x, y: cue.y };

    while (t < MAXT) {
      this.step(DT, firstHit, pocketed, cueP);
      t += DT;
      if (t >= nextCap) {
        nextCap += CAP;
        frames.push(this.encFrame());
        if (frames.length > 1600) break;
      }
      let moving = false;
      for (const b of this.balls) {
        if (b.in) continue;
        if (b.vx * b.vx + b.vy * b.vy > STOP_V * STOP_V) { moving = true; break; }
      }
      if (!moving) break;
    }
    for (const b of this.balls) { b.vx = 0; b.vy = 0; b.sx = 0; b.sy = 0; }
    frames.push(this.encFrame());

    this.pottedThisShot = pocketed.slice();
    const result = this.resolve(seat, firstHit.n, pocketed, cueStart, cueP);
    return { ok: true, frames, dt: CAP, result, ...this.snapshot() };
  }

  encFrame() {
    const arr = [];
    for (const b of this.balls) {
      if (b.in) continue;
      arr.push(b.id, Math.round(b.x * 10000), Math.round(b.y * 10000));
    }
    return arr;
  }

  step(dt, firstHit, pocketed, cueP) {
    const bs = this.balls;
    for (const b of bs) {
      if (b.in) continue;
      const sp = Math.hypot(b.vx, b.vy);
      if (sp < STOP_V) { b.vx = 0; b.vy = 0; continue; }
      // 滚动摩擦
      const dec = FRICTION * dt;
      const ns = Math.max(0, sp - dec);
      const k = ns / sp;
      b.vx *= k; b.vy *= k;
      // 侧旋带来的轻微弧线
      if (b.id === 0 && Math.abs(b.sx) > 0.02) {
        const perp = 1.9 * b.sx * (ns / MAXV) * dt;
        const nx = -b.vy / ns, ny = b.vx / ns;
        b.vx += nx * perp * ns;
        b.vy += ny * perp * ns;
        b.sx *= 1 - 1.4 * dt;
      }
      if (b.id === 0) b.sy *= 1 - 0.9 * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.id === 0) { cueP.x = b.x; cueP.y = b.y; }
    }

    // 库边
    for (const b of bs) {
      if (b.in) continue;
      let hitX = 0, hitY = 0;
      if (b.x < R) { b.x = R; if (b.vx < 0) { b.vx = -b.vx * E_CUSH; hitX = 1; } }
      else if (b.x > W - R) { b.x = W - R; if (b.vx > 0) { b.vx = -b.vx * E_CUSH; hitX = 1; } }
      if (b.y < R) { b.y = R; if (b.vy < 0) { b.vy = -b.vy * E_CUSH; hitY = 1; } }
      else if (b.y > H - R) { b.y = H - R; if (b.vy > 0) { b.vy = -b.vy * E_CUSH; hitY = 1; } }
      if (hitX || hitY) {
        if (b.id === 0 && Math.abs(b.sx) > 0.02) {
          const sp = Math.hypot(b.vx, b.vy) || 1;
          const tang = b.sx * CUSH_FRICTION * 0.9;
          if (hitX) { b.vy += (-b.vx / sp) * tang * sp * 0.5; b.vx *= 1 - Math.abs(b.sx) * 0.12; }
          else { b.vx += (b.vy / sp) * tang * sp * 0.5; b.vy *= 1 - Math.abs(b.sx) * 0.12; }
        }
      }
    }

    // 球球
    for (let i = 0; i < bs.length; i++) {
      const A = bs[i];
      if (A.in) continue;
      for (let j = i + 1; j < bs.length; j++) {
        const B = bs[j];
        if (B.in) continue;
        let dx = B.x - A.x, dy = B.y - A.y;
        let d2 = dx * dx + dy * dy;
        if (d2 > (2 * R) * (2 * R) || d2 === 0) continue;
        let d = Math.sqrt(d2);
        const nx = dx / d, ny = dy / d;
        const overlap = 2 * R - d;
        if (overlap > 0) {
          A.x -= nx * overlap * 0.5; A.y -= ny * overlap * 0.5;
          B.x += nx * overlap * 0.5; B.y += ny * overlap * 0.5;
        }
        const rvx = A.vx - B.vx, rvy = A.vy - B.vy;
        const vn = rvx * nx + rvy * ny;
        if (vn <= 0) continue;
        const jimp = (1 + E_BALL) * vn * 0.5;
        A.vx -= jimp * nx; A.vy -= jimp * ny;
        B.vx += jimp * nx; B.vy += jimp * ny;

        if (A.id === 0 || B.id === 0) {
          const cue = A.id === 0 ? A : B;
          const other = A.id === 0 ? B : A;
          if (firstHit.n < 0) firstHit.n = other.n;
          // 高低杆：沿撞击方向追加/回拉
          const sgn = A.id === 0 ? 1 : -1;
          if (Math.abs(cue.sy) > 0.02) {
            const sp = Math.hypot(cue.vx, cue.vy) || 1;
            const add = -cue.sy * 0.55 * sp * 0.55;
            cue.vx += (nx * sgn) * add;
            cue.vy += (ny * sgn) * add;
            cue.sy *= 0.25;
          }
        }
      }
    }

    // 落袋
    for (const b of bs) {
      if (b.in) continue;
      for (const p of POCKETS) {
        const d = Math.hypot(b.x - p.x, b.y - p.y);
        if (d < p.r) {
          b.in = true; b.vx = 0; b.vy = 0;
          pocketed.push(b.n);
          break;
        }
      }
    }
    return true;
  }

  groupOf(n) {
    if (n === 0) return null;
    if (n === 8) return 8;
    return n < 8 ? 0 : 1;
  }

  remaining(gi) {
    return this.balls.filter(b => !b.in && this.groupOf(b.n) === gi).length;
  }

  // 结算一杆
  resolve(seat, firstHitN, pocketed, cueStart, cueP) {
    const opp = 1 - seat;
    const ev = [];
    const cueIn = pocketed.includes(0);
    const potted = pocketed.filter(n => n > 0);
    const myGroup = this.groups[seat];
    let foul = false;
    let reason = '';

    const hitGroup = firstHitN > 0 ? this.groupOf(firstHitN) : null;
    if (firstHitN <= 0) { foul = true; reason = '空杆'; }

    if (!foul) {
      const need8 = myGroup != null && this.remaining(myGroup) === 0;
      if (need8) {
        if (firstHitN !== 8) { foul = true; reason = '必须先碰 8 号'; }
      } else if (!this.open && myGroup != null) {
        if (hitGroup !== myGroup) { foul = true; reason = '先碰了对方的球'; }
      } else if (this.open) {
        if (firstHitN === 8) { foul = true; reason = '开球阶段不能先碰 8 号'; }
      }
    }
    if (cueIn) { foul = true; reason = reason || '白球落袋'; }

    // 8 号
    if (potted.includes(8)) {
      const cleared = myGroup != null && this.remaining(myGroup) === 0;
      if (cleared && !foul) {
        this.phase = 'over'; this.winner = seat;
        this.msg = '打进 8 号 - 胜利';
        this.shots[seat]++;
        return { foul: false, win: seat, msg: this.msg, potted, reason: '' };
      }
      this.phase = 'over'; this.winner = opp;
      this.msg = '8 号提前落袋';
      return { foul: true, win: opp, msg: this.msg, potted, reason: '违规打进 8 号' };
    }

    // 分组确立
    if (this.open && !foul && potted.length) {
      const g0 = potted.some(n => n < 8) ? 0 : 1;
      if (potted.some(n => n < 8) && !potted.some(n => n > 8)) { this.groups[seat] = 0; this.groups[opp] = 1; this.open = false; }
      else if (potted.some(n => n > 8) && !potted.some(n => n < 8)) { this.groups[seat] = 1; this.groups[opp] = 0; this.open = false; }
      if (!this.open) ev.push({ k: 'group', g: this.groups[seat] });
    }

    this.shots[seat]++;
    this.pottedThisShot = potted;

    // 续杆判定
    let keep = false;
    if (!foul) {
      if (this.open) keep = potted.length > 0;
      else keep = potted.some(n => this.groupOf(n) === this.groups[seat]);
      if (keep) {
        // 白球需要还在台面
        if (cueIn) keep = false;
      }
    }

    if (foul) {
      this.ballInHand = true;
      this.turn = opp;
      this.msg = '犯规：' + reason;
      ev.push({ k: 'foul', seat, reason });
    } else if (keep) {
      this.msg = potted.length ? '进球 - 继续' : '继续出杆';
      ev.push({ k: 'keep', potted });
    } else {
      this.turn = opp;
      this.msg = potted.length ? '进球但换人' : '未进球 - 换人';
    }

    if (cueIn) {
      const cue = this.balls[0];
      cue.in = false; cue.vx = 0; cue.vy = 0; cue.sx = 0; cue.sy = 0;
      cue.x = W * 0.25; cue.y = H / 2;
      this.ballInHand = true;
    }

    if (!this.breakDone) {
      this.breakDone = true;
      if (!potted.length) { this.ballInHand = false; }
    }

    this.phase = 'aim';
    return { foul, win: -1, msg: this.msg, potted, reason, ev };
  }

  placeCue(seat, x, y) {
    if (this.winner >= 0) return { err: '对局已结束' };
    if (seat !== this.turn || !this.ballInHand) return { err: '现在不能摆球' };
    const cue = this.balls[0];
    if (cue.in) { cue.in = false; }
    const cx = Math.max(R + 0.004, Math.min(W - R - 0.004, x));
    const cy = Math.max(R + 0.004, Math.min(H - R - 0.004, y));
    if (this.overlaps(cx, cy)) return { err: '位置有球' };
    if (POCKETS.some(p => Math.hypot(cx - p.x, cy - p.y) < p.r + R * 0.5)) return { err: '不能摆在袋口' };
    cue.x = cx; cue.y = cy; cue.vx = 0; cue.vy = 0;
    this.ballInHand = false;
    return { ok: true, ...this.snapshot() };
  }

  overlaps(x, y) {
    for (const b of this.balls) {
      if (b.in || b.id === 0) continue;
      if (Math.hypot(b.x - x, b.y - y) < 2 * R + 0.0008) return true;
    }
    return false;
  }
}

module.exports = { Pool, R, W, H, POCKETS, MAXV };

  window.GAMES["pool"] = module.exports;
})();

/* ===== games/gomoku.js ===== */
(function () {
  const module = { exports: {} };
  const process = { env: {} };   // reactor.js 里读 REACTOR_TARGET / REACTOR_SEC，浏览器里给空 env
'use strict';
/* 五子棋引擎（服务端权威）
   - 15×15 棋盘，黑先手，五子连珠即胜（无禁手，自由规则）
   - 状态机：playing → over
   - 机器人：棋型打分 + 候选点剪枝，能认活四/冲四/活三/跳三 */

const SIZE = 15;

/** 棋盘坐标 → 数组下标 */
const idx = (x, y) => y * SIZE + x;

/** 五子棋棋型表：'1'=己方 '0'=空 '2'=对方/墙
    按分数从高到低排列，第一次命中即用（越长的模式要排前面） */
const PATTERNS = [
  ['11111', 5000000],   // 连五
  ['011110', 100000],   // 活四
  ['011112', 12000],    // 冲四
  ['211110', 12000],
  ['11011', 12000],     // 跳四
  ['10111', 12000],
  ['11101', 12000],
  ['011100', 9000],     // 活三
  ['001110', 9000],
  ['011010', 7000],     // 跳活三
  ['010110', 7000],
  ['001100', 1200],     // 活二
  ['011000', 900],
  ['000110', 900],
  ['010100', 800],
  ['001010', 800],
  ['11', 120],
  ['1', 20],
];

/** 扫描某条线，返回该线上的最佳棋型分 */
function lineScore(str) {
  let best = 0;
  for (let i = 0; i < PATTERNS.length; i++) {
    if (str.indexOf(PATTERNS[i][0]) >= 0) {
      best = PATTERNS[i][1];
      break;
    }
  }
  return best;
}

/** 以 (x,y) 为中心，沿 (dx,dy) 取 ±4 的 9 格窗口，映射成模式串 */
function windowAt(board, x, y, dx, dy, me) {
  let s = '';
  for (let k = -4; k <= 4; k++) {
    const nx = x + dx * k, ny = y + dy * k;
    if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) { s += '2'; continue; }
    const v = board[idx(nx, ny)];
    if (v === 0) s += '0';
    else s += (v === me ? '1' : '2');
  }
  return s;
}

const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];

/** 假设 me 落在 (x,y)，四方向棋型分之和 */
function evalPoint(board, x, y, me) {
  let sum = 0;
  for (let d = 0; d < 4; d++) {
    sum += lineScore(windowAt(board, x, y, DIRS[d][0], DIRS[d][1], me));
  }
  return sum;
}

/** 全盘评估（给极小极大用；这里只用于终局判断辅助） */
function evalBoard(board, me) {
  let sum = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (board[idx(x, y)] !== 0) continue;
      sum += evalPoint(board, x, y, me);
    }
  }
  return sum;
}

class Gomoku {
  constructor(opts) {
    opts = opts || {};
    this.seats = opts.seats || [0];
    this.reset();
  }

  reset() {
    this.board = new Int8Array(SIZE * SIZE);
    this.turn = 1;                 // 1=黑 2=白；黑先
    this.phase = 'playing';        // 'playing' | 'over'
    this.winner = -1;              // 座位号；平局 -2
    this.winLine = null;           // [[x,y]...] 五连坐标，用于高亮
    this.lastMove = null;
    this.moves = [];               // 落子历史 [{x,y,p,seat}]
    this.moveCount = 0;
    this.dealId = (this.dealId || 0) + 1;
    this.fx = [];
  }

  /** 颜色 → 座位 */
  seatOfColor(p) {
    if (this.seats.length >= 2) return p === 1 ? this.seats[0] : this.seats[1];
    return p === 1 ? this.seats[0] : -1;
  }

  colorOfSeat(seat) {
    if (seat === this.seats[0]) return 1;
    if (this.seats.length >= 2 && seat === this.seats[1]) return 2;
    return 0;
  }

  isBot(seat) { return !this.seats.includes(seat); }

  /** 落子 */
  place(seat, x, y) {
    if (this.phase !== 'playing') return { err: '对局已结束' };
    const color = this.colorOfSeat(seat);
    if (!color) return { err: '你不在这一局里' };
    // 单人模式下，机器人执白；真人执黑
    if (color !== this.turn) return { err: '还没轮到你' };
    x = Number(x); y = Number(y);
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= SIZE || y >= SIZE) return { err: '落点越界' };
    if (this.board[idx(x, y)] !== 0) return { err: '这里有子' };

    this.board[idx(x, y)] = color;
    this.lastMove = { x, y, p: color, seat };
    this.moves.push({ x, y, p: color, seat });
    this.moveCount++;
    this.fx = [{ k: 'place', seat, x, y }];

    const line = this.findWin(x, y, color);
    if (line) {
      this.phase = 'over';
      this.winner = seat;
      this.winLine = line;
      this.fx.push({ k: 'win', seat });
      return { ok: true, win: true };
    }
    if (this.moveCount >= SIZE * SIZE) {
      this.phase = 'over';
      this.winner = -2;
      this.fx.push({ k: 'draw' });
      return { ok: true, draw: true };
    }

    this.turn = color === 1 ? 2 : 1;
    // 单人局：白方是机器人，没有对应座位时要能继续推进
    return { ok: true };
  }

  /** 以 (x,y) 为中心找五连 */
  findWin(x, y, p) {
    for (let d = 0; d < 4; d++) {
      const dx = DIRS[d][0], dy = DIRS[d][1];
      const cells = [[x, y]];
      for (let s = 1; s <= 4; s++) {
        const nx = x + dx * s, ny = y + dy * s;
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) break;
        if (this.board[idx(nx, ny)] !== p) break;
        cells.push([nx, ny]);
      }
      for (let s = 1; s <= 4; s++) {
        const nx = x - dx * s, ny = y - dy * s;
        if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) break;
        if (this.board[idx(nx, ny)] !== p) break;
        cells.unshift([nx, ny]);
      }
      if (cells.length >= 5) return cells.slice(0, 5);
    }
    return null;
  }

  /** 候选点：已有棋子周围 2 格内；空盘取天元附近 */
  candidates(board) {
    const out = [];
    let any = false;
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (board[idx(x, y)] !== 0) { any = true; break; }
      }
      if (any) break;
    }
    if (!any) return [{ x: 7, y: 7 }];

    const seen = new Uint8Array(SIZE * SIZE);
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        if (board[idx(x, y)] === 0) continue;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = x + dx, ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= SIZE || ny >= SIZE) continue;
            if (board[idx(nx, ny)] !== 0) continue;
            if (seen[idx(nx, ny)]) continue;
            seen[idx(nx, ny)] = 1;
            out.push({ x: nx, y: ny, near: Math.abs(dx) <= 1 && Math.abs(dy) <= 1 });
          }
        }
      }
    }
    return out;
  }

  /** 机器人选点：先看自己能不能连五，再拦对方连五，然后按棋型分 */
  botPick(color) {
    const me = color;
    const opp = color === 1 ? 2 : 1;
    const board = this.board;

    // 1) 自己能赢
    let best = null, bestScore = -1;
    const cands = this.candidates(board);
    if (!cands.length) return null;

    const scored = [];
    for (let i = 0; i < cands.length; i++) {
      const c = cands[i];
      if (board[idx(c.x, c.y)] !== 0) continue;
      // 模拟落子
      board[idx(c.x, c.y)] = me;
      const win = this.findWin(c.x, c.y, me);
      const atk = evalPoint(board, c.x, c.y, me);
      board[idx(c.x, c.y)] = 0;
      if (win) return { x: c.x, y: c.y };

      // 对手下这里的威胁
      board[idx(c.x, c.y)] = opp;
      const defWin = this.findWin(c.x, c.y, opp);
      const dfn = evalPoint(board, c.x, c.y, opp);
      board[idx(c.x, c.y)] = 0;

      if (defWin) {
        // 对方下这里就赢 → 必须堵；除非我们上面已能赢（已 return）
        scored.push({ x: c.x, y: c.y, s: 5000000 });
        continue;
      }
      let s = atk + dfn * 0.9;
      if (c.near) s *= 1.06;             // 靠近已有棋子略优
      const cx = Math.abs(c.x - 7), cy = Math.abs(c.y - 7);
      s -= (cx + cy) * 6;                // 略偏中心
      scored.push({ x: c.x, y: c.y, s });
    }
    if (!scored.length) return null;
    scored.sort((a, b) => b.s - a.s);
    // 同分里随机挑一个，别每局都一模一样
    const top = scored[0].s;
    const ties = scored.filter(v => v.s >= top - 1);
    const pick = ties[Math.floor(Math.random() * ties.length)];
    return { x: pick.x, y: pick.y };
  }

  /** 机器人走一手（推给 scheduleBots 调用） */
  botMove() {
    if (this.phase !== 'playing') return { pass: true };
    const color = this.turn;
    const seat = this.seatOfColor(color);
    const p = this.botPick(color);
    if (!p) return { pass: true };
    if (seat < 0) {
      // 白方没有真人座位：直接落子，seat 记 -1
      const r = this.placeRaw(-1, p.x, p.y, color);
      return r;
    }
    const r = this.place(seat, p.x, p.y);
    return r;
  }

  /** 内部落子：绕过座位校验（机器人执白且无座位时用） */
  placeRaw(seat, x, y, color) {
    if (this.phase !== 'playing') return { err: '对局已结束' };
    if (this.board[idx(x, y)] !== 0) return { err: '这里有子' };
    this.board[idx(x, y)] = color;
    this.lastMove = { x, y, p: color, seat };
    this.moves.push({ x, y, p: color, seat });
    this.moveCount++;
    this.fx = [{ k: 'place', seat, x, y }];
    const line = this.findWin(x, y, color);
    if (line) {
      this.phase = 'over';
      this.winner = seat;
      this.winLine = line;
      this.fx.push({ k: 'win', seat });
      return { ok: true, win: true };
    }
    if (this.moveCount >= SIZE * SIZE) {
      this.phase = 'over'; this.winner = -2; this.fx.push({ k: 'draw' });
      return { ok: true, draw: true };
    }
    this.turn = color === 1 ? 2 : 1;
    return { ok: true };
  }

  setSeats(seats) { this.seats = seats.slice(); }

  snapshot(seat) {
    return {
      dealId: this.dealId,
      size: SIZE,
      board: Array.from(this.board),
      turn: this.turn,
      turnSeat: this.seatOfColor(this.turn),
      phase: this.phase,
      winner: this.winner,
      winLine: this.winLine,
      lastMove: this.lastMove,
      moveCount: this.moveCount,
      you: seat,
      yourColor: this.colorOfSeat(seat),
      fx: this.fx,
      history: this.moves.slice(-2),
    };
  }
}

module.exports = { Gomoku, SIZE, idx };

  window.GAMES["gomoku"] = module.exports;
})();

/* ===== games/reversi.js ===== */
(function () {
  const module = { exports: {} };
  const process = { env: {} };   // reactor.js 里读 REACTOR_TARGET / REACTOR_SEC，浏览器里给空 env
'use strict';
/* 翻转棋（黑白棋 / Othello）引擎（服务端权威）
   - 8×8，黑先手
   - 必须夹住对方棋子才能落子；无子可下则 pass；双方都无子可下结束
   - 机器人：位置权重表 + 行动力 + 边角控制，3 层 α-β */

const SIZE = 8;
const N = SIZE * SIZE;
const idx = (x, y) => y * SIZE + x;

const DIRS = [
  [-1, -1], [0, -1], [1, -1],
  [-1, 0], [1, 0],
  [-1, 1], [0, 1], [1, 1],
];

/* 经典位置权重：角最高，角旁次之（负分，因为容易被对手占角），边次之 */
const WEIGHTS = [
  120, -20, 20, 5, 5, 20, -20, 120,
  -20, -40, -5, -5, -5, -5, -40, -20,
  20, -5, 15, 3, 3, 15, -5, 20,
  5, -5, 3, 3, 3, 3, -5, 5,
  5, -5, 3, 3, 3, 3, -5, 5,
  20, -5, 15, 3, 3, 15, -5, 20,
  -20, -40, -5, -5, -5, -5, -40, -20,
  120, -20, 20, 5, 5, 20, -20, 120,
];

/** 从 (x,y) 沿某方向能翻的棋子下标；不能夹住返回空数组 */
function flipsIn(board, x, y, p, dx, dy) {
  const opp = p === 1 ? 2 : 1;
  const out = [];
  let nx = x + dx, ny = y + dy;
  while (nx >= 0 && ny >= 0 && nx < SIZE && ny < SIZE) {
    const v = board[idx(nx, ny)];
    if (v === opp) { out.push(idx(nx, ny)); nx += dx; ny += dy; continue; }
    if (v === p) return out;          // 夹住了
    return [];                        // 空格或出界前没夹住
  }
  return [];
}

/** 在 (x,y) 落 p 能翻的全部下标 */
function flipsAt(board, x, y, p) {
  if (board[idx(x, y)] !== 0) return null;
  const all = [];
  for (let d = 0; d < 8; d++) {
    const f = flipsIn(board, x, y, p, DIRS[d][0], DIRS[d][1]);
    for (let i = 0; i < f.length; i++) all.push(f[i]);
  }
  return all.length ? all : null;
}

/** 某方所有合法落点 [{x,y,flips}] */
function legalMoves(board, p) {
  const out = [];
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      if (board[idx(x, y)] !== 0) continue;
      const f = flipsAt(board, x, y, p);
      if (f) out.push({ x, y, flips: f });
    }
  }
  return out;
}

function counts(board) {
  let black = 0, white = 0;
  for (let i = 0; i < N; i++) {
    if (board[i] === 1) black++;
    else if (board[i] === 2) white++;
  }
  return { black, white, empty: N - black - white };
}

class Reversi {
  constructor(opts) {
    opts = opts || {};
    this.seats = opts.seats || [0];
    this.reset();
  }

  reset() {
    this.board = new Int8Array(N);
    // 初始四子：D4/E5 白，D5/E4 黑（x,y 从 0 起）
    this.board[idx(3, 3)] = 2;
    this.board[idx(4, 4)] = 2;
    this.board[idx(4, 3)] = 1;
    this.board[idx(3, 4)] = 1;
    this.turn = 1;
    this.phase = 'playing';
    this.winner = -1;
    this.lastMove = null;
    this.moves = [];
    this.moveCount = 0;
    this.passSeat = -1;
    this.dealId = (this.dealId || 0) + 1;
    this.fx = [];
    this._settleTurn();
  }

  seatOfColor(p) {
    if (p === 1) return this.seats[0];
    return this.seats.length >= 2 ? this.seats[1] : -1;
  }

  colorOfSeat(seat) {
    if (seat === this.seats[0]) return 1;
    if (this.seats.length >= 2 && seat === this.seats[1]) return 2;
    return 0;
  }

  isBot(seat) { return !this.seats.includes(seat); }

  /** 若当前方无子可下，自动跳过；两边都无子则终局 */
  _settleTurn() {
    for (let guard = 0; guard < 3; guard++) {
      const moves = legalMoves(this.board, this.turn);
      if (moves.length) return false;
      const other = this.turn === 1 ? 2 : 1;
      if (!legalMoves(this.board, other).length) {
        this.phase = 'over';
        const c = counts(this.board);
        if (c.black > c.white) this.winner = this.seatOfColor(1);
        else if (c.white > c.black) this.winner = this.seatOfColor(2);
        else this.winner = -2;
        this.fx.push({ k: 'over' });
        return true;
      }
      this.passSeat = this.seatOfColor(this.turn);
      this.fx.push({ k: 'pass', seat: this.passSeat });
      this.turn = other;
    }
    return false;
  }

  place(seat, x, y) {
    if (this.phase !== 'playing') return { err: '对局已结束' };
    const color = this.colorOfSeat(seat);
    if (!color) return { err: '你不在这一局里' };
    if (color !== this.turn) return { err: '还没轮到你' };
    x = Number(x); y = Number(y);
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= SIZE || y >= SIZE) return { err: '落点越界' };
    const f = flipsAt(this.board, x, y, color);
    if (!f) return { err: '这里放不了，必须夹住对方的棋子' };

    this.board[idx(x, y)] = color;
    for (const i of f) this.board[i] = color;
    this.lastMove = { x, y, p: color, seat, flips: f.length };
    this.moves.push({ x, y, p: color, seat, flips: f.length });
    this.moveCount++;
    this.fx = [{ k: 'place', seat, x, y, flips: f.map(i => ({ x: i % SIZE, y: Math.floor(i / SIZE) })) }];

    this.turn = color === 1 ? 2 : 1;
    const ended = this._settleTurn();
    if (ended) this.fx.push({ k: 'win', seat: this.winner });
    return { ok: true, flips: f.length, ended };
  }

  /** 内部落子（机器人执白且无座位时用） */
  placeRaw(seat, x, y, color) {
    if (this.phase !== 'playing') return { err: '对局已结束' };
    const f = flipsAt(this.board, x, y, color);
    if (!f) return { err: '非法落点' };
    this.board[idx(x, y)] = color;
    for (const i of f) this.board[i] = color;
    this.lastMove = { x, y, p: color, seat, flips: f.length };
    this.moves.push({ x, y, p: color, seat, flips: f.length });
    this.moveCount++;
    this.fx = [{ k: 'place', seat, x, y, flips: f.map(i => ({ x: i % SIZE, y: Math.floor(i / SIZE) })) }];
    this.turn = color === 1 ? 2 : 1;
    const ended = this._settleTurn();
    if (ended) this.fx.push({ k: 'win', seat: this.winner });
    return { ok: true, flips: f.length, ended };
  }

  /** 局面评分：位置权重 + 行动力差 + 终局按子数 */
  _eval(board, p) {
    const c = counts(board);
    if (c.empty === 0) {
      const diff = p === 1 ? c.black - c.white : c.white - c.black;
      return diff > 0 ? 100000 + diff : diff < 0 ? -100000 + diff : 0;
    }
    let w = 0;
    for (let i = 0; i < N; i++) {
      if (board[i] === 1) w += WEIGHTS[i];
      else if (board[i] === 2) w -= WEIGHTS[i];
    }
    const mob = legalMoves(board, p).length - legalMoves(board, p === 1 ? 2 : 1).length;
    // 残局（空少于 12）时子数权重上升
    const phase = c.empty > 12 ? 1 : 0;
    const disc = p === 1 ? c.black - c.white : c.white - c.black;
    if (p === 1) return w + mob * 8 + (phase ? 0 : disc * 12);
    return -w + mob * 8 + (phase ? 0 : disc * 12);
  }

  _search(board, p, depth, alpha, beta, me) {
    const moves = legalMoves(board, p);
    if (!moves.length) {
      // 对方也不能下 → 终局
      if (!legalMoves(board, p === 1 ? 2 : 1).length) return this._eval(board, me);
      return this._search(board, p === 1 ? 2 : 1, depth, alpha, beta, me);
    }
    if (depth === 0) return this._eval(board, me);

    const maximizing = p === me;
    let best = maximizing ? -Infinity : Infinity;
    // 排序：权重高的先搜，剪枝更狠
    moves.sort((a, b) => WEIGHTS[idx(b.x, b.y)] - WEIGHTS[idx(a.x, a.y)]);

    for (const m of moves) {
      const nb = board.slice();
      nb[idx(m.x, m.y)] = p;
      for (const i of m.flips) nb[i] = p;
      const v = this._search(nb, p === 1 ? 2 : 1, depth - 1, alpha, beta, me);
      if (maximizing) {
        if (v > best) best = v;
        if (best > alpha) alpha = best;
      } else {
        if (v < best) best = v;
        if (best < beta) beta = best;
      }
      if (beta <= alpha) break;
    }
    return best;
  }

  botPick(color, depth) {
    depth = depth || 3;
    const moves = legalMoves(this.board, color);
    if (!moves.length) return null;
    let best = null, bestV = -Infinity;
    moves.sort((a, b) => WEIGHTS[idx(b.x, b.y)] - WEIGHTS[idx(a.x, a.y)]);
    for (const m of moves) {
      const nb = this.board.slice();
      nb[idx(m.x, m.y)] = color;
      for (const i of m.flips) nb[i] = color;
      const v = this._search(nb, color === 1 ? 2 : 1, depth - 1, -Infinity, Infinity, color);
      if (v > bestV) { bestV = v; best = m; }
    }
    return best;
  }

  botMove() {
    if (this.phase !== 'playing') return { pass: true };
    const color = this.turn;
    const seat = this.seatOfColor(color);
    const p = this.botPick(color);
    if (!p) return { pass: true };
    if (seat < 0) return this.placeRaw(-1, p.x, p.y, color);
    return this.place(seat, p.x, p.y);
  }

  setSeats(seats) { this.seats = seats.slice(); }

  snapshot(seat) {
    const c = counts(this.board);
    // legal 恒为「当前行动方」的合法点（前端提示与测试依赖它）；legalMine 给本人参考
    const legal = legalMoves(this.board, this.turn).map(m => ({ x: m.x, y: m.y }));
    const mine = this.colorOfSeat(seat);
    const legalMine = mine ? legalMoves(this.board, mine).map(m => ({ x: m.x, y: m.y })) : [];
    return {
      dealId: this.dealId,
      size: SIZE,
      board: Array.from(this.board),
      turn: this.turn,
      turnSeat: this.seatOfColor(this.turn),
      phase: this.phase,
      winner: this.winner,
      counts: { black: c.black, white: c.white },
      lastMove: this.lastMove,
      moveCount: this.moveCount,
      passSeat: this.passSeat,
      you: seat,
      yourColor: this.colorOfSeat(seat),
      legal,
      legalMine,
      fx: this.fx,
    };
  }
}

module.exports = { Reversi, SIZE, legalMoves, counts };

  window.GAMES["reversi"] = module.exports;
})();

/* ===== games/connect4.js ===== */
(function () {
  const module = { exports: {} };
  const process = { env: {} };   // reactor.js 里读 REACTOR_TARGET / REACTOR_SEC，浏览器里给空 env
'use strict';
/* 四子棋（Connect Four）引擎（服务端权威）
   - 7 列 × 6 行，棋子受重力落到列底
   - 横/竖/斜 四连即胜；棋盘填满判平
   - 机器人：α-β 搜索 + 窗口评估 */

const COLS = 7;
const ROWS = 6;
const N = COLS * ROWS;
const idx = (x, y) => y * COLS + x;

const DIRS = [[1, 0], [0, 1], [1, 1], [1, -1]];

/** 落子后是否在 (x,y) 形成四连，返回连子坐标或 null */
function lineAt(board, x, y, p) {
  for (const [dx, dy] of DIRS) {
    const line = [[x, y]];
    for (const s of [1, -1]) {
      let nx = x + dx * s, ny = y + dy * s;
      while (nx >= 0 && ny >= 0 && nx < COLS && ny < ROWS && board[idx(nx, ny)] === p) {
        if (s > 0) line.push([nx, ny]); else line.unshift([nx, ny]);
        nx += dx * s; ny += dy * s;
      }
    }
    if (line.length >= 4) return line.slice(0, 4);
  }
  return null;
}

/** 枚举四连窗口（用于评估） */
const WINDOWS = (() => {
  const out = [];
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
      for (const [dx, dy] of DIRS) {
        const w = [];
        for (let k = 0; k < 4; k++) {
          const nx = x + dx * k, ny = y + dy * k;
          if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) { w.length = 0; break; }
          w.push(idx(nx, ny));
        }
        if (w.length === 4) out.push(w);
      }
    }
  }
  return out;
})();

class Connect4 {
  constructor(opts = {}) {
    this.seats = (opts.seats || []).slice();
    this.dealId = 0;
    this.reset();
  }

  reset() {
    this.board = new Array(N).fill(0);
    this.turn = 1;                 // 1 黑先
    this.phase = 'playing';
    this.winner = -1;              // -1 未结束 / -2 平 / 0,1 座位
    this.winLine = null;
    this.lastMove = null;
    this.moveCount = 0;
    this.fx = [];
    this.passSeat = -1;
    this.dealId++;
  }

  /* 双人：seats[0] 执黑、seats[1] 执白
     单人：唯一真人执黑，白方无座位（机器人）
     无真人：0 号执黑、1 号执白（双方都是机器人） */
  seatOfColor(c) {
    if (this.seats.length === 2) return c === 1 ? this.seats[0] : this.seats[1];
    if (this.seats.length === 1) return c === 1 ? this.seats[0] : -1;
    return c === 1 ? 0 : 1;
  }
  colorOfSeat(s) {
    if (s == null || s < 0) return 0;
    if (this.seats.length === 1) return s === this.seats[0] ? 1 : 0;
    if (this.seats.length === 2) return s === this.seats[0] ? 1 : (s === this.seats[1] ? 2 : 0);
    return s === 0 ? 1 : (s === 1 ? 2 : 0);
  }

  /** 某列还能落吗 */
  droppable(x) {
    if (x < 0 || x >= COLS) return -1;
    for (let y = ROWS - 1; y >= 0; y--) if (this.board[idx(x, y)] === 0) return y;
    return -1;
  }

  columns() {
    const out = [];
    for (let x = 0; x < COLS; x++) if (this.droppable(x) >= 0) out.push(x);
    return out;
  }

  place(seat, x, y) {
    return this._place(seat, x, y, true);
  }
  placeRaw(seat, x, y, color) {
    return this._place(seat, x, y, false, color);
  }

  _place(seat, x, y, strict, forcedColor) {
    if (this.phase !== 'playing') return { err: '对局已结束' };
    if (strict) {
      if (seat < 0 || this.seats.indexOf(seat) < 0) return { err: '你不在这一局里' };
      const my = this.colorOfSeat(seat);
      if (my !== this.turn) return { err: '还没轮到你' };
    }
    const col = Number(x);
    if (!(col >= 0 && col < COLS)) return { err: '这一列不存在' };
    const ry = this.droppable(col);
    if (ry < 0) return { err: '这一列满了' };
    const p = forcedColor || this.turn;
    this.board[idx(col, ry)] = p;
    this.moveCount++;
    this.lastMove = { x: col, y: ry, p, seat: strict ? seat : -1 };

    const line = lineAt(this.board, col, ry, p);
    if (line) {
      this.phase = 'over';
      this.winLine = line;
      this.winner = this.seatOfColor(p);
      this.fx.push({ k: 'win', p });
      return { ok: true, win: true, line };
    }
    if (this.moveCount >= N) {
      this.phase = 'over';
      this.winner = -2;
      return { ok: true, draw: true };
    }
    this.turn = p === 1 ? 2 : 1;
    return { ok: true };
  }

  /** 落子后该列是否让对手立刻四连（简单启发式，用于 AI 排序） */
  _isWinningMove(board, x, p) {
    const y = (() => { for (let yy = ROWS - 1; yy >= 0; yy--) if (board[idx(x, yy)] === 0) return yy; return -1; })();
    if (y < 0) return false;
    board[idx(x, y)] = p;
    const w = !!lineAt(board, x, y, p);
    board[idx(x, y)] = 0;
    return w;
  }

  _eval(board, me) {
    const opp = me === 1 ? 2 : 1;
    let score = 0;
    for (const w of WINDOWS) {
      let a = 0, b = 0;
      for (const i of w) { if (board[i] === me) a++; else if (board[i] === opp) b++; }
      if (a && b) continue;
      if (a === 4) score += 100000;
      else if (a === 3) score += 60;
      else if (a === 2) score += 8;
      else if (b === 4) score -= 100000;
      else if (b === 3) score -= 80;
      else if (b === 2) score -= 10;
    }
    // 中心列偏好
    for (let y = 0; y < ROWS; y++) {
      const v = board[idx(3, y)];
      if (v === me) score += 4; else if (v === opp) score -= 4;
    }
    return score;
  }

  _search(board, p, me, depth, alpha, beta) {
    // 终局检测
    for (const w of WINDOWS) {
      let a = 0, b = 0;
      for (const i of w) { if (board[i] === 1) a++; else if (board[i] === 2) b++; }
      if (a === 4) return { s: me === 1 ? 900000 - depth : -900000 + depth, x: -1 };
      if (b === 4) return { s: me === 2 ? 900000 - depth : -900000 + depth, x: -1 };
    }
    if (depth <= 0) return { s: this._eval(board, me), x: -1 };

    const order = [3, 2, 4, 1, 5, 0, 6];
    let bestX = -1;
    if (p === me) {
      let best = -Infinity;
      for (const x of order) {
        const y = (() => { for (let yy = ROWS - 1; yy >= 0; yy--) if (board[idx(x, yy)] === 0) return yy; return -1; })();
        if (y < 0) continue;
        board[idx(x, y)] = p;
        const r = this._search(board, p === 1 ? 2 : 1, me, depth - 1, alpha, beta).s;
        board[idx(x, y)] = 0;
        if (r > best) { best = r; bestX = x; }
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
      }
      return { s: best, x: bestX };
    }
    let best = Infinity;
    for (const x of order) {
      const y = (() => { for (let yy = ROWS - 1; yy >= 0; yy--) if (board[idx(x, yy)] === 0) return yy; return -1; })();
      if (y < 0) continue;
      board[idx(x, y)] = p;
      const r = this._search(board, p === 1 ? 2 : 1, me, depth - 1, alpha, beta).s;
      board[idx(x, y)] = 0;
      if (r < best) { best = r; bestX = x; }
      if (best < beta) beta = best;
      if (alpha >= beta) break;
    }
    return { s: best, x: bestX };
  }

  botPick(color) {
    const me = color || this.turn;
    const opp = me === 1 ? 2 : 1;
    const cols = this.columns();
    if (!cols.length) return null;
    // 1) 自己能赢立刻赢
    for (const x of cols) if (this._isWinningMove(this.board.slice(), x, me)) return { x };
    // 2) 对手能赢必堵
    for (const x of cols) if (this._isWinningMove(this.board.slice(), x, opp)) return { x };
    // 3) 搜索
    const b = Array.from(this.board);
    const depth = this.moveCount < 8 ? 5 : 6;
    const r = this._search(b, me, me, depth, -Infinity, Infinity);
    if (r.x >= 0 && cols.indexOf(r.x) >= 0) return { x: r.x };
    return { x: cols[Math.floor(Math.random() * cols.length)] };
  }

  botMove() {
    if (this.phase !== 'playing') return { err: '对局已结束' };
    const color = this.turn;
    const pick = this.botPick(color);
    if (!pick) return { err: '没有可落的位置' };
    const x = pick.x;
    return this.placeRaw(-1, x, 0, color);
  }

  setSeats(seats) { this.seats = seats.slice(); }

  snapshot(seat) {
    const cols = this.columns();
    return {
      dealId: this.dealId,
      cols: COLS,
      rows: ROWS,
      board: Array.from(this.board),
      turn: this.turn,
      turnSeat: this.seatOfColor(this.turn),
      phase: this.phase,
      winner: this.winner,
      winLine: this.winLine,
      lastMove: this.lastMove,
      moveCount: this.moveCount,
      drops: cols,
      you: seat,
      yourColor: this.colorOfSeat(seat),
      fx: this.fx,
    };
  }
}

module.exports = { Connect4, COLS, ROWS, lineAt };

  window.GAMES["connect4"] = module.exports;
})();

/* ===== games/reactor.js ===== */
(function () {
  const module = { exports: {} };
  const process = { env: {} };   // reactor.js 里读 REACTOR_TARGET / REACTOR_SEC，浏览器里给空 env
'use strict';
/* 炉心（REACTOR）—— 双人增量竞速（服务端权威）
 *
 * 玩法：点「注能」攒火花，买设备自动生产，数字指数增长。
 *      先到 TARGET 的一方赢；时限到就比总产出。
 *      中途可以花 25% 火花给对方上「过载」debuff（产量 ×0.55，12 秒）。
 *
 * 单位约定：sparks / total 都用整数（< 2^53，显示时再缩写成 K/M/B/T）。
 */

/** 设备阶梯：base 是单价，out 是每秒产出 */
const TIERS = [
  { id: 'coil', name: '线圈', base: 15, out: 0.6 },
  { id: 'pump', name: '泵组', base: 140, out: 6.0 },
  { id: 'turbine', name: '涡轮', base: 1300, out: 60 },
  { id: 'rod', name: '裂变棒', base: 12000, out: 620 },
  { id: 'ring', name: '聚变环', base: 110000, out: 6400 },
  { id: 'sing', name: '奇点', base: 1000000, out: 66000 },
];

const GROWTH = 1.13;        // 每买一台，下一台涨价 13%
/** 里程碑：持有量达到这些值时，该档产量翻倍 —— 增量游戏的核心手感来源 */
const MILESTONES = [10, 25, 50, 100, 150];
// 胜利线与时限可用环境变量覆盖，纯粹为了测试能在几十秒内跑到结算
const TARGET = Number(process.env.REACTOR_TARGET || 1e11);
const MATCH_SEC = Number(process.env.REACTOR_SEC || 300);
const PULSE_COST = 0.25;    // 过载消耗当前火花的比例
const PULSE_CD = 22;        // 过载冷却
const PULSE_DUR = 12;       // debuff 时长
const PULSE_MULT = 0.55;    // 被过载时的产量系数

const UPGRADES = {
  tap: { name: '注能威力', desc: '点击收益 ×2', base: 20, growth: 4 },
  glob: { name: '全局倍率', desc: '所有产量 +30%', base: 400, growth: 6 },
};

const blankPlayer = () => ({
  sparks: 0,
  total: 0,
  taps: 0,
  tiers: TIERS.map(() => 0),
  up: { tap: 0, glob: 0 },
  pulseCd: 0,
  debuff: 0,
  sent: 0,
  got: 0,
});

class Reactor {
  constructor(opts) {
    opts = opts || {};
    this.seats = Array.isArray(opts.seats) ? opts.seats.slice() : [0];
    this.matchId = 0;
    this.reset();
  }

  reset() {
    this.matchId += 1;
    this.phase = 'playing';
    this.winner = -1;
    this.t = 0;
    this.timeLeft = MATCH_SEC;
    this.p = [blankPlayer(), blankPlayer()];
    this.fx = [];
    this.log = [];
  }

  setSeats(seats) {
    this.seats = Array.isArray(seats) ? seats.slice() : [0];
  }

  isBot(seat) { return this.seats.indexOf(seat) < 0; }

  /* ---------------- 数值 ---------------- */

  /** 单台设备的下一台价格 */
  costOf(seat, tier) {
    const p = this.p[seat];
    if (!p) return Infinity;
    return Math.ceil(TIERS[tier].base * Math.pow(GROWTH, p.tiers[tier]));
  }

  /** 连续买 n 台的总价 */
  bulkCost(seat, tier, n) {
    const p = this.p[seat];
    if (!p) return Infinity;
    const base = TIERS[tier].base;
    const r = Math.pow(GROWTH, p.tiers[tier]);
    // 等比数列求和：base*r*(r^n-1)/(r-1)
    return Math.ceil(base * r * (Math.pow(GROWTH, n) - 1) / (GROWTH - 1));
  }

  /** 当前买得起的最大台数 */
  maxAfford(seat, tier) {
    const p = this.p[seat];
    if (!p) return 0;
    const base = TIERS[tier].base;
    const r0 = Math.pow(GROWTH, p.tiers[tier]);
    // sparks >= base*r0*(r^n-1)/(r-1)  →  解 n
    const k = (p.sparks * (GROWTH - 1)) / (base * r0) + 1;
    if (k <= 1) return 0;
    const n = Math.floor(Math.log(k) / Math.log(GROWTH));
    return Math.max(0, Math.min(n, 1000));
  }

  /** 每秒产量 */
  prodOf(seat) {
    const p = this.p[seat];
    if (!p) return 0;
    let base = 0;
    for (let i = 0; i < TIERS.length; i++) {
      if (p.tiers[i] > 0) base += p.tiers[i] * TIERS[i].out * this.milestoneMult(i, p.tiers[i]);
    }
    let m = 1 + 0.30 * p.up.glob;
    if (p.debuff > 0) m *= PULSE_MULT;
    return base * m;
  }

  /** 该档持有 n 台时的里程碑倍率 */
  milestoneMult(tier, n) {
    let k = 0;
    for (let i = 0; i < MILESTONES.length; i++) if (n >= MILESTONES[i]) k += 1;
    return Math.pow(2, k);
  }

  /** 距离下一个里程碑还差几台（已达最高返回 0） */
  nextMilestone(n) {
    for (let i = 0; i < MILESTONES.length; i++) if (n < MILESTONES[i]) return MILESTONES[i] - n;
    return 0;
  }

  /** 单次点击收益：基础 1，随产量 10% 成长，再乘威力升级 */
  tapGain(seat) {
    const p = this.p[seat];
    if (!p) return 0;
    return (1 + this.prodOf(seat) * 0.10) * Math.pow(2, p.up.tap);
  }

  upCost(seat, key) {
    const p = this.p[seat];
    if (!p || !UPGRADES[key]) return Infinity;
    const u = UPGRADES[key];
    return Math.ceil(u.base * Math.pow(u.growth, p.up[key]));
  }

  /* ---------------- 操作 ---------------- */

  tap(seat) {
    if (this.phase !== 'playing') return { err: '这局已经结束了' };
    const p = this.p[seat];
    if (!p) return { err: '没有这个座位' };
    const g = this.tapGain(seat);
    p.sparks += g;
    p.total += g;
    p.taps += 1;
    const win = this._checkWin(seat);
    return { ok: true, gain: g, win };
  }

  /** qty: 1..N 或 'max' */
  buy(seat, tier, qty) {
    if (this.phase !== 'playing') return { err: '这局已经结束了' };
    const p = this.p[seat];
    if (!p) return { err: '没有这个座位' };
    if (!(tier >= 0 && tier < TIERS.length)) return { err: '没有这个设备' };
    let n = qty === 'max' ? this.maxAfford(seat, tier) : Math.max(1, Math.min(1000, Number(qty) || 1));
    if (n <= 0) return { err: '买不起' };
    let cost = this.bulkCost(seat, tier, n);
    // 浮点误差兜底：买不起就逐台降级
    while (n > 0 && cost > p.sparks) {
      n -= 1;
      cost = n > 0 ? this.bulkCost(seat, tier, n) : 0;
    }
    if (n <= 0) return { err: '买不起' };
    p.sparks -= cost;
    const before = p.tiers[tier];
    p.tiers[tier] += n;
    // 跨过里程碑就报一下（前端弹提示 + 音效）
    const m0 = this.milestoneMult(tier, before);
    const m1 = this.milestoneMult(tier, p.tiers[tier]);
    if (m1 > m0) {
      this.fx.push({ k: 'mile', seat, tier, n: p.tiers[tier], mult: m1 });
    }
    return { ok: true, n, cost, tier };
  }

  buyUp(seat, key) {
    if (this.phase !== 'playing') return { err: '这局已经结束了' };
    const p = this.p[seat];
    if (!p) return { err: '没有这个座位' };
    if (!UPGRADES[key]) return { err: '没有这个升级' };
    const c = this.upCost(seat, key);
    if (p.sparks < c) return { err: '买不起' };
    p.sparks -= c;
    p.up[key] += 1;
    return { ok: true, key, cost: c, level: p.up[key] };
  }

  /** 过载：烧掉自己 25% 火花，让对方产量掉到 55%，持续 12 秒 */
  pulse(seat) {
    if (this.phase !== 'playing') return { err: '这局已经结束了' };
    const p = this.p[seat];
    if (!p) return { err: '没有这个座位' };
    const foe = seat === 0 ? 1 : 0;
    const tp = this.p[foe];
    if (!tp) return { err: '没有对手' };
    if (p.pulseCd > 0) return { err: '还在冷却（' + Math.ceil(p.pulseCd) + ' 秒）' };
    const cost = Math.floor(p.sparks * PULSE_COST);
    if (cost < 10) return { err: '火花太少，攒到 40 以上再用' };
    p.sparks -= cost;
    p.pulseCd = PULSE_CD;
    p.sent += 1;
    tp.debuff = PULSE_DUR;
    tp.got += 1;
    this.fx.push({ k: 'pulse', from: seat, to: foe, n: cost });
    return { ok: true, cost };
  }

  /* ---------------- 推进 ---------------- */

  tick(dt) {
    if (this.phase !== 'playing') return;
    if (!(dt > 0)) return;
    this.t += dt;
    this.timeLeft = Math.max(0, MATCH_SEC - this.t);

    for (let s = 0; s < 2; s++) {
      const p = this.p[s];
      if (p.debuff > 0) p.debuff = Math.max(0, p.debuff - dt);
      if (p.pulseCd > 0) p.pulseCd = Math.max(0, p.pulseCd - dt);
      const gain = this.prodOf(s) * dt;
      if (gain > 0) { p.sparks += gain; p.total += gain; }
    }

    // fx 不在这里清：服务端是 botStep → tick → pushReactor 的顺序，
    // 若在 tick 末尾清空，购买/里程碑产生的特效还没发出去就没了。
    // 清空由 pushReactor 发完快照后调 clearFx()。

    for (let s = 0; s < 2; s++) {
      if (this.p[s].total >= TARGET) { this._finish(s); return; }
    }
    if (this.timeLeft <= 0) {
      const a = this.p[0].total, b = this.p[1].total;
      this._finish(Math.abs(a - b) < 1e-9 ? -2 : (a > b ? 0 : 1));
    }
  }

  /** 快照发出后清空特效队列 */
  clearFx() { this.fx = []; }

  /** 机器人：贪心买最划算的设备 + 升级 + 偶尔过载 */
  botStep(seat, dt) {
    if (this.phase !== 'playing') return;
    const p = this.p[seat];
    if (!p) return;

    // 模拟人手点击：每秒约 2 次
    p._botTapAcc = (p._botTapAcc || 0) + dt;
    while (p._botTapAcc >= 0.5) {
      p._botTapAcc -= 0.5;
      this.tap(seat);
      if (this.phase !== 'playing') return;
    }

    // 升级：全局倍率优先（长期收益最高），其次注能威力
    const gc = this.upCost(seat, 'glob');
    if (p.sparks >= gc * 1.2) this.buyUp(seat, 'glob');
    const tc = this.upCost(seat, 'tap');
    if (p.sparks >= tc * 3 && p.up.tap < 12) this.buyUp(seat, 'tap');

    // 设备：优先凑里程碑（10/25/50）—— 那是产量翻倍的点，比单纯爬档位赚得多；
    // 没有临近的里程碑就买最高档买得起的。
    let target = -1, bestGap = Infinity;
    for (let i = 0; i < TIERS.length; i++) {
      const n = p.tiers[i];
      const gap = this.nextMilestone(n);
      if (!gap || gap > 4) continue;
      if (this.bulkCost(seat, i, gap) <= p.sparks && gap < bestGap) { bestGap = gap; target = i; }
    }
    if (target >= 0) {
      this.buy(seat, target, bestGap);
    } else {
      for (let i = TIERS.length - 1; i >= 0; i--) {
        if (this.costOf(seat, i) <= p.sparks) { this.buy(seat, i, 1); break; }
      }
    }

    // 过载：自己火花多、对手产量比自己高时用
    const foe = seat === 0 ? 1 : 0;
    if (p.pulseCd <= 0 && p.sparks > 200 && this.prodOf(foe) > this.prodOf(seat) * 0.8) {
      this.pulse(seat);
    }
  }

  _checkWin(seat) {
    if (this.phase !== 'playing') return false;
    if (this.p[seat] && this.p[seat].total >= TARGET) { this._finish(seat); return true; }
    return false;
  }

  _finish(w) {
    this.phase = 'over';
    this.winner = w;
    this.timeLeft = Math.max(0, this.timeLeft);
  }

  /* ---------------- 快照 ---------------- */

  snapshot(seat) {
    const pack = (s) => {
      const p = this.p[s];
      return {
        sparks: Math.floor(p.sparks),
        total: Math.floor(p.total),
        taps: p.taps,
        tiers: p.tiers.slice(),
        up: { tap: p.up.tap, glob: p.up.glob },
        prod: this.prodOf(s),
        pulseCd: p.pulseCd,
        debuff: p.debuff,
        sent: p.sent,
        got: p.got,
      };
    };
    const me = this.p[seat] ? seat : 0;
    const foe = me === 0 ? 1 : 0;
    return {
      matchId: this.matchId,
      phase: this.phase,
      winner: this.winner,
      you: seat,
      timeLeft: this.timeLeft,
      target: TARGET,
      matchSec: MATCH_SEC,
      you_: pack(me),
      foe: pack(foe),
      // 给自己那份也起个不易撞名的别名，前端统一用 self
      self: pack(me),
      me, foeSeat: foe,
      tiers: TIERS.map((t, i) => ({
        id: t.id, name: t.name, out: t.out,
        cost: this.costOf(me, i),
        bulk10: this.bulkCost(me, i, 10),
        owned: this.p[me].tiers[i],
        mult: this.milestoneMult(i, this.p[me].tiers[i]),
        next: this.nextMilestone(this.p[me].tiers[i]),
      })),
      upgrades: Object.keys(UPGRADES).map((k) => ({
        key: k, name: UPGRADES[k].name, desc: UPGRADES[k].desc,
        cost: this.upCost(me, k), level: this.p[me].up[k],
      })),
      tapGain: this.tapGain(me),
      pulseCost: Math.floor(this.p[me].sparks * PULSE_COST),
      pulseCd: PULSE_CD, pulseDur: PULSE_DUR, pulseMult: PULSE_MULT,
      fx: this.fx.slice(),
      isBot: [0, 1].map((s) => this.isBot(s)),
    };
  }
}

module.exports = { Reactor, TIERS, UPGRADES, TARGET, MATCH_SEC, GROWTH, MILESTONES };

  window.GAMES["reactor"] = module.exports;
})();

/* ===== games/snake.js ===== */
(function () {
  const module = { exports: {} };
  const process = { env: {} };   // reactor.js 里读 REACTOR_TARGET / REACTOR_SEC，浏览器里给空 env
'use strict';
/* 蛇蛇对决：网格贪吃蛇，双人实时竞速，三局两胜
   双方同时移动，撞墙/撞自己/撞对方即死；活下来的一方得分 */

const COLS = 19;
const ROWS = 15;
const STEP_MS = 175;          // 每移动一格（起步速度；130 太快，手跟不上）
const STEP_MIN = 118;         // 吃果子提速后的最快格时
const SPEED_EVERY = 2;        // 每吃 2 个果子提速一档
const SPEED_STEP = 5;         // 每档减 5ms
const ROUNDS_TO_WIN = 2;      // 三局两胜
const ROUND_MAX_MS = 60000;   // 单局上限，超时按长度判
const RESPAWN_MS = 1400;      // 一局结束后停顿

const DIRS = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};
const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
const DIR_LIST = ['up', 'down', 'left', 'right'];

const idx = (x, y) => y * COLS + x;

class Snake {
  constructor(opts = {}) {
    this.seats = Array.isArray(opts.seats) ? opts.seats.slice() : [0];
    this.matchId = 0;
    this.round = 0;
    this.score = [0, 0];
    this.fx = [];
    this._resetRound();
  }

  isBot(seat) { return !this.seats.includes(seat); }

  _startBody(seat) {
    // 0 号从左侧朝右，1 号从右侧朝左，中间留足空间
    const y = seat === 0 ? Math.floor(ROWS / 2) - 2 : Math.floor(ROWS / 2) + 2;
    const x = seat === 0 ? 3 : COLS - 4;
    const d = seat === 0 ? 'right' : 'left';
    const body = [];
    for (let i = 0; i < 4; i++) {
      body.push({ x: x - (d === 'right' ? i : -i), y });
    }
    return { body, dir: d, queue: [], alive: true };
  }

  _resetRound() {
    this.round += 1;
    this.phase = 'playing';
    this.winner = -1;
    this.roundWinner = -1;
    this.t = 0;
    this.blink = 0;
    this.eaten = 0;
    this.p = [this._startBody(0), this._startBody(1)];
    this.food = [];
    this._spawnFood();
    this._spawnFood();
    this.fx = [];
  }

  _freeCells() {
    const used = new Set();
    for (const p of this.p) for (const c of p.body) used.add(idx(c.x, c.y));
    for (const f of this.food) used.add(idx(f.x, f.y));
    const out = [];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) if (!used.has(idx(x, y))) out.push({ x, y });
    }
    return out;
  }

  _spawnFood() {
    const free = this._freeCells();
    if (!free.length) return;
    const c = free[Math.floor(Math.random() * free.length)];
    // 果子里偶尔出现金果，长 3 节
    this.food.push({ x: c.x, y: c.y, gold: Math.random() < 0.16 });
  }

  /** 客户端只发一个方向，进队列（避免一帧内多次转向把自己绕死） */
  input(seat, d) {
    if (this.phase !== 'playing') return { err: '这局已经结束了' };
    const p = this.p[seat];
    if (!p || !p.alive) return { err: '你已经出局了' };
    if (!DIRS[d]) return { err: '方向不合法' };
    const last = p.queue.length ? p.queue[p.queue.length - 1] : p.dir;
    if (d === last || d === OPP[last]) return { ok: true, ignored: true };
    if (p.queue.length >= 2) return { ok: true, ignored: true };
    p.queue.push(d);
    return { ok: true };
  }

  _occupied(x, y) {
    for (let s = 0; s < 2; s++) {
      const p = this.p[s];
      if (!p.alive) continue;
      for (let i = 0; i < p.body.length; i++) {
        // 尾巴这一格本回合会腾出来（除非刚吃了东西，保守起见仍算占位）
        if (p.body[i].x === x && p.body[i].y === y) return s;
      }
    }
    return -1;
  }

  step(dt) {
    if (this.phase !== 'playing') {
      this.blink += dt;
      // 局间停顿用模拟时间累加，不用 Date.now()，测试才可确定性复现
      if (this.phase === 'over' && this._waitT != null) {
        this._waitT -= dt;
        if (this._waitT <= 0) {
          this._waitT = null;
          if (this.score[0] >= ROUNDS_TO_WIN || this.score[1] >= ROUNDS_TO_WIN) return;
          this._resetRound();
        }
      }
      return;
    }
    this.t += dt;
    this.acc = (this.acc || 0) + dt * 1000;
    // 随吃果子数渐进提速：初速 175ms/格，每吃 2 个减 5ms，最快 118ms/格。
    // 一起步就快会让人根本反应不过来，渐进加速才能建立手感。
    const stepMs = Math.max(STEP_MIN, STEP_MS - Math.floor((this.eaten || 0) / SPEED_EVERY) * SPEED_STEP);
    while (this.acc >= stepMs) {
      this.acc -= stepMs;
      this._oneStep();
      this.moveCount = (this.moveCount || 0) + 1;
      if (this.phase !== 'playing') break;
    }
    if (this.phase === 'playing' && this.t * 1000 >= ROUND_MAX_MS) {
      // 超时：长度（含得分）多的一方赢
      const a = this.p[0].body.length, b = this.p[1].body.length;
      this._endRound(a === b ? -1 : (a > b ? 0 : 1), 'time');
    }
  }

  _oneStep() {
    const heads = [];
    for (let s = 0; s < 2; s++) {
      const p = this.p[s];
      if (!p.alive) { heads.push(null); continue; }
      if (p.queue.length) p.dir = p.queue.shift();
      const d = DIRS[p.dir];
      const h = p.body[0];
      heads.push({ x: h.x + d.x, y: h.y + d.y, seat: s });
    }

    const dead = [false, false];
    for (let s = 0; s < 2; s++) {
      const h = heads[s];
      if (!h) continue;
      if (h.x < 0 || h.y < 0 || h.x >= COLS || h.y >= ROWS) { dead[s] = true; continue; }
    }
    // 撞身体（含自己）
    for (let s = 0; s < 2; s++) {
      const h = heads[s];
      if (!h || dead[s]) continue;
      if (this._occupied(h.x, h.y) >= 0) dead[s] = true;
    }
    // 头对头
    if (heads[0] && heads[1] && heads[0].x === heads[1].x && heads[0].y === heads[1].y) {
      dead[0] = true; dead[1] = true;
    }

    for (let s = 0; s < 2; s++) {
      if (dead[s]) {
        this.p[s].alive = false;
        this.fx.push({ k: 'die', seat: s, x: heads[s] ? heads[s].x : 0, y: heads[s] ? heads[s].y : 0 });
      }
    }

    // 活着的前进
    for (let s = 0; s < 2; s++) {
      const p = this.p[s];
      if (!p.alive) continue;
      const h = heads[s];
      p.body.unshift({ x: h.x, y: h.y });
      const fi = this.food.findIndex((f) => f.x === h.x && f.y === h.y);
      if (fi >= 0) {
        const f = this.food[fi];
        const grow = f.gold ? 3 : 1;
        for (let i = 1; i < grow; i++) p.body.push({ ...p.body[p.body.length - 1] });
        this.food.splice(fi, 1);
        this.fx.push({ k: 'eat', seat: s, gold: !!f.gold });
        this.eaten = (this.eaten || 0) + (f.gold ? 2 : 1);
        this._spawnFood();
      } else {
        p.body.pop();
      }
    }

    if (!this.p[0].alive || !this.p[1].alive) {
      const a = this.p[0].alive, b = this.p[1].alive;
      this._endRound(a && !b ? 0 : (b && !a ? 1 : -1), 'die');
    }
  }

  _endRound(winner, why) {
    this.phase = 'over';
    this.roundWinner = winner;
    this.roundWhy = why;
    this.blink = 0;
    if (winner >= 0) this.score[winner] += 1;
    const done = this.score[0] >= ROUNDS_TO_WIN || this.score[1] >= ROUNDS_TO_WIN;
    if (done) {
      this.phase = 'over';
      this.winner = this.score[0] > this.score[1] ? 0 : 1;
      this._waitT = null;
    } else {
      this._waitT = RESPAWN_MS / 1000;
    }
    this.fx.push({ k: 'round', winner, why, score: this.score.slice() });
  }

  /* ---------------- 机器人 ---------------- */
  botStep(seat) {
    const p = this.p[seat];
    if (this.phase !== 'playing' || !p || !p.alive) return;
    if (p.queue.length) return;

    const head = p.body[0];
    const blocked = new Set();
    for (let s = 0; s < 2; s++) {
      const q = this.p[s];
      if (!q.alive) continue;
      for (const c of q.body) blocked.add(idx(c.x, c.y));
    }
    // 尾巴让出（保守不计）
    const safe = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS && !blocked.has(idx(x, y));

    // 目标：最近的果子
    let target = null, best = 1e9;
    for (const f of this.food) {
      const d = Math.abs(f.x - head.x) + Math.abs(f.y - head.y);
      const g = f.gold ? -2 : 0;
      if (d + g < best) { best = d + g; target = f; }
    }

    const cand = DIR_LIST.filter((d) => d !== OPP[p.dir]);
    const ok = cand.filter((d) => safe(head.x + DIRS[d].x, head.y + DIRS[d].y));
    if (!ok.length) return;

    // BFS 找路（有限节点，避免卡死）
    const bfs = (goal) => {
      if (!goal) return null;
      const prev = new Map();
      const q = [{ x: head.x, y: head.y, d: null }];
      prev.set(idx(head.x, head.y), null);
      let n = 0;
      while (q.length && n++ < 700) {
        const cur = q.shift();
        if (cur.x === goal.x && cur.y === goal.y) {
          let c = cur, first = null;
          while (c && c.d) { first = c.d; c = prev.get(idx(c.x, c.y)); }
          return first;
        }
        for (const d of DIR_LIST) {
          const nx = cur.x + DIRS[d].x, ny = cur.y + DIRS[d].y;
          if (!safe(nx, ny)) continue;
          const k = idx(nx, ny);
          if (prev.has(k)) continue;
          prev.set(k, cur);
          q.push({ x: nx, y: ny, d: d });
        }
      }
      return null;
    };

    let pick = bfs(target);
    if (!pick || !safe(head.x + DIRS[pick].x, head.y + DIRS[pick].y)) {
      // 没路就选能腾出最多空间的方向
      let bestD = ok[0], bestSpace = -1;
      for (const d of ok) {
        const nx = head.x + DIRS[d].x, ny = head.y + DIRS[d].y;
        let space = 0;
        for (const dd of DIR_LIST) {
          if (safe(nx + DIRS[dd].x, ny + DIRS[dd].y)) space++;
        }
        if (space > bestSpace) { bestSpace = space; bestD = d; }
      }
      pick = bestD;
    }
    if (pick) p.queue.push(pick);
  }

  snapshot(seat) {
    const pack = (s) => {
      const p = this.p[s];
      return {
        alive: p.alive, dir: p.dir,
        body: p.body.map((c) => [c.x, c.y]),
        len: p.body.length,
      };
    };
    return {
      matchId: this.matchId,
      phase: this.phase,
      round: this.round,
      score: this.score.slice(),
      winner: this.winner,
      roundWinner: this.roundWinner,
      roundWhy: this.roundWhy || null,
      you: seat,
      cols: COLS, rows: ROWS,
      you_: pack(seat), foe: pack(seat === 0 ? 1 : 0),
      self: pack(seat), other: pack(seat === 0 ? 1 : 0),
      food: this.food.map((f) => ({ x: f.x, y: f.y, gold: !!f.gold })),
      timeLeft: Math.max(0, ROUND_MAX_MS / 1000 - this.t),
      // 下发本格用时与累积器：前端按 (acc / stepMs) 做插值，画面才会连续滑动
      stepMs: Math.max(STEP_MIN, STEP_MS - Math.floor((this.eaten || 0) / SPEED_EVERY) * SPEED_STEP),
      stepAcc: this.acc || 0,
      moveCount: this.moveCount || 0,
      isBot: [0, 1].map((s) => this.isBot(s)),
      fx: this.fx.slice(),
    };
  }

  clearFx() { this.fx = []; }
}

module.exports = { Snake, COLS, ROWS, STEP_MS, ROUNDS_TO_WIN };

  window.GAMES["snake"] = module.exports;
})();

/* ===== games/bomber.js ===== */
(function () {
  const module = { exports: {} };
  const process = { env: {} };   // reactor.js 里读 REACTOR_TARGET / REACTOR_SEC，浏览器里给空 env
'use strict';
/* 炸弹人对战：15x13 网格，可炸砖块、定时炸弹、十字火焰
   双人同场，炸到对方得分；三局两胜 */

const COLS = 15;
const ROWS = 13;
const TICK_MS = 50;          // 服务端推进粒度
const ROUNDS_TO_WIN = 2;
const ROUND_MAX_MS = 90000;
const RESPAWN_MS = 1800;

const MOVE_MS = 115;         // 走一格
const BOMB_MS = 2300;        // 引信
const FLAME_MS = 480;        // 火焰持续
const MAX_BOMBS = 1;
const RANGE = 2;
const BRICK_RATE = 0.62;     // 空地变砖块的概率
const POWERUP_RATE = 0.18;   // 砖块下藏道具的概率

// 地形：0 空 / 1 硬墙 / 2 砖块
const EMPTY = 0, WALL = 1, BRICK = 2;

const DIRS = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
const DIR_LIST = ['up', 'down', 'left', 'right'];
const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };
const idx = (x, y) => y * COLS + x;

const SPAWN = [{ x: 1, y: 1 }, { x: COLS - 2, y: ROWS - 2 }];

class Bomber {
  constructor(opts = {}) {
    this.seats = Array.isArray(opts.seats) ? opts.seats.slice() : [0];
    this.matchId = 0;
    this.round = 0;
    this.score = [0, 0];
    this.fx = [];
    this._resetRound();
  }

  isBot(seat) { return !this.seats.includes(seat); }

  _buildMap() {
    const map = new Array(COLS * ROWS).fill(EMPTY);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        // 外围一圈 + 偶数坐标是硬墙（经典炸弹人布局）
        if (x === 0 || y === 0 || x === COLS - 1 || y === ROWS - 1 || (x % 2 === 0 && y % 2 === 0)) {
          map[idx(x, y)] = WALL;
        }
      }
    }
    // 出生点周围 3x3 保持空地
    const clear = (cx, cy) => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const x = cx + dx, y = cy + dy;
          if (x > 0 && y > 0 && x < COLS - 1 && y < ROWS - 1) map[idx(x, y)] = EMPTY;
        }
      }
    };
    for (const s of SPAWN) clear(s.x, s.y);

    for (let y = 1; y < ROWS - 1; y++) {
      for (let x = 1; x < COLS - 1; x++) {
        const i = idx(x, y);
        if (map[i] !== EMPTY) continue;
        if (SPAWN.some((s) => Math.abs(s.x - x) <= 1 && Math.abs(s.y - y) <= 1)) continue;
        if (Math.random() < BRICK_RATE) map[i] = BRICK;
      }
    }
    return map;
  }

  _resetRound() {
    this.round += 1;
    this.phase = 'playing';
    this.winner = -1;
    this.roundWinner = -1;
    this.t = 0;
    this.map = this._buildMap();
    this.bombs = [];
    this.flames = [];
    this.powerups = [];
    this.p = [0, 1].map((s) => ({
      x: SPAWN[s].x, y: SPAWN[s].y,
      alive: true, dir: 'down',
      bombs: MAX_BOMBS, range: RANGE,
      lastMove: 0, invuln: 900,
    }));
    this.fx = [];
    // 等距：保证没有砖块把一方完全封死（洪水填充校验，最多重建 20 次）
    let guard = 0;
    while (!this._connected() && guard++ < 20) this.map = this._buildMap();
    if (!this._connected()) { this.p[0].alive = false; this.p[1].alive = false; }
  }

  _connected() {
    // 砖块是可以炸掉的，所以只把硬墙当永久阻挡
    const seen = new Set([idx(this.p[0].x, this.p[0].y)]);
    const q = [[this.p[0].x, this.p[0].y]];
    while (q.length) {
      const [x, y] = q.shift();
      for (const d of DIR_LIST) {
        const nx = x + DIRS[d].x, ny = y + DIRS[d].y;
        if (nx <= 0 || ny <= 0 || nx >= COLS - 1 || ny >= ROWS - 1) continue;
        const i = idx(nx, ny);
        if (seen.has(i) || this.map[i] === WALL) continue;
        seen.add(i);
        q.push([nx, ny]);
      }
    }
    return seen.has(idx(this.p[1].x, this.p[1].y));
  }

  _solid(x, y) {
    if (x < 0 || y < 0 || x >= COLS || y >= ROWS) return true;
    return this.map[idx(x, y)] !== EMPTY;
  }

  _bombAt(x, y) {
    return this.bombs.some((b) => b.x === x && b.y === y);
  }

  /** 客户端发移动意图，服务端按节流放行 */
  move(seat, d) {
    if (this.phase !== 'playing') return { err: '这局已经结束了' };
    const p = this.p[seat];
    if (!p || !p.alive) return { err: '你已经出局了' };
    if (!DIRS[d]) return { err: '方向不合法' };
    if (p.lastMove > 0 && this._since(p) < MOVE_MS) return { ok: true, ignored: true };
    const nx = p.x + DIRS[d].x, ny = p.y + DIRS[d].y;
    p.dir = d;
    if (this._solid(nx, ny) || this._bombAt(nx, ny)) return { ok: true, blocked: true };
    p.x = nx; p.y = ny;
    p.lastMove = this._now();
    const pi = this.powerups.findIndex((u) => u.x === nx && u.y === ny);
    if (pi >= 0) {
      const u = this.powerups[pi];
      this.powerups.splice(pi, 1);
      if (u.k === 'bomb') p.bombs = Math.min(6, p.bombs + 1);
      else if (u.k === 'range') p.range = Math.min(6, p.range + 1);
      else if (u.k === 'speed') p.speed = Math.min(2, (p.speed || 0) + 1);
      this.fx.push({ k: 'pick', seat, x: nx, y: ny, u: u.k });
    }
    return { ok: true };
  }

  _now() { return this._simT || 0; }
  _since(p) { return this._now() - p.lastMove; }

  drop(seat) {
    if (this.phase !== 'playing') return { err: '这局已经结束了' };
    const p = this.p[seat];
    if (!p || !p.alive) return { err: '你已经出局了' };
    if (this._bombAt(p.x, p.y)) return { err: '这里已经有炸弹了' };
    const mine = this.bombs.filter((b) => b.owner === seat).length;
    if (mine >= p.bombs) return { err: '炸弹用完了' };
    this.bombs.push({ x: p.x, y: p.y, owner: seat, fuse: BOMB_MS, range: p.range });
    this.fx.push({ k: 'drop', seat, x: p.x, y: p.y });
    return { ok: true };
  }

  step(dt) {
    if (this.phase !== 'playing') {
      this.blink = (this.blink || 0) + dt;
      if (this._waitT != null) {
        this._waitT -= dt;
        if (this._waitT <= 0) {
          this._waitT = null;
          if (this.score[0] >= ROUNDS_TO_WIN || this.score[1] >= ROUNDS_TO_WIN) return;
          this._resetRound();
        }
      }
      return;
    }
    const ms = dt * 1000;
    this._simT = (this._simT || 0) + ms;
    this.t += dt;

    // 无敌帧
    for (const p of this.p) {
      if (p.invuln > 0) p.invuln -= ms;
    }

    // 引信
    const exploded = [];
    for (const b of this.bombs) {
      b.fuse -= ms;
      if (b.fuse <= 0) exploded.push(b);
    }
    for (const b of exploded) this._explode(b);

    // 火焰衰减
    if (this.flames.length) {
      this.flames = this.flames.filter((f) => {
        f.life -= ms;
        return f.life > 0;
      });
    }

    // 火焰烧人
    for (let s = 0; s < 2; s++) {
      const p = this.p[s];
      if (!p.alive || p.invuln > 0) continue;
      if (this.flames.some((f) => f.x === p.x && f.y === p.y)) {
        p.alive = false;
        this.fx.push({ k: 'boom', seat: s, x: p.x, y: p.y });
      }
    }

    if (!this.p[0].alive || !this.p[1].alive) {
      const a = this.p[0].alive, b = this.p[1].alive;
      this._endRound(a && !b ? 0 : (b && !a ? 1 : -1), 'boom');
      return;
    }

    if (this.t * 1000 >= ROUND_MAX_MS) this._endRound(-1, 'time');
  }

  _explode(bomb) {
    this.bombs = this.bombs.filter((b) => b !== bomb);
    const fire = [{ x: bomb.x, y: bomb.y }];
    for (const d of DIR_LIST) {
      for (let r = 1; r <= bomb.range; r++) {
        const x = bomb.x + DIRS[d].x * r, y = bomb.y + DIRS[d].y * r;
        if (x < 0 || y < 0 || x >= COLS || y >= ROWS) break;
        const i = idx(x, y);
        if (this.map[i] === WALL) break;
        if (this.map[i] === BRICK) {
          this.map[i] = EMPTY;
          this.fx.push({ k: 'brick', x, y });
          // 砖块下可能藏道具
          if (Math.random() < POWERUP_RATE) {
            const kinds = ['bomb', 'range', 'speed'];
            this.powerups.push({ x, y, k: kinds[Math.floor(Math.random() * kinds.length)] });
          }
          break;
        }
        fire.push({ x, y });
        // 连锁引爆
        const chain = this.bombs.find((c) => c.x === x && c.y === y);
        if (chain) { chain.fuse = 0; }
      }
    }
    for (const f of fire) {
      this.flames.push({ x: f.x, y: f.y, life: FLAME_MS });
    }
    this.fx.push({ k: 'explode', x: bomb.x, y: bomb.y, cells: fire, range: bomb.range });
  }

  _endRound(winner, why) {
    this.phase = 'over';
    this.roundWinner = winner;
    this.roundWhy = why;
    if (winner >= 0) this.score[winner] += 1;
    const done = this.score[0] >= ROUNDS_TO_WIN || this.score[1] >= ROUNDS_TO_WIN;
    if (done) {
      this.winner = this.score[0] > this.score[1] ? 0 : 1;
      this._waitT = null;
    } else {
      this._waitT = RESPAWN_MS / 1000;
    }
    this.fx.push({ k: 'round', winner, why, score: this.score.slice() });
  }

  /* ---------------- 机器人 ---------------- */
  botStep(seat) {
    if (this.phase !== 'playing') return;
    const p = this.p[seat];
    if (!p || !p.alive) return;
    if (!this._botReady(seat)) return;
    this._botT = (this._botT || 0) + 1;

    const foe = this.p[seat === 0 ? 1 : 0];
    // 危险格：火焰 + 即将爆炸的炸弹范围
    const danger = new Set();
    for (const f of this.flames) danger.add(idx(f.x, f.y));
    for (const b of this.bombs) {
      danger.add(idx(b.x, b.y));
      for (const d of DIR_LIST) {
        for (let r = 1; r <= b.range; r++) {
          const x = b.x + DIRS[d].x * r, y = b.y + DIRS[d].y * r;
          if (x < 0 || y < 0 || x >= COLS || y >= ROWS) break;
          const i = idx(x, y);
          danger.add(i);
          if (this.map[i] !== EMPTY) break;
        }
      }
    }
    const here = idx(p.x, p.y);
    const safeDirs = DIR_LIST.filter((d) => {
      const nx = p.x + DIRS[d].x, ny = p.y + DIRS[d].y;
      if (this._solid(nx, ny) || this._bombAt(nx, ny)) return false;
      return !danger.has(idx(nx, ny));
    });

    // 站在危险区：立刻跑
    if (danger.has(here)) {
      if (safeDirs.length) {
        this.move(seat, this._pickBest(seat, safeDirs, danger));
        return;
      }
      return; // 无路可逃
    }

    // 附近有敌人且能炸到 → 放炸弹（先确保有退路）
    if (foe.alive && !this._bombAt(p.x, p.y)) {
      const d = Math.abs(foe.x - p.x) + Math.abs(foe.y - p.y);
      if (d <= p.range + 1 && d > 0 && safeDirs.length && Math.random() < 0.7) {
        this.drop(seat);
        return;
      }
    }

    // 没在危险里：去吃道具 / 朝敌人靠 / 拆砖块
    let target = null;
    if (this.powerups.length) {
      let best = 1e9;
      for (const u of this.powerups) {
        const dd = Math.abs(u.x - p.x) + Math.abs(u.y - p.y);
        if (dd < best) { best = dd; target = u; }
      }
    }
    const cand = safeDirs.length ? safeDirs : DIR_LIST.filter((d) => {
      const nx = p.x + DIRS[d].x, ny = p.y + DIRS[d].y;
      return !this._solid(nx, ny) && !this._bombAt(nx, ny);
    });
    if (!cand.length) return;

    if (target) {
      const toX = Math.sign(target.x - p.x), toY = Math.sign(target.y - p.y);
      const prefer = [];
      if (toX > 0) prefer.push('right'); else if (toX < 0) prefer.push('left');
      if (toY > 0) prefer.push('down'); else if (toY < 0) prefer.push('up');
      for (const d of prefer) if (cand.includes(d)) { this.move(seat, d); return; }
    }

    // 朝敌人方向靠，间隔随机防止完全直线
    const ex = Math.sign(foe.x - p.x), ey = Math.sign(foe.y - p.y);
    const toward = [];
    if (Math.abs(foe.x - p.x) >= Math.abs(foe.y - p.y)) {
      if (ex > 0) toward.push('right'); else if (ex < 0) toward.push('left');
      if (ey > 0) toward.push('down'); else if (ey < 0) toward.push('up');
    } else {
      if (ey > 0) toward.push('down'); else if (ey < 0) toward.push('up');
      if (ex > 0) toward.push('right'); else if (ex < 0) toward.push('left');
    }
    for (const d of toward) if (cand.includes(d)) { this.move(seat, d); return; }
    this.move(seat, cand[Math.floor(Math.random() * cand.length)]);
  }

  _pickBest(seat, dirs, danger) {
    const p = this.p[seat];
    let bestD = dirs[0], bestScore = -1e9;
    for (const d of dirs) {
      const nx = p.x + DIRS[d].x, ny = p.y + DIRS[d].y;
      let open = 0;
      for (const dd of DIR_LIST) {
        const ax = nx + DIRS[dd].x, ay = ny + DIRS[dd].y;
        if (!this._solid(ax, ay) && !this._bombAt(ax, ay) && !danger.has(idx(ax, ay))) open++;
      }
      if (open > bestScore) { bestScore = open; bestD = d; }
    }
    return bestD;
  }

  _botReady(seat) {
    const p = this.p[seat];
    const now = this._now();
    if (p._botNext == null || now >= p._botNext) {
      p._botNext = now + MOVE_MS;
      return true;
    }
    return false;
  }

  snapshot(seat) {
    const pack = (s) => {
      const p = this.p[s];
      return {
        x: p.x, y: p.y, alive: p.alive, dir: p.dir,
        bombs: p.bombs, range: p.range, speed: p.speed || 0,
        invuln: Math.max(0, p.invuln | 0),
      };
    };
    return {
      matchId: this.matchId,
      phase: this.phase,
      round: this.round,
      score: this.score.slice(),
      winner: this.winner,
      roundWinner: this.roundWinner,
      roundWhy: this.roundWhy || null,
      you: seat,
      cols: COLS, rows: ROWS,
      map: this.map.slice(),
      bombs: this.bombs.map((b) => ({ x: b.x, y: b.y, owner: b.owner, fuse: Math.max(0, Math.round(b.fuse)), range: b.range })),
      flames: this.flames.map((f) => ({ x: f.x, y: f.y, life: Math.max(0, Math.round(f.life)) })),
      powerups: this.powerups.map((u) => ({ x: u.x, y: u.y, k: u.k })),
      self: pack(seat), foe: pack(seat === 0 ? 1 : 0),
      timeLeft: Math.max(0, ROUND_MAX_MS / 1000 - this.t),
      isBot: [0, 1].map((s) => this.isBot(s)),
      fx: this.fx.slice(),
    };
  }

  clearFx() { this.fx = []; }
}

module.exports = { Bomber, COLS, ROWS, MAX_BOMBS, RANGE, ROUNDS_TO_WIN, MOVE_MS, BOMB_MS };

  window.GAMES["bomber"] = module.exports;
})();

/* ===== games/breaker.js ===== */
(function () {
  const module = { exports: {} };
  const process = { env: {} };   // reactor.js 里读 REACTOR_TARGET / REACTOR_SEC，浏览器里给空 env
'use strict';
/* 打砖块竞速：两人各打自己的砖墙，先清完（或打碎的砖更多）者胜
   坐标统一用归一化 0..1，服务端算物理，客户端只负责画和接球的横坐标 */

const COLS = 7;
const ROWS = 5;
const TICK_MS = 40;
const ROUNDS_TO_WIN = 2;
const ROUND_MAX_MS = 90000;
const RESPAWN_MS = 1600;

const W = 1, H = 1;                 // 归一化场地
const BALL_R = 0.021;
const PADDLE_W = 0.235;             // 归一化宽度
const PADDLE_H = 0.030;
const PADDLE_Y = 0.955;
const PADDLE_SPEED = 1.55;          // 每秒
const BRICK_TOP = 0.075;
const BRICK_BOTTOM = 0.47;
const GAP = 0.006;
const BASE_SPEED = 0.66;            // 每秒
const MAX_SPEED = 1.42;
const SPEED_UP = 1.045;             // 每碎一块加速

/** 每个玩家独立一份场：砖、球、板 */
const makeField = () => {
  const bw = (W - GAP * (COLS + 1)) / COLS;
  const bh = (BRICK_BOTTOM - BRICK_TOP - GAP * (ROWS + 1)) / ROWS;
  const bricks = [];
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      bricks.push({
        x: GAP + c * (bw + GAP),
        y: BRICK_TOP + GAP + r * (bh + GAP),
        w: bw, h: bh,
        // 越靠上分数越高（5/4/3/2/1 层）
        hp: 1,
        score: ROWS - r,
        alive: true,
      });
    }
  }
  return {
    bricks, bw, bh,
    paddleX: 0.5,
    ball: { x: 0.5, y: PADDLE_Y - 0.06, vx: 0, vy: 0, stuck: true },
    speed: BASE_SPEED,
    cleared: 0,
    lives: 3,
    lastHit: null,
  };
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

class Breaker {
  constructor(opts = {}) {
    this.seats = Array.isArray(opts.seats) ? opts.seats.slice() : [0];
    this.matchId = 0;
    this.round = 0;
    this.score = [0, 0];
    this.fx = [];
    this._resetRound();
  }

  isBot(seat) { return !this.seats.includes(seat); }

  _resetRound() {
    this.round += 1;
    this.phase = 'playing';
    this.winner = -1;
    this.roundWinner = -1;
    this.roundWhy = null;
    this.t = 0;
    this.f = [makeField(), makeField()];
    this._launch(0, 1);   // 一方往左上、一方往右上，避免完全镜像
    this._launch(1, -1);
    this.fx = [];
  }

  _launch(seat, dir) {
    const f = this.f[seat];
    const ang = (-Math.PI / 2) + dir * (0.32 + Math.random() * 0.2);
    f.ball.vx = Math.cos(ang) * f.speed;
    f.ball.vy = Math.sin(ang) * f.speed;
    f.ball.stuck = false;
  }

  /** 客户端只发板的横向位置（归一化），服务端权威 */
  paddle(seat, x) {
    if (this.phase !== 'playing') return { err: '这局已经结束了' };
    if (seat !== 0 && seat !== 1) return { err: '座位不合法' };
    const f = this.f[seat];
    f.paddleTarget = clamp(Number(x) || 0, PADDLE_W / 2, 1 - PADDLE_W / 2);
    return { ok: true };
  }

  /** 点屏幕发射（球贴在板上时） */
  serve(seat) {
    if (this.phase !== 'playing') return { err: '这局已经结束了' };
    const f = this.f[seat];
    if (!f.ball.stuck) return { ok: true, ignored: true };
    this._launch(seat, seat === 0 ? 1 : -1);
    return { ok: true };
  }

  step(dt) {
    if (this.phase !== 'playing') {
      this.blink = (this.blink || 0) + dt;
      if (this._waitT != null) {
        this._waitT -= dt;
        if (this._waitT <= 0) {
          this._waitT = null;
          if (this.score[0] >= ROUNDS_TO_WIN || this.score[1] >= ROUNDS_TO_WIN) return;
          this._resetRound();
        }
      }
      return;
    }
    this.t += dt;

    for (let s = 0; s < 2; s++) this._tickField(s, dt);

    // 先清完的赢；同时清完算平
    const a = this.f[0].cleared >= COLS * ROWS;
    const b = this.f[1].cleared >= COLS * ROWS;
    if (a || b) {
      this._endRound(a && b ? -1 : (a ? 0 : 1), 'clear');
      return;
    }
    if (this.t * 1000 >= ROUND_MAX_MS) {
      const ca = this.f[0].cleared, cb = this.f[1].cleared;
      this._endRound(ca === cb ? -1 : (ca > cb ? 0 : 1), 'time');
    }
  }

  _tickField(seat, dt) {
    const f = this.f[seat];

    // 板平滑跟随（有速度上限，不能瞬移）
    if (f.paddleTarget != null) {
      const maxStep = PADDLE_SPEED * dt;
      const d = f.paddleTarget - f.paddleX;
      f.paddleX += clamp(d, -maxStep, maxStep);
      f.paddleX = clamp(f.paddleX, PADDLE_W / 2, 1 - PADDLE_W / 2);
    }

    const b = f.ball;
    if (b.stuck) {
      b.x = f.paddleX;
      b.y = PADDLE_Y - BALL_R - 0.004;
      return;
    }

    const v = Math.hypot(b.vx, b.vy);
    if (f.speed > v && v > 0) {
      // 逐步加速到目标速度，别突变
      const k = Math.min(1, dt * 2.2);
      b.vx += (b.vx / v) * (f.speed - v) * k;
      b.vy += (b.vy / v) * (f.speed - v) * k;
    }

    // 分步推进，防止高速穿透
    const steps = Math.max(1, Math.ceil(Math.hypot(b.vx, b.vy) * dt / (BALL_R * 0.9)));
    const sdt = dt / steps;
    for (let i = 0; i < steps; i++) {
      if (this._advance(seat, sdt)) return;  // 掉球了
      if (f.cleared >= COLS * ROWS) return;
    }
  }

  /** 推进一小步；返回 true 表示掉球 */
  _advance(seat, dt) {
    const f = this.f[seat];
    const b = f.ball;
    b.x += b.vx * dt;
    b.y += b.vy * dt;

    // 左右墙
    if (b.x - BALL_R < 0) { b.x = BALL_R; b.vx = Math.abs(b.vx); this.fx.push({ k: 'wall', seat }); }
    if (b.x + BALL_R > W) { b.x = W - BALL_R; b.vx = -Math.abs(b.vx); this.fx.push({ k: 'wall', seat }); }
    // 顶
    if (b.y - BALL_R < 0) { b.y = BALL_R; b.vy = Math.abs(b.vy); this.fx.push({ k: 'wall', seat }); }

    // 板
    const px0 = f.paddleX - PADDLE_W / 2, px1 = f.paddleX + PADDLE_W / 2;
    if (b.vy > 0 && b.y + BALL_R >= PADDLE_Y && b.y - BALL_R <= PADDLE_Y + PADDLE_H &&
        b.x >= px0 - BALL_R && b.x <= px1 + BALL_R) {
      // 按击球点决定反弹角（越靠边越斜，这是打砖块的手感核心）
      const rel = clamp((b.x - f.paddleX) / (PADDLE_W / 2), -1, 1);
      const ang = -Math.PI / 2 + rel * 1.02;
      const sp = Math.hypot(b.vx, b.vy);
      b.vx = Math.cos(ang) * sp;
      b.vy = Math.sin(ang) * sp;
      b.y = PADDLE_Y - BALL_R - 0.0005;
      f.lastHit = rel;
      this.fx.push({ k: 'paddle', seat, rel });
    }

    // 掉底
    if (b.y - BALL_R > H) {
      f.lives -= 1;
      this.fx.push({ k: 'miss', seat, lives: f.lives });
      if (f.lives <= 0) {
        // 命全丢 → 本轮直接判负
        this._endRound(seat === 0 ? 1 : 0, 'lives');
        return true;
      }
      f.speed = BASE_SPEED;
      b.stuck = true;
      b.vx = 0; b.vy = 0;
      b.x = f.paddleX;
      b.y = PADDLE_Y - BALL_R - 0.004;
      return true;
    }

    // 砖块
    for (const br of f.bricks) {
      if (!br.alive) continue;
      if (b.x + BALL_R < br.x || b.x - BALL_R > br.x + br.w) continue;
      if (b.y + BALL_R < br.y || b.y - BALL_R > br.y + br.h) continue;
      // 判定从哪面撞上：比较穿透深度
      const cx = br.x + br.w / 2, cy = br.y + br.h / 2;
      const dx = (b.x - cx) / (br.w / 2 + BALL_R);
      const dy = (b.y - cy) / (br.h / 2 + BALL_R);
      if (Math.abs(dx) > Math.abs(dy)) {
        b.vx = Math.sign(dx) * Math.abs(b.vx);
        b.x = cx + Math.sign(dx) * (br.w / 2 + BALL_R + 0.0005);
      } else {
        b.vy = Math.sign(dy) * Math.abs(b.vy);
        b.y = cy + Math.sign(dy) * (br.h / 2 + BALL_R + 0.0005);
      }
      br.alive = false;
      f.cleared += 1;
      f.speed = Math.min(MAX_SPEED, f.speed * SPEED_UP);
      this.fx.push({ k: 'brick', seat, x: br.x + br.w / 2, y: br.y + br.h / 2, score: br.score });
      break;
    }
    return false;
  }

  _endRound(winner, why) {
    this.phase = 'over';
    this.roundWinner = winner;
    this.roundWhy = why;
    if (winner >= 0) this.score[winner] += 1;
    const done = this.score[0] >= ROUNDS_TO_WIN || this.score[1] >= ROUNDS_TO_WIN;
    if (done) {
      this.winner = this.score[0] > this.score[1] ? 0 : 1;
      this._waitT = null;
    } else {
      this._waitT = RESPAWN_MS / 1000;
    }
    this.fx.push({ k: 'round', winner, why, score: this.score.slice() });
  }

  /* ---------------- 机器人 ---------------- */
  botStep(seat, dt) {
    if (this.phase !== 'playing') return;
    const f = this.f[seat];
    if (!f) return;
    const b = f.ball;
    if (b.stuck) { this.serve(seat); return; }

    // 预判落点：自己算一次到板高度的轨迹（不考虑砖块，够用）
    let tx = b.x;
    if (b.vy > 0) {
      const time = (PADDLE_Y - b.y) / Math.max(0.0001, b.vy);
      tx = b.x + b.vx * time;
      // 折返到 [0,1]
      const span = 2 * (W - BALL_R);
      let m = ((tx - BALL_R) % span + span) % span;
      tx = BALL_R + (m > (W - 2 * BALL_R) ? span - m : m);
    }
    // 故意加点误差，别像一堵墙
    const err = (Math.sin(this.t * 1.7 + seat) * 0.03) + (Math.random() - 0.5) * 0.02;
    const target = clamp(tx + err, PADDLE_W / 2, 1 - PADDLE_W / 2);
    this.paddle(seat, target);
  }

  snapshot(seat) {
    const pack = (s) => {
      const f = this.f[s];
      return {
        paddleX: +f.paddleX.toFixed(4),
        ball: { x: +f.ball.x.toFixed(4), y: +f.ball.y.toFixed(4), vx: +f.ball.vx.toFixed(3), vy: +f.ball.vy.toFixed(3), stuck: f.ball.stuck },
        cleared: f.cleared,
        total: COLS * ROWS,
        lives: f.lives,
        speed: +f.speed.toFixed(3),
        bricks: f.bricks.filter((b) => b.alive).map((b) => [b.x, b.y, b.w, b.h, b.score]),
      };
    };
    return {
      matchId: this.matchId,
      phase: this.phase,
      round: this.round,
      score: this.score.slice(),
      winner: this.winner,
      roundWinner: this.roundWinner,
      roundWhy: this.roundWhy || null,
      you: seat,
      cols: COLS, rows: ROWS,
      self: pack(seat), foe: pack(seat === 0 ? 1 : 0),
      timeLeft: Math.max(0, ROUND_MAX_MS / 1000 - this.t),
      isBot: [0, 1].map((s) => this.isBot(s)),
      fx: this.fx.slice(),
    };
  }

  clearFx() { this.fx = []; }
}

module.exports = {
  Breaker, COLS, ROWS, ROUNDS_TO_WIN, ROUND_MAX_MS,
  BALL_R, PADDLE_W, PADDLE_H, PADDLE_Y, BASE_SPEED, MAX_SPEED,
};

  window.GAMES["breaker"] = module.exports;
})();
