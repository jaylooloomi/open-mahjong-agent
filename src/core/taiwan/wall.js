// @ts-check
/**
 * 牌牆：
 *   - buildWall 依劇本排牌牆：指定各家配牌、開局後依序摸到的牌、從牌尾補到的牌，其餘位置以種子洗亂補滿。
 *     產生的順序可直接交給 HandEngine 的 wallOrder（索引 0 先摸，補牌從尾端取）。
 *   - rollDice / wallBreak / wallStacks 把牌牆順序放回桌上的四面牌牆（每家 18 墩、每墩上下兩張），
 *     讓畫面能畫出每一墩還剩幾張、哪些是留牌。
 */
import { Rng } from '../rng.js';
import { TILE_COUNT, allocateIds, parseKinds } from '../tiles.js';

/** 每家面前一面牌牆的墩數（四家共 72 墩 = 144 張）。 */
export const STACKS_PER_SIDE = 18;
export const WALL_STACKS = 4 * STACKS_PER_SIDE;

/**
 * 莊家擲三顆骰子（同一個種子結果相同）。
 * @param {string|number} seed
 * @returns {number[]}
 */
export function rollDice(seed) {
  const rng = new Rng(`${seed}/dice`);
  return [0, 1, 2].map(() => 1 + rng.int(6));
}

/**
 * 開門位置：從莊家起逆時針數（莊家算 1），點數落在哪家就開那家的牌牆；
 * 從那面牌牆的右手端數過「點數」墩，牌頭從下一墩開始，順時針往前摸，補牌從開門處往回取。
 * @param {number} dealer
 * @param {number[]} dice
 * @returns {{sum:number, breakSeat:number, breakStack:number}} breakStack = 牌頭第一墩在開門那面牌牆的序號（18 = 下一面牌牆的第 0 墩）
 */
export function wallBreak(dealer, dice) {
  const sum = dice.reduce((a, b) => a + b, 0);
  return { sum, breakSeat: (((dealer + sum - 1) % 4) + 4) % 4, breakStack: sum };
}

/**
 * @typedef {Object} WallStack
 * @property {number} seat        這面牌牆在誰面前
 * @property {number} index       墩序 0..17，從牆主人的右手端往左手端（從上往下看是順時針）
 * @property {Array<{wallIndex:number, reserved:boolean}>} tiles  還在的牌，上層在前；只剩一張時就是下層那張
 */

/**
 * 四面牌牆每一墩目前的狀態（純函式）。牌牆第 i 張（索引 0 最先被摸）在開門後第 ⌊i/2⌋ 墩，偶數在上層。
 * 牌頭 head ≤ i < 牌尾 tail 的牌還在；i ≥ tail − reserve 的是留牌（不能再摸）。
 * @param {{head:number, tail:number, reserve:number, breakSeat:number, breakStack:number}} wall
 * @returns {WallStack[][]} 依座位 0..3，每家 18 墩
 */
export function wallStacks({ head, tail, reserve, breakSeat, breakStack }) {
  const reserveFrom = tail - reserve;
  return [0, 1, 2, 3].map((seat) => {
    const offset = ((breakSeat - seat) % 4 + 4) % 4; // 從開門那面牌牆順時針數過去第幾面
    return Array.from({ length: STACKS_PER_SIDE }, (_, index) => {
      const ring = offset * STACKS_PER_SIDE + index;
      const s = (((ring - breakStack) % WALL_STACKS) + WALL_STACKS) % WALL_STACKS;
      /** @type {WallStack['tiles']} */
      const tiles = [];
      for (const wallIndex of [2 * s, 2 * s + 1]) {
        if (wallIndex >= head && wallIndex < tail) tiles.push({ wallIndex, reserved: wallIndex >= reserveFrom });
      }
      return { seat, index, tiles };
    });
  });
}

/**
 * @typedef {Object} WallScript
 * @property {number} [dealer]            莊家座位（決定配牌順序），預設 0
 * @property {string[]} [hands]           hands[s] = 座位 s 的配牌（最多 16 張），例如 '123m 456p EE f1'
 * @property {string} [draws]             開局後依序從牌頭摸到的牌（含莊家第一張）
 * @property {string} [back]              依序從牌尾補到的牌（補花、槓）
 * @property {string|number} [seed]       其餘位置洗牌用的種子
 */

/**
 * @param {WallScript} script
 * @returns {number[]} 144 個不重複的牌 id
 */
export function buildWall({ dealer = 0, hands = [], draws = '', back = '', seed = 'wall' } = {}) {
  if (!Number.isInteger(dealer) || dealer < 0 || dealer > 3) throw new RangeError('dealer 必須是 0..3');
  const used = new Set();
  /** @type {number[]} */
  const order = new Array(TILE_COUNT).fill(-1);
  for (let seat = 0; seat < 4; seat++) {
    const ids = allocateIds(parseKinds(hands[seat] ?? ''), used);
    if (ids.length > 16) throw new RangeError(`座位 ${seat} 配牌超過 16 張`);
    const offset = (seat - dealer + 4) % 4;
    /** @type {number[]} */
    const positions = [];
    for (let round = 0; round < 4; round++) for (let j = 0; j < 4; j++) positions.push(round * 16 + offset * 4 + j);
    ids.forEach((id, n) => { order[positions[n]] = id; });
  }
  const front = allocateIds(parseKinds(draws), used);
  const tail = allocateIds(parseKinds(back), used);
  if (64 + front.length > TILE_COUNT - tail.length) throw new RangeError('摸牌與補牌張數太多');
  front.forEach((id, n) => { order[64 + n] = id; });
  tail.forEach((id, n) => { order[TILE_COUNT - 1 - n] = id; });
  /** @type {number[]} */
  const free = [];
  for (let id = 0; id < TILE_COUNT; id++) if (!used.has(id)) free.push(id);
  const rest = new Rng(`${seed}/fill`).shuffle(free);
  for (let i = 0; i < TILE_COUNT; i++) if (order[i] === -1) order[i] = /** @type {number} */ (rest.pop());
  return order;
}
