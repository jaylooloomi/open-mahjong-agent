// @ts-check
/** G14：寄幣低於設定下限：打完就停，不選桌、不按再玩一局。有設下限卻一直讀不到寄幣，也不能當作夠。 */
export const id = 'G14', title = '寄幣低於下限就停', stage = 'intent';

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory, { minCoins }) {
  if (intent.type !== 'again' && intent.type !== 'pickTable') return intent;
  // 結算頁、大廳的數字比牌桌先更新：用最近讀到的
  const coins = memory.purse ?? memory.coins;
  if (minCoins <= 0 || (coins != null && coins >= minCoins)) return intent;
  return { type: 'wait', reason: coins == null ? `還沒讀到寄幣，不知道有沒有低於下限 ${minCoins}` : `寄幣 ${coins} 低於下限 ${minCoins}，停在這裡` };
}
