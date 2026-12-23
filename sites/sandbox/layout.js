// @ts-check
/** 沙盒畫面的位置：全部由 src/view/layout.js 的公式算（跟沙盒畫牌桌用同一份），單位是 1150×720 的畫布座標。 */
import { drawnSlot, handSlots } from '../../src/assist/geometry.js';
import { ACTION_BAR } from '../../src/view/layout.js';

/** @typedef {{x:number, y:number, w:number, h:number}} Rect */

/** 視窗標題含這段文字 */
export const TITLE = '台灣十六張麻將沙盒';
/** 手牌滿的時候幾張（不含摸牌） */
export const HAND = 16;

const V = ACTION_BAR.variants;

/**
 * 選吃法、選槓法的框：n 個、每個 tiles 張牌（吃 3、槓 4），由左到右（同 scene.js 的 variants()）。
 * faces：框裡每張牌的位置；gaps：框與框之間（不是框的顏色才算真的有框）。
 * @param {number} n @param {number} tiles
 */
export function choiceBoxes(n, tiles) {
  const w = V.pad * 2 + V.tileW + (tiles - 1) * V.step, total = n * w + (n - 1) * V.gap, left = Math.min(V.cx - total / 2, V.right - total);
  return Array.from({ length: n }, (_, i) => {
    const x = left + i * (w + V.gap);
    return {
      box: /** @type {Rect} */ ({ x, y: V.top, w, h: V.h }),
      faces: Array.from({ length: tiles }, (__, j) => /** @type {const} */ ({ kind: 'rect', x: x + V.pad + j * V.step, y: V.tileTop, w: V.tileW, h: V.tileH, edge: 0 })),
      /** 左右兩邊露出來的框色（牌的外面） */
      rims: [x + V.pad / 2, x + w - V.pad / 2],
    };
  });
}
/** 框與框的間隔 */
export const CHOICE_GAP = V.gap;
/** 選擇框的上下中間 */
export const CHOICE_Y = V.top + V.h / 2;

/** 手牌第 i 張（由左到右） @param {number} count 手牌幾張 @param {number} i @returns {Rect} */
export const handTile = (count, i) => handSlots((HAND - count) / 3, count)[i];
/** 剛摸到（或吃碰後待打）的那張 @returns {Rect} */
export const drawnTile = () => drawnSlot();
