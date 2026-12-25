// @ts-check
/** G1：自摸：手牌加摸牌真的湊成胡才按（把加槓當胡按下去，拆掉 789 筒）；顏色、「自摸」兩個字都對就一定是胡鈕，不用看手牌。 */
import { isComplete } from '../../core/analysis.js';
import { countsOf, litButton } from '../table-state.js';
import { waitsOf } from './g04-ready-concealed-kong.js';

export const id = 'G1', title = '真的湊成胡才按自摸', stage = 'intent';
/** 手牌一直讀不清楚：最多等這麼久（決定打哪張也是），免得超時被代打 */
export const UNSURE = 3000;

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory, settings) {
  if (intent.type !== 'win' || view.prompt === 'claim') return intent;
  const isWin = settings?.isWin ?? isComplete, { hand, drawn, melds } = view, counts = hand && drawn && melds != null ? countsOf([...hand, drawn]) : null;
  const button = litButton(view.state, 'win'), text = button?.byText;
  if (text && button?.byColor) return intent;
  if (counts && hand && view.whole) {
    // 認到「自摸」兩個字、手牌也有聽牌，卻沒湊成：是摸牌認錯了
    return isWin(counts, (hand.length - 1) / 3) || (text && (memory.ready || waitsOf(hand, isWin))) ? intent : null;
  }
  // 手牌讀不全：認到「自摸」兩個字，或已經報聽（輪到自己又亮著胡，只會是自摸）就按；不然再看一下
  if (text || memory.ready) return intent;
  const { now, pace = 1 } = settings;
  if (now - (memory.waits.unsure ?? now) < UNSURE * pace) return { type: 'wait', reason: '胡鈕亮著，但手牌還沒讀清楚', key: 'unsure' };
  // 等太久了：顏色是自摸專用的就按胡，不是就照打
  return button?.byColor ? intent : null;
}
