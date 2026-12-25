// @ts-check
/**
 * 手牌的期望值：從現在到流局，這手牌平均能贏幾點。
 *
 * 每一巡摸一張：有用的牌就換到更好的牌型，聽牌後看自摸和別人放槍的機會，中途別人先胡就沒了。
 * 只考慮讓向聽前進的牌；胡牌的點數用引擎的計分程式算，沒有役就是 0，所以沒役的副露自然不值錢。
 */
import { kindOf } from '../../core/tiles.js';
import { basePoints, scoreWin } from '../../core/riichi/scoring.js';
import { shanten as standardShanten } from '../../core/analysis.js';
import { orphansShanten, sevenPairsShanten, waits } from '../../core/riichi/shape.js';
import { isYaochu } from '../../core/riichi/tiles.js';

/** 立直後的一發、裏寶牌多出幾翻的機率 */
const EXTRA = [0.55, 0.31, 0.11, 0.03];
const up100 = (/** @type {number} */ n) => Math.ceil(n / 100) * 100;

/** 一般型（四組一對）的向聽 @type {(c:Uint8Array|number[], need:number)=>number} */
export const standard = standardShanten;
/** 七對子、國士的向聽；有副露就不可能 @param {Uint8Array|number[]} c @param {number} need */
export const special = (c, need) => (need === 4 ? Math.min(sevenPairsShanten(c), orphansShanten(c)) : 99);

/**
 * @typedef {Object} Style 打法參數
 * @property {number} ronRiichi   立直後，別人摸到我們要的牌會打出來的比例
 * @property {number} ronSilent   沒立直時的比例
 * @property {number} ronEdge     么九、字牌再乘多少
 * @property {number} ponRate     別人打出來可以碰的牌，算多摸幾成
 * @property {number} chowRate    上家打出來可以吃的牌，算多摸幾成
 * @property {number} callDeep   門清幾向聽以內才算以後能不能吃碰；0 是不算
 * @property {number} rival       每過一巡，別人先胡的機率增加多少
 * @property {number} rivalFrom  從第幾巡之後開始算
 * @property {number} rivalMax
 * @property {number} tenpaiEnd   流局時聽牌值幾點
 * @property {number} winExtra    胡牌同時擋掉別人胡，另外值幾點
 * @property {number} push        進攻時，將來每巡危險的成本倍率
 */

/**
 * @typedef {Object} Setup
 * @property {import('../../core/riichi/rules.js').RiichiRules} rules
 * @property {any[]} melds
 * @property {number} need
 * @property {Uint8Array|number[]} counts  一開始的暗手（用來算還剩幾張）
 * @property {number[]} left
 * @property {number[]} reds               手上有赤牌的牌種
 * @property {number[]} indicators
 * @property {number} roundWind
 * @property {number} seatWind
 * @property {number} turns
 * @property {number} turn
 * @property {number} honba
 * @property {number} deposits
 * @property {boolean} canRiichi
 * @property {number[]} [river]            自己打過的牌種
 * @property {import('./table.js').Threat[]} threats
 * @property {((v:number, tsumo:boolean)=>number)|null} [worth]  胡 v 點實際值幾點（看名次）
 */

/** 一手牌（副露固定）的期望值；同一組設定的中間結果會記住 */
export class HandValue {
  /**
   * 一般型和七對子／國士分開算：混在一起只看最少的向聽，會只走七對子那條路，連役牌都不碰。
   * @param {Setup} o @param {Style} style @param {(c:Uint8Array|number[], need:number)=>number} [shanten]
   */
  constructor(o, style, shanten = standard) {
    this.shanten = shanten;
    this.o = o;
    this.style = style;
    this.closed = o.melds.every((m) => m.kong === 'concealed');
    this.total = Math.max(1, o.left.reduce((a, b) => a + b, 0));
    this.river = new Set(o.river ?? []);
    /** @type {Map<string, {riichi:Float64Array|null, silent:Float64Array|null, best:Float64Array}>} */
    this.memo13 = new Map();
    /** @type {Map<string, Float64Array>} */
    this.memo14 = new Map();
    /** 吃碰之後的手牌 @type {Map<string, HandValue>} */
    this.subs = new Map();
    /** @type {Map<string, number>} */
    this.scores = new Map();
    // 將來每巡摸到一張要打出去的危險；別人先胡的機率
    let pushing = 0, live = 0;
    for (const t of o.threats) {
      let avg = 0;
      for (let k = 0; k < 34; k++) avg += o.left[k] * t.risk[k];
      pushing += t.p * (avg / this.total) * t.loss;
      live += t.p;
    }
    this.cost = pushing * style.push;
    /** @type {number[]} 還剩 t 次摸牌時，這一巡沒有人先胡的機率 */
    this.alive = Array.from({ length: o.turns + 1 }, (_, t) => 1 - Math.min(style.rivalMax, style.rival * Math.max(0, o.turn + o.turns - t - style.rivalFrom) + 0.05 * live));
  }

  /** 還剩幾張 @param {Uint8Array} c @param {number} k */
  remain(c, k) { return Math.max(0, this.o.left[k] - Math.max(0, c[k] - this.o.counts[k])); }

  /** 胡 k 得幾點 @param {Uint8Array} c 13 張 @param {number} k @param {boolean} tsumo @param {boolean} riichi */
  points(c, k, tsumo, riichi) {
    const key = `${c.join('')}${k}${tsumo ? 't' : 'r'}${riichi ? 1 : 0}`, had = this.scores.get(key);
    if (had !== undefined) return had;
    const { o } = this, concealed = [], win = k * 4 + 1;
    for (let x = 0; x < 34; x++) for (let i = 0; i < c[x]; i++) concealed.push(x * 4 + (i === 0 && o.reds.includes(x) ? 0 : 1)); // 計分只看牌種和赤牌
    concealed.push(win);
    const s = scoreWin({ rules: o.rules, concealed, winTile: win, melds: o.melds, tsumo, seatWind: o.seatWind - 27, roundWind: o.roundWind - 27, riichi: riichi ? 1 : 0, dora: o.indicators });
    const dealer = o.seatWind === 27;
    let v = 0;
    if (s) {
      const pay = (/** @type {number} */ base) => (tsumo ? (dealer ? 3 * up100(base * 2) : 2 * up100(base) + up100(base * 2)) : up100(base * (dealer ? 6 : 4)));
      v = riichi && !s.yakuman ? EXTRA.reduce((sum, p, i) => sum + p * pay(basePoints(s.han + i, s.fu, o.rules).base), 0) : pay(s.base);
      v += 300 * o.honba + 1000 * o.deposits;
      v = (o.worth ? o.worth(v, tsumo) : v) + this.style.winExtra;
    }
    this.scores.set(key, v);
    return v;
  }

  /** 聽牌之後 @param {Uint8Array} c @param {number[]} w @param {boolean} riichi @returns {Float64Array} */
  tenpai(c, w, riichi) {
    const { o, style, total } = this, furiten = w.some((k) => this.river.has(k)), out = new Float64Array(o.turns + 1);
    let pT = 0, vT = 0, pR = 0, vR = 0;
    for (const k of w) {
      const n = this.remain(c, k);
      if (!n) continue;
      const t = this.points(c, k, true, riichi), r = this.points(c, k, false, riichi), p = n / total;
      if (t) { pT += p; vT += p * t; }
      if (r && !furiten) { const q = Math.min(1, 3 * p * (riichi ? style.ronRiichi : style.ronSilent) * (isYaochu(k) ? style.ronEdge : 1)); pR += q; vR += q * r; }
    }
    pR = Math.min(0.9, pR);
    // 立直要先放一千點，胡了才拿回來
    const stick = riichi ? 1000 : 0;
    out[0] = style.tenpaiEnd - stick;
    for (let t = 1; t <= o.turns; t++) {
      const a = this.alive[t], go = vT + (1 - pT) * (vR + (1 - pR) * (a * out[t - 1] + (1 - a) * -stick) - this.cost);
      out[t] = riichi ? go : Math.max(0, go);
    }
    return out;
  }

  /** 13 張型的期望值：[還能摸幾次] @param {Uint8Array} c @param {number} [s] 已知的向聽 */
  after(c, s = this.shanten(c, this.o.need)) {
    const key = c.join(''), had = this.memo13.get(key);
    if (had) return had;
    const { o, total, style } = this;
    /** @type {Float64Array|null} */
    let riichi = null;
    /** @type {Float64Array|null} */
    let silent = null;
    let best = new Float64Array(o.turns + 1);
    const w = s === 0 ? waits(c, o.need) : [];
    if (s === 0 && w.length) {
      silent = this.tenpai(c, w, false);
      best = silent;
      if (this.closed && o.canRiichi) { riichi = this.tenpai(c, w, true); best = Float64Array.from(silent, (v, t) => (t > 0 ? Math.max(v, /** @type {Float64Array} */ (riichi)[t]) : v)); }
    } else if (s > 0) {
      let sum = 0;
      const next = new Float64Array(o.turns + 1);
      for (let k = 0; k < 34; k++) {
        const n = this.remain(c, k);
        if (!n || c[k] >= 4) continue;
        c[k]++;
        if (this.shanten(c, o.need) < s) {
          let p = n / total;
          if (!this.closed) p *= 1 + (c[k] >= 3 ? style.ponRate : neighbours(c, k) ? style.chowRate : 0);
          sum += p;
          const v = this.before(c, s - 1);
          for (let t = 1; t <= o.turns; t++) next[t] += p * v[t - 1];
        }
        c[k]--;
      }
      const f = sum > 0.95 ? 0.95 / sum : 1, calls = this.closed && this.shanten === standard && s <= style.callDeep ? this.calls(c, s) : [];
      sum *= f;
      for (let t = 1; t <= o.turns; t++) {
        // 門清時也可以吃碰：比不吃碰好才算
        let more = 0;
        for (const x of calls) more += x.p * Math.max(0, x.v[t - 1] - best[t - 1]);
        best[t] = Math.max(0, f * next[t] + this.alive[t] * ((1 - sum) * best[t - 1] + more) - this.cost);
      }
    }
    const out = { riichi, silent, best };
    this.memo13.set(key, out);
    return out;
  }

  /**
   * 門清時別人打出來可以吃碰、而且會前進的牌：機率與之後的期望值。
   * @param {Uint8Array} c @param {number} s @returns {{p:number, v:Float64Array}[]}
   */
  calls(c, s) {
    const { o, total, style } = this, out = [];
    for (let k = 0; k < 34; k++) {
      const n = this.remain(c, k);
      if (!n) continue;
      /** @type {{type:string, used:number[], rate:number}[]} */
      const ways = [];
      if (c[k] >= 2) ways.push({ type: 'pong', used: [k, k], rate: style.ponRate });
      if (k < 27) for (let b = Math.max(k - 2, k - (k % 9)); b <= k && b % 9 <= 6; b++) { const used = [b, b + 1, b + 2].filter((x) => x !== k); if (used.every((x) => c[x])) ways.push({ type: 'chow', used, rate: style.chowRate }); }
      /** @type {{p:number, v:Float64Array}|null} */
      let best = null;
      for (const w of ways) {
        for (const x of w.used) c[x]--;
        const sub = this.opened(w.type, [...w.used, k].sort((a, b) => a - b));
        if (sub.nextShanten(c) < s) { const v = sub.before(c, s - 1), at = o.turns; if (!best || v[at] > best.v[at]) best = { p: (n / total) * w.rate, v }; }
        for (const x of w.used) c[x]++;
      }
      if (best && best.v[o.turns] > 0) out.push(best);
    }
    return out;
  }

  /**
   * 換牌：下一張摸到不會前進、但換掉一張之後更好的牌（嵌張變兩面、多一翻），平均多幾點。
   * @param {Uint8Array} c @param {number} s @param {number} now 不換時的期望值
   */
  swaps(c, s, now) {
    const { o, total } = this, T = o.turns;
    if (T < 2) return 0;
    let gain = 0;
    const base = this.after(c, s).best[T - 1];
    for (let k = 0; k < 34; k++) {
      const n = this.remain(c, k);
      if (!n || c[k] >= 4 || (k >= 27 && !c[k])) continue;
      c[k]++;
      if (this.shanten(c, o.need) >= s) {
        let best = base;
        for (let d = 0; d < 34; d++) {
          if (!c[d] || d === k) continue;
          c[d]--;
          if (this.shanten(c, o.need) === s) best = Math.max(best, this.after(c, s).best[T - 1]);
          c[d]++;
        }
        gain += (n / total) * (best - base);
      }
      c[k]--;
    }
    return Math.min(gain, now);
  }

  /** 打一張之後最少幾向聽 @param {Uint8Array} c */
  nextShanten(c) {
    let s = 9;
    for (let k = 0; k < 34; k++) if (c[k]) { c[k]--; s = Math.min(s, this.shanten(c, this.o.need)); c[k]++; }
    return s;
  }

  /** 多一組副露之後的手牌 @param {string} type @param {number[]} kinds */
  opened(type, kinds) {
    const key = kinds.join();
    let sub = this.subs.get(key);
    if (!sub) {
      const { o } = this, meld = { type, kong: null, tiles: kinds.map((k) => k * 4 + (o.reds.includes(k) ? 0 : 1)), claimedTile: null, fromSeat: null };
      const counts = Uint8Array.from(o.counts);
      for (const k of kinds) if (counts[k]) counts[k]--;
      this.subs.set(key, sub = new HandValue({ ...o, melds: [...o.melds, meld], need: o.need - 1, counts, canRiichi: false }, this.style));
    }
    return sub;
  }

  /** 14 張型：打哪一張最好（只看能維持向聽 s 的） @param {Uint8Array} c @param {number} s */
  before(c, s) {
    const key = c.join(''), had = this.memo14.get(key);
    if (had) return had;
    const out = new Float64Array(this.o.turns + 1);
    for (let k = 0; k < 34; k++) {
      if (!c[k]) continue;
      c[k]--;
      if (this.shanten(c, this.o.need) === s) { const v = this.after(c, s).best; for (let t = 0; t < out.length; t++) if (v[t] > out[t]) out[t] = v[t]; }
      c[k]++;
    }
    this.memo14.set(key, out);
    return out;
  }
}

/** 旁邊有沒有能跟它組成順子的兩張 @param {Uint8Array} c @param {number} k */
function neighbours(c, k) {
  if (k >= 27) return false;
  const r = k % 9;
  return (r > 1 && c[k - 1] > 0 && c[k - 2] > 0) || (r > 0 && r < 8 && c[k - 1] > 0 && c[k + 1] > 0) || (r < 7 && c[k + 1] > 0 && c[k + 2] > 0);
}

/** 手上赤牌的牌種 @param {readonly number[]} ids */
export const redKinds = (ids) => ids.filter((id) => kindOf(id) < 27 && kindOf(id) % 9 === 4 && id % 4 === 0).map(kindOf);
