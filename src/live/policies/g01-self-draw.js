// @ts-check
/** G1：自摸：手牌加摸牌真的湊成胡才按（把加槓當胡按下去，拆掉 789 筒）。 */
import { isComplete } from '../../core/analysis.js';
import { countsOf, litButton } from '../table-state.js';

export const id = 'G1', title = '真的湊成胡才按自摸', stage = 'intent';

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory) {
  if (intent.type !== 'win' || view.prompt === 'claim') return intent;
  const { hand, drawn, melds } = view, counts = hand && drawn && melds != null ? countsOf([...hand, drawn]) : null;
  if (counts && view.whole) return isComplete(counts, 5 - /** @type {number} */ (melds)) ? intent : null;
  // 手牌讀不全：認到「自摸」兩個字，或已經報聽（輪到自己又亮著胡，只會是自摸）就按；不然再看一張
  return litButton(view.state, 'win')?.byText || memory.ready ? intent : { type: 'wait', reason: '胡鈕亮著，但手牌還沒讀清楚' };
}
