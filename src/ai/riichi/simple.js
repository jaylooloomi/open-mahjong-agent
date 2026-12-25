// @ts-check
/**
 * 日本麻將：很簡單的電腦打法，讓沙盒有人可以對打。只看得到自己的牌和公開的牌。
 *
 *   1. 能胡就胡；能立直就立直
 *   2. 打掉之後離聽牌最近、進張最多的那張
 *   3. 別家立直、自己還差兩步以上就改打安全的牌
 *   4. 只碰有役的字牌；碰了之後，吃碰能更近聽牌才吃碰
 */
import { Rng } from '../../core/rng.js';
import { shanten, waits } from '../../core/riichi/shape.js';
import { YAOCHU, doraOf, isRedFive, isYaochu } from '../../core/riichi/tiles.js';
import { countsOfIds, kindOf } from '../../core/tiles.js';
import { unseenCounts } from '../../core/unseen.js';

/** @typedef {import('../../core/riichi/types.js').Action} Action */

export const BOT_KINDS = Object.freeze(['simple', 'random']);

/** 每種牌還看不到幾張（寶牌指示牌也看得到） @param {any} obs @param {number} seat */
function unseenOf(obs, seat) {
  const left = unseenCounts(obs, seat);
  for (const id of obs.dora) if (left[kindOf(id)]) left[kindOf(id)]--;
  return left;
}

/** 有役的字牌：三元牌、自風、場風 @param {number} k @param {any} me @param {number} roundWind */
const isValueHonor = (k, me, roundWind) => k >= 31 || k === 27 + me.wind || k === 27 + (roundWind % 4);

/** 這張對立直的人有多危險（0 = 一定安全） @param {number} k @param {any} foe @param {Uint8Array} left */
export function danger(k, foe, left) {
  const river = new Set(foe.discards.map((/** @type {any} */ d) => kindOf(d.tile)));
  if (river.has(k)) return 0;
  if (k >= 27) return left[k] === 0 ? 0 : left[k];
  const r = k % 9, safe = (/** @type {number} */ d) => (r + d < 0 || r + d > 8 ? true : river.has(k + d));
  if (safe(-3) && safe(3)) return r === 0 || r === 8 ? 2 : 4; // 筋
  return isYaochu(k) ? 6 : r === 1 || r === 7 ? 8 : 10;
}

export class SimpleBot {
  /** @param {{name?:string}} [o] */
  constructor({ name = '電腦' } = {}) { this.name = name; }

  /** @param {any} obs @param {any} req @returns {Action} */
  decide(obs, req) {
    const only = (/** @type {string} */ t) => req.options.filter((/** @type {any} */ o) => o.type === t);
    const win = only('tsumo')[0] ?? only('ron')[0];
    if (win) return win;
    return req.kind === 'turn' ? this.turn(obs, req, only) : this.claim(obs, req, only);
  }

  /** @private @param {any} obs @param {any} req @param {(t:string)=>any[]} only @returns {Action} */
  turn(obs, req, only) {
    const me = obs.seats[req.seat], hand = me.drawn === null ? me.hand : [...me.hand, me.drawn], counts = countsOfIds(hand), need = 4 - me.melds.length;
    const kinds = YAOCHU.filter((k) => counts[k]).length;
    if (only('abort').length && kinds < 11) return only('abort')[0];
    const foes = obs.seats.filter((/** @type {any} */ s) => s.seat !== req.seat && s.ready.declared), left = unseenOf(obs, req.seat);
    const now = shanten(counts, need);
    for (const o of [...only('concealedKong'), ...only('addedKong')]) {
      const c = Uint8Array.from(counts); c[o.kind] = 0;
      if (!foes.length && (o.type === 'addedKong' || shanten(c, need - 1) <= now)) return o;
    }
    const plain = only('discard').filter((o) => !o.ready), after = new Map();
    for (const { tile } of plain) {
      const k = kindOf(tile);
      if (after.has(k)) continue;
      counts[k]--;
      after.set(k, { steps: shanten(counts, need), wide: 0 });
      counts[k]++;
    }
    const best = Math.min(...[...after.values()].map((a) => a.steps));
    const risk = (/** @type {number} */ k) => Math.max(0, ...foes.map((/** @type {any} */ f) => danger(k, f, left)));
    if (foes.length && best >= 2) return plain.slice().sort((a, b) => risk(kindOf(a.tile)) - risk(kindOf(b.tile)) || after.get(kindOf(a.tile)).steps - after.get(kindOf(b.tile)).steps)[0];
    for (const [k, a] of after) {
      if (a.steps !== best) continue;
      counts[k]--;
      if (best === 0) a.wide = waits(counts, need).reduce((n, w) => n + left[w], 0);
      else for (let d = 0; d < 34; d++) if (left[d] && counts[d] < 4) { counts[d]++; if (shanten(counts, need) < best) a.wide += left[d]; counts[d]--; }
      counts[k]++;
    }
    const dora = new Set(obs.dora.map((/** @type {number} */ id) => doraOf(kindOf(id)))), wind = obs.match?.roundWind ?? 0;
    // 一樣好時先丟：沒用的字牌、么九，最後才是寶牌
    const worth = (/** @type {number} */ id) => { const k = kindOf(id); return (dora.has(k) ? 20 : 0) + (isRedFive(id) ? 15 : 0) + (k >= 27 ? (isValueHonor(k, me, wind) ? 2 : 0) : 3 + Math.min(k % 9, 8 - (k % 9))); };
    const good = plain.filter((o) => after.get(kindOf(o.tile)).steps === best).sort((a, b) => after.get(kindOf(b.tile)).wide - after.get(kindOf(a.tile)).wide || worth(a.tile) - worth(b.tile));
    const pick = good[0];
    return (after.get(kindOf(pick.tile)).wide > 0 && only('discard').find((o) => o.ready && o.tile === pick.tile)) || pick;
  }

  /** @private @param {any} obs @param {any} req @param {(t:string)=>any[]} only @returns {Action} */
  claim(obs, req, only) {
    const me = obs.seats[req.seat], pass = /** @type {Action} */ ({ type: 'pass' }), k = kindOf(req.tile), wind = obs.match?.roundWind ?? 0;
    if (obs.seats.some((/** @type {any} */ s) => s.seat !== req.seat && s.ready.declared)) return pass;
    const counts = countsOfIds(me.hand), need = 4 - me.melds.length, now = shanten(counts, need);
    const hasYaku = me.melds.some((/** @type {any} */ m) => m.type !== 'chow' && isValueHonor(kindOf(m.tiles[0]), me, wind));
    const steps = (/** @type {number[]} */ used) => { const c = Uint8Array.from(counts); for (const x of used) c[x]--; return shanten(c, need - 1); };
    if (only('pong').length && (hasYaku || isValueHonor(k, me, wind)) && steps([k, k]) <= now - (hasYaku ? 1 : 0)) return only('pong')[0];
    if (hasYaku) for (const o of only('chow')) if (steps([o.base, o.base + 1, o.base + 2].filter((x) => x !== k)) < now) return o;
    return pass;
  }
}

/** 亂打，測試用 */
export class RandomBot {
  /** @param {{name?:string, seed?:string|number}} [o] */
  constructor({ name = '亂打', seed = 'random' } = {}) { this.name = name; this.rng = new Rng(seed); }

  /** @param {any} _obs @param {any} req @returns {Action} */
  decide(_obs, req) { return req.options[this.rng.int(req.options.length)]; }
}

/** @param {string} kind @param {any} [options] */
export function createBot(kind, options = {}) {
  if (kind === 'simple') return new SimpleBot(options);
  if (kind === 'random') return new RandomBot(options);
  throw new RangeError(`沒有這種電腦打法：${kind}（有 ${BOT_KINDS.join('、')}）`);
}
