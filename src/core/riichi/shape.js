// @ts-check
/**
 * 日本麻將的牌型：一般型（四組一對）以外，還有七對子（七種不同的對子）和國士無雙。
 * need = 還要幾組面子 = 4 − 副露數；七對子、國士只有沒副露（need 為 4）時才算。
 */
import { isComplete as standardComplete, shanten as standardShanten, waitingKinds } from '../analysis.js';
import { YAOCHU } from './tiles.js';

/** @typedef {Uint8Array|number[]} Counts */

const total = (/** @type {Counts} */ c) => { let n = 0; for (let k = 0; k < 34; k++) n += c[k]; return n; };

/** @param {Counts} c 14 張 */
export function isSevenPairs(c) {
  let pairs = 0;
  for (let k = 0; k < 34; k++) { if (c[k] === 2) pairs++; else if (c[k]) return false; }
  return pairs === 7;
}

/** @param {Counts} c 14 張 */
export function isThirteenOrphans(c) {
  let n = 0;
  for (const k of YAOCHU) { if (!c[k]) return false; n += c[k]; }
  return n === 14 && total(c) === 14;
}

/** @param {Counts} c @param {number} need */
export const isComplete = (c, need) => standardComplete(c, need) || (need === 4 && (isSevenPairs(c) || isThirteenOrphans(c)));

/** 七對子向聽 @param {Counts} c */
export function sevenPairsShanten(c) {
  let pairs = 0, kinds = 0;
  for (let k = 0; k < 34; k++) { if (c[k]) kinds++; if (c[k] >= 2) pairs++; }
  return 6 - pairs + Math.max(0, 7 - kinds);
}

/** 國士向聽 @param {Counts} c */
export function orphansShanten(c) {
  let kinds = 0, pair = 0;
  for (const k of YAOCHU) { if (c[k]) kinds++; if (c[k] >= 2) pair = 1; }
  return 13 - kinds - pair;
}

/** 三種牌型裡最近的向聽數；−1 = 已胡、0 = 聽牌 @param {Counts} c @param {number} need */
export function shanten(c, need) {
  const s = standardShanten(c, need);
  return need === 4 ? Math.min(s, sevenPairsShanten(c), orphansShanten(c)) : s;
}

/**
 * 聽哪些牌（暗手 3 × need + 1 張）。四張都在自己手上的牌不算聽張。
 * @param {Counts} counts @param {number} need @param {Counts|null} [ownVisible] 自己手上加副露的張數
 */
export function waits(counts, need, ownVisible = null) {
  const own = ownVisible ?? counts, out = new Set(waitingKinds(counts, need, own));
  if (need === 4 && total(counts) === 13) {
    const c = Uint8Array.from(counts);
    if (sevenPairsShanten(c) === 0 || orphansShanten(c) === 0) {
      for (let k = 0; k < 34; k++) {
        if (own[k] >= 4) continue;
        c[k]++;
        if (isSevenPairs(c) || isThirteenOrphans(c)) out.add(k);
        c[k]--;
      }
    }
  }
  return [...out].sort((a, b) => a - b);
}
