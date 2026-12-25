// @ts-check
/**
 * 點數變動值多少：點數本身，加上名次（順位點）的期望值。
 * 離終局越遠，現在的點差越不能決定名次，曲線就越平；最後一局幾乎就是「過了沒」。
 */
const PER_HAND = 6000; // 一局之後兩家點差大約會變動多少（標準差）
const logistic = (/** @type {number} */ x) => 1 / (1 + Math.exp(-1.7 * x));

/**
 * @param {{all:number[], seat:number, handsLeft:number}} t @param {number} step 每差一個名次值幾點
 * @returns {(gains:number[]) => number} 四家的點數變動 → 對自己值幾點
 */
export function placementWorth({ all, seat, handsLeft }, step) {
  const scale = 150 + PER_HAND * Math.sqrt(handsLeft);
  const at = (/** @type {number[]} */ g) => { let v = g[seat]; for (let j = 0; j < 4; j++) if (j !== seat) v += step * logistic((all[seat] + g[seat] - all[j] - g[j]) / scale); return v; };
  const now = at([0, 0, 0, 0]), swing = (/** @type {number} */ v) => Math.abs(at([0, 1, 2, 3].map((j) => (j === seat ? v : -v / 3))) - now);
  // 換算成「一般的一點」：一手滿貫上下平均仍然值一手滿貫，只改變贏和輸、大和小之間的比例
  const unit = (swing(8000) + swing(-8000)) / 16000;
  return (g) => (at(g) - now) / unit;
}

/** 自己胡 v 點：自摸三家分，胡別人就平均三種可能 @param {(g:number[])=>number} worth @param {number} seat @param {number} v @param {boolean} tsumo */
export function winWorth(worth, seat, v, tsumo) {
  if (tsumo) return worth([0, 1, 2, 3].map((j) => (j === seat ? v : -v / 3)));
  let sum = 0;
  for (let j = 0; j < 4; j++) if (j !== seat) sum += worth([0, 1, 2, 3].map((x) => (x === seat ? v : x === j ? -v : 0)));
  return sum / 3;
}
