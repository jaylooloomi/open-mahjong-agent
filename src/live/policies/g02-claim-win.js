// @ts-check
/**
 * G2：胡別人的牌：位置像胡鈕、顏色卻不是，而且手牌讀得完整但根本沒聽牌，就不是胡鈕，不按（按了結果是槓，拆掉 789 筒）。
 * 顏色也是胡專用的就一定是胡鈕：能胡遊戲才會亮，手牌對不上是手牌認錯了，照按（實戰：7 筒記成 6 筒，9 萬該胡卻去碰）。
 */
import { isComplete } from '../../core/analysis.js';
import { countsOf, litButton } from '../table-state.js';

export const id = 'G2', title = '沒聽牌就不按胡', stage = 'intent';

/** 有沒有任何一張能湊成胡 @param {number[]} counts @param {number} need */
export function tenpai(counts, need, isWin = isComplete) {
  for (let k = 0; k < 34; k++) {
    if (counts[k] >= 4) continue;
    counts[k]++;
    const ok = isWin(counts, need);
    counts[k]--;
    if (ok) return true;
  }
  return false;
}

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory, settings) {
  if (intent.type !== 'win' || view.prompt !== 'claim' || memory.ready || !view.whole || litButton(view.state, 'win')?.byColor) return intent;
  const hand = view.hand ?? [], counts = countsOf(hand);
  return !counts || tenpai(counts, (hand.length - 1) / 3, settings?.isWin) ? intent : null;
}
