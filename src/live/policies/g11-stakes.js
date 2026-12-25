// @ts-check
/** G11：底台不是設定的那種：不選桌、不按再玩一局（誤進 120 底 60 台、1000/500）。能回去重選就按「返回」。設成能打多大就打多大時，有「玩大局」就按它；只打最小的桌時不按。 */
import { litButton, sameStakes, tableFor, tablesOf } from '../table-state.js';

export const id = 'G11', title = '底台不對就不進桌', stage = 'intent';

/** 「玩大局」按了這麼久還停在結算頁：進不去，改按「返回」自己挑 */
const NO_BIGGER = 8000;

/** @param {import('../table-state.js').StakesRule|null|undefined} s */
export const stakesText = (s) => (s === 'max' ? '打得起的最大桌' : s === 'min' ? '最小的桌' : s ? `${s.base}底${s.perTai}台` : '看不出底台');

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory, { stakes, now }) {
  // 這種麻將的桌子不分底台
  if (!stakes) return intent;
  if (intent.type === 'again') {
    // 能打多大就打多大：寄幣變了，打得起的桌也會變。有「玩大局」就直接換大桌，沒有就回去重新挑，不直接再玩一局
    if (stakes === 'max' && litButton(view.state, 'bigger') && now - (memory.waits.bigger ?? now) < NO_BIGGER) return { type: 'bigger' };
    const played = view.state.stakes?.value ?? memory.stakes;
    // 只打最小的桌也一律回去重新挑：重開程式時不知道剛才那桌是不是最小的
    if (typeof stakes !== 'string' && sameStakes(played, stakes)) return intent;
    if (litButton(view.state, 'back')) return { type: 'back' };
    return { type: 'wait', reason: typeof stakes === 'string' ? `要重新挑${stakes === 'max' ? '最大' : '最小'}的桌，但找不到「返回」：不按「再玩一局」，請手動回選桌頁` : `這桌是${stakesText(played)}，不是 ${stakesText(stakes)}：不按「再玩一局」，請手動換桌` };
  }
  if (intent.type === 'pickTable' && view.state.screen === 'pick') {
    const row = tableFor(tablesOf(view.state), stakes);
    return row && sameStakes(row.stakes, intent.stakes) ? intent : { type: 'wait', reason: `找不到 ${stakesText(stakes)} 那一列，不點` };
  }
  return intent;
}
