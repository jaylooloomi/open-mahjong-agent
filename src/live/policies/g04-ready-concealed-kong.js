// @ts-check
/** G4：報聽後暗槓：手上三張一樣、槓完聽的牌不變才槓。 */
import { isComplete } from '../../core/analysis.js';
import { countIn } from '../memory.js';
import { alike, countsOf } from '../table-state.js';

export const id = 'G4', title = '報聽後暗槓：聽的牌不變才槓', stage = 'intent';

/** 聽哪些牌；有認不出的牌回 null @param {string[]} tiles */
export function waitsOf(tiles, isWin = isComplete) {
  const c = countsOf(tiles);
  if (!c) return null;
  const out = [];
  for (let k = 0; k < 34; k++) { if (c[k] >= 4) continue; c[k]++; if (isWin(c, (tiles.length - 1) / 3)) out.push(k); c[k]--; }
  return out.join();
}

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory, settings) {
  if (intent.type !== 'concealedKong' || !memory.ready) return intent;
  const isWin = settings?.isWin, { tiles } = memory.ready, tile = intent.tile;
  if (!tiles || !tile || countIn(tiles, tile) !== 3) return null;
  const before = waitsOf(tiles, isWin), after = waitsOf(tiles.filter((t) => !alike(t, tile)), isWin);
  return before && before === after ? intent : null;
}
