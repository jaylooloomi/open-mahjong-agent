// @ts-check
/** G11：底台不是設定值：不選桌、不按再玩一局（誤進 120 底 60 台、1000/500）。 */
export const id = 'G11', title = '底台不對就不進桌', stage = 'intent';

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory, { stakes }) {
  const same = (/** @type {import('../table-state.js').Stakes|null|undefined} */ s) => s != null && s.base === stakes.base && s.perTai === stakes.perTai;
  const text = (/** @type {import('../table-state.js').Stakes|null|undefined} */ s) => (s ? `${s.base}底${s.perTai}台` : '看不出底台');
  if (intent.type === 'again') {
    const now = view.state.stakes?.value ?? memory.stakes;
    return same(now) ? intent : { type: 'wait', reason: `這桌是${text(now)}，不是 ${text(stakes)}：不按「再玩一局」，請手動換桌` };
  }
  if (intent.type === 'pickTable' && view.state.screen === 'pick') {
    const row = view.state.buttons?.find((b) => b.action === 'pickTable');
    return same(row?.stakes) ? intent : { type: 'wait', reason: `找不到 ${text(stakes)} 那一列，不點` };
  }
  return intent;
}
