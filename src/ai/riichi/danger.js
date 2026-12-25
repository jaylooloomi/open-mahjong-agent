// @ts-check
/**
 * 危險度與和牌率。算法移植自 mahjong-helper（MIT，版權聲明見 tables.js）的 util/risk_base.go、risk_wall.go、
 * tenpai_rate.go、agari_rate.go、point_data.go；test/riichi/helper.test.js 用原版的答案核對。
 *
 * left[k]：第 k 種牌還有幾張看不到。safe[k]：對這個人一定安全（他打過，或立直後別人打了他沒胡）。
 */
import { DORA_RISK, FURITEN_RATE, HONOR_DORA_WIN, HONOR_PAIR_RATE, HONOR_SINGLE_RATE, LOSS, MAX_TURNS, NUMBER_DORA_WIN, RISK_RATE, T, TENPAI_RATE, TWO_SIDED_WIN, WIN_RATE } from './tables.js';

/** @typedef {ArrayLike<number>} Counts */
/** @typedef {ArrayLike<boolean|number>} Flags */

/** [點數 − 1][筋的情況]：1237 89 看一邊；456 兩邊，小的那邊 × 2 ＋ 大的那邊 */
const TYPES = [
  [T.NO19, T.SUJI19], [T.NO28, T.SUJI28], [T.NO37, T.SUJI37],
  [T.NO46, T.HALF46B, T.HALF46A, T.BOTH46], [T.NO5, T.HALF5, T.HALF5, T.BOTH5], [T.NO46, T.HALF46A, T.HALF46B, T.BOTH46],
  [T.NO37, T.SUJI37], [T.NO28, T.SUJI28], [T.NO19, T.SUJI19],
];
const GUEST = [T.GUEST1, T.GUEST2, T.GUEST3, T.GUEST3], YAKU = [T.YAKU1, T.YAKU2, T.YAKU3, T.YAKU3];

/** 數牌是哪一型 @param {number} k @param {Flags} safe */
function typeOf(k, safe) {
  const r = k % 9;
  if (r < 3) return TYPES[r][safe[k + 3] ? 1 : 0];
  if (r > 5) return TYPES[r][safe[k - 3] ? 1 : 0];
  return TYPES[r][(safe[k - 3] ? 2 : 0) + (safe[k + 3] ? 1 : 0)];
}

/** 用來算筋的「安全牌」：現物，加上因為壁而不可能被兩面等的牌 @param {Flags} safe @param {Counts} left */
function lowRisk(safe, left) {
  const out = new Uint8Array(27);
  for (let k = 0; k < 27; k++) if (safe[k]) out[k] = 1;
  for (const s of [0, 9, 18]) {
    if (left[s + 1] === 0) out[s] = 1;
    if (left[s + 2] === 0) out[s] = out[s + 1] = 1;
    if (left[s + 3] === 0) out[s + 1] = out[s + 2] = 1;
    if (left[s + 5] === 0) out[s + 6] = out[s + 7] = 1;
    if (left[s + 6] === 0) out[s + 7] = out[s + 8] = 1;
    if (left[s + 7] === 0) out[s + 8] = 1;
  }
  return out;
}

/** 壁：不會被兩面等 @param {Counts} left @param {number} k */
function noTwoSided(left, k) {
  const r = k % 9, low = r >= 3 && !left[k - 2] || r >= 3 && !left[k - 1], high = r <= 5 && !left[k + 1] || r <= 5 && !left[k + 2];
  return r < 3 ? high : r > 5 ? low : low && high;
}

/** 壁加現物：只可能被對碰、單騎等 @param {Counts} left @param {Flags} safe @param {number} k */
function onlyPair(left, safe, k) {
  const r = k % 9, no = (/** @type {number} */ d) => left[k + d] === 0;
  if (r === 0) return no(1) || no(2);
  if (r === 8) return no(-1) || no(-2);
  if (r === 1 && (no(1) || (no(-1) && no(2)))) return true;
  if (r === 7 && (no(-1) || (no(-2) && no(1)))) return true;
  if (r >= 2 && r <= 6 && ((no(-2) && no(1)) || (no(-1) && no(1)) || (no(-1) && no(2)))) return true;
  if (r <= 5 && no(-1) && safe[k + 3]) return true;
  return r >= 3 && no(1) && !!safe[k - 3];
}

/**
 * 對手立直時，打出每種牌的放槍率（％，寶牌已經把失點較高算進去）。
 * @param {{turns:number, safe:Flags, left:Counts, dora?:readonly number[], roundWind:number, seatWind:number}} o
 *   turns：他打過幾張；dora：寶牌的牌種，可以重複；roundWind、seatWind：牌種 27..30
 */
export function riskTiles({ turns, safe, left, dora = [], roundWind, seatWind }) {
  const rate = RISK_RATE[Math.max(1, Math.min(turns, MAX_TURNS))], risk = new Float64Array(34), low = lowRisk(safe, left);
  const of = (/** @type {number} */ k, /** @type {number} */ t) => { let v = rate[t]; for (const d of dora) if (d === k) v *= DORA_RISK[t]; return v; };
  for (let k = 0; k < 27; k++) {
    risk[k] = of(k, typeOf(k, low));
    if ((k % 9 === 0 && safe[k + 3] || k % 9 === 8 && safe[k - 3]) && left[k] === 0) risk[k] = 0;
  }
  for (const s of [0, 9, 18]) if (left[s + 4] === 0) { risk[s + 2] = of(s + 2, T.SUJI37); risk[s + 6] = of(s + 6, T.SUJI37); }
  for (let k = 27; k < 34; k++) risk[k] = left[k] > 0 ? of(k, (k === roundWind || k === seatWind || k >= 31 ? YAKU : GUEST)[left[k] - 1]) : 0;
  for (let k = 0; k < 27; k++) {
    const r = k % 9, inner = r > 0 && r < 8 ? 1.1 : 1;
    if (noTwoSided(left, k)) risk[k] = r === 0 || r === 8 ? of(k, T.SUJI19) : r === 1 || r === 7 ? of(k, T.SUJI19) * 1.1 : r === 2 || r === 6 ? of(k, T.SUJI28) : of(k, r === 4 ? T.BOTH5 : T.BOTH46);
    if (onlyPair(left, safe, k)) risk[k] = left[k] > 0 ? of(k, T.SUJI19) * inner : 0;
  }
  for (let k = 0; k < 34; k++) if (safe[k]) risk[k] = 0;
  return risk;
}

/** 早巡（前五張）打過的牌的外側比較安全：危險度 × 0.4 @param {number} k @returns {number[]} */
export function outsideOf(k) {
  if (k >= 27) return [];
  const r = k % 9, s = k - r;
  if (r === 0 || r === 8) return [];
  if (r === 4) return [k - 2, k + 2];
  return r < 4 ? Array.from({ length: r }, (_, i) => s + i) : Array.from({ length: 8 - r }, (_, i) => s + 8 - i);
}
export const OUTSIDE = 0.4;

/**
 * 沒立直的人聽牌的機率（％）。
 * @param {{melds:number, open:boolean, discards:number, handCuts:number}} o
 *   melds：副露數（含暗槓）；open：有吃碰明槓；discards：打過幾張；handCuts：最後一次副露、打牌之後又手切了幾張
 */
export function tenpaiRate({ melds, open, discards, handCuts }) {
  if (!open) return discards;
  if (melds >= 4) return 100;
  const table = TENPAI_RATE[melds], row = table[Math.min(discards, table.length - 1)];
  return row[Math.min(handCuts, row.length - 1)];
}

/** 沒立直、有副露的人的平均打點 @param {number} dora 副露裡看得到幾張寶牌 */
export function openLoss(dora) { return LOSS.open * 1.4 ** Math.min(3, dora) * 1.3 ** Math.max(0, Math.min(2, dora - 3)); }

/**
 * 聽牌後會胡的機率（％，第 6–10 巡的統計）。
 * @param {readonly number[]} waits 聽哪些牌種 @param {Counts} left @param {{river?:readonly number[], furiten?:boolean, dora?:readonly number[]}} [o] river：自己打過的牌種
 */
export function winRate(waits, left, { river = [], furiten = waits.some((k) => river.includes(k)), dora = [] } = {}) {
  const add = (/** @type {number} */ a, /** @type {number} */ b) => a + b - (a * b) / 100;
  let rate = 0;
  if (furiten) {
    for (const k of waits) for (let i = 0; i < left[k]; i++) rate = add(rate, FURITEN_RATE);
    return rate;
  }
  const thrown = new Uint8Array(34);
  for (const k of river) thrown[k] = 1;
  for (const k of waits) {
    const n = left[k], honor = k >= 27;
    let one = !honor ? WIN_RATE[typeOf(k, thrown)][n] : waits.length === 1 ? HONOR_SINGLE_RATE[n] : HONOR_PAIR_RATE[Math.min(n, 2)];
    if (dora.includes(k)) one *= honor ? HONOR_DORA_WIN : NUMBER_DORA_WIN;
    rate = add(rate, one);
  }
  // 剛好是一組筋（兩面、三面）：不同張其實是同一個機會，稍微打折
  const live = waits.filter((k) => left[k] > 0).sort((a, b) => a - b);
  if ((live.length === 2 || live.length === 3) && live.every((k, i) => k < 27 && (!i || (k === live[i - 1] + 3 && ((k / 9) | 0) === ((live[0] / 9) | 0))))) rate *= TWO_SIDED_WIN;
  return rate;
}
