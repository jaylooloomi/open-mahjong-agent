// @ts-check
/** G14：寄幣低於設定下限：打完就停，不選桌、不按再玩一局。有設下限卻一直讀不到寄幣，也不能當作夠。 */
export const id = 'G14', title = '寄幣低於下限就停', stage = 'intent';

/** 會走到下一桌的動作 */
const ENTER = new Set(['again', 'back', 'bigger', 'pickTable']);

/** @type {import('./index.js').IntentPolicy} */
export function apply(intent, view, memory, { minCoins }) {
  if (!ENTER.has(intent.type)) return intent;
  // 結算頁、大廳的數字比牌桌先更新：用最近讀到的
  const coins = memory.purse ?? memory.coins;
  if (minCoins <= 0 || (coins != null && coins >= minCoins)) return intent;
  return coins == null ? { type: 'wait', reason: `還沒讀到寄幣，不知道有沒有低於下限 ${minCoins}` } : { type: 'wait', reason: `寄幣 ${coins} 低於下限 ${minCoins}，停在這裡`, broke: true };
}
