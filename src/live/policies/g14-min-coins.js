// @ts-check
/** G14：寄幣低於設定下限：打完就停，不選桌、不按再玩一局。 */
export const id = 'G14', title = '寄幣低於下限就停', stage = 'intent';

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory, { minCoins }) {
  if ((intent.type !== 'again' && intent.type !== 'pickTable') || memory.coins == null || memory.coins >= minCoins) return intent;
  return { type: 'wait', reason: `寄幣 ${memory.coins} 低於下限 ${minCoins}，停在這裡` };
}
