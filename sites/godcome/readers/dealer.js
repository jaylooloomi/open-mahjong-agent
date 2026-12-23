// @ts-check
/** 莊家與連莊數：紅色「莊」方塊（四家各有固定位置），旁邊黃字「X2」＝連 2 莊（連莊才有）。 */
import { hit } from '../../../src/vision/color.js';
import { dot, unit } from '../../../src/vision/glyph.js';
import { picture } from '../assets.js';
import { layout } from '../layout.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
const L = layout.dealer, { w: HW, h: HH } = L.diamond;
/** 方塊中央的菱形，不吃到桌面顏色 @type {[number, number][]} */
const DIAMOND = [];
for (let dy = -HH; dy <= HH; dy++) for (let dx = -HW; dx <= HW; dx++) if (Math.abs(dx) / HW + Math.abs(dy) / HH <= 1) DIAMOND.push([dx, dy]);

/** @param {Image} im @param {number} cx @param {number} cy */
function patch(im, cx, cy) {
  const v = new Float32Array(DIAMOND.length * 3);
  let k = 0;
  for (const [dx, dy] of DIAMOND) { const i = 4 * ((cy + dy) * im.width + cx + dx); v[k++] = im.data[i]; v[k++] = im.data[i + 1]; v[k++] = im.data[i + 2]; }
  return unit(v);
}
/** @type {Float32Array|null} */
let template = null;

/** 「莊」方塊在哪一家 @param {Image} im @returns {{seat:number, score:number, x:number, y:number}|null} */
export function findDealer(im) {
  template ??= patch(picture('dealer'), L.template[0], L.template[1]);
  const t = template, score = (/** @type {number} */ x, /** @type {number} */ y) => dot(patch(im, x, y), t);
  let best = { seat: 0, score: -2, x: 0, y: 0 };
  L.anchors.forEach(([ax, ay], seat) => {
    for (let dy = -4; dy <= 4; dy += 2) for (let dx = -4; dx <= 4; dx += 2) { const x = ax + dx, y = ay + dy, s = score(x, y); if (s > best.score) best = { seat, score: s, x, y }; }
  });
  if (best.score < 0.8) return null;
  // 細調：每找到更像的就以它為中心繼續
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = best.x + dx, y = best.y + dy, s = score(x, y); if (s > best.score) best = { ...best, score: s, x, y }; }
  return best;
}

const yellow = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 35 && g > 0.78 * r && g < 1.05 * r && b < 0.45 * g;
/** 連莊數字的字形（目前只看過 1、2；其他數字認不出來就回 null） @type {Record<string, string[]>} */
const DIGITS = {
  1: ['..##..', '####..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '#######'],
  2: ['.#####.', '##..###', '.....##', '.....##', '.....##', '.....##', '....##.', '...###.', '...##..', '..##...', '.##.###', '.#######'],
};

/** 「X」：兩條斜線都要有 @param {Image} im @param {number} x0 @param {number} y0 */
function hasX(im, x0, y0) {
  const { left, right, y } = L.streak.x;
  let a = 0, b = 0;
  const near = (/** @type {number} */ x, /** @type {number} */ yy) => [-2, -1, 0, 1, 2].some((dx) => hit(im, x + dx, yy, yellow));
  for (let t = 0; t <= 10; t++) {
    if (near(x0 + left + Math.round(t * 0.55), y0 + y + t)) a++;
    if (near(x0 + right - Math.round(t * 0.55), y0 + y + t)) b++;
  }
  return a >= 8 && b >= 6;
}

/** X 後面的數字 @param {Image} im @param {number} x0 @param {number} y0 @returns {number|null} */
function streakDigit(im, x0, y0) {
  const { x: [xa, xb], y: [ya, yb] } = L.streak.digit;
  /** @type {[number, number][]} */
  const pts = [];
  for (let y = y0 + ya; y <= y0 + yb; y++) for (let x = x0 + xa; x <= x0 + xb; x++) if (hit(im, x, y, yellow)) pts.push([x, y]);
  if (pts.length < 8) return null;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), left = Math.min(...xs), top = Math.min(...ys);
  const w = Math.max(...xs) - left + 1, h = Math.max(...ys) - top + 1;
  if (w > 13 || h > 15 || h < 9) return null;
  const ink = new Set(pts.map(([x, y]) => (y - top) * 100 + x - left));
  /** @type {{d:number, s:number}|null} */
  let best = null;
  for (const [d, rows] of Object.entries(DIGITS)) {
    const th = rows.length, tw = Math.max(...rows.map((r) => r.length));
    let both = 0, any = 0;
    for (let y = 0; y < Math.max(th, h); y++) for (let x = 0; x < Math.max(tw, w); x++) {
      const a = y < h && x < w && rows[Math.round((y * th) / h)]?.[Math.round((x * tw) / w)] === '#', b = ink.has(y * 100 + x);
      if (a && b) both++;
      if (a || b) any++;
    }
    const s = both / (any || 1);
    if (!best || s > best.s) best = { d: Number(d), s };
  }
  return best && best.s >= 0.45 ? best.d : null;
}

/** @param {Image} im @returns {{seat:number, streak:number|null, score:number}|null} streak：0 沒連莊；null 有 X 但數字看不清 */
export function readDealer(im) {
  const d = findDealer(im);
  return d && { seat: d.seat, streak: hasX(im, d.x, d.y) ? streakDigit(im, d.x, d.y) : 0, score: d.score };
}
