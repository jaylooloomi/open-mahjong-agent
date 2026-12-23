// @ts-check
/** G2：胡別人的牌：手牌讀得完整但根本沒聽牌，就不是胡鈕，不按（按了結果是槓，拆掉 789 筒）。 */
import { isComplete } from '../../core/analysis.js';
import { countsOf } from '../table-state.js';

export const id = 'G2', title = '沒聽牌就不按胡', stage = 'intent';

/** 有沒有任何一張能湊成胡 @param {number[]} counts @param {number} need */
export function tenpai(counts, need) {
  for (let k = 0; k < 34; k++) {
    if (counts[k] >= 4) continue;
    counts[k]++;
    const ok = isComplete(counts, need);
    counts[k]--;
    if (ok) return true;
  }
  return false;
}

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory) {
  if (intent.type !== 'win' || view.prompt !== 'claim' || memory.ready || !view.whole) return intent;
  const counts = countsOf(view.hand ?? []);
  return !counts || tenpai(counts, 5 - (view.melds ?? 0)) ? intent : null;
}
