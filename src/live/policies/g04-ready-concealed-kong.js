// @ts-check
/** G4：報聽後暗槓：手上三張一樣、槓完聽的牌不變才槓。 */
import { isComplete } from '../../core/analysis.js';
import { countIn } from '../memory.js';
import { countsOf } from '../table-state.js';

export const id = 'G4', title = '報聽後暗槓：聽的牌不變才槓', stage = 'intent';

/** 聽哪些牌；有認不出的牌回 null @param {string[]} tiles @param {number} melds */
export function waitsOf(tiles, melds) {
  const c = countsOf(tiles);
  if (!c) return null;
  const out = [];
  for (let k = 0; k < 34; k++) { if (c[k] >= 4) continue; c[k]++; if (isComplete(c, 5 - melds)) out.push(k); c[k]--; }
  return out.join();
}

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory) {
  if (intent.type !== 'concealedKong' || !memory.ready) return intent;
  const { tiles, melds } = memory.ready, tile = intent.tile;
  if (!tiles || !tile || countIn(tiles, tile) !== 3) return null;
  const before = waitsOf(tiles, melds), after = waitsOf(tiles.filter((t) => t !== tile), melds + 1);
  return before && before === after ? intent : null;
}
