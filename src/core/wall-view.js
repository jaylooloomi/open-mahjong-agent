// @ts-check
/** 把牌牆順序放回桌上的四面牌牆（每墩上下兩張），讓畫面能畫出每一墩還剩幾張。幾張牌的牌牆都能用。 */

/**
 * 開門位置：從莊家起逆時針數（莊家算 1），點數落在哪家就開那家的牌牆；
 * 從那面牌牆的右手端數過「點數」墩，牌頭從下一墩開始，順時針往前摸，補牌從開門處往回取。
 * @param {number} dealer
 * @param {number[]} dice
 * @returns {{sum:number, breakSeat:number, breakStack:number}} breakStack = 牌頭第一墩在開門那面牌牆的序號（等於一面的墩數時就是下一面的第 0 墩）
 */
export function wallBreak(dealer, dice) {
  const sum = dice.reduce((a, b) => a + b, 0);
  return { sum, breakSeat: (((dealer + sum - 1) % 4) + 4) % 4, breakStack: sum };
}

/**
 * @typedef {Object} WallStack
 * @property {number} seat        這面牌牆在誰面前
 * @property {number} index       墩序，從 0 起，從牆主人的右手端往左手端（從上往下看是順時針）
 * @property {Array<{wallIndex:number, reserved:boolean}>} tiles  還在的牌，上層在前；只剩一張時就是下層那張
 */

/**
 * 四面牌牆每一墩目前的狀態（純函式）。牌牆第 i 張（索引 0 最先被摸）在開門後第 ⌊i/2⌋ 墩，偶數在上層。
 * 牌頭 head ≤ i < 牌尾 tail 的牌還在；i ≥ tail − reserve 的是留牌（不能再摸）。
 * @param {{total?:number, head:number, tail:number, reserve:number, breakSeat:number, breakStack:number}} wall
 * @returns {WallStack[][]} 依座位 0..3；每家 total / 8 墩（台灣 144 張是 18 墩）
 */
export function wallStacks({ total = 144, head, tail, reserve, breakSeat, breakStack }) {
  const perSide = total / 8, all = 4 * perSide;
  const reserveFrom = tail - reserve;
  return [0, 1, 2, 3].map((seat) => {
    const offset = ((breakSeat - seat) % 4 + 4) % 4; // 從開門那面牌牆順時針數過去第幾面
    return Array.from({ length: perSide }, (_, index) => {
      const ring = offset * perSide + index;
      const s = (((ring - breakStack) % all) + all) % all;
      /** @type {WallStack['tiles']} */
      const tiles = [];
      for (const wallIndex of [2 * s, 2 * s + 1]) {
        if (wallIndex >= head && wallIndex < tail) tiles.push({ wallIndex, reserved: wallIndex >= reserveFrom });
      }
      return { seat, index, tiles };
    });
  });
}
