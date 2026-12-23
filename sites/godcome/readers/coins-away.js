// @ts-check
/** 不在牌桌上時自己的寄幣：選桌頁、大廳、單局結算。認得出數字左邊的圖示才讀，讀不清楚就回 null。 */
import { findMask, maskOf, readDigits, segments } from '../../../src/vision/glyph.js';
import { glyph, readJson } from '../assets.js';
import { layout } from '../layout.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {import('../../../src/vision/color.js').Test} Test */
/** @typedef {import('../../../src/vision/glyph.js').Segment} Segment */
/** @typedef {import('../../../src/vision/glyph.js').Mask} Mask */
/** @typedef {keyof typeof layout.coinsAway.icons} Icon */

const L = layout.coinsAway, DIGITS = readJson('coins-away');
/** 換頁時整個畫面會暗一點（最亮約 200），所以門檻比狀態列低 @type {Test} */
const white = (r, g, b) => Math.min(r, g, b) > 130;
const shade = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.max(0, Math.min(1, (Math.min(r, g, b) - 80) / 100));
/** 圖示用什麼顏色比：金幣看黃色，圈起來的「幣」看白字 @type {Record<Icon, Test>} */
const INKS = { 'coin-gold': (r, g, b) => r > 130 && g > 90 && g - b > 50, 'coin-mark': white };
/** 圖示：是的 0.79 以上，「分」「經」「戰」最高 0.56 */
const ICON = 0.7;
/** 同一個數字最多差 3.5，別的數字至少差 9 */
const LIMIT = { maxErr: 5, minGap: 5 };
const digitLike = (/** @type {Segment} */ g) => g.w >= 7 && g.w <= 14 && g.h >= 16 && g.h <= 20;
const comma = (/** @type {Segment} */ g) => g.w <= 6 && g.h <= 10;

/** @type {Map<string, Mask>} */
const masks = new Map();
/** @param {Icon} name */
function iconMask(name) {
  let m = masks.get(name);
  if (!m) { const { w, h, at: [x, y] } = L.icons[name]; masks.set(name, (m = maskOf(glyph(name), x, y, w, h, INKS[name]))); }
  return m;
}

/** 圖示右邊的數字。千位的逗號也要對，少一個字（被蓋住）就看得出來 @param {Image} im @param {{x:number, y:number}} icon @returns {number|null} */
function numberBeside(im, { x, y }) {
  const D = L.digits, gs = segments(im, { x0: x + D.x0, x1: x + D.x1, y0: y + D.y0, y1: y + D.y1 }, white), ds = gs.filter(digitLike);
  if (!ds.length || gs[0].a < x + L.first[0] || gs[0].a > x + L.first[1]) return null;
  if (gs.some((g, k) => (!digitLike(g) && !comma(g)) || (k > 0 && g.a - gs[k - 1].b > 6)) || ds.some((d) => Math.abs(d.y0 - ds[0].y0) > 1)) return null;
  if (!/^\d{1,3}(,\d{3})*$/.test(gs.map((g) => (comma(g) ? ',' : '0')).join(''))) return null;
  const s = readDigits(im, ds, shade, DIGITS, LIMIT);
  return s == null || (s.length > 1 && s[0] === '0') ? null : Number(s);
}

/** @param {Image} im @returns {number|null} */
export function readCoinsAway(im) {
  for (const { icon, at: [x, y] } of Object.values(L.spots)) {
    const found = findMask(im, iconMask(/** @type {Icon} */ (icon)), INKS[/** @type {Icon} */ (icon)], [x - L.near, x + L.near], [y - L.near, y + L.near]);
    if (found.j > ICON) return numberBeside(im, found);
  }
  return null;
}
