// @ts-check
/** 頭上的「聽」標記：只比亮度（深色字配淺色底），不看顏色。 */
import { dot, unit } from '../../../src/vision/glyph.js';
import { glyph } from '../assets.js';
import { layout } from '../layout.js';
import { isBare } from './bare.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
const { w: W, h: H, seats, own, bare, bob: [up, down] } = layout.badges;
/** 量過 13,520 張牌桌：整個看得到的 99% 在 0.8 以上，被貼圖、放大圈蓋住一部分或還在滑進來的 0.3～0.7，沒報聽的最高 0.27（自己那格 0.33） */
const READY = 0.7, PART = 0.3;

/** @param {Image} im @param {number} x0 @param {number} y0 */
function patch(im, x0, y0) {
  const v = new Float32Array(W * H);
  let k = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 4 * ((y0 + y) * im.width + x0 + x); v[k++] = im.data[i] + im.data[i + 1] + im.data[i + 2]; }
  return unit(v);
}
/** @type {Float32Array[]|null} */
let templates = null;

/** 每家的分數 [自己, 下家, 對家, 上家] @param {Image} im @returns {number[]} */
export function badgeScores(im) {
  const spots = Object.entries(seats);
  templates ??= spots.map(([seat, [x, y]]) => patch(glyph(`badge${seat}`), x - W / 2, y - H / 2));
  const out = [0, 0, 0, 0];
  for (const [seat, [cx, cy]] of /** @type {[string, number[]][]} */ ([['0', own], ...spots])) {
    let best = -1;
    for (let dy = up; dy <= down; dy += 2) for (let dx = -6; dx <= 6; dx += 2) { const v = patch(im, cx - W / 2 + dx, cy - H / 2 + dy); for (const t of templates) best = Math.max(best, dot(v, t)); }
    out[Number(seat)] = +best.toFixed(2);
  }
  return out;
}

/** 哪幾家報聽了。只看得到一部分是 null。自己的標記在胡鈕底下：看不到標記、也看不到桌面時是被蓋住了，也是 null @param {Image} im @param {number[]} scores badgeScores 的結果 @returns {(boolean|null)[]} */
export const readyFrom = (im, scores) => scores.map((s, seat) => s > READY || (s >= PART || (seat === 0 && !isBare(im, bare)) ? null : false));
