// @ts-check
/**
 * 日本麻將的電腦打法。
 *
 * 每一種打法都算成點數再比：打這張的期望值 = 手牌之後能贏的點數 − 這張放槍的損失。
 * 手牌的期望值見 value.js，危險度見 danger.js（移植自 mahjong-helper）。只看自己的牌和公開資訊。
 */
import { Rng } from '../../core/rng.js';
import { countsOfIds, kindOf } from '../../core/tiles.js';
import { createRules } from '../../core/riichi/rules.js';
import { shanten } from '../../core/riichi/shape.js';
import { isRedFive, isYaochu } from '../../core/riichi/tiles.js';
import { ukeire } from './efficiency.js';
import { placementWorth, winWorth } from './placement.js';
import { SimpleBot } from './simple.js';
import { readTable } from './table.js';
import { HandValue, redKinds, special, standard } from './value.js';

/** @typedef {import('./table.js').Table} Table */
/**
 * @typedef {Object} Advice
 * @property {any} action     建議的動作
 * @property {boolean} riichi 有對手立直
 * @property {{tile:number, kind:number, score:number, rate:number, shanten:number, kinds:number[], count:number, riichi:boolean}[]} rows
 *   每一種能打的牌，由好到壞。rate：放槍率 0..1；kinds、count：打了之後哪些牌有用、共剩幾張
 * @property {{action:any, score:number, discard:number, shanten:number}[]} calls 考慮過的吃碰，和之後要打的牌
 * @property {number|null} stay 不吃碰的評分；沒有比就是 null
 */

/** 完整打法的參數；四個 use… 可以單獨關掉，用來量每一項有沒有用 */
export const STANDARD = Object.freeze({
  useValue: true,      // 算期望值；關掉就只看進張，聽牌就立直
  useDefense: true,    // 考慮放槍
  useCalls: true,      // 吃碰
  usePlacement: false, // 考慮名次
  step: 10000,         // 每差一個名次值幾點（雀魂順位點一級 10）
  ronRiichi: 0.45, ronSilent: 0.7, ronEdge: 1.5, ponRate: 1.2, chowRate: 0.45, callDeep: 1,
  rival: 0.016, rivalFrom: 3, rivalMax: 0.2, tenpaiEnd: 1500, winExtra: 1500, push: 0.5,
  danger: 0.9,         // 放槍損失的倍率（跟 majiang-ai 對打量到的放槍率約是估計的 0.87 倍）
  silent: 0.15,        // 門清沒立直的人：估計的聽牌率（巡數％）再乘多少；實際聽牌不到 1%
  open: 0.8,           // 有副露的人：聽牌率再乘多少
  callMargin: 1,       // 吃碰後的期望值要是原本的幾倍才吃碰
  callExtra: 0,        // 而且要多幾點
  deep: 2,             // 向聽數在這以內才算完整的期望值
  swap: 0,             // 向聽不變但牌型變好的牌：好處乘幾倍（大約等於還會摸到幾次）；0 是不算
  swapDeep: 1,         // 幾向聽以內才算
  farStay: 1,          // 離聽牌還遠時，不鳴牌的價值倍率
  far: Object.freeze([0, 0, 0, 900, 500, 250, 100]), // 離聽牌還遠時，各向聽數大約值幾點
});

/** 各種打法 */
export const BOT_STYLES = Object.freeze({
  standard: Object.freeze({}),
  aggressive: Object.freeze({ danger: 0.55, push: 0.2 }),
  cautious: Object.freeze({ danger: 1.4, push: 1 }),
  basic: Object.freeze({ useValue: false, useDefense: false, useCalls: false }),
});
/** 可以選的打法，由強到弱（強度見 docs/bot-research.md） */
export const BOT_STYLE_NAMES = Object.freeze({ standard: '標準', aggressive: '進攻', cautious: '保守', simple: '簡單', basic: '只求聽牌' });
export const BOT_KINDS = Object.freeze(['standard', 'aggressive', 'cautious', 'basic', 'simple', 'random']);

/** 單張牌留著的價值：離聽牌還遠時，用來決定先丟哪一張 @param {number} k @param {Table} t @param {boolean} red */
function keepValue(k, t, red) {
  const dora = t.dora.filter((d) => d === k).length * 30 + (red ? 30 : 0);
  if (k >= 27) return dora + (t.left[k] ? ((k >= 31 ? 3 : 0) + (k === t.roundWind ? 3 : 0) + (k === t.seatWind ? 3 : 0)) : 0);
  const r = k % 9;
  return dora + (r === 0 || r === 8 ? 1.5 : r === 1 || r === 7 ? 4 : 6);
}

export class RiichiBot {
  /** @param {{name?:string, style?:Partial<typeof STANDARD>, rules?:import('../../core/riichi/rules.js').RiichiRules}} [o] */
  constructor({ name = '電腦', style = {}, rules = createRules() } = {}) {
    this.name = name;
    this.style = { ...STANDARD, ...style };
    this.rules = rules;
    /** @type {((v:number, tsumo:boolean)=>number)|null} */
    this.worth = null;
    /** advise() 時記下決定的過程；平常是 null @type {{table:Table|null, rows:any[], calls:any[], stay:number|null}|null} */
    this.trace = null;
  }

  cancel() {}

  /** @param {any} obs @param {any} req */
  decide(obs, req) {
    const { options } = req, has = (/** @type {string} */ type) => options.find((/** @type {any} */ o) => o.type === type);
    const only = has('draw') ?? has('tsumo') ?? has('ron');
    if (only) return only;
    const t = this.read(obs, req.seat);
    if (this.trace) this.trace.table = t;
    return req.kind === 'turn' ? this.turn(t, options) : this.claim(t, req);
  }

  /**
   * 建議：會做什麼，以及每個選擇的評分。跟 decide() 走同一條路，所以建議的一定就是它自己會打的。
   * 評分是拿來比大小的點數，不是預測：裡面加了胡牌擋掉別人、流局聽牌的好處；離聽牌三步以上只是粗估。
   * @param {any} obs @param {any} req @returns {Advice}
   */
  advise(obs, req) {
    const trace = this.trace = { table: /** @type {Table|null} */ (null), rows: /** @type {any[]} */ ([]), calls: /** @type {any[]} */ ([]), stay: /** @type {number|null} */ (null) };
    let action;
    try { action = this.decide(obs, req); } finally { this.trace = null; }
    const t = trace.table, riichi = !!t?.threats.some((o) => o.riichi);
    const rows = !t ? [] : trace.rows.map((r) => {
      const c = Uint8Array.from(t.counts);
      c[r.kind]--;
      const { kinds, count } = ukeire(c, t.need, t.left);
      return { tile: r.tile, kind: r.kind, score: r.ev, rate: r.rate, shanten: r.shanten, kinds, count, riichi: r.riichi };
    });
    return { action, riichi, rows, calls: trace.calls.map((x) => ({ action: x.action, score: x.ev, discard: x.top.tile, shanten: x.top.shanten })), stay: trace.stay };
  }

  /** 讀場面，聽牌率照實際量到的修正 @param {any} obs @param {number} seat */
  read(obs, seat) {
    const t = readTable(obs, seat);
    for (const o of t.threats) if (!o.riichi) o.p = Math.min(1, o.p * (o.open ? this.style.open : this.style.silent));
    if (this.style.usePlacement) {
      const worth = placementWorth(t, this.style.step);
      this.worth = (/** @type {number} */ v, /** @type {boolean} */ tsumo) => winWorth(worth, seat, v, tsumo);
      for (const o of t.threats) { const g = [0, 0, 0, 0]; g[seat] = -o.loss; g[o.seat] = o.loss; o.loss = -worth(g); }
    }
    return t;
  }

  /** @param {Table} t @param {{melds?:any[], counts?:Uint8Array, ids?:number[]}} [o] @param {typeof standard} [measure] */
  valueOf(t, { melds = t.me.melds, counts = t.counts, ids = t.ids } = {}, measure = standard) {
    return new HandValue({
      rules: this.rules, melds, need: 4 - melds.length, counts, left: t.left, reds: redKinds(ids), indicators: t.indicators, roundWind: t.roundWind, seatWind: t.seatWind,
      turns: t.turns, turn: t.turn, honba: t.honba, deposits: t.deposits, canRiichi: t.points >= 1000, river: t.me.discards.map((/** @type {any} */ d) => kindOf(d.tile)), threats: this.style.useDefense ? t.threats : [], worth: this.worth,
    }, this.style, measure);
  }

  /** 打出這種牌的損失（點）和放槍率 @param {Table} t @param {number} k */
  risk(t, k) {
    if (!this.style.useDefense) return { loss: 0, rate: 0 };
    let loss = 0, rate = 0;
    for (const o of t.threats) { const p = o.p * o.risk[k]; rate += p; loss += p * (o.loss + 300 * t.honba); }
    return { loss: loss * this.style.danger, rate: Math.min(1, rate) };
  }

  /**
   * 每一種能打的牌的期望值，由高到低。
   * @param {Table} t @param {{counts:Uint8Array, ids:number[], melds:any[], need:number}} h 打牌前的手牌 @param {number[]} allowed 能打的牌 id @param {Set<number>} [ready] 打了可以立直的牌種
   */
  rank(t, h, allowed, ready = new Set()) {
    const { style } = this, c = Uint8Array.from(h.counts), kinds = [...new Set(allowed.map(kindOf))], T = t.turns, danger = style.useDefense && t.threats.some((o) => o.p >= 0.5);
    const list = kinds.map((k) => { c[k]--; const s = standard(c, h.need), x = special(c, h.need); c[k]++; return { k, s, x }; }), now = Math.min(...list.map((o) => o.s)), nowX = Math.min(...list.map((o) => o.x));
    // 一般型、七對子／國士各算各的
    const ways = [{ measure: standard, limit: now + (danger ? 1 : 0), value: this.valueOf(t, h) }, ...(nowX <= Math.min(now, style.deep) ? [{ measure: special, limit: nowX, value: this.valueOf(t, h, special) }] : [])];
    const out = list.map(({ k, s, x }) => {
      // 同一種牌先留赤牌
      const same = allowed.filter((id) => kindOf(id) === k), tile = same.find((id) => !isRedFive(id)) ?? same[0], { loss, rate } = this.risk(t, k), lost = isRedFive(tile) && { ...h, ids: h.ids.filter((id) => id !== tile) };
      let worth = 0, riichi = false, order = 0;
      c[k]--;
      if (style.useValue) for (const w of ways) {
        const n = w.measure === standard ? s : x;
        if (n > w.limit || n > style.deep) continue;
        const v = (lost ? this.valueOf(t, lost, w.measure) : w.value).after(c, n), best = v.riichi && !ready.has(k) && v.silent ? v.silent[T] : v.best[T];
        if (best > worth) { worth = best; riichi = !!v.riichi && ready.has(k) && v.riichi[T] >= /** @type {Float64Array} */ (v.silent)[T]; }
      }
      const low = Math.min(s, x);
      if (!style.useValue ? low === Math.min(now, nowX) : s === now && s > style.deep) {
        const u = ukeire(c, h.need, t.left, style.useValue ? standard : undefined);
        order = u.count - keepValue(k, t, isRedFive(tile)) * 0.5;
        if (!danger) worth = Math.max(worth, this.farWorth(s, T) * (0.6 + Math.max(0, order) / 100));
        if (!style.useValue) { worth = 1e4 + order; riichi = low === 0 && ready.has(k); }
      }
      c[k]++;
      return { kind: k, tile, shanten: low, worth, riichi, loss, rate, order, ev: (1 - rate) * worth - loss };
    });
    // 換牌的好處只替前幾名算
    if (style.swap && style.useValue && now <= style.swapDeep) for (const o of out.sort((a, b) => b.ev - a.ev).slice(0, 5)) {
      if (now === 0 || o.shanten !== now || o.worth <= 0) continue;
      c[o.kind]--;
      if (standard(c, h.need) === now) { const more = ways[0].value.swaps(c, now, o.worth) * style.swap; o.worth += more; o.ev += (1 - o.rate) * more; }
      c[o.kind]++;
    }
    return out.sort((a, b) => b.ev - a.ev || a.shanten - b.shanten || b.order - a.order || keepValue(a.kind, t, isRedFive(a.tile)) - keepValue(b.kind, t, isRedFive(b.tile)) || a.kind - b.kind);
  }

  /** 離聽牌還遠時大約值幾點 @param {number} s 向聽 @param {number} T 還能摸幾次 */
  farWorth(s, T) { return this.style.far[Math.min(6, s)] * Math.min(1, (T / 13) ** 2); }

  /** @param {Table} t @param {any[]} options */
  turn(t, options) {
    const discards = options.filter((o) => o.type === 'discard' && !o.ready), ready = new Set(options.filter((o) => o.ready).map((o) => kindOf(o.tile)));
    const kong = this.kong(t, options);
    if (kong) return kong;
    const abort = options.find((o) => o.type === 'abort');
    if (abort && this.shouldAbort(t)) return abort;
    if (discards.length === 1) return discards[0];
    const rows = this.rank(t, { counts: t.counts, ids: t.ids, melds: t.me.melds, need: t.need }, discards.map((o) => o.tile), ready), best = rows[0];
    if (this.trace) this.trace.rows = rows;
    return best.riichi ? options.find((o) => o.ready && o.tile === best.tile) : discards.find((o) => o.tile === best.tile);
  }

  /** 九種九牌：離胡牌很遠、國士也還早就重來 @param {Table} t */
  shouldAbort(t) {
    let kinds = 0;
    for (let k = 0; k < 34; k++) if (t.counts[k] && isYaochu(k)) kinds++;
    return kinds < 11 && shanten(t.counts, t.need) >= 3;
  }

  /** 暗槓、加槓：沒有人立直、向聽不變差才槓；自己立直後能槓就槓 @param {Table} t @param {any[]} options */
  kong(t, options) {
    const list = options.filter((o) => o.type === 'concealedKong' || o.type === 'addedKong');
    if (!list.length) return null;
    if (t.me.ready.declared) return t.threats.some((o) => o.riichi) ? null : list[0];
    if (t.threats.some((o) => o.p >= 0.5)) return null;
    let now = 9;
    const c = Uint8Array.from(t.counts);
    for (let k = 0; k < 34; k++) if (c[k]) { c[k]--; now = Math.min(now, shanten(c, t.need)); c[k]++; }
    for (const o of list) {
      const n = o.type === 'concealedKong' ? 4 : 1;
      c[o.kind] -= n;
      const s = shanten(c, t.need - (n === 4 ? 1 : 0));
      c[o.kind] += n;
      if (s <= now && now <= 2) return o;
    }
    return null;
  }

  /** @param {Table} t @param {any} req */
  claim(t, req) {
    const pass = req.options.find((/** @type {any} */ o) => o.type === 'pass'), { style } = this;
    if (!style.useCalls || req.kind !== 'claim') return pass;
    const now = standard(t.counts, t.need), k = kindOf(req.tile), T = t.turns, danger = t.threats.some((o) => o.p >= 0.5);
    const yakuhai = k >= 31 || k === t.roundWind || k === t.seatWind;
    /** @type {any} */
    let best = null;
    for (const o of req.options) {
      if (o.type !== 'pong' && o.type !== 'chow') continue;
      const need = o.type === 'pong' ? [k, k] : [o.base, o.base + 1, o.base + 2].filter((x) => x !== k), rest = t.ids.slice(), used = [];
      for (const x of need) { const i = Math.max(rest.findIndex((id) => kindOf(id) === x && isRedFive(id)), rest.findIndex((id) => kindOf(id) === x)); used.push(...rest.splice(i, 1)); }
      const meld = { type: o.type, kong: null, tiles: [...used, req.tile].sort((a, b) => a - b), claimedTile: req.tile, fromSeat: req.fromSeat }, banned = new Set([k]);
      if (o.type === 'chow') { if (k === o.base && k % 9 < 6) banned.add(k + 3); if (k === o.base + 2 && k % 9 > 2) banned.add(k - 3); }
      const allowed = rest.filter((id) => !this.rules.forbidSwapCalling || !banned.has(kindOf(id)));
      if (!allowed.length) continue;
      const [top] = this.rank(t, { counts: countsOfIds(rest), ids: rest, melds: [...t.me.melds, meld], need: t.need - 1 }, allowed);
      // 向聽沒有變少的，只有碰役牌才考慮；碰完還很遠也只碰役牌
      const value = o.type === 'pong' && yakuhai;
      if (top.shanten > now || (top.shanten === now && !value) || (top.shanten > style.deep && (!value || danger))) continue;
      const call = { ev: top.ev, action: o.type === 'chow' ? { type: 'chow', base: o.base, tiles: used } : o, top };
      this.trace?.calls.push(call);
      if (!best || call.ev > best.ev) best = call;
    }
    if (!best) return pass;
    if (best.top.shanten > style.deep) return best.action;
    const c = Uint8Array.from(t.counts), x = special(c, t.need);
    let stay = now <= style.deep ? this.valueOf(t).after(c, now).best[T] : danger ? 0 : this.farWorth(now, T) * style.farStay;
    if (x <= style.deep && x <= now) stay = Math.max(stay, this.valueOf(t, {}, special).after(c, x).best[T]);
    if (this.trace) this.trace.stay = stay;
    return best.ev > stay * style.callMargin + style.callExtra ? best.action : pass;
  }
}

/** 隨便打：測試用 */
export class RandomBot {
  /** @param {{name?:string, seed?:string|number}} [o] */
  constructor({ name = '隨機', seed = 'random' } = {}) { this.name = name; this.rng = new Rng(seed); }
  cancel() {}
  /** @param {any} obs @param {any} req */
  decide(obs, req) { return req.options.find((/** @type {any} */ o) => o.type === 'tsumo' || o.type === 'ron') ?? req.options[this.rng.int(req.options.length)]; }
}

/** @param {string} kind @param {any} [options] */
export function createBot(kind, options = {}) {
  if (kind === 'random') return new RandomBot(options);
  if (kind === 'simple') return new SimpleBot(options);
  if (!(kind in BOT_STYLES)) throw new RangeError(`未知的日麻打法：${kind}`);
  return new RiichiBot({ ...options, style: { .../** @type {any} */ (BOT_STYLES)[kind], ...options.style } });
}
