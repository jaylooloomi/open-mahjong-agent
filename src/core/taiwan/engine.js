// @ts-check
/**
 * 單局引擎（純邏輯、同步、可重現）。
 *
 * 用法：
 *   const hand = new HandEngine({ rules, dealer, roundWind, dealerStreak, seed });
 *   hand.start();
 *   while (hand.phase !== 'end') {
 *     for (const req of hand.pending()) hand.submit(req.seat, choose(hand.observe(req.seat), req));
 *   }
 *   hand.result
 *
 * 引擎不知道畫面、計時器或玩家種類；誰來決定動作由 runtime 層注入。
 */
import { isComplete, waitingKinds } from '../analysis.js';
import { Rng } from '../rng.js';
import { computePayments, dealerTaiFor, scoreFlowerWin, scoreWin } from './scoring.js';
import { TILE_COUNT, compareTiles, countsOfIds, kindOf, rankOf } from '../tiles.js';
import { rollDice } from './wall.js';
import { wallBreak } from '../wall-view.js';

/** @typedef {import('../contracts.js').Action} Action */
/** @typedef {import('../contracts.js').DecisionRequest} DecisionRequest */
/** @typedef {import('../contracts.js').GameEvent} GameEvent */
/** @typedef {import('../contracts.js').HandResult} HandResult */
/** @typedef {import('./rules.js').Rules} Rules */

/**
 * @typedef {Object} Meld
 * @property {'chow'|'pong'|'kong'} type
 * @property {'exposed'|'concealed'|'added'|null} kong
 * @property {number[]} tiles
 * @property {number|null} claimedTile
 * @property {number|null} fromSeat
 */

/**
 * @typedef {Object} PlayerState
 * @property {number} seat
 * @property {number} wind
 * @property {number[]} hand
 * @property {number|null} drawn
 * @property {Meld[]} melds
 * @property {number[]} flowers
 * @property {Array<{tile:number, claimed:boolean, readyDeclared:boolean, fromDrawn:boolean}>} discards
 * @property {{declared:boolean, earth:boolean}} ready
 * @property {boolean} passedWin
 * @property {number[]} passedPongs 過水：到自己下一次打牌前不能碰（自己打出的那種也不能吃）的牌種
 * @property {number} discardCount
 * @property {number} drawCount
 * @property {boolean} claimed
 */

/**
 * @typedef {Object} TurnState
 * @property {number} seat
 * @property {'draw'|'claim'} mode
 * @property {boolean} replacement   這張牌是槓或補花摸的
 * @property {boolean} lastTile      摸的是海底最後一張
 * @property {null|'chow'|'pong'} afterClaim
 * @property {Set<number>} forbidden 不能打的牌種
 * @property {boolean} firstDraw
 */

/**
 * @typedef {Object} ClaimWindow
 * @property {'claim'|'robKong'} kind
 * @property {number} tile
 * @property {number} from
 * @property {Map<number, Action[]>} options
 * @property {Map<number, Action>} decisions
 * @property {Meld} [meld]
 */

/** 兩個動作是否相同 @param {Action} a @param {Action} b */
export function sameAction(a, b) {
  if (!a || !b || a.type !== b.type) return false;
  switch (a.type) {
    case 'discard': {
      const other = /** @type {{type:'discard', tile:number, ready?:boolean}} */ (b);
      return a.tile === other.tile && !!a.ready === !!other.ready;
    }
    case 'concealedKong':
    case 'addedKong':
      return a.kind === /** @type {{kind:number}} */ (b).kind;
    case 'chow':
      return a.base === /** @type {{base:number}} */ (b).base;
    default:
      return true;
  }
}

/** 取出某牌種的 n 張實體牌（移出陣列） @param {number[]} ids @param {number} kind @param {number} n */
function takeKind(ids, kind, n) {
  /** @type {number[]} */
  const taken = [];
  for (let i = 0; i < ids.length && taken.length < n; ) {
    if (kindOf(ids[i]) === kind) taken.push(ids.splice(i, 1)[0]);
    else i++;
  }
  if (taken.length !== n) throw new Error(`手上沒有足夠的牌（需要 ${n} 張）`);
  return taken;
}

export class HandEngine {
  /**
   * @param {Object} options
   * @param {Rules} options.rules
   * @param {number} [options.dealer]
   * @param {number} [options.roundWind]
   * @param {number} [options.dealerStreak]
   * @param {string|number} [options.seed]
   * @param {number[]|null} [options.wallOrder]  指定牌牆順序（索引 0 先摸，補牌從尾端取），測試用
   * @param {number[]|null} [options.dice]       指定開門的三顆骰子；省略時依種子擲
   * @param {number[]|null} [options.seatWinds]  固定門風（依座位 0..3）；省略時莊家為東、逆時針南西北
   * @param {boolean} [options.drawStep]         打牌後沒人吃碰時先停在「等摸牌」，由執行環境決定何時摸（重播、動畫節奏用）
   * @param {number[]|null} [options.bankrolls]  四家開局時手上的幣；給了的話輸家最多付到 0（影片第九局對家只剩 1,304 幣，付完變 0）
   */
  constructor({ rules, dealer = 0, roundWind = 0, dealerStreak = 0, seed = 'hand', wallOrder = null, dice = null, seatWinds = null, drawStep = false, bankrolls = null }) {
    this.rules = rules;
    /** 四家開局時手上的幣（null：不設上限） */
    this.bankrolls = bankrolls ? bankrolls.slice(0, 4) : null;
    this.dealer = dealer;
    this.roundWind = roundWind;
    this.dealerStreak = dealerStreak;
    this.seed = String(seed);
    this.drawStep = !!drawStep;
    /** drawStep 時等著摸牌的座位 @type {number|null} */
    this.pendingDraw = null;
    if (seatWinds && !(seatWinds.length === 4 && new Set(seatWinds).size === 4 && seatWinds.every((w) => Number.isInteger(w) && w >= 0 && w < 4))) {
      throw new RangeError('seatWinds 必須是 0..3 各一次');
    }
    if (dice && !(dice.length === 3 && dice.every((d) => Number.isInteger(d) && d >= 1 && d <= 6))) {
      throw new RangeError('dice 必須是三個 1..6 的整數');
    }
    /** @type {'deal'|'turn'|'claim'|'robKong'|'draw'|'end'} */
    this.phase = 'deal';
    this.turnSeat = dealer;
    /** @type {GameEvent[]} */
    this.events = [];
    this.seq = 0;
    /** @type {HandResult|null} */
    this.result = null;
    /** @type {TurnState|null} */
    this.turn = null;
    /** @type {Action[]} */
    this.turnOptions = [];
    /** @type {number[]} */
    this.turnForbiddenIds = [];
    /** @type {ClaimWindow|null} */
    this.window = null;
    /** @type {{seat:number, tile:number, first:boolean, afterLastTile:boolean}|null} */
    this.lastDiscard = null;
    /** @type {number|null} */
    this.winningTile = null;
    this.discardTotal = 0;
    this.started = false;

    /** @type {PlayerState[]} */
    this.players = [0, 1, 2, 3].map((seat) => ({
      seat,
      wind: seatWinds ? seatWinds[seat] : (seat - dealer + 4) % 4,
      hand: [],
      drawn: null,
      melds: [],
      flowers: [],
      discards: [],
      ready: { declared: false, earth: false },
      passedWin: false,
      passedPongs: [],
      discardCount: 0,
      drawCount: 0,
      claimed: false,
    }));

    /** @type {number[]} */
    let tiles;
    if (wallOrder) {
      if (wallOrder.length !== TILE_COUNT || new Set(wallOrder).size !== TILE_COUNT ||
          wallOrder.some((id) => !Number.isInteger(id) || id < 0 || id >= TILE_COUNT)) {
        throw new RangeError('wallOrder 必須是 0..143 每張恰好一次');
      }
      tiles = wallOrder.slice();
    } else {
      tiles = new Rng(this.seed).shuffle(Array.from({ length: TILE_COUNT }, (_, i) => i));
    }
    this.wall = { tiles, head: 0, tail: tiles.length, kongs: 0 };
    /** 莊家擲的三顆骰子，決定牌牆從哪裡開門（只影響桌上牌牆的畫法，不影響誰拿到哪張牌）。 */
    this.dice = dice ? dice.slice() : rollDice(this.seed);
    this.wallBreak = wallBreak(dealer, this.dice);
  }

  // ---------------------------------------------------------------- 牌牆

  get remaining() { return this.wall.tail - this.wall.head; }
  get reserve() { return this.rules.reserveTiles + this.wall.kongs * this.rules.reservePerKong; }
  get drawable() { return Math.max(0, this.remaining - this.reserve); }

  /** @private */
  takeFront() { return this.wall.tiles[this.wall.head++]; }
  /** @private */
  takeBack() { return this.wall.tiles[--this.wall.tail]; }

  // ---------------------------------------------------------------- 事件

  /**
   * @private
   * @param {string} type @param {number|undefined} seat @param {number|undefined} tile
   * @param {Record<string, unknown>} [data]
   */
  emit(type, seat, tile, data) {
    /** @type {GameEvent} */
    const event = { seq: ++this.seq, type };
    if (seat !== undefined) event.seat = seat;
    if (tile !== undefined) event.tile = tile;
    if (data) event.data = data;
    this.events.push(event);
  }

  /** 取出並清空尚未讀取的事件 */
  drainEvents() {
    const out = this.events;
    this.events = [];
    return out;
  }

  // ---------------------------------------------------------------- 開局

  start() {
    if (this.started) throw new Error('牌局已開始');
    this.started = true;
    this.emit('handStart', undefined, undefined, {
      dealer: this.dealer, roundWind: this.roundWind, dealerStreak: this.dealerStreak, seed: this.seed,
    });
    for (let round = 0; round < 4; round++) {
      for (let i = 0; i < 4; i++) {
        const p = this.players[(this.dealer + i) % 4];
        for (let j = 0; j < 4; j++) p.hand.push(this.takeFront());
      }
    }
    /** @type {Map<number, number>} 每張牌是那一家第幾張配到的（開局補花照配牌的順序補） */
    const dealt = new Map();
    for (const p of this.players) p.hand.forEach((id, k) => dealt.set(id, k));
    for (const p of this.players) {
      // order：配到的順序（還沒理牌；畫面照影片先照這個順序排，補花後再滑到理好的位置）
      const order = p.hand.slice();
      p.hand.sort(compareTiles);
      this.emit('deal', p.seat, undefined, { tiles: p.hand.slice(), order });
    }
    if (!this.replaceOpeningFlowers(dealt)) return this;
    this.beginTurnWithDraw(this.dealer, false);
    return this;
  }

  /**
   * 開局補花：由莊家起逆時針，每家照配到的順序補（參考影片第五局下家先配到蘭、後配到秋，先補蘭），
   * 補到的仍是花則等四家都補完再下一輪。
   * @private @param {Map<number, number>} [dealt] 每張牌是那一家第幾張配到的
   */
  replaceOpeningFlowers(dealt = new Map()) {
    const order = (/** @type {number} */ id) => dealt.get(id) ?? Number.MAX_SAFE_INTEGER;
    let any = true;
    while (any) {
      any = false;
      for (let i = 0; i < 4; i++) {
        const p = this.players[(this.dealer + i) % 4];
        const flowers = p.hand.filter((id) => kindOf(id) >= 34).sort((a, b) => order(a) - order(b));
        if (!flowers.length) continue;
        any = true;
        for (const flower of flowers) {
          p.hand.splice(p.hand.indexOf(flower), 1);
          if (!this.revealFlower(p.seat, flower)) return false;
          if (this.drawable <= 0) {
            this.endExhaustive();
            return false;
          }
          const replacement = this.takeBack();
          p.hand.push(replacement);
          this.emit('draw', p.seat, replacement, { fromBack: true, opening: true });
        }
        p.hand.sort(compareTiles);
      }
    }
    return true;
  }

  /**
   * 亮出花牌；成立八仙過海或七搶一時結束牌局並回傳 false。
   * @private @param {number} seat @param {number} tile
   */
  revealFlower(seat, tile) {
    const p = this.players[seat];
    p.flowers.push(tile);
    this.emit('flower', seat, tile);
    if (!this.rules.flowerWins) return true;
    const opening = this.discardTotal === 0;
    if (p.flowers.length === 8) {
      this.finishFlowerWin(seat, null, 'eightFlowers', tile, opening);
      return false;
    }
    for (const other of this.players) {
      if (other.seat !== seat && other.flowers.length === 7) {
        this.finishFlowerWin(other.seat, seat, 'robFlower', tile, opening);
        return false;
      }
    }
    // 自己湊到第七張時，第八張若已被別家亮出，也是七搶一
    if (p.flowers.length === 7) {
      const holder = this.players.find((other) => other.seat !== seat && other.flowers.length === 1);
      if (holder) {
        this.finishFlowerWin(seat, holder.seat, 'robFlower', holder.flowers[0], opening);
        return false;
      }
    }
    return true;
  }

  // ---------------------------------------------------------------- 輪次

  /**
   * 摸牌（或摸槓尾）後輪到 seat 決定。
   * @private @param {number} seat @param {boolean} replacement
   */
  beginTurnWithDraw(seat, replacement) {
    const p = this.players[seat];
    this.turnSeat = seat;
    if (this.drawable <= 0) {
      this.endExhaustive();
      return;
    }
    const firstDraw = !replacement && p.drawCount === 0;
    let tile = replacement ? this.takeBack() : this.takeFront();
    p.drawCount++;
    let viaReplacement = replacement;
    this.emit('draw', seat, tile, { fromBack: replacement });
    while (kindOf(tile) >= 34) {
      if (!this.revealFlower(seat, tile)) return;
      if (this.drawable <= 0) {
        this.endExhaustive();
        return;
      }
      tile = this.takeBack();
      viaReplacement = true;
      this.emit('draw', seat, tile, { fromBack: true });
    }
    p.drawn = tile;
    this.turn = {
      seat, mode: 'draw', replacement: viaReplacement, lastTile: this.drawable === 0,
      afterClaim: null, forbidden: new Set(), firstDraw,
    };
    this.phase = 'turn';
    this.computeTurnOptions();
  }

  /** @private @param {PlayerState} p */
  ownVisible(p) {
    const ids = [...p.hand];
    if (p.drawn !== null) ids.push(p.drawn);
    for (const m of p.melds) ids.push(...m.tiles);
    return countsOfIds(ids);
  }

  /** @private */
  computeTurnOptions() {
    const turn = /** @type {TurnState} */ (this.turn);
    const p = this.players[turn.seat];
    const all = p.drawn !== null ? [...p.hand, p.drawn] : [...p.hand];
    const counts = countsOfIds(all);
    const need = 5 - p.melds.length;
    /** @type {Action[]} */
    const options = [];

    if (turn.mode === 'draw' && isComplete(counts, need)) options.push({ type: 'tsumo' });

    const kongAllowed = !(this.rules.forbidKongAfterClaim && turn.afterClaim) && this.drawable >= 2;
    if (kongAllowed) {
      for (let k = 0; k < 34; k++) {
        if (counts[k] === 4 && this.kongKeepsWaits(p, k, 'concealed')) options.push({ type: 'concealedKong', kind: k });
      }
      for (const m of p.melds) {
        const k = kindOf(m.tiles[0]);
        if (m.type === 'pong' && counts[k] >= 1 && this.kongKeepsWaits(p, k, 'added')) options.push({ type: 'addedKong', kind: k });
      }
    }

    const candidates = p.ready.declared && p.drawn !== null ? [p.drawn] : all;
    let legal = candidates.filter((id) => !turn.forbidden.has(kindOf(id)));
    if (!legal.length) legal = candidates;
    this.turnForbiddenIds = candidates.filter((id) => !legal.includes(id));
    for (const id of legal) options.push({ type: 'discard', tile: id });

    if (this.rules.allowReady && !p.ready.declared) {
      const meldIds = p.melds.flatMap((m) => m.tiles);
      /** @type {Map<number, boolean>} */
      const byKind = new Map();
      for (const id of legal) {
        const k = kindOf(id);
        if (!byKind.has(k)) {
          counts[k]--;
          const visible = countsOfIds(meldIds);
          for (let i = 0; i < 34; i++) visible[i] += counts[i];
          byKind.set(k, waitingKinds(counts, need, visible).length > 0);
          counts[k]++;
        }
        if (byKind.get(k)) options.push({ type: 'discard', tile: id, ready: true });
      }
    }
    this.turnOptions = options;
  }

  /**
   * 已聽牌的人開槓不能改變聽張。
   * @private @param {PlayerState} p @param {number} kind @param {'concealed'|'added'} type
   */
  kongKeepsWaits(p, kind, type) {
    if (!p.ready.declared) return true;
    const need = 5 - p.melds.length;
    const before = waitingKinds(countsOfIds(p.hand), need, this.ownVisible(p));
    const all = p.drawn !== null ? [...p.hand, p.drawn] : [...p.hand];
    const after = countsOfIds(all);
    after[kind] -= type === 'concealed' ? 4 : 1;
    const afterNeed = type === 'concealed' ? need - 1 : need;
    const waits = waitingKinds(after, afterNeed, this.ownVisible(p));
    return waits.length > 0 && waits.length === before.length && waits.every((k, i) => k === before[i]);
  }

  // ---------------------------------------------------------------- 決策

  /** 目前需要決定的座位與合法動作 @returns {DecisionRequest[]} */
  pending() {
    if (this.phase === 'draw' && this.pendingDraw !== null) {
      return [{ kind: 'draw', seat: this.pendingDraw, options: [{ type: 'draw' }], tile: null, fromSeat: null, forbiddenDiscards: [] }];
    }
    if (this.phase === 'turn') {
      const req = this.requestFor(/** @type {TurnState} */ (this.turn).seat);
      return req ? [req] : [];
    }
    if ((this.phase === 'claim' || this.phase === 'robKong') && this.window) {
      const claimWindow = this.window;
      return [...claimWindow.options.keys()]
        .filter((seat) => !claimWindow.decisions.has(seat))
        .map((seat) => /** @type {DecisionRequest} */ (this.requestFor(seat)));
    }
    return [];
  }

  /** @param {number} seat @returns {DecisionRequest|null} */
  requestFor(seat) {
    if (this.phase === 'turn' && this.turn && this.turn.seat === seat) {
      return {
        kind: 'turn', seat, options: this.turnOptions.slice(), tile: null, fromSeat: null,
        forbiddenDiscards: this.turnForbiddenIds.slice(),
      };
    }
    if ((this.phase === 'claim' || this.phase === 'robKong') && this.window) {
      const options = this.window.options.get(seat);
      if (!options || this.window.decisions.has(seat)) return null;
      return {
        kind: this.window.kind, seat, options: options.slice(), tile: this.window.tile, fromSeat: this.window.from,
        forbiddenDiscards: [],
      };
    }
    return null;
  }

  /** 送出某座位的動作 @param {number} seat @param {Action} action */
  submit(seat, action) {
    if (this.phase === 'draw') {
      if (seat !== this.pendingDraw) throw new Error(`現在等座位 ${this.pendingDraw} 摸牌，不是 ${seat}`);
      if (action?.type !== 'draw') throw new Error(`等摸牌時只能摸牌：${JSON.stringify(action)}`);
      this.pendingDraw = null;
      this.beginTurnWithDraw(seat, false);
      return;
    }
    if (this.phase === 'turn') {
      const turn = /** @type {TurnState} */ (this.turn);
      if (seat !== turn.seat) throw new Error(`現在輪到座位 ${turn.seat}，不是 ${seat}`);
      const option = this.turnOptions.find((o) => sameAction(o, action));
      if (!option) throw new Error(`不合法的動作：${JSON.stringify(action)}`);
      this.applyTurnAction(seat, option);
      return;
    }
    if ((this.phase === 'claim' || this.phase === 'robKong') && this.window) {
      const options = this.window.options.get(seat);
      if (!options) throw new Error(`座位 ${seat} 這次沒有可選的動作`);
      if (this.window.decisions.has(seat)) throw new Error(`座位 ${seat} 已經決定過了`);
      const option = options.find((o) => sameAction(o, action));
      if (!option) throw new Error(`不合法的動作：${JSON.stringify(action)}`);
      this.window.decisions.set(seat, option);
      if (this.window.decisions.size === this.window.options.size) {
        if (this.phase === 'claim') this.resolveClaim();
        else this.resolveRob();
      }
      return;
    }
    throw new Error(`目前階段 ${this.phase} 不接受動作`);
  }

  /** @private @param {number} seat @param {Action} action */
  applyTurnAction(seat, action) {
    switch (action.type) {
      case 'tsumo': return this.winTsumo(seat);
      case 'concealedKong': return this.applyConcealedKong(seat, action.kind);
      case 'addedKong': return this.applyAddedKong(seat, action.kind);
      case 'discard': return this.applyDiscard(seat, action.tile, !!action.ready);
      default: throw new Error(`輪到自己時不能 ${action.type}`);
    }
  }

  /** @private @param {number} seat @param {number} tile @param {boolean} ready */
  applyDiscard(seat, tile, ready) {
    const p = this.players[seat];
    // 打的是第幾張（給畫面做牌架動畫）：剛摸的那張記為手牌張數（排在最後），手切記排好的手牌裡的位置
    const sorted = p.hand.slice().sort(compareTiles);
    const fromDrawn = p.drawn === tile;
    const slot = fromDrawn ? sorted.length : sorted.indexOf(tile);
    if (p.drawn === tile) p.drawn = null;
    else {
      const index = p.hand.indexOf(tile);
      if (index < 0) throw new Error('要打的牌不在手上');
      p.hand.splice(index, 1);
      if (p.drawn !== null) {
        p.hand.push(p.drawn);
        p.drawn = null;
      }
    }
    p.hand.sort(compareTiles);
    const first = p.discardCount === 0;
    p.discards.push({ tile, claimed: false, readyDeclared: ready, fromDrawn });
    p.discardCount++;
    this.discardTotal++;
    p.passedWin = false;
    // 自己剛打出的牌，到下一次打牌前不能吃碰同一種（影片第十六局：你打六萬後上家也打六萬，沒有問你吃）
    p.passedPongs = this.rules.ownDiscardClaimRule ? [kindOf(tile)] : [];
    if (ready) {
      p.ready.declared = true;
      p.ready.earth = first && p.melds.length === 0 && !p.claimed && seat !== this.dealer;
      this.emit('ready', seat, tile, { earth: p.ready.earth });
    }
    this.lastDiscard = { seat, tile, first, afterLastTile: this.drawable === 0 };
    this.emit('discard', seat, tile, { ready, fromDrawn, slot });
    this.turn = null;
    this.turnOptions = [];
    this.turnForbiddenIds = [];

    const options = this.computeClaimOptions(tile, seat);
    if (options.size) {
      this.phase = 'claim';
      this.window = { kind: 'claim', tile, from: seat, options, decisions: new Map() };
    } else {
      this.nextDraw((seat + 1) % 4);
    }
  }

  /**
   * 沒有人吃碰，輪到下一家摸牌。drawStep 時先停在 draw 階段，等執行環境送出 {type:'draw'}。
   * @private @param {number} seat
   */
  nextDraw(seat) {
    // 牌摸完了：不用等誰摸牌，直接流局（影片第十局：最後一張打出去沒人要就流局）
    if (!this.drawStep || this.drawable <= 0) {
      this.beginTurnWithDraw(seat, false);
      return;
    }
    this.phase = 'draw';
    this.pendingDraw = seat;
  }

  /** @private @param {number} tile @param {number} from */
  computeClaimOptions(tile, from) {
    const k = kindOf(tile);
    /** @type {Map<number, Action[]>} */
    const map = new Map();
    const endgame = this.drawable <= this.rules.endgameClaimLimit;
    for (let d = 1; d <= 3; d++) {
      const seat = (from + d) % 4;
      const p = this.players[seat];
      const counts = countsOfIds(p.hand);
      const need = 5 - p.melds.length;
      /** @type {Action[]} */
      const options = [];
      if (!(this.rules.passedWinRule && p.passedWin)) {
        counts[k]++;
        if (isComplete(counts, need)) options.push({ type: 'ron' });
        counts[k]--;
      }
      if (!p.ready.declared && !endgame) {
        const blocked = p.passedPongs.includes(k);
        if (counts[k] >= 2 && !blocked) options.push({ type: 'pong' });
        const fromUpper = from === (seat + 3) % 4;
        if (counts[k] >= 3 && this.drawable >= 2 && !(this.rules.forbidKongFromUpper && fromUpper)) options.push({ type: 'kong' });
        if (d === 1 && k < 27 && !(blocked && this.rules.ownDiscardClaimRule)) {
          const r = k % 9;
          for (const base of [k - 2, k - 1, k]) {
            const baseRank = r - (k - base);
            if (baseRank < 0 || baseRank > 6) continue;
            const others = [base, base + 1, base + 2].filter((x) => x !== k);
            if (others.every((x) => counts[x] >= 1)) options.push({ type: 'chow', base });
          }
        }
      }
      if (options.length) {
        options.push({ type: 'pass' });
        map.set(seat, options);
      }
    }
    return map;
  }

  /** 放棄可胡的牌 → 過水 @private @param {ClaimWindow} claimWindow */
  markPassedWins(claimWindow) {
    for (const [seat, options] of claimWindow.options) {
      if (this.rules.passedPongRule && options.some((o) => o.type === 'pong')) {
        const decision = claimWindow.decisions.get(seat);
        if (!decision || decision.type === 'pass') this.players[seat].passedPongs.push(kindOf(claimWindow.tile));
      }
      if (!options.some((o) => o.type === 'ron')) continue;
      const decision = claimWindow.decisions.get(seat);
      if (decision && decision.type === 'ron') continue;
      const p = this.players[seat];
      if (this.rules.passedWinRule) p.passedWin = true;
      if (p.ready.earth) p.ready.earth = false;
      this.emit('pass', seat, claimWindow.tile, { couldWin: true });
    }
  }

  /** @private */
  resolveClaim() {
    const claimWindow = /** @type {ClaimWindow} */ (this.window);
    const { tile, from, decisions } = claimWindow;
    let winner = null;
    for (let d = 1; d <= 3; d++) {
      const seat = (from + d) % 4;
      if (decisions.get(seat)?.type === 'ron') {
        winner = seat;
        break;
      }
    }
    this.markPassedWins(claimWindow);
    this.window = null;
    if (winner !== null) {
      this.winRon(winner, from, tile, 'ron');
      return;
    }
    for (const [seat, decision] of decisions) {
      if (decision.type === 'pong') return this.applyPong(seat, from, tile);
      if (decision.type === 'kong') return this.applyExposedKong(seat, from, tile);
    }
    const chowSeat = (from + 1) % 4;
    const chow = decisions.get(chowSeat);
    if (chow && chow.type === 'chow') return this.applyChow(chowSeat, from, tile, chow.base);
    this.nextDraw((from + 1) % 4);
  }

  /** @private @param {number} from @param {number} tile */
  markDiscardClaimed(from, tile) {
    const river = this.players[from].discards;
    const last = river[river.length - 1];
    if (!last || last.tile !== tile) throw new Error('被取走的牌不是最後一張捨牌');
    last.claimed = true;
    this.lastDiscard = null;
  }

  /** @private @param {number} seat @param {'pong'|'chow'} kind @param {Set<number>} forbidden */
  startClaimTurn(seat, kind, forbidden) {
    this.turn = { seat, mode: 'claim', replacement: false, lastTile: false, afterClaim: kind, forbidden, firstDraw: false };
    this.turnSeat = seat;
    this.phase = 'turn';
    this.computeTurnOptions();
  }

  /** @private @param {number} seat @param {number} from @param {number} tile */
  applyPong(seat, from, tile) {
    const p = this.players[seat];
    const k = kindOf(tile);
    const used = takeKind(p.hand, k, 2);
    this.markDiscardClaimed(from, tile);
    p.melds.push({ type: 'pong', kong: null, tiles: [used[0], tile, used[1]], claimedTile: tile, fromSeat: from });
    p.claimed = true;
    this.emit('pong', seat, tile, { from });
    this.startClaimTurn(seat, 'pong', this.rules.forbidSwapCalling ? new Set([k]) : new Set());
  }

  /** @private @param {number} seat @param {number} from @param {number} tile @param {number} base */
  applyChow(seat, from, tile, base) {
    const p = this.players[seat];
    const k = kindOf(tile);
    /** @type {number[]} */
    const tiles = [];
    for (const kind of [base, base + 1, base + 2]) {
      tiles.push(kind === k ? tile : takeKind(p.hand, kind, 1)[0]);
    }
    this.markDiscardClaimed(from, tile);
    p.melds.push({ type: 'chow', kong: null, tiles, claimedTile: tile, fromSeat: from });
    p.claimed = true;
    /** @type {Set<number>} */
    const forbidden = new Set();
    if (this.rules.forbidSwapCalling) {
      forbidden.add(k);
      if (k === base && rankOf(k) + 3 <= 9) forbidden.add(k + 3);
      if (k === base + 2 && rankOf(k) - 3 >= 1) forbidden.add(k - 3);
    }
    this.emit('chow', seat, tile, { from, base });
    this.startClaimTurn(seat, 'chow', forbidden);
  }

  /** @private @param {number} seat @param {number} from @param {number} tile */
  applyExposedKong(seat, from, tile) {
    const p = this.players[seat];
    const used = takeKind(p.hand, kindOf(tile), 3);
    this.markDiscardClaimed(from, tile);
    p.melds.push({ type: 'kong', kong: 'exposed', tiles: [...used, tile], claimedTile: tile, fromSeat: from });
    p.claimed = true;
    this.wall.kongs++;
    this.emit('kong', seat, tile, { from });
    this.turn = null;
    this.beginTurnWithDraw(seat, true);
  }

  /** @private @param {number} seat @param {number} kind */
  applyConcealedKong(seat, kind) {
    const p = this.players[seat];
    const all = p.drawn !== null ? [...p.hand, p.drawn] : [...p.hand];
    const tiles = takeKind(all, kind, 4);
    p.hand = all.sort(compareTiles);
    p.drawn = null;
    p.melds.push({ type: 'kong', kong: 'concealed', tiles, claimedTile: null, fromSeat: null });
    this.wall.kongs++;
    this.emit('concealedKong', seat, undefined, { kind, tiles });
    this.turn = null;
    this.beginTurnWithDraw(seat, true);
  }

  /** @private @param {number} seat @param {number} kind */
  applyAddedKong(seat, kind) {
    const p = this.players[seat];
    const meld = p.melds.find((m) => m.type === 'pong' && kindOf(m.tiles[0]) === kind);
    if (!meld) throw new Error('沒有可加槓的碰牌');
    const all = p.drawn !== null ? [...p.hand, p.drawn] : [...p.hand];
    const [tile] = takeKind(all, kind, 1);
    p.hand = all.sort(compareTiles);
    p.drawn = null;
    meld.type = 'kong';
    meld.kong = 'added';
    meld.tiles.push(tile);
    this.emit('addedKong', seat, tile, { kind });
    this.turn = null;
    this.turnOptions = [];

    /** @type {Map<number, Action[]>} */
    const options = new Map();
    for (let d = 1; d <= 3; d++) {
      const other = this.players[(seat + d) % 4];
      if (this.rules.passedWinRule && other.passedWin) continue;
      const counts = countsOfIds(other.hand);
      counts[kind]++;
      if (isComplete(counts, 5 - other.melds.length)) options.set(other.seat, [{ type: 'ron' }, { type: 'pass' }]);
    }
    if (options.size) {
      this.phase = 'robKong';
      this.turnSeat = seat;
      this.window = { kind: 'robKong', tile, from: seat, options, decisions: new Map(), meld };
      return;
    }
    this.wall.kongs++;
    this.beginTurnWithDraw(seat, true);
  }

  /** @private */
  resolveRob() {
    const claimWindow = /** @type {ClaimWindow} */ (this.window);
    const { tile, from, decisions } = claimWindow;
    const meld = /** @type {Meld} */ (claimWindow.meld);
    let winner = null;
    for (let d = 1; d <= 3; d++) {
      const seat = (from + d) % 4;
      if (decisions.get(seat)?.type === 'ron') {
        winner = seat;
        break;
      }
    }
    this.markPassedWins(claimWindow);
    this.window = null;
    if (winner !== null) {
      meld.tiles.pop();
      meld.type = 'pong';
      meld.kong = null;
      this.emit('robKong', winner, tile, { from });
      this.winRon(winner, from, tile, 'robKong');
      return;
    }
    this.wall.kongs++;
    this.beginTurnWithDraw(from, true);
  }

  // ---------------------------------------------------------------- 結束

  /** @private @param {PlayerState} p */
  meldKinds(p) {
    return p.melds.map((m) => ({ type: m.type, kong: m.kong, kinds: m.tiles.map(kindOf).sort((a, b) => a - b) }));
  }

  /** @private @param {number} seat */
  winTsumo(seat) {
    const p = this.players[seat];
    const turn = /** @type {TurnState} */ (this.turn);
    const tile = /** @type {number} */ (p.drawn);
    const need = 5 - p.melds.length;
    /** @type {'heavenly'|'earthly'|null} */
    let opening = null;
    if (turn.firstDraw && seat === this.dealer && this.discardTotal === 0) opening = 'heavenly';
    else if (turn.firstDraw && seat !== this.dealer && p.melds.length === 0) opening = 'earthly';
    const score = scoreWin({
      rules: this.rules,
      concealed: countsOfIds([...p.hand, tile]),
      winKind: kindOf(tile),
      melds: this.meldKinds(p),
      flowerKinds: p.flowers.map(kindOf),
      seatWind: p.wind,
      roundWind: this.roundWind,
      winType: 'tsumo',
      kongBloom: turn.replacement,
      lastTile: turn.lastTile,
      lastDiscard: false,
      opening,
      ready: { ...p.ready },
      waitsBefore: waitingKinds(countsOfIds(p.hand), need, null),
    });
    this.finishWin(seat, null, 'tsumo', tile, score);
  }

  /**
   * @private @param {number} seat @param {number} from @param {number} tile
   * @param {'ron'|'robKong'} winType
   */
  winRon(seat, from, tile, winType) {
    const p = this.players[seat];
    const need = 5 - p.melds.length;
    const human = winType === 'ron' && this.lastDiscard !== null && this.lastDiscard.first && this.lastDiscard.tile === tile;
    const afterLastTile = winType === 'ron' && this.lastDiscard !== null && this.lastDiscard.afterLastTile;
    if (winType === 'ron') this.markDiscardClaimed(from, tile);
    const score = scoreWin({
      rules: this.rules,
      concealed: countsOfIds([...p.hand, tile]),
      winKind: kindOf(tile),
      melds: this.meldKinds(p),
      flowerKinds: p.flowers.map(kindOf),
      seatWind: p.wind,
      roundWind: this.roundWind,
      winType,
      kongBloom: false,
      lastTile: false,
      lastDiscard: afterLastTile,
      opening: human ? 'human' : null,
      ready: { ...p.ready },
      waitsBefore: waitingKinds(countsOfIds(p.hand), need, null),
    });
    this.winningTile = tile;
    this.finishWin(seat, from, winType, tile, score);
  }

  /**
   * @private @param {number} seat @param {number|null} loser
   * @param {'eightFlowers'|'robFlower'} kind @param {number} tile @param {boolean} opening
   */
  finishFlowerWin(seat, loser, kind, tile, opening) {
    if (kind === 'robFlower' && loser !== null) {
      const flowers = this.players[loser].flowers;
      flowers.splice(flowers.indexOf(tile), 1);
      this.players[seat].flowers.push(tile);
    }
    this.finishWin(seat, loser, kind, tile, scoreFlowerWin(this.rules, kind, opening));
  }

  /**
   * @private @param {number} winner @param {number|null} loser
   * @param {'tsumo'|'ron'|'robKong'|'eightFlowers'|'robFlower'} winType @param {number} tile
   * @param {{items: import('../contracts.js').TaiItem[], tai: number}} score
   */
  finishWin(winner, loser, winType, tile, score) {
    const dealerTai = dealerTaiFor(this.rules, this.dealerStreak);
    const payments = computePayments({
      winner, loser, tai: score.tai, dealer: this.dealer, dealerTai, base: this.rules.base, perTai: this.rules.perTai,
    });
    const deltas = [0, 0, 0, 0];
    for (const pay of payments) {
      deltas[pay.from] -= pay.amount;
      deltas[pay.to] += pay.amount;
    }
    // 幣不夠付：分數照算，實際付的幣最多付到 0（依付款的順序扣），抽成照實付的算（影片第九局：得分 -1,700、幣 -1,304）
    const paid = [0, 0, 0, 0];
    const left = this.bankrolls ? this.bankrolls.map((b) => Math.max(0, b)) : null;
    for (const pay of payments) {
      const amount = left ? Math.min(pay.amount, left[pay.from]) : pay.amount;
      if (left) left[pay.from] -= amount;
      paid[pay.from] -= amount;
      paid[pay.to] += amount;
    }
    const fee = Math.round((Math.max(0, paid[winner]) * this.rules.feePercent) / 100);
    const netDeltas = paid.slice();
    netDeltas[winner] -= fee;
    this.result = {
      type: 'win', winner, winType, loser, tile, items: score.items, tai: score.tai, dealerTai, payments, deltas, fee, netDeltas,
      revealed: this.revealAll(winner, winType === 'ron' || winType === 'robKong' ? tile : null),
    };
    this.phase = 'end';
    this.turn = null;
    this.turnOptions = [];
    this.window = null;
    this.emit('win', winner, tile, { winType, loser, tai: score.tai, items: score.items, deltas });
  }

  /** @private */
  endExhaustive() {
    this.result = {
      type: 'draw', winner: null, winType: null, loser: null, tile: null, items: [], tai: 0,
      dealerTai: dealerTaiFor(this.rules, this.dealerStreak), payments: [], deltas: [0, 0, 0, 0], fee: 0, netDeltas: [0, 0, 0, 0],
      revealed: this.revealAll(null, null),
    };
    this.phase = 'end';
    this.turn = null;
    this.turnOptions = [];
    this.window = null;
    this.emit('exhaustiveDraw', undefined, undefined, { remaining: this.remaining });
  }

  /** @private @param {number|null} winner @param {number|null} winningTile */
  revealAll(winner, winningTile) {
    return this.players.map((p) => {
      const hand = p.drawn !== null ? [...p.hand, p.drawn] : [...p.hand];
      if (p.seat === winner && winningTile !== null) hand.push(winningTile);
      return {
        hand,
        melds: p.melds.map((m) => ({ ...m, tiles: m.tiles.slice() })),
        flowers: p.flowers.slice(),
      };
    });
  }

  // ---------------------------------------------------------------- 觀察

  /**
   * 給某座位看的狀態（其他人的暗手會隱藏）。viewer = -1 為旁觀，全部公開。
   * match 欄位由 Match 補上。
   * @param {number} [viewer]
   * @returns {Omit<import('../contracts.js').Observation, 'match'>}
   */
  observe(viewer = -1) {
    const reveal = this.phase === 'end';
    const canSee = (/** @type {number} */ seat) => viewer === -1 || viewer === seat || reveal;
    const seats = this.players.map((p) => ({
      seat: p.seat,
      name: '',
      wind: p.wind,
      isDealer: p.seat === this.dealer,
      score: 0,
      concealedCount: p.hand.length + (p.drawn !== null ? 1 : 0),
      hand: canSee(p.seat) ? p.hand.slice().sort(compareTiles) : null,
      drawn: canSee(p.seat) ? p.drawn : null,
      hasDrawnTile: p.drawn !== null,
      melds: p.melds.map((m) => ({
        type: m.type,
        kong: m.kong,
        tiles: m.kong === 'concealed' && !canSee(p.seat) ? m.tiles.map(() => null) : m.tiles.slice(),
        claimedTile: m.claimedTile,
        fromSeat: m.fromSeat,
      })),
      flowers: p.flowers.slice(),
      discards: p.discards.map((d) => ({ ...d })),
      ready: { ...p.ready },
      autoPlay: false,
    }));
    let lastDiscard = null;
    if (this.lastDiscard) {
      const river = this.players[this.lastDiscard.seat].discards;
      const last = river[river.length - 1];
      if (last && last.tile === this.lastDiscard.tile && !last.claimed) lastDiscard = { seat: this.lastDiscard.seat, tile: this.lastDiscard.tile };
    }
    return {
      viewer,
      phase: this.phase,
      turnSeat: this.turnSeat,
      wall: {
        remaining: this.remaining, drawable: this.drawable, reserve: this.reserve,
        total: this.wall.tiles.length, head: this.wall.head, tail: this.wall.tail,
        dice: this.dice.slice(), breakSeat: this.wallBreak.breakSeat, breakStack: this.wallBreak.breakStack,
      },
      seats,
      lastDiscard,
      request: viewer >= 0 ? this.requestFor(viewer) : null,
      result: this.result,
    };
  }

  /** 全部實體牌目前所在位置（測試守恆用）。 */
  tileLedger() {
    /** @type {number[]} */
    const ids = this.wall.tiles.slice(this.wall.head, this.wall.tail);
    for (const p of this.players) {
      ids.push(...p.hand, ...p.flowers);
      if (p.drawn !== null) ids.push(p.drawn);
      for (const m of p.melds) ids.push(...m.tiles);
      for (const d of p.discards) if (!d.claimed) ids.push(d.tile);
    }
    if (this.winningTile !== null) ids.push(this.winningTile);
    return ids;
  }
}
