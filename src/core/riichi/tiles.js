// @ts-check
/**
 * 日本麻將的牌：沿用共用的編號，只用 0..135（沒有花牌）。
 * 赤寶牌是五萬、五筒、五條的第 0 張。
 */
import { TILE_COUNT as WITH_FLOWERS, kindOf } from '../tiles.js';

export const TILE_COUNT = WITH_FLOWERS - 8;
/** 赤五萬、赤五筒、赤五條的牌 id */
export const RED_FIVES = Object.freeze([4 * 4, 13 * 4, 22 * 4]);
export const isRedFive = (/** @type {number} */ id) => RED_FIVES.includes(id);

/** 么九牌（一、九、字牌） */
export const isYaochu = (/** @type {number} */ k) => k >= 27 || k % 9 === 0 || k % 9 === 8;
export const YAOCHU = Object.freeze(Array.from({ length: 34 }, (_, k) => k).filter(isYaochu));

/** 寶牌指示牌的下一種才是寶牌：九接一；東南西北輪流；白接發、發接中、中接白 @param {number} k */
export function doraOf(k) {
  if (k < 27) return k % 9 === 8 ? k - 8 : k + 1;
  if (k < 31) return k === 30 ? 27 : k + 1;
  return k === 31 ? 33 : k - 1;
}

/** 手牌依牌種計數（給寶牌用） @param {readonly number[]} ids @param {readonly number[]} indicators */
export function countDora(ids, indicators) {
  let n = 0;
  for (const i of indicators) { const d = doraOf(kindOf(i)); for (const id of ids) if (kindOf(id) === d) n++; }
  return n;
}
