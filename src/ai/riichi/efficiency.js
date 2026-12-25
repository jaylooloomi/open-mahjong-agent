// @ts-check
/** 牌效率：打哪張之後向聽數最少、進張最多。一般型、七對子、國士一起算。 */
import { shanten, waits } from '../../core/riichi/shape.js';
import { YAOCHU } from '../../core/riichi/tiles.js';

/** @typedef {Uint8Array|number[]} Counts */
/** @typedef {{shanten:number, kinds:number[], count:number}} Ukeire 向聽數、摸到會前進的牌種、共剩幾張 */

/** 旁邊兩格內有沒有牌 @param {Counts} c @param {number} k */
function near(c, k) {
  if (c[k]) return true;
  if (k >= 27) return false;
  const r = k % 9;
  return (r > 0 && c[k - 1] > 0) || (r > 1 && c[k - 2] > 0) || (r < 8 && c[k + 1] > 0) || (r < 7 && c[k + 2] > 0);
}

/**
 * 13 − 3 × 副露 張牌的向聽數與進張。
 * @param {Counts} counts @param {number} need 還要幾組面子 @param {ArrayLike<number>|null} [left] 每種牌剩幾張 @param {typeof shanten} [measure] 怎麼算向聽 @returns {Ukeire}
 */
export function ukeire(counts, need, left = null, measure = shanten) {
  const c = Uint8Array.from(counts), now = measure(c, need), kinds = [];
  let count = 0;
  if (now === 0 && !waits(counts, need).length) return deadWait(counts, need, left);
  for (let k = 0; k < 34; k++) {
    if (c[k] >= 4 || (left && !left[k])) continue;
    // 已經聽牌時，離得遠的牌不可能胡（國士除外）；沒聽牌時可能拿來湊將或搭子，要真的算
    if (!near(c, k) && now === 0 && !(need === 4 && YAOCHU.includes(k))) continue;
    c[k]++;
    if (measure(c, need) < now) { kinds.push(k); count += left ? left[k] : 4 - counts[k]; }
    c[k]--;
  }
  return { shanten: now, kinds, count };
}

/** 聽的牌四張全在自己手上，不算聽牌：換一張就能聽別的，當一向聽 @param {Counts} counts @param {number} need @param {ArrayLike<number>|null} left @returns {Ukeire} */
function deadWait(counts, need, left) {
  const c = Uint8Array.from(counts), kinds = [];
  let count = 0;
  for (let k = 0; k < 34; k++) {
    if (c[k] >= 4 || (left && !left[k])) continue;
    c[k]++;
    for (let x = 0; x < 34; x++) {
      if (!c[x] || x === k) continue;
      c[x]--;
      const ok = waits(c, need).length > 0;
      c[x]++;
      if (ok) { kinds.push(k); count += left ? left[k] : 4 - counts[k]; break; }
    }
    c[k]--;
  }
  return { shanten: 1, kinds, count };
}

/**
 * 每一種能打的牌，打掉之後的向聽數與進張（向聽數少的在前，再看進張張數）。
 * @param {Counts} counts 14 − 3 × 副露 張 @param {number} need @param {ArrayLike<number>|null} left @param {Iterable<number>} [allowed] 能打的牌種
 * @returns {(Ukeire & {discard:number})[]}
 */
export function discards(counts, need, left, allowed = Array.from({ length: 34 }, (_, k) => k)) {
  const c = Uint8Array.from(counts), out = [];
  for (const k of new Set(allowed)) {
    if (!c[k]) continue;
    c[k]--;
    out.push({ discard: k, ...ukeire(c, need, left) });
    c[k]++;
  }
  return out.sort((a, b) => a.shanten - b.shanten || b.count - a.count || a.discard - b.discard);
}
