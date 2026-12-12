// @ts-check
/**
 * 電腦玩家。只讀 Observation，回傳合法動作。平常看不到別人的暗手；開著「看四家手牌」時
 * Observation 裡別家的暗手是翻開的，電腦就把它算進看得到的牌，避開會讓別家胡的牌、
 * 避開讓別家吃碰後就聽牌的牌、不加槓給人搶，並且只在別家都還沒聽牌時才宣告聽牌（宣告後手牌鎖住容易被迫放槍）。
 * 同一個 Agent 介面也給 runtime 的人類玩家與外部程式使用。
 */
import { effectiveTiles, shanten, waitingKinds } from '../core/analysis.js';
import { Rng } from '../core/rng.js';
import { countsOfIds, isDragonKind, isHonorKind, isTerminalKind, kindOf } from '../core/tiles.js';

/** @typedef {import('../core/contracts.js').Action} Action */
/** @typedef {import('../core/contracts.js').Observation} Observation */
/** @typedef {import('../core/contracts.js').DecisionRequest} DecisionRequest */

/**
 * @typedef {Object} Agent
 * @property {string} name
 * @property {(obs: Observation, req: DecisionRequest) => Action|Promise<Action>} decide
 * @property {() => void} [cancel]  放棄等待中的決定（例如切換成代打時）
 */

/** 依 Observation 算出每種牌還看不到幾張 @param {Observation} obs @param {number} seat */
export function unseenCounts(obs, seat) {
  const seen = new Uint8Array(34);
  const mark = (/** @type {number|null} */ id) => {
    if (id === null) return;
    const k = kindOf(id);
    if (k < 34) seen[k]++;
  };
  // 自己的暗手，以及看得到的別家暗手（看四家手牌時）
  for (const s of obs.seats) {
    for (const id of s.hand ?? []) mark(id);
    mark(s.drawn);
  }
  for (const s of obs.seats) {
    for (const m of s.melds) for (const id of m.tiles) if (id !== null) mark(id);
    for (const d of s.discards) if (!d.claimed) mark(d.tile);
  }
  const unseen = new Uint8Array(34);
  for (let k = 0; k < 34; k++) unseen[k] = Math.max(0, 4 - seen[k]);
  return unseen;
}

/**
 * 看得到暗手的別家（看四家手牌時）現在聽哪些牌：打出這些就會讓那家胡。看不到暗手時回傳 null。
 * @param {Observation} obs @param {number} seat @returns {Set<number>|null}
 */
export function opponentWaits(obs, seat) {
  /** @type {Set<number>|null} */
  let waits = null;
  for (const s of obs.seats) {
    if (s.seat === seat || !Array.isArray(s.hand)) continue;
    waits ??= new Set();
    const counts = countsOfIds(s.hand);
    for (const k of waitingKinds(counts, 5 - s.melds.length)) waits.add(k);
  }
  return waits;
}

/** @param {Observation} obs @param {number} seat */
function ownTiles(obs, seat) {
  const me = obs.seats[seat];
  const ids = [...(me.hand ?? [])];
  if (me.drawn !== null) ids.push(me.drawn);
  return ids;
}

/** 牌的保留價值：字牌孤張最低，么九次之（用於同分時決定先丟哪張） @param {Uint8Array} counts @param {number} k @param {number} seatWind @param {number} roundWind */
function keepValue(counts, k, seatWind, roundWind) {
  if (isHonorKind(k)) {
    const valuable = isDragonKind(k) || k === 27 + seatWind || k === 27 + roundWind;
    return (counts[k] >= 2 ? 6 : 0) + (valuable ? 1 : 0);
  }
  let v = isTerminalKind(k) ? 1 : 2;
  const r = k % 9;
  for (const d of [-2, -1, 1, 2]) {
    const rr = r + d;
    if (rr >= 0 && rr <= 8 && counts[k + d] > 0) v += Math.abs(d) === 1 ? 2 : 1;
  }
  if (counts[k] >= 2) v += 2;
  return v;
}

/**
 * 別家（看得到暗手時）的情況：各家向聽數與聽的牌。看不到暗手時回傳 null。
 * @param {Observation} obs @param {number} seat
 * @returns {Array<{seat:number, shanten:number, waits:number[], need:number, counts:Uint8Array, ready:boolean}>|null}
 */
export function opponentStates(obs, seat) {
  /** @type {Array<{seat:number, shanten:number, waits:number[], need:number, counts:Uint8Array, ready:boolean}>|null} */
  let states = null;
  for (const s of obs.seats) {
    if (s.seat === seat || !Array.isArray(s.hand)) continue;
    states ??= [];
    const need = 5 - s.melds.length;
    const counts = countsOfIds(s.hand);
    states.push({ seat: s.seat, shanten: shanten(counts, need), waits: waitingKinds(counts, need), need, counts, ready: s.ready.declared });
  }
  return states;
}

/**
 * 打出 k 之後，有幾家能碰（任何人）或吃（只有下家）這張而變成聽牌。
 * @param {NonNullable<ReturnType<typeof opponentStates>>} opponents @param {number} seat @param {number} k
 */
function claimHelps(opponents, seat, k) {
  let n = 0;
  for (const o of opponents) {
    if (o.shanten > 1) continue;
    const c = o.counts;
    let best = o.shanten;
    const tryAfter = (/** @type {number[]} */ used) => {
      for (const u of used) c[u]--;
      // 吃碰後手上是 3*(need-1)+2 張，shanten 算的就是再打一張之後最好的向聽
      best = Math.min(best, shanten(c, o.need - 1));
      for (const u of used) c[u]++;
    };
    if (c[k] >= 2) tryAfter([k, k]);
    if (o.seat === (seat + 1) % 4 && k < 27) {
      const r = k % 9;
      for (const [a, b] of [[-2, -1], [-1, 1], [1, 2]]) {
        if (r + a < 0 || r + b > 8) continue;
        if (c[k + a] && c[k + b]) tryAfter([k + a, k + b]);
      }
    }
    if (best < o.shanten && best <= 0) n++;
  }
  return n;
}

/** @param {number[]} a @param {number[]} b */
function compareScores(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** standard 電腦的打法細節 */
export const DEFAULT_TACTICS = Object.freeze({
  /**
   * 看得到四家手牌時宣告聽牌：always / never / safe（別家都還沒聽牌才宣告）。
   * 宣告後手牌鎖住，看牌時幾乎所有放槍都出在這裡；safe 讓放槍率減半、輸贏不輸 always。
   */
  peekReady: /** @type {'always'|'never'|'safe'} */ ('safe'),
  /** safe 時，別家向聽數小於等於此值就不宣告（0 = 有人聽牌就不宣告） */
  peekReadyShanten: 0,
  /** 看得到四家手牌時，同向聽數下避開讓別家碰、槓或下家吃了就聽牌的牌 */
  denyClaims: true,
});

export class HeuristicBot {
  /**
   * @param {Object} [options]
   * @param {string} [options.name]
   * @param {'basic'|'standard'} [options.level]  basic 只看向聽數；standard 再比有效進張並簡單防守（看得到四家手牌時再挑聽牌時機、不餵別家吃碰）
   * @param {string|number} [options.seed]
   * @param {number} [options.readyThreshold]   聽張剩餘張數達此值才宣告聽牌
   * @param {Partial<typeof DEFAULT_TACTICS>} [options.tactics]  打法細節（統計與實驗用）
   */
  constructor({ name = '電腦', level = 'standard', seed = 'bot', readyThreshold = 3, tactics = {} } = {}) {
    this.name = name;
    this.level = level;
    this.rng = new Rng(seed);
    this.readyThreshold = readyThreshold;
    this.tactics = { ...DEFAULT_TACTICS, ...tactics };
  }

  /** @param {Observation} obs @param {DecisionRequest} req @returns {Action} */
  decide(obs, req) {
    const win = req.options.find((o) => o.type === 'tsumo' || o.type === 'ron');
    if (win) return win;
    if (req.kind === 'turn') return this.decideTurn(obs, req);
    if (req.kind === 'claim') return this.decideClaim(obs, req);
    return { type: 'pass' };
  }

  /** @private @param {Observation} obs @param {DecisionRequest} req @returns {Action} */
  decideTurn(obs, req) {
    const seat = req.seat;
    const me = obs.seats[seat];
    const need = 5 - me.melds.length;
    const counts = countsOfIds(ownTiles(obs, seat));
    const current = shanten(counts, need);
    const standard = this.level === 'standard';
    const opponents = opponentStates(obs, seat);

    for (const o of req.options) {
      if (o.type === 'concealedKong') {
        const after = Uint8Array.from(counts);
        after[o.kind] -= 4;
        if (shanten(after, need - 1) <= current) return o;
      } else if (o.type === 'addedKong') {
        // 加槓可能被搶槓：看得到別家正好聽這張就不加
        if (opponents?.some((s) => s.waits.includes(o.kind))) continue;
        const after = Uint8Array.from(counts);
        after[o.kind] -= 1;
        if (shanten(after, need) <= current) return o;
      }
    }

    const discards = /** @type {Array<{type:'discard', tile:number, ready?:boolean}>} */ (req.options.filter((o) => o.type === 'discard'));
    const plain = discards.filter((o) => !o.ready);
    if (plain.length === 1) {
      const only = plain[0];
      const ready = discards.find((o) => o.ready && o.tile === only.tile);
      return ready && this.shouldDeclare(obs, seat, counts, kindOf(only.tile), need, opponents) ? ready : only;
    }

    const unseen = unseenCounts(obs, seat);
    const threatened = obs.seats.some((s) => s.seat !== seat && s.ready.declared);
    // 看得到別家暗手時：確定會放槍的牌排最後（比向聽數還優先避開）
    const feeds = opponents ? new Set(opponents.flatMap((s) => s.waits)) : null;
    /** @type {Map<number, {score:number[], option: {type:'discard', tile:number}}>} */
    const byKind = new Map();
    for (const o of plain) {
      const k = kindOf(o.tile);
      if (byKind.has(k)) continue;
      counts[k]--;
      const s = shanten(counts, need);
      let acceptance = 0;
      if (standard && s <= current) acceptance = effectiveTiles(counts, need, unseen).count;
      counts[k]++;
      const danger = threatened && standard && s >= 1 ? unseen[k] : 0;
      const feed = feeds?.has(k) ? 1 : 0;
      const helps = opponents && standard && this.tactics.denyClaims ? claimHelps(opponents, seat, k) : 0;
      const keep = keepValue(counts, k, me.wind, obs.match.roundWind);
      // 分數越小越好：確定放槍、向聽、危險度、讓別家吃碰後聽牌、負的進張、保留價值
      byKind.set(k, { score: [feed, s, danger, helps, -acceptance, keep], option: o });
    }
    const ranked = [...byKind.values()].sort((a, b) => compareScores(a.score, b.score));
    const best = ranked[0].option;
    const readyOption = discards.find((o) => o.ready && o.tile === best.tile);
    if (readyOption && this.shouldDeclare(obs, seat, counts, kindOf(best.tile), need, opponents)) return readyOption;
    return best;
  }

  /**
   * 打出 discardKind 後若聽牌且聽張夠多就宣告。宣告後手牌鎖住、只能摸什麼打什麼：
   * 看得到四家手牌時，別家本來就知道你聽什麼，宣告只換來 1 台卻常被迫放槍，所以預設只在
   * 沒有別家已經聽牌時才宣告（見 DEFAULT_TACTICS.peekReady）。
   * @private @param {Observation} obs @param {number} seat @param {Uint8Array} counts @param {number} discardKind @param {number} need
   * @param {ReturnType<typeof opponentStates>} [opponents]
   */
  shouldDeclare(obs, seat, counts, discardKind, need, opponents = null) {
    const after = Uint8Array.from(counts);
    after[discardKind]--;
    const waits = waitingKinds(after, need);
    if (!waits.length) return false;
    const unseen = unseenCounts(obs, seat);
    const live = waits.reduce((sum, k) => sum + unseen[k], 0);
    if (live < this.readyThreshold) return false;
    if (opponents && this.level === 'standard') {
      const mode = this.tactics.peekReady;
      if (mode === 'never') return false;
      // 別家離聽牌都還遠才宣告：鎖住手牌後被迫放槍的機會小
      if (mode === 'safe' && opponents.some((s) => s.shanten <= this.tactics.peekReadyShanten)) return false;
    }
    return true;
  }

  /** @private @param {Observation} obs @param {DecisionRequest} req @returns {Action} */
  decideClaim(obs, req) {
    const seat = req.seat;
    const me = obs.seats[seat];
    const need = 5 - me.melds.length;
    const counts = countsOfIds(me.hand ?? []);
    const current = shanten(counts, need);
    const tileKind = kindOf(/** @type {number} */ (req.tile));
    const valuable = isDragonKind(tileKind) || tileKind === 27 + me.wind || tileKind === 27 + obs.match.roundWind;

    /** @type {{action: Action, after: number}|null} */
    let best = null;
    const consider = (/** @type {Action} */ action, /** @type {number} */ after) => {
      if (!best || after < best.after) best = { action, after };
    };
    for (const o of req.options) {
      if (o.type === 'kong') {
        const after = Uint8Array.from(counts);
        after[tileKind] -= 3;
        consider(o, shanten(after, need - 1));
      } else if (o.type === 'pong') {
        const after = Uint8Array.from(counts);
        after[tileKind] -= 2;
        consider(o, shanten(after, need - 1));
      } else if (o.type === 'chow') {
        const after = Uint8Array.from(counts);
        for (const k of [o.base, o.base + 1, o.base + 2]) if (k !== tileKind) after[k]--;
        consider(o, shanten(after, need - 1));
      }
    }
    if (!best) return { type: 'pass' };
    const chosen = /** @type {{action: Action, after: number}} */ (best);
    const isPong = chosen.action.type === 'pong' || chosen.action.type === 'kong';
    if (chosen.after < current || (isPong && valuable && chosen.after <= current)) return chosen.action;
    return { type: 'pass' };
  }
}

/** 隨機合法動作（測試與壓力測試用） */
export class RandomBot {
  constructor({ name = '隨機', seed = 'random' } = {}) {
    this.name = name;
    this.rng = new Rng(seed);
  }

  /** @param {Observation} _obs @param {DecisionRequest} req @returns {Action} */
  decide(_obs, req) {
    const win = req.options.find((o) => o.type === 'tsumo' || o.type === 'ron');
    if (win) return win;
    if (req.kind !== 'turn') return this.rng.int(3) === 0 ? this.rng.pick(req.options) : { type: 'pass' };
    return this.rng.pick(req.options.filter((o) => o.type === 'discard' && !o.ready));
  }
}

/**
 * 依名稱建立電腦玩家。
 * @param {string} kind  'standard' | 'basic' | 'random'
 * @param {{name?: string, seed?: string|number}} [options]
 * @returns {Agent}
 */
export function createBot(kind, options = {}) {
  if (kind === 'random') return new RandomBot(options);
  if (kind === 'basic' || kind === 'standard') return new HeuristicBot({ ...options, level: kind });
  throw new RangeError(`未知的電腦等級：${kind}`);
}
