// @ts-check
/** 是不是在牌桌上：上方「場次」兩個字、左上兩顆紅鈕、手牌那一排有幾張牌。三種認法互相備援。 */
import { hit, inkedPaper } from '../../../src/vision/color.js';
import { findMask, maskOf } from '../../../src/vision/glyph.js';
import { glyph } from '../assets.js';
import { layout } from '../layout.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {import('../../../src/vision/color.js').Test} Test */

const L = layout.table;
/** 字是白芯加黑邊：背景很淺就看黑邊、背景很深就看白芯，兩種都比、取高的 @type {Test[]} */
const INKS = [(r, g, b) => Math.min(r, g, b) > 225, (r, g, b) => Math.max(r, g, b) < 90];
/** @type {import('../../../src/vision/glyph.js').Mask[][]|null} */
let titles = null;

/** 「場次」兩個字的分數（後面的場次代碼長短不一、整串置中，所以左右掃一段） @param {Image} im */
export function titleScore(im) {
  const { w, h, x, y } = L.title;
  titles ??= INKS.map((ink) => L.title.templates.map(([name, tx, ty]) => maskOf(glyph(String(name)), Number(tx), Number(ty), w, h, ink)));
  const range = /** @type {import('../../../src/vision/glyph.js').Range} */ (/** @type {unknown} */ (x)), rows = /** @type {import('../../../src/vision/glyph.js').Range} */ (/** @type {unknown} */ (y));
  return Math.max(...titles.flatMap((ts, i) => ts.map((t) => findMask(im, t, INKS[i], range, rows).j)));
}

const red = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 200 && g < 100 && b < 60;
/** 左上兩顆紅鈕都在 @param {Image} im */
export const hasRedButtons = (im) => L.redButtons.every(([x, y]) => hit(im, x, y, red));

const tileAt = (/** @type {Image} */ im, /** @type {number} */ x) => inkedPaper(im, x, L.handRow.y, L.handRow.w, L.handRow.h, L.handRow.step);
/** 手牌那一排最右邊幾格裡，像牌面的有幾格 @param {Image} im */
export const handRowTiles = (im) => L.handRow.xs.filter((x) => tileAt(im, x)).length;
/** 剛摸的那一格有沒有牌（不用認出是哪張，很快） @param {Image} im */
export const hasDrawn = (im) => tileAt(im, L.handRow.xs[L.handRow.xs.length - 1]);
