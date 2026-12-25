// @ts-check
/**
 * 牌牆：
 *   - buildWall 依劇本排牌牆：指定各家配牌、開局後依序摸到的牌、從牌尾補到的牌，其餘位置以種子洗亂補滿。
 *     產生的順序可直接交給 HandEngine 的 wallOrder（索引 0 先摸，補牌從尾端取）。
 *   - rollDice 擲骰子；開門位置與四面牌牆的畫法見 ../wall-view.js。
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
