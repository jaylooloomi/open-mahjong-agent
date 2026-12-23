// @ts-check
/** 別家頭上的「聽」標記：只比亮度（深色字配淺色底），不看顏色。 */
import { dot, unit } from '../../../src/vision/glyph.js';
import { glyph } from '../assets.js';
import { layout } from '../layout.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
const { w: W, h: H, seats, own } = layout.badges;
const READY = 0.7;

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
    for (let dy = -6; dy <= 6; dy += 2) for (let dx = -6; dx <= 6; dx += 2) { const v = patch(im, cx - W / 2 + dx, cy - H / 2 + dy); for (const t of templates) best = Math.max(best, dot(v, t)); }
    out[Number(seat)] = +best.toFixed(2);
  }
  return out;
}

/** 哪幾家報聽了 @param {number[]} scores badgeScores 的結果 */
export const readyFrom = (scores) => scores.map((s) => s > READY);
