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
import { readTable } from './table.js';
import { HandValue, redKinds } from './value.js';

/** @typedef {import('./table.js').Table} Table */

/** 完整打法的參數；四個 use… 可以單獨關掉，用來量每一項有沒有用 */
export const STANDARD = Object.freeze({
  useValue: true,      // 算期望值；關掉就只看進張，聽牌就立直
  useDefense: true,    // 考慮放槍
  useCalls: true,      // 吃碰
  usePlacement: false, // 最後一局看名次
  ronRiichi: 0.45, ronSilent: 0.65, ronEdge: 1.5, ponRate: 1.8, chowRate: 0.7, callDeep: 0,
  rival: 0.007, rivalMax: 0.13, tenpaiEnd: 1500, winExtra: 0, push: 1,
  danger: 0.9,         // 放槍損失的倍率（跟 majiang-ai 對打量到的放槍率約是估計的 0.87 倍）
  silent: 0.15,        // 門清沒立直的人：估計的聽牌率（巡數％）再乘多少；實際聽牌不到 1%
  open: 0.8,           // 有副露的人：聽牌率再乘多少
  callMargin: 1.05,    // 吃碰後的期望值要是原本的幾倍才吃碰
  callExtra: 100,      // 而且要多幾點
  deep: 2,             // 向聽數在這以內才算完整的期望值
  far: Object.freeze([0, 0, 0, 900, 500, 250, 100]), // 離聽牌還遠時，各向聽數大約值幾點
});

/** 各種打法 */
export const BOT_STYLES = Object.freeze({
  standard: Object.freeze({}),
  aggressive: Object.freeze({ danger: 0.7, push: 0.7 }),
  cautious: Object.freeze({ danger: 1.4, push: 1.3 }),
  basic: Object.freeze({ useValue: false, useDefense: false, useCalls: false }),
});
export const BOT_STYLE_NAMES = Object.freeze({ standard: '標準', aggressive: '進攻', cautious: '保守' });
export const BOT_KINDS = Object.freeze(['standard', 'aggressive', 'cautious', 'basic', 'random']);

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
  }

  cancel() {}

  /** @param {any} obs @param {any} req */
  decide(obs, req) {
    const { options } = req, has = (/** @type {string} */ type) => options.find((/** @type {any} */ o) => o.type === type);
    const only = has('draw') ?? has('tsumo') ?? has('ron');
    if (only) return only;
    const t = this.read(obs, req.seat);
    return req.kind === 'turn' ? this.turn(t, options) : this.claim(t, req);
  }

  /** 讀場面，聽牌率照實際量到的修正 @param {any} obs @param {number} seat */
  read(obs, seat) {
    const t = readTable(obs, seat);
    for (const o of t.threats) if (!o.riichi) o.p = Math.min(1, o.p * (o.open ? this.style.open : this.style.silent));
    return t;
  }

  /** @param {Table} t @param {{melds?:any[], counts?:Uint8Array, ids?:number[]}} [o] */
  valueOf(t, { melds = t.me.melds, counts = t.counts, ids = t.ids } = {}) {
    return new HandValue({
      rules: this.rules, melds, need: 4 - melds.length, counts, left: t.left, reds: redKinds(ids), indicators: t.indicators, roundWind: t.roundWind, seatWind: t.seatWind,
      turns: t.turns, turn: t.turn, honba: t.honba, deposits: t.deposits, canRiichi: t.points >= 1000, river: t.me.discards.map((/** @type {any} */ d) => kindOf(d.tile)), threats: this.style.useDefense ? t.threats : [],
    }, this.style);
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
    const { style } = this, value = this.valueOf(t, h), c = Uint8Array.from(h.counts), kinds = [...new Set(allowed.map(kindOf))], T = t.turns, danger = this.style.useDefense && t.threats.some((o) => o.p >= 0.5);
    const list = kinds.map((k) => { c[k]--; const s = shanten(c, h.need); c[k]++; return { k, s }; }), now = Math.min(...list.map((x) => x.s));
    const out = list.map(({ k, s }) => {
      // 同一種牌先留赤牌
      const same = allowed.filter((id) => kindOf(id) === k), tile = same.find((id) => !isRedFive(id)) ?? same[0], { loss, rate } = this.risk(t, k);
      let worth = 0, riichi = false, order = 0;
      c[k]--;
      if (s <= now + (danger ? 1 : 0) && s <= style.deep && style.useValue) {
        const lost = isRedFive(tile), v = (lost ? this.valueOf(t, { ...h, ids: h.ids.filter((x) => x !== tile) }) : value).after(c, s);
        worth = v.best[T];
        if (v.riichi && ready.has(k)) riichi = v.riichi[T] >= /** @type {Float64Array} */ (v.silent)[T];
        else if (v.silent) worth = v.silent[T];
      } else if (s === now) {
        const u = ukeire(c, h.need, t.left);
        order = u.count - keepValue(k, t, isRedFive(tile)) * 0.5;
        worth = (danger ? 0 : style.far[Math.min(6, s)] * Math.min(1, (T / 13) ** 2) * (0.6 + Math.max(0, order) / 100));
        riichi = !style.useValue && s === 0 && ready.has(k);
      }
      c[k]++;
      return { kind: k, tile, shanten: s, worth, riichi, loss, rate, order, ev: (1 - rate) * worth - loss };
    });
    return out.sort((a, b) => b.ev - a.ev || a.shanten - b.shanten || b.order - a.order || keepValue(a.kind, t, isRedFive(a.tile)) - keepValue(b.kind, t, isRedFive(b.tile)) || a.kind - b.kind);
  }

  /** @param {Table} t @param {any[]} options */
  turn(t, options) {
    const discards = options.filter((o) => o.type === 'discard' && !o.ready), ready = new Set(options.filter((o) => o.ready).map((o) => kindOf(o.tile)));
    const kong = this.kong(t, options);
    if (kong) return kong;
    const abort = options.find((o) => o.type === 'abort');
    if (abort && this.shouldAbort(t)) return abort;
    if (discards.length === 1) return discards[0];
    const [best] = this.rank(t, { counts: t.counts, ids: t.ids, melds: t.me.melds, need: t.need }, discards.map((o) => o.tile), ready);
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
    const now = shanten(t.counts, t.need), k = kindOf(req.tile), open = t.me.melds.some((/** @type {any} */ m) => m.kong !== 'concealed');
    // 太遠就只碰役牌
    const yakuhai = k >= 31 || k === t.roundWind || k === t.seatWind, far = now > style.deep;
    /** @type {any} */
    let best = null;
    for (const o of req.options) {
      if (o.type !== 'pong' && o.type !== 'chow') continue;
      if (far && !(o.type === 'pong' && yakuhai)) continue;
      const need = o.type === 'pong' ? [k, k] : [o.base, o.base + 1, o.base + 2].filter((x) => x !== k), rest = t.ids.slice(), used = [];
      for (const x of need) { const i = Math.max(rest.findIndex((id) => kindOf(id) === x && isRedFive(id)), rest.findIndex((id) => kindOf(id) === x)); used.push(...rest.splice(i, 1)); }
      const meld = { type: o.type, kong: null, tiles: [...used, req.tile].sort((a, b) => a - b), claimedTile: req.tile, fromSeat: req.fromSeat }, banned = new Set([k]);
      if (o.type === 'chow') { if (k === o.base && k % 9 < 6) banned.add(k + 3); if (k === o.base + 2 && k % 9 > 2) banned.add(k - 3); }
      const allowed = rest.filter((id) => !this.rules.forbidSwapCalling || !banned.has(kindOf(id)));
      if (!allowed.length) continue;
      const [top] = this.rank(t, { counts: countsOfIds(rest), ids: rest, melds: [...t.me.melds, meld], need: t.need - 1 }, allowed);
      if (top.shanten >= now && !(open && top.shanten === now && false)) continue;
      if (!best || top.ev > best.ev) best = { ev: top.ev, action: o.type === 'chow' ? { type: 'chow', base: o.base, tiles: used } : o, top };
    }
    if (!best) return pass;
    if (far) return t.threats.some((o) => o.p >= 0.5) ? pass : best.action;
    const stay = this.valueOf(t).after(Uint8Array.from(t.counts), now).best[t.turns];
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
  if (!(kind in BOT_STYLES)) throw new RangeError(`未知的日麻打法：${kind}`);
  return new RiichiBot({ ...options, style: { .../** @type {any} */ (BOT_STYLES)[kind], ...options.style } });
}
