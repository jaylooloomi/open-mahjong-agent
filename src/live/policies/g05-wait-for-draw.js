// @ts-check
/** G5：報聽後槓鈕亮、手上有刻子、還沒看到摸牌：可能是可以暗槓，等 1.5 秒看清楚再決定（按了「不要」又把摸到的 7 條打掉）。 */
import { hasTriplet } from '../memory.js';
import { litButton } from '../table-state.js';

export const id = 'G5', title = '報聽後槓鈕亮，先等摸牌出現', stage = 'intent';
const WAIT = 1500;

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory, { now }) {
  if (!memory.ready?.tiles || view.drawn || intent.type === 'win' || intent.type === 'wait') return intent;
  if (!litButton(view.state, 'kong') || !hasTriplet(memory.ready.tiles)) return intent;
  return now - (memory.waits.G5 ?? now) < WAIT ? { type: 'wait', reason: '槓鈕亮著，等摸牌出現', key: 'G5' } : intent;
}
