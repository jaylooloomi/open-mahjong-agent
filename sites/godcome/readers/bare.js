// @ts-check
/**
 * 「真的沒有」的證據：東西該在的地方看得到桌面（或立著的手牌牌背），也就是有顏色、而且一整片同色。
 * 牌面、數字圈、按鈕、動畫、彈窗、變暗的牌都不會是這樣——看到的不是桌面，就只能說讀不到，不能說沒有。
 */
import { colorDistance, rgb } from '../../../src/vision/color.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {import('../../../src/vision/color.js').RGB} RGB */

/** 至少多飽和才像桌面：量過 2,487 張牌桌，桌面、牌背（紫、綠兩種桌）中位數 0.30 以上、最低 0.204；牌面 0.00 */
const COLORED = 0.2;
/** 離中間色多遠算不同色；容許幾成的點不同（花紋、邊緣） */
const FAR = 40, STRAY = 0.05;

/** 這些點是一整片有顏色的 → 回那個顏色；不是 → null @param {Image} im @param {number[][]} points @returns {RGB|null} */
export function bareColor(im, points) {
  const ps = points.map(([x, y]) => rgb(im, x, y));
  const C = /** @type {RGB} */ ([0, 1, 2].map((q) => ps.map((p) => p[q]).sort((a, b) => a - b)[ps.length >> 1])), top = Math.max(...C);
  if (!top || (top - Math.min(...C)) / top < COLORED) return null;
  return ps.filter((p) => colorDistance(p, C) > FAR).length <= STRAY * ps.length ? C : null;
}

/** 這一塊是不是桌面 @param {Image} im @param {number[]} box [x, y, 寬, 高] */
export function isBare(im, [x0, y0, w, h]) {
  const pts = [];
  for (let y = y0; y < y0 + h; y += 2) for (let x = x0; x < x0 + w; x += 2) pts.push([x, y]);
  return bareColor(im, pts) != null;
}

/** 第一組副露的位置是立著的手牌和桌面（兩種顏色）：真的沒有副露。整片同一個顏色是彈窗，或還在發牌 @param {Image} im @param {{back:number[][], table:number[][]}} spot */
export function noMelds(im, { back, table }) {
  const a = bareColor(im, back), b = bareColor(im, table);
  return a != null && b != null && colorDistance(a, b) > FAR;
}
