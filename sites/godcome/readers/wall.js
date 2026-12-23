// @ts-check
/** 牌牆剩幾張：上方中間偏右深色框裡的青色數字。 */
import { hit } from '../../../src/vision/color.js';
import { readDigits, segments } from '../../../src/vision/glyph.js';
import { readJson } from '../assets.js';
import { layout } from '../layout.js';

const L = layout.wall, DIGITS = readJson('digits');
const cyan = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => g > 160 && b > 160 && r < 140 && g - r > 70;
const dark = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r + g + b < 200;

/** @param {import('../../../src/vision/color.js').Image} im @returns {number|null} */
export function readWall(im) {
  // 圖示和數字之間要是暗的（真的是那個深色框）
  let n = 0;
  for (let y = L.dark.y0; y < L.dark.y1; y += L.dark.step) for (const x of L.dark.xs) if (hit(im, x, y, dark)) n++;
  if (n < 14) return null;
  const gs = segments(im, L.digits, cyan).filter((g) => g.h >= 15);
  if (!gs.length || gs.length > 3) return null;
  // 數字是置中的：兩位數只露出一個字時，那個字會偏 7 像素以上，不能當成個位數
  if (Math.abs((gs[0].a + gs[gs.length - 1].b) / 2 - L.midX) > 2) return null;
  if (gs.some((g, k) => g.h > 25 || g.w > 19 || (k > 0 && g.a - gs[k - 1].b > 8))) return null;
  const s = readDigits(im, gs, cyan, DIGITS, { maxErr: 8, minGap: 0.5 });
  return s == null ? null : Number(s);
}
