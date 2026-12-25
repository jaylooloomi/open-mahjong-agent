// @ts-check
/**
 * 日本麻將單局引擎（純邏輯、同步、可重現）。用法、事件與觀察的形狀跟台灣麻將的引擎一樣，
 * 畫面與執行環境可以共用；日本麻將才有的欄位見 types.js。
 *
 *   discard 的 ready = true 就是立直；{type:'abort'} 是喊九種九牌。
 */
import { Rng } from '../rng.js';
import { compareTiles, countsOfIds, isWindKind, kindOf, rankOf } from '../tiles.js';
import { payments as payOut, scoreWin } from './scoring.js';
import { isComplete, isThirteenOrphans, waits } from './shape.js';
import { TILE_COUNT, isYaochu } from './tiles.js';
import { DEAD_WALL, doraIndex, rollDice, uraIndex, wallBreak } from './wall.js';

/** @typedef {import('./types.js').Action} Action */
/** @typedef {import('./types.js').Player} Player */
/** @typedef {import('./types.js').HandResult} HandResult */
/** @typedef {import('./types.js').WinDetail} WinDetail */
/** @typedef {import('../contracts.js').GameEvent} GameEvent */

export const STICK = 1000;

/** @param {any} a @param {any} b */
export function sameAction(a, b) {
  if (!a || !b || a.type !== b.type) return false;
  if (a.type === 'discard') return a.tile === b.tile && !!a.ready === !!b.ready;
  if (a.type === 'concealedKong' || a.type === 'addedKong') return a.kind === b.kind;
  if (a.type === 'chow') return a.base === b.base && (a.tiles === undefined || b.tiles === undefined || (a.tiles[0] === b.tiles[0] && a.tiles[1] === b.tiles[1]));
  return true;
}

/** 從手牌拿出 n 張某種牌；有赤寶牌時先留著普通的？照規則由玩家選，這裡先拿普通牌以外的都一樣，赤牌優先亮出 @param {number[]} ids @param {number} kind @param {number} n */
function takeKind(ids, kind, n) {
  const taken = ids.filter((id) => kindOf(id) === kind).sort((a, b) => a - b).slice(0, n);
  if (taken.length !== n) throw new Error(`手上沒有足夠的牌（需要 ${n} 張）`);
  for (const id of taken) ids.splice(ids.indexOf(id), 1);
  return taken;
}

export class HandEngine {
  /**
   * @param {Object} o
   * @param {import('./rules.js').RiichiRules} o.rules
   * @param {number} [o.dealer]
   * @param {number} [o.roundWind]
   * @param {number} [o.honba]        本場數
   * @param {number} [o.deposits]     場上留下來的立直棒
   * @param {number[]} [o.points]     四家開局時的點數
   * @param {string|number} [o.seed]
   * @param {number[]|null} [o.wallOrder]
   * @param {number[]|null} [o.dice]
   * @param {boolean} [o.drawStep]
   */
  constructor({ rules, dealer = 0, roundWind = 0, honba = 0, deposits = 0, points, seed = 'hand', wallOrder = null, dice = null, drawStep = false }) {
    this.rules = rules;
    this.dealer = dealer;
    this.roundWind = roundWind;
    this.honba = honba;
    this.deposits = deposits;
    this.points = (points ?? [0, 0, 0, 0].map(() => rules.startingPoints)).slice(0, 4);
    this.seed = String(seed);
    this.drawStep = !!drawStep;
    /** @type {'deal'|'turn'|'claim'|'robKong'|'draw'|'end'} */
    this.phase = 'deal';
    this.turnSeat = dealer;
    /** @type {GameEvent[]} */
    this.events = [];
    this.seq = 0;
    /** @type {HandResult|null} */
    this.result = null;
    /** @type {{seat:number, mode:'draw'|'claim', replacement:boolean, lastTile:boolean, first:boolean, forbidden:Set<number>}|null} */
    this.turn = null;
    /** @type {Action[]} */
    this.turnOptions = [];
    /** @type {number[]} */
    this.turnForbiddenIds = [];
    /** @type {{kind:'claim'|'robKong', tile:number, from:number, options:Map<number, Action[]>, decisions:Map<number, Action>, after?:()=>void}|null} */
    this.window = null;
    /** @type {number|null} */
    this.pendingDraw = null;
    /** @type {{seat:number, tile:number}|null} */
    this.lastDiscard = null;
    /** 還沒有人吃碰槓（天和、地和、兩立直、九種九牌、四風連打要看） */
    this.untouched = true;
    /** 這次立直要等宣言牌沒被胡才放棒子 @type {number|null} */
    this.riichiPending = null;
    /** 已經翻開幾張寶牌指示牌；明槓、加槓的等打牌時才翻 */
    this.doraShown = 1;
    this.doraPending = 0;
    /** 各家開了幾次槓 */
    this.kongs = [0, 0, 0, 0];
    /** 胡的那張（榮和）不在任何人手上或牌河 @type {number|null} */
    this.winningTile = null;
    this.started = false;

    /** @type {Player[]} */
    this.players = [0, 1, 2, 3].map((seat) => ({
      seat, wind: (seat - dealer + 4) % 4, hand: [], drawn: null, melds: [], discards: [], ready: { declared: false, double: false, ippatsu: false },
      paid: false, passed: false, passedForever: false, drawCount: 0, liable: null,
    }));
    if (wallOrder && (wallOrder.length !== TILE_COUNT || new Set(wallOrder).size !== TILE_COUNT || wallOrder.some((id) => !Number.isInteger(id) || id < 0 || id >= TILE_COUNT))) throw new RangeError('wallOrder 必須是 0..135 每張恰好一次');
    this.wall = { tiles: wallOrder ? wallOrder.slice() : /** @type {number[]} */ (new Rng(this.seed).shuffle(Array.from({ length: TILE_COUNT }, (_, i) => i))), head: 0, tail: TILE_COUNT };
    this.dice = dice ? dice.slice() : rollDice(this.seed);
    this.wallBreak = wallBreak(dealer, this.dice);
  }

  get remaining() { return this.wall.tail - this.wall.head; }
  get drawable() { return Math.max(0, this.remaining - DEAD_WALL); }
  get kongTotal() { return this.kongs.reduce((a, b) => a + b, 0); }
  get doraIndicators() { return Array.from({ length: this.doraShown }, (_, n) => this.wall.tiles[doraIndex(n)]); }
  get uraIndicators() { return Array.from({ length: this.doraShown }, (_, n) => this.wall.tiles[uraIndex(n)]); }

  /** @private @param {string} type @param {number} [seat] @param {number} [tile] @param {Record<string, unknown>} [data] */
  emit(type, seat, tile, data) {
    /** @type {GameEvent} */
    const event = { seq: ++this.seq, type };
    if (seat !== undefined) event.seat = seat;
    if (tile !== undefined) event.tile = tile;
    if (data) event.data = data;
    this.events.push(event);
  }

  drainEvents() { const out = this.events; this.events = []; return out; }

  // ---------------------------------------------------------------- 開局與摸牌

  start() {
    if (this.started) throw new Error('牌局已開始');
    this.started = true;
    this.emit('handStart', undefined, undefined, { dealer: this.dealer, roundWind: this.roundWind, honba: this.honba, deposits: this.deposits, seed: this.seed });
    for (let round = 0; round < 4; round++) for (let i = 0; i < 4; i++) for (let j = 0; j < (round < 3 ? 4 : 1); j++) this.players[(this.dealer + i) % 4].hand.push(this.wall.tiles[this.wall.head++]);
    for (const p of this.players) {
      const order = p.hand.slice();
      p.hand.sort(compareTiles);
      this.emit('deal', p.seat, undefined, { tiles: p.hand.slice(), order });
    }
    this.emit('dora', undefined, this.doraIndicators[0], { index: 0 });
    this.drawFor(this.dealer, false);
    return this;
  }

  /** @private @param {number} seat @param {boolean} replacement 摸嶺上牌 */
  drawFor(seat, replacement) {
    this.turnSeat = seat;
    if (!replacement && this.drawable <= 0) return this.endExhaustive();
    const p = this.players[seat], tile = replacement ? this.wall.tiles[--this.wall.tail] : this.wall.tiles[this.wall.head++];
    p.drawn = tile;
    p.drawCount++;
    this.emit('draw', seat, tile, { fromBack: replacement });
    this.turn = { seat, mode: 'draw', replacement, lastTile: this.drawable === 0, first: !replacement && p.drawCount === 1 && !p.discards.length && this.untouched, forbidden: new Set() };
    this.phase = 'turn';
    this.computeTurnOptions();
  }

  /** @private @param {number} seat */
  nextDraw(seat) {
    if (!this.drawStep || this.drawable <= 0) return this.drawFor(seat, false);
    this.phase = 'draw';
    this.pendingDraw = seat;
  }

  // ---------------------------------------------------------------- 合法動作

  /** @param {Player} p */
  ownCounts(p) { return countsOfIds([...p.hand, ...(p.drawn === null ? [] : [p.drawn]), ...p.melds.flatMap((m) => m.tiles)]); }

  /** 目前聽哪些牌（暗手 13 張那一型） @param {Player} p */
  waitsOf(p) { return waits(countsOfIds(p.hand), 4 - p.melds.length, countsOfIds([...p.hand, ...p.melds.flatMap((m) => m.tiles)])); }

  /** 振聽：聽的牌自己打過（被吃碰走的也算），或放過別人打的 @param {Player} p */
  furiten(p) {
    if (p.passed || p.passedForever) return true;
    const river = new Set(p.discards.map((d) => kindOf(d.tile)));
    return river.size > 0 && this.waitsOf(p).some((k) => river.has(k));
  }

  /**
   * 這一家用這張牌胡的計分；沒有役回傳 null。
   * @param {Player} p @param {number} tile @param {'tsumo'|'ron'|'robKong'} winType @param {boolean} [ura]
   */
  scoreFor(p, tile, winType, ura = false) {
    const tsumo = winType === 'tsumo', turn = this.turn;
    return scoreWin({
      rules: this.rules, concealed: [...p.hand, tile], winTile: tile, melds: p.melds, tsumo, seatWind: p.wind, roundWind: this.roundWind,
      riichi: p.ready.declared ? (p.ready.double ? 2 : 1) : 0, ippatsu: p.ready.ippatsu, rinshan: tsumo && !!turn?.replacement, robKong: winType === 'robKong',
      lastTile: winType !== 'robKong' && this.drawable === 0,
      opening: tsumo && turn?.first ? (p.seat === this.dealer ? 'heavenly' : 'earthly') : null,
      dora: this.doraIndicators, ura: ura ? this.uraIndicators : [],
    });
  }

  /** @private */
  computeTurnOptions() {
    const turn = /** @type {NonNullable<HandEngine['turn']>} */ (this.turn), p = this.players[turn.seat], all = p.drawn === null ? [...p.hand] : [...p.hand, p.drawn];
    const counts = countsOfIds(all), need = 4 - p.melds.length, drawn = turn.mode === 'draw';
    /** @type {Action[]} */
    const options = [];
    if (drawn && isComplete(counts, need) && this.scoreFor(p, /** @type {number} */ (p.drawn), 'tsumo')) options.push({ type: 'tsumo' });
    if (this.rules.abortiveDraws && turn.first && this.untouched && [...counts].filter((n, k) => n && isYaochu(k)).length >= 9) options.push({ type: 'abort' });
    if (drawn && this.kongTotal < 4 && this.drawable >= 1) {
      for (let k = 0; k < 34; k++) if (counts[k] === 4 && this.kongAllowed(p, k)) options.push({ type: 'concealedKong', kind: k });
      if (!p.ready.declared) for (const m of p.melds) if (m.type === 'pong' && counts[kindOf(m.tiles[0])]) options.push({ type: 'addedKong', kind: kindOf(m.tiles[0]) });
    }
    const candidates = p.ready.declared && p.drawn !== null ? [p.drawn] : all, legal = candidates.filter((id) => !turn.forbidden.has(kindOf(id)));
    this.turnForbiddenIds = candidates.filter((id) => !legal.includes(id));
    for (const id of legal) options.push({ type: 'discard', tile: id });
    if (drawn && !p.ready.declared && p.melds.every((m) => m.kong === 'concealed') && this.points[p.seat] >= STICK && this.drawable >= 4) {
      const own = this.ownCounts(p), can = new Map();
      for (const id of legal) {
        const k = kindOf(id);
        if (!can.has(k)) { counts[k]--; can.set(k, waits(counts, need, own).length > 0); counts[k]++; }
        if (can.get(k)) options.push({ type: 'discard', tile: id, ready: true });
      }
    }
    this.turnOptions = options;
  }

  /** 立直後只能用剛摸到的牌暗槓，而且聽的牌不能變 @private @param {Player} p @param {number} k */
  kongAllowed(p, k) {
    if (!p.ready.declared) return true;
    if (p.drawn === null || kindOf(p.drawn) !== k) return false;
    const before = this.waitsOf(p), rest = p.hand.filter((id) => kindOf(id) !== k);
    const after = waits(countsOfIds(rest), 3 - p.melds.length, this.ownCounts(p));
    if (before.join() !== after.join()) return false;
    // 這三張在每一種聽法裡都得是刻子，不能拿去湊順子
    return before.every((w) => {
      const c = countsOfIds(p.hand); c[w]++;
      for (const base of [k - 2, k - 1, k]) {
        if (k >= 27 || base < 0 || ((base / 9) | 0) !== ((k / 9) | 0) || base % 9 > 6) continue;
        if (![base, base + 1, base + 2].every((x) => c[x])) continue;
        for (const x of [base, base + 1, base + 2]) c[x]--;
        const ok = isComplete(c, 3 - p.melds.length);
        for (const x of [base, base + 1, base + 2]) c[x]++;
        if (ok) return false;
      }
      return true;
    });
  }

  /** 吃了之後不能打的牌種（食替） @param {number} k 吃的那張 @param {number} base */
  swapKinds(k, base) {
    if (!this.rules.forbidSwapCalling) return new Set();
    const out = new Set([k]);
    if (k === base && rankOf(k) + 3 <= 9) out.add(k + 3);
    if (k === base + 2 && rankOf(k) - 3 >= 1) out.add(k - 3);
    return out;
  }

  /** @private @param {number} tile @param {number} from */
  claimOptions(tile, from) {
    const k = kindOf(tile), swap = this.rules.forbidSwapCalling;
    /** @type {Map<number, Action[]>} */
    const map = new Map();
    for (let d = 1; d <= 3; d++) {
      const seat = (from + d) % 4, p = this.players[seat], counts = countsOfIds(p.hand);
      /** @type {Action[]} */
      const options = [];
      if (this.canRon(p, tile, 'ron')) options.push({ type: 'ron' });
      if (!p.ready.declared && this.drawable > 0 && !this.fourKongs()) { // 四槓散了：只能胡，不能再吃碰
        /** 吃碰完手上要有能打的牌 @param {number[]} used @param {Set<number>} banned */
        const left = (used, banned) => { const c = counts.slice(); for (const x of used) c[x]--; return c.some((n, x) => n > 0 && !banned.has(x)); };
        if (counts[k] >= 2 && left([k, k], swap ? new Set([k]) : new Set())) options.push({ type: 'pong' });
        if (counts[k] >= 3 && this.kongTotal < 4) options.push({ type: 'kong' });
        if (d === 1 && k < 27) for (const base of [k - 2, k - 1, k]) {
          if (base < 0 || ((base / 9) | 0) !== ((k / 9) | 0) || base % 9 > 6) continue;
          const others = [base, base + 1, base + 2].filter((x) => x !== k);
          if (others.every((x) => counts[x]) && left(others, this.swapKinds(k, base))) options.push({ type: 'chow', base });
        }
      }
      if (options.length) map.set(seat, [...options, { type: 'pass' }]);
    }
    return map;
  }

  /** @private @param {Player} p @param {number} tile @param {'ron'|'robKong'} how */
  canRon(p, tile, how) {
    const counts = countsOfIds(p.hand);
    counts[kindOf(tile)]++;
    return isComplete(counts, 4 - p.melds.length) && !this.furiten(p) && this.scoreFor(p, tile, how) !== null;
  }

  // ---------------------------------------------------------------- 決策

  pending() {
    if (this.phase === 'draw' && this.pendingDraw !== null) return [{ kind: 'draw', seat: this.pendingDraw, options: [{ type: 'draw' }], tile: null, fromSeat: null, forbiddenDiscards: [] }];
    if (this.phase === 'turn' && this.turn) return [this.requestFor(this.turn.seat)];
    if (this.window) return [...this.window.options.keys()].map((s) => this.requestFor(s)).filter(Boolean);
    return [];
  }

  /** @param {number} seat @returns {any} */
  requestFor(seat) {
    if (this.phase === 'turn' && this.turn?.seat === seat) return { kind: 'turn', seat, options: this.turnOptions.slice(), tile: null, fromSeat: null, forbiddenDiscards: this.turnForbiddenIds.slice() };
    const w = this.window, options = w?.options.get(seat);
    if (!w || !options || w.decisions.has(seat)) return null;
    return { kind: w.kind, seat, options: options.slice(), tile: w.tile, fromSeat: w.from, forbiddenDiscards: [] };
  }

  /** @param {number} seat @param {any} action */
  submit(seat, action) {
    if (this.phase === 'draw') {
      if (seat !== this.pendingDraw || action?.type !== 'draw') throw new Error(`現在等座位 ${this.pendingDraw} 摸牌`);
      this.pendingDraw = null;
      return this.drawFor(seat, false);
    }
    if (this.phase === 'turn' && this.turn) {
      if (seat !== this.turn.seat) throw new Error(`現在輪到座位 ${this.turn.seat}，不是 ${seat}`);
      const option = this.turnOptions.find((o) => sameAction(o, action));
      if (!option) throw new Error(`不合法的動作：${JSON.stringify(action)}`);
      switch (option.type) {
        case 'tsumo': return this.finish([seat], null, 'tsumo', /** @type {number} */ (this.players[seat].drawn));
        case 'abort': return this.endAbort('九種九牌', [seat]);
        case 'concealedKong': return this.concealedKong(seat, option.kind);
        case 'addedKong': return this.addedKong(seat, option.kind);
        default: return this.discard(seat, /** @type {{tile:number}} */ (option).tile, !!(/** @type {{ready?:boolean}} */ (option).ready));
      }
    }
    const w = this.window, options = w?.options.get(seat);
    if (!w || !options) throw new Error(`座位 ${seat} 現在沒有可選的動作（${this.phase}）`);
    if (w.decisions.has(seat)) throw new Error(`座位 ${seat} 已經決定過了`);
    if (!options.some((o) => sameAction(o, action))) throw new Error(`不合法的動作：${JSON.stringify(action)}`);
    w.decisions.set(seat, action);
    if (w.decisions.size === w.options.size) this.resolve();
  }

  /** @private @param {number} seat @param {number} tile @param {boolean} ready */
  discard(seat, tile, ready) {
    const p = this.players[seat], sorted = p.hand.slice().sort(compareTiles), fromDrawn = p.drawn === tile;
    if (!fromDrawn) {
      p.hand.splice(p.hand.indexOf(tile), 1);
      if (p.drawn !== null) p.hand.push(p.drawn);
    }
    p.drawn = null;
    p.hand.sort(compareTiles);
    const first = this.untouched && !p.discards.length;
    p.discards.push({ tile, claimed: false, readyDeclared: ready, fromDrawn });
    p.passed = false;
    p.ready.ippatsu = false;
    if (ready) {
      p.ready = { declared: true, double: first, ippatsu: true };
      this.riichiPending = seat;
      this.emit('ready', seat, tile, { double: first });
    }
    this.lastDiscard = { seat, tile };
    this.emit('discard', seat, tile, { ready, fromDrawn, slot: fromDrawn ? sorted.length : sorted.indexOf(tile) });
    this.turn = null;
    this.turnOptions = [];
    this.turnForbiddenIds = [];
    this.flipPending();
    this.open('claim', tile, seat, this.claimOptions(tile, seat), () => this.afterDiscard(seat));
  }

  /** @private @param {'claim'|'robKong'} kind @param {number} tile @param {number} from @param {Map<number, Action[]>} options @param {()=>void} after 沒有人胡、也沒有人吃碰時接著做什麼 */
  open(kind, tile, from, options, after) {
    this.window = { kind, tile, from, options, decisions: new Map(), after };
    this.phase = kind;
    if (!options.size) this.resolve();
  }

  /** @private */
  resolve() {
    const w = /** @type {NonNullable<HandEngine['window']>} */ (this.window), order = [1, 2, 3].map((d) => (w.from + d) % 4);
    let winners = order.filter((s) => w.decisions.get(s)?.type === 'ron');
    this.window = null;
    if (winners.length) {
      if (winners.length === 3 && this.rules.multipleRon === 2) return this.endAbort('三家和', winners);
      if (this.rules.multipleRon === 1) winners = winners.slice(0, 1);
      if (w.kind === 'robKong') this.emit('robKong', winners[0], w.tile, { from: w.from });
      return this.finish(winners, w.from, w.kind === 'robKong' ? 'robKong' : 'ron', w.tile);
    }
    // 放過能胡的牌就振聽（沒有役不能胡的也算）；立直後放過就到這局結束
    for (const s of order) {
      const p = this.players[s];
      if (w.kind === 'robKong' && !w.options.has(s)) continue;
      if (!this.waitsOf(p).includes(kindOf(w.tile))) continue;
      p.passed = true;
      if (p.ready.declared) p.passedForever = true;
      if (w.options.get(s)?.some((o) => o.type === 'ron')) this.emit('pass', s, w.tile, { couldWin: true });
    }
    if (w.kind === 'claim') this.payStick();
    if (w.kind === 'claim' && !this.checkAborts(w.from)) for (const type of ['kong', 'pong', 'chow']) {
      const seat = order.find((s) => w.decisions.get(s)?.type === type);
      if (seat !== undefined) return this.claim(seat, w.from, w.tile, /** @type {Action} */ (w.decisions.get(seat)));
    }
    if (this.phase !== 'end') w.after?.();
  }

  /** 宣言牌沒被胡：放一千點的立直棒 @private */
  payStick() {
    if (this.riichiPending === null) return;
    const seat = this.riichiPending;
    this.riichiPending = null;
    this.players[seat].paid = true;
    this.deposits++;
    this.emit('deposit', seat);
  }

  /** 四次槓不是同一家開的：這張打出去沒人胡就流局 @private */
  fourKongs() { return this.rules.abortiveDraws && this.kongTotal === 4 && !this.kongs.includes(4); }

  /** 打牌之後的途中流局 @private @param {number} from @returns {boolean} */
  checkAborts(from) {
    if (!this.rules.abortiveDraws) return false;
    const first = this.players.map((p) => p.discards[0] && kindOf(p.discards[0].tile));
    if (this.untouched && this.players.every((p) => p.discards.length === 1) && isWindKind(/** @type {number} */ (first[0])) && first.every((k) => k === first[0])) return this.endAbort('四風連打', []);
    if (this.players.every((p) => p.ready.declared)) return this.endAbort('四家立直', [0, 1, 2, 3]);
    if (this.fourKongs()) return this.endAbort('四槓散了', []);
    void from;
    return false;
  }

  /** @private @param {number} seat */
  afterDiscard(seat) { this.nextDraw((seat + 1) % 4); }

  // ---------------------------------------------------------------- 吃碰槓

  /** 有人吃碰槓：一發、第一巡都沒了 @private */
  touch() { this.untouched = false; for (const p of this.players) p.ready.ippatsu = false; }

  /** @private @param {number} seat @param {number} from @param {number} tile @param {any} action */
  claim(seat, from, tile, action) {
    const p = this.players[seat], k = kindOf(tile), river = this.players[from].discards;
    river[river.length - 1].claimed = true;
    this.lastDiscard = null;
    this.touch();
    /** @type {Set<number>} */
    let forbidden = new Set();
    if (action.type === 'chow') {
      const kinds = [action.base, action.base + 1, action.base + 2];
      const used = kinds.map((x) => (x === k ? tile : action.tiles?.find((/** @type {number} */ id) => kindOf(id) === x && p.hand.includes(id)) ?? takeKind(p.hand.slice(), x, 1)[0]));
      p.hand = p.hand.filter((id) => !used.includes(id));
      p.melds.push({ type: 'chow', kong: null, tiles: used, claimedTile: tile, fromSeat: from });
      forbidden = this.swapKinds(k, action.base);
      this.emit('chow', seat, tile, { from, base: action.base });
    } else {
      const kong = action.type === 'kong', used = takeKind(p.hand, k, kong ? 3 : 2);
      p.melds.push({ type: action.type, kong: kong ? 'exposed' : null, tiles: kong ? [...used, tile] : [used[0], tile, used[1]], claimedTile: tile, fromSeat: from });
      this.checkLiable(p, k, from);
      this.emit(action.type, seat, tile, { from });
      if (kong) return this.afterKong(seat, false);
      if (this.rules.forbidSwapCalling) forbidden = new Set([k]);
    }
    this.turn = { seat, mode: 'claim', replacement: false, lastTile: false, first: false, forbidden };
    this.turnSeat = seat;
    this.phase = 'turn';
    this.computeTurnOptions();
  }

  /** 包牌：讓人碰（明槓）出第三組三元牌、第四組風牌的人要負責 @private @param {Player} p @param {number} k @param {number} from */
  checkLiable(p, k, from) {
    if (!this.rules.liability || k < 27) return;
    const kinds = p.melds.filter((m) => m.type !== 'chow').map((m) => kindOf(m.tiles[0]));
    if (k >= 31 && kinds.filter((x) => x >= 31).length === 3) p.liable = { seat: from, yaku: '大三元' };
    if (k < 31 && kinds.filter((x) => isWindKind(x)).length === 4) p.liable = { seat: from, yaku: '大四喜' };
  }

  /** @private @param {number} seat @param {number} k */
  concealedKong(seat, k) {
    const p = this.players[seat], all = [...p.hand, /** @type {number} */ (p.drawn)], tiles = takeKind(all, k, 4);
    p.hand = all.sort(compareTiles);
    p.drawn = null;
    p.melds.push({ type: 'kong', kong: 'concealed', tiles, claimedTile: null, fromSeat: null });
    this.emit('concealedKong', seat, undefined, { kind: k, tiles });
    this.turn = null;
    this.turnOptions = [];
    /** @type {Map<number, Action[]>} */
    const options = new Map();
    if (this.rules.robConcealedKong) for (const s of [1, 2, 3].map((d) => (seat + d) % 4)) {
      const c = countsOfIds([...this.players[s].hand, tiles[0]]);
      if (isYaochu(k) && isThirteenOrphans(c) && this.canRon(this.players[s], tiles[0], 'robKong')) options.set(s, [{ type: 'ron' }, { type: 'pass' }]);
    }
    this.open('robKong', tiles[0], seat, options, () => this.afterKong(seat, true));
  }

  /** @private @param {number} seat @param {number} k */
  addedKong(seat, k) {
    const p = this.players[seat], meld = /** @type {import('./types.js').Meld} */ (p.melds.find((m) => m.type === 'pong' && kindOf(m.tiles[0]) === k));
    const all = [...p.hand, /** @type {number} */ (p.drawn)], [tile] = takeKind(all, k, 1);
    p.hand = all.sort(compareTiles);
    p.drawn = null;
    Object.assign(meld, { type: 'kong', kong: 'added', tiles: [...meld.tiles, tile] });
    this.emit('addedKong', seat, tile, { kind: k });
    this.turn = null;
    this.turnOptions = [];
    /** @type {Map<number, Action[]>} */
    const options = new Map();
    for (const s of [1, 2, 3].map((d) => (seat + d) % 4)) if (this.canRon(this.players[s], tile, 'robKong')) options.set(s, [{ type: 'ron' }, { type: 'pass' }]);
    this.open('robKong', tile, seat, options, () => this.afterKong(seat, false));
  }

  /** 槓成立：翻寶牌（暗槓馬上翻，其他等打牌），摸嶺上牌 @private @param {number} seat @param {boolean} concealed */
  afterKong(seat, concealed) {
    this.touch();
    this.kongs[seat]++;
    this.flipPending();
    if (this.rules.kongDora) { this.doraPending++; if (concealed) this.flipPending(); }
    this.drawFor(seat, true);
  }

  /** @private */
  flipPending() {
    for (; this.doraPending > 0; this.doraPending--) this.emit('dora', undefined, this.wall.tiles[doraIndex(this.doraShown)], { index: this.doraShown++ });
  }

  // ---------------------------------------------------------------- 結束

  /** @private @param {number[]} winners @param {number|null} loser @param {'tsumo'|'ron'|'robKong'} winType @param {number} tile */
  finish(winners, loser, winType, tile) {
    // 立直的宣言牌被胡：棒子不用放
    this.riichiPending = null;
    const deltas = this.players.map((p) => (p.paid ? -STICK : 0));
    const collected = this.deposits;
    /** @type {WinDetail[]} */
    const wins = winners.map((seat, n) => {
      const p = this.players[seat];
      if (winType === 'tsumo') p.hand = p.hand.slice();
      const score = /** @type {import('./scoring.js').Score} */ (this.scoreFor(p, tile, winType, true)), item = p.liable && score.items.find((i) => i.name === p.liable?.yaku);
      const liable = p.liable && item && p.liable.seat !== loser ? { seat: p.liable.seat, base: 8000 * (item.yakuman ?? 1) } : null;
      const payments = payOut({ base: score.base, winner: seat, loser, dealer: this.dealer, honba: n === 0 ? this.honba : 0, liable });
      for (const pay of payments) { deltas[pay.from] -= pay.amount; deltas[seat] += pay.amount; }
      if (n === 0) deltas[seat] += collected * STICK;
      return { seat, score, payments, points: payments.reduce((a, x) => a + x.amount, 0), liable: liable?.seat ?? null };
    });
    if (winType === 'ron') { const river = this.players[/** @type {number} */ (loser)].discards; river[river.length - 1].claimed = true; this.lastDiscard = null; }
    if (winType === 'robKong') {
      const meld = this.players[/** @type {number} */ (loser)].melds.find((m) => m.tiles.includes(tile));
      meld?.tiles.splice(meld.tiles.indexOf(tile), 1);
      if (meld?.kong === 'added') Object.assign(meld, { type: 'pong', kong: null });
    }
    if (winType !== 'tsumo') this.winningTile = tile;
    const main = wins[0], ready = winners.some((s) => this.players[s].ready.declared);
    this.deposits = 0;
    this.end({
      type: 'win', reason: null, winner: main.seat, winType, loser, tile, items: main.score.items, tai: main.score.han, wins, payments: wins.flatMap((w) => w.payments), deltas, collected,
      ura: ready && this.rules.ura ? this.uraIndicators : [], shown: this.players.map((p) => winners.includes(p.seat)), tenpai: [false, false, false, false],
    }, 'win', main.seat, tile, { winType, loser, wins: wins.map((w) => ({ seat: w.seat, han: w.score.han, fu: w.score.fu, points: w.points, items: w.score.items })), deltas });
  }

  /** 牌摸完：流局滿貫、聽牌罰符 @private */
  endExhaustive() {
    const tenpai = this.players.map((p) => this.waitsOf(p).length > 0), n = tenpai.filter(Boolean).length, deltas = this.players.map((p) => (p.paid ? -STICK : 0));
    const special = this.rules.nagashiMangan ? this.players.filter((p) => p.discards.length && p.discards.every((d) => !d.claimed && isYaochu(kindOf(d.tile)))) : [];
    /** @type {{from:number, to:number, amount:number}[]} */
    let pays = [];
    if (special.length) pays = special.flatMap((p) => payOut({ base: 2000, winner: p.seat, loser: null, dealer: this.dealer }));
    else if (n > 0 && n < 4) {
      const gain = this.rules.notenPenalty / n, cost = this.rules.notenPenalty / (4 - n);
      tenpai.forEach((t, s) => { deltas[s] += t ? gain : -cost; });
    }
    for (const p of pays) { deltas[p.from] -= p.amount; deltas[p.to] += p.amount; }
    this.endDraw(special.length ? '流局滿貫' : '荒牌流局', deltas, tenpai, tenpai, pays, special.map((p) => p.seat));
  }

  /** 途中流局 @private @param {string} reason @param {number[]} show @returns {true} */
  endAbort(reason, show) {
    this.payStick();
    this.endDraw(reason, this.players.map((p) => (p.paid ? -STICK : 0)), [false, false, false, false], [0, 1, 2, 3].map((s) => show.includes(s)), [], []);
    return true;
  }

  /** @private @param {string} reason @param {number[]} deltas @param {boolean[]} tenpai @param {boolean[]} shown @param {{from:number,to:number,amount:number}[]} pays @param {number[]} nagashi */
  endDraw(reason, deltas, tenpai, shown, pays, nagashi) {
    this.end({ type: 'draw', reason, winner: null, winType: null, loser: null, tile: null, items: [], tai: 0, wins: [], payments: pays, deltas, collected: 0, ura: [], shown, tenpai, nagashi }, 'exhaustiveDraw', undefined, undefined, { reason, tenpai, deltas, remaining: this.remaining });
  }

  /** @private @param {any} result @param {string} type @param {number|undefined} seat @param {number|undefined} tile @param {Record<string, unknown>} data */
  end(result, type, seat, tile, data) {
    this.result = {
      ...result, dealerTai: 0, fee: 0, netDeltas: result.deltas.slice(), honba: this.honba, dora: this.doraIndicators,
      revealed: this.players.map((p) => ({
        hand: [...p.hand, ...(p.drawn === null ? [] : [p.drawn]), ...(result.type === 'win' && result.winType !== 'tsumo' && result.wins.some((/** @type {WinDetail} */ w) => w.seat === p.seat) ? [result.tile] : [])],
        melds: p.melds.map((m) => ({ ...m, tiles: m.tiles.slice() })), flowers: [],
      })),
    };
    this.phase = 'end';
    this.turn = null;
    this.turnOptions = [];
    this.window = null;
    this.emit(type, seat, tile, data);
  }

  // ---------------------------------------------------------------- 觀察

  /** 某座位看到的狀態；−1 = 旁觀。局末只亮胡牌、聽牌、喊流局的人 @param {number} [viewer] */
  observe(viewer = -1) {
    const canSee = (/** @type {number} */ s) => viewer === -1 || viewer === s || !!this.result?.shown[s];
    const last = this.lastDiscard, river = last && this.players[last.seat].discards;
    return {
      viewer, phase: this.phase, turnSeat: this.turnSeat,
      wall: {
        remaining: this.remaining, drawable: this.drawable, reserve: DEAD_WALL, total: TILE_COUNT, head: this.wall.head, tail: this.wall.tail,
        dice: this.dice.slice(), breakSeat: this.wallBreak.breakSeat, breakStack: this.wallBreak.breakStack,
      },
      dora: this.doraIndicators,
      seats: this.players.map((p) => ({
        seat: p.seat, name: '', wind: p.wind, isDealer: p.seat === this.dealer, score: 0,
        concealedCount: p.hand.length + (p.drawn === null ? 0 : 1),
        hand: canSee(p.seat) ? p.hand.slice() : null, drawn: canSee(p.seat) ? p.drawn : null, hasDrawnTile: p.drawn !== null,
        melds: p.melds.map((m) => ({ ...m, tiles: m.tiles.slice() })), flowers: [], discards: p.discards.map((d) => ({ ...d })),
        ready: { declared: p.ready.declared, earth: false, double: p.ready.double, ippatsu: p.ready.ippatsu }, furiten: canSee(p.seat) && this.furiten(p), autoPlay: false,
      })),
      lastDiscard: last && river && !river[river.length - 1].claimed ? { ...last } : null,
      request: viewer >= 0 ? this.requestFor(viewer) : null,
      result: this.result,
    };
  }

  /** 目前為止這局的點數變動（立直棒放下去就先扣） */
  liveDeltas() { return this.result ? this.result.deltas.slice() : this.players.map((p) => (p.paid ? -STICK : 0)); }

  /** 全部實體牌目前的位置（檢查守恆用） */
  tileLedger() {
    const ids = this.wall.tiles.slice(this.wall.head, this.wall.tail);
    for (const p of this.players) {
      ids.push(...p.hand, ...p.melds.flatMap((m) => m.tiles), ...p.discards.filter((d) => !d.claimed).map((d) => d.tile));
      if (p.drawn !== null) ids.push(p.drawn);
    }
    if (this.winningTile !== null) ids.push(this.winningTile);
    return ids;
  }
}
