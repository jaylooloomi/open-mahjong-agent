// @ts-check
/** G6：報聽後加槓：摸到碰過的牌就槓（加槓不影響聽牌）。摸牌或副露看不清時才用猜的：手上沒刻子、槓鈕卻亮著，只會是加槓。 */
import { hasTriplet } from '../memory.js';
import { alike } from '../table-state.js';

export const id = 'G6', title = '報聽後摸到碰過的牌就加槓', stage = 'intent';

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory) {
  if (intent.type !== 'addedKong' || !memory.ready) return intent;
  const { tile } = intent, { own } = view, known = tile != null && tile !== '?';
  // 碰過的那組看得到就確定了，別組看不看得清都沒關係
  if (known && own.some((g) => g.length === 3 && g.every((t) => alike(t, tile)))) return intent;
  if (known && own.length === memory.ready.melds && !own.some((g) => g.includes('?'))) return null;
  return memory.ready.tiles && !hasTriplet(memory.ready.tiles) ? intent : null;
}
