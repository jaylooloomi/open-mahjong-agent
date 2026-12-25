// @ts-check
/**
 * 日本麻將的牌牆：136 張，四面各 17 墩；最後 14 張是王牌（嶺上牌 4 張、寶牌與裏寶牌指示牌各 5 張）。
 *
 * 牌牆第 i 張（0 最先被摸）。嶺上牌從最後一張往回拿，每拿一張，能摸的牌就少一張（王牌永遠 14 張）。
 * 第 n 張寶牌指示牌在倒數第 6 + 2n 張，裏寶牌在它的下一張。
 */
import { Rng } from '../rng.js';
import { allocateIds, parseKinds } from '../tiles.js';
import { TILE_COUNT } from './tiles.js';

export const STACKS_PER_SIDE = 17;
export const DEAD_WALL = 14;
export const doraIndex = (/** @type {number} */ n) => TILE_COUNT - 6 - 2 * n;
export const uraIndex = (/** @type {number} */ n) => doraIndex(n) + 1;

/** 莊家擲兩顆骰子 @param {string|number} seed */
export function rollDice(seed) {
  const rng = new Rng(`${seed}/dice`);
  return [1 + rng.int(6), 1 + rng.int(6)];
}

/** 開門：從莊家起逆時針數點數決定哪一面，再從那面的右手端數過點數墩 @param {number} dealer @param {number[]} dice */
export function wallBreak(dealer, dice) {
  const sum = dice.reduce((a, b) => a + b, 0);
  return { sum, breakSeat: (dealer + sum - 1) % 4, breakStack: sum };
}

/**
 * 依劇本排牌牆（測試、重現局面用）；沒指定的位置照種子洗亂補滿。
 * @param {{dealer?:number, hands?:string[], draws?:string, rinshan?:string, dora?:string, ura?:string, seed?:string|number}} [script]
 *   hands[s] 座位 s 的配牌（最多 13 張）；draws 開局後依序摸到的牌；rinshan 依序的嶺上牌；dora、ura 依序的指示牌
 */
export function buildWall({ dealer = 0, hands = [], draws = '', rinshan = '', dora = '', ura = '', seed = 'wall' } = {}) {
  const used = new Set(), order = /** @type {number[]} */ (new Array(TILE_COUNT).fill(-1));
  const put = (/** @type {string} */ text, /** @type {(n:number)=>number} */ at) => allocateIds(parseKinds(text), used).forEach((id, n) => {
    if (order[at(n)] !== -1) throw new RangeError('同一個位置排了兩張牌');
    order[at(n)] = id;
  });
  for (let seat = 0; seat < 4; seat++) {
    const offset = (seat - dealer + 4) % 4, kinds = parseKinds(hands[seat] ?? '');
    if (kinds.length > 13) throw new RangeError(`座位 ${seat} 配牌超過 13 張`);
    put(hands[seat] ?? '', (n) => (n < 12 ? 16 * (n >> 2) + 4 * offset + (n % 4) : 48 + offset));
  }
  put(draws, (n) => 52 + n);
  put(rinshan, (n) => TILE_COUNT - 1 - n);
  put(dora, doraIndex);
  put(ura, uraIndex);
  const rest = new Rng(`${seed}/fill`).shuffle(Array.from({ length: TILE_COUNT }, (_, id) => id).filter((id) => !used.has(id)));
  return order.map((id) => (id === -1 ? /** @type {number} */ (rest.pop()) : id));
}
