// @ts-check
/** G15：畫面顯示「取消代打」（被切成代打）：先按掉再繼續。 */
import { litButton } from '../table-state.js';

export const id = 'G15', title = '先按掉「取消代打」', stage = 'intent';

/** @type {import('./index.js').IntentPolicy} */
export const apply = (intent, view) => (litButton(view.state, 'cancelAuto') ? { type: 'cancelAuto' } : intent);
