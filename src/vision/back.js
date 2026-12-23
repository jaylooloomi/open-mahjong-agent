// @ts-check
/**
 * 牌背（暗槓）：不寫死顏色（官方會換牌背、牌桌），只看形狀。
 *  1. 牌面範圍裡大多是同一個顏色，而且不是紙色（不是正面朝上的牌）；
 *  2. 大小跟一張牌一樣：牌面外面一點就不是這個顏色（不是一大片桌面、也不是立著的手牌那一長條）；
 *  3. 相鄰兩張之間有邊框；
 *  4. 連續 2～4 張，再過去一張就不是同色牌背（5 張以上是牌牆或手牌）。
 *
 * map(a, c)：牌面座標（a 往牌面右邊、c 往牌面下面，0～1）→ 畫面像素 [x, y]。
 */
import { colorDistance, paperLike, rgbAt } from './color.js';

/** @typedef {import('./color.js').Image} Image */
/** @typedef {import('./color.js').RGB} RGB */
/** @typedef {(a:number, c:number) => number[]} FaceMap */

const FACE = [0.2, 0.35, 0.5, 0.65, 0.8].flatMap((a) => [0.15, 0.3, 0.45, 0.6, 0.75, 0.9].map((c) => [a, c]));
/** 牌面上下外面一點 */
const ABOVE = -0.45, BELOW = 1.45;
const median = (/** @type {number[]} */ a) => [...a].sort((x, y) => x - y)[a.length >> 1];

/**
 * 這一格是不是一張牌背：是 → 回牌背顏色；不是 → null。
 * @param {Image} im @param {FaceMap} map
 * @param {boolean} [flat] 平放的牌：畫面上方是桌面、下方是同色的牌側面；立著的手牌上方也是牌背 → 不算
 * @returns {RGB|null}
 */
export function backFace(im, map, flat = false) {
  /** @type {RGB[]} */
  const pts = [];
  for (const [a, c] of FACE) {
    const [x, y] = map(a, c), p = rgbAt(im, x, y);
    if (!p) return null;
    pts.push(p);
  }
  const C = /** @type {RGB} */ ([0, 1, 2].map((q) => median(pts.map((p) => p[q]))));
  if (paperLike(...C)) return null;
  let near = 0, paper = 0;
  for (const p of pts) { if (colorDistance(p, C) < 45) near++; if (paperLike(...p)) paper++; }
  if (near < 0.75 * pts.length || paper > 0.15 * pts.length) return null;
  const sameAt = (/** @type {number} */ c) => [0.3, 0.5, 0.7].filter((a) => { const [x, y] = map(a, c); return colorDistance(rgbAt(im, x, y), C) < 45; }).length >= 2;
  if (sameAt(ABOVE) && sameAt(BELOW)) return null;
  return flat && sameAt(ABOVE) ? null : C;
}

/** 兩格之間（a 從 a0 到 a1）有沒有邊框：某一點跟牌背顏色差很多 @param {Image} im @param {FaceMap} map @param {RGB} C @param {number} a0 @param {number} a1 */
function hasJoint(im, map, C, a0, a1) {
  for (const c of [0.3, 0.5, 0.7]) for (let k = 0; k <= 8; k++) { const [x, y] = map(a0 + ((a1 - a0) * k) / 8, c); if (colorDistance(rgbAt(im, x, y), C) > 40) return true; }
  return false;
}

/**
 * 從第 0 格開始連續幾張同色牌背（最多 4）；前一格或第 5 格也是同色牌背（牌牆、手牌）回 0。
 * @param {Image} im @param {(k:number) => FaceMap} cell 第 k 格 @param {[number, number]} joint 兩張之間邊框在第 k 格的 a 範圍
 */
export function backRun(im, cell, joint) {
  const C = backFace(im, cell(0), true);
  if (!C) return 0;
  let n = 1;
  while (n < 5) {
    const next = backFace(im, cell(n), true);
    if (!next || colorDistance(next, C) > 40 || !hasJoint(im, cell(n - 1), C, ...joint)) break;
    n++;
  }
  if (n > 4) return 0;
  const prev = backFace(im, cell(-1));
  return prev && colorDistance(prev, C) < 40 ? 0 : n;
}
