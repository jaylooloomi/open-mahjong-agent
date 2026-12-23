// @ts-check
/** 一組副露合不合理：三張一樣、四張一樣，或同花色連續三張。 */
import { LABELS } from '../../../src/core/tiles.js';

/** 牌種 0～33；不是牌（'?'、'back'）回 -1 @param {string} label */
export const kindOf = (label) => { const k = LABELS.indexOf(label); return k < 34 ? k : -1; };
/** @param {string[]} g */
export const sortTiles = (g) => g.sort((a, b) => kindOf(a) - kindOf(b));

/** @param {string[]} g */
export function legalGroup(g) {
  const k = g.map(kindOf).sort((a, b) => a - b);
  if (k[0] < 0 || (g.length !== 3 && g.length !== 4)) return false;
  if (k.every((x) => x === k[0])) return true;
  return g.length === 3 && k[2] < 27 && Math.floor(k[0] / 9) === Math.floor(k[2] / 9) && k[1] === k[0] + 1 && k[2] === k[0] + 2;
}
