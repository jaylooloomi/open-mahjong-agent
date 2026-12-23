// @ts-check
/** G6：報聽後加槓：摸到碰過的牌就槓（加槓不影響聽牌）。摸牌或副露看不清時才用猜的：手上沒刻子、槓鈕卻亮著，只會是加槓。 */
import { hasTriplet } from '../memory.js';

export const id = 'G6', title = '報聽後摸到碰過的牌就加槓', stage = 'intent';

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory) {
  if (intent.type !== 'addedKong' || !memory.ready) return intent;
  const { tile } = intent, { own } = view, clear = tile != null && tile !== '?' && own.length === memory.ready.melds && !own.some((g) => g.includes('?'));
  if (clear) return own.some((g) => g.length === 3 && g.every((t) => t === tile)) ? intent : null;
  return memory.ready.tiles && !hasTriplet(memory.ready.tiles) ? intent : null;
}
