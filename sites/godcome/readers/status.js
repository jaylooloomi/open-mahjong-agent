// @ts-check
/** 下方狀態列：底台「東風東局100底50台」、寄幣、圈風、自己的門風。白字，不看底色。 */
import { findMask, maskOf, readDigits, segments } from '../../../src/vision/glyph.js';
import { glyph, readJson } from '../assets.js';
import { layout } from '../layout.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {import('../../../src/vision/glyph.js').Segment} Segment */
/** @typedef {import('../../../src/vision/glyph.js').Mask} Mask */

const white = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.min(r, g, b) > 170;
/** 灰階（反鋸齒的邊緣算一半），比二值化穩：同一個字在不同位置會差半像素 */
const shade = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.max(0, Math.min(1, (Math.min(r, g, b) - 90) / 140));
/** 寬的是中文字或圖示、窄而高的是數字、矮的是逗號 */
const wide = (/** @type {Segment} */ g) => g.w >= 16 && g.h >= 17;
const digitLike = (/** @type {Segment} */ g) => g.w >= 3 && g.w <= 13 && g.h >= 13 && g.h <= 19;
const comma = (/** @type {Segment} */ g) => g.h < 10;

/** 底台自己的樣本只有打過的那幾種（0、1、2、5、6），其他數字用寄幣的（同一種字型）：300 底讀不到的話，會一直當成上一桌的底台 */
const COINS = readJson('coins'), STAKES = [...readJson('stakes'), ...COINS];
/** 夠不夠像；跟第二像的數字差多少才算分得開。實戰一千多張畫面：對的數字差距都在 6 以上，誤差最多 6.9（半像素的位移） */
const LIMIT = { maxErr: 8, minGap: 4 };

/** 底台 @param {Image} im @returns {{base:number, perTai:number}|null} */
export function readStakes(im) {
  // 從右邊數：最後三個寬字是「局」「底」「台」（前面的「東風X」有的字會斷成兩段，不從左邊數）
  const gs = segments(im, layout.stakes, white), wides = gs.flatMap((g, i) => (wide(g) && g.a < layout.stakes.wideBefore ? [i] : []));
  if (wides.length < 3) return null;
  const [w1, w2, w3] = wides.slice(-3);
  const nums = [[w1, w2], [w2, w3]].map(([p, q]) => {
    const ds = gs.slice(p + 1, q);
    if (!ds.length || ds.length > 5 || !ds.every(digitLike) || ds.some((d, k) => k > 0 && d.a - ds[k - 1].b > 6)) return null;
    const s = readDigits(im, ds, shade, STAKES, LIMIT);
    return s == null || (s.length > 1 && s[0] === '0') ? null : Number(s);
  });
  return nums[0] == null || nums[1] == null ? null : { base: nums[0], perTai: nums[1] };
}

/** 寄幣：底台文字之後、隔一大段空白的第一個寬字是幣圖示，它到下一個寬字之間的數字 @param {Image} im @returns {number|null} */
export function readCoins(im) {
  const gs = segments(im, layout.coins, white), start = gs.findIndex((g, i) => i > 0 && wide(g) && g.a - gs[i - 1].b > 40);
  if (start < 0) return null;
  /** @type {Segment[]} */
  const ds = [];
  for (let k = start + 1; k < gs.length && !wide(gs[k]); k++) {
    if (comma(gs[k])) continue;
    if (!digitLike(gs[k])) return null;
    ds.push(gs[k]);
  }
  if (!ds.length || ds.length > 7) return null;
  const s = readDigits(im, ds, shade, COINS, LIMIT);
  return s == null ? null : Number(s);
}

const ink = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.min(r, g, b) > 190;
/** @typedef {{x:number, y:number, w:number, h:number, templates:Record<string, (string|number)[]>}} WindSpot */
/** @type {Map<string, Mask>|null} */
let winds = null;

/** 四個風的字形（圈風、門風兩處切下來的都拿來比）：樣板位置在附近挑筆畫最多的那格 */
function windMasks() {
  if (winds) return winds;
  winds = new Map();
  for (const spot of [layout.roundWind, layout.seatWind]) for (const [wind, [name, x, y]] of Object.entries(spot.templates)) {
    const im = glyph(String(name));
    /** @type {Mask|null} */
    let best = null;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const m = maskOf(im, Number(x) + dx, Number(y) + dy, spot.w, spot.h, ink); if (!best || m.n > best.n) best = m; }
    if (best) winds.set(`${wind}:${name}`, best);
  }
  return winds;
}

/** @param {Image} im @param {WindSpot} spot @returns {{wind:string, score:number}|null} */
function readWind(im, { x, y }) {
  /** @type {{wind:string, score:number}|null} */
  let best = null;
  for (const [key, m] of windMasks()) { const { j } = findMask(im, m, ink, [x - 4, x + 4], [y - 4, y + 4]); if (j > (best?.score ?? 0)) best = { wind: key[0], score: j }; }
  return best && best.score > 0.6 ? best : null;
}

/** 圈風 @param {Image} im */
export const readRoundWind = (im) => readWind(im, layout.roundWind);
/** 自己的門風 @param {Image} im */
export const readSeatWind = (im) => readWind(im, layout.seatWind);

/** 自己的門風 → 莊家在哪一家：門風東＝自己是莊；南＝上家… @param {string|null|undefined} wind @returns {number|null} */
export function dealerFromSeatWind(wind) {
  const w = wind ? '東南西北'.indexOf(wind) : -1;
  return w < 0 ? null : (4 - w) % 4;
}
