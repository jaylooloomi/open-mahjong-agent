// @ts-check
/** 莊家與連莊數：紅色「莊」方塊（四家各有固定位置），旁邊黃字「X2」＝連 2 莊（連莊才有）。 */
import { hit } from '../../../src/vision/color.js';
import { digitCells, dot, readDigits, unit } from '../../../src/vision/glyph.js';
import { picture, readJson } from '../assets.js';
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
function findDealer(im) {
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
/** 連莊數字的字形：真的看過的只有 1、2（同一個字差半像素會長得不一樣，看過的樣子都留） @type {[string, string[]][]} */
const SHAPES = [
  ['1', ['..##..', '####..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '#######']],
  ['1', ['.###..', '####..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '######']],
  ['2', ['.#####.', '##..###', '.....##', '.....##', '.....##', '.....##', '....##.', '...###.', '...##..', '..##...', '.##.###', '.#######']],
  ['2', ['####..', '...##.', '....##', '....##', '....##', '...##.', '...##.', '..##..', '.##...', '##....', '##.###', '######']],
  ['2', ['######.', '#...###', '.....##', '.....##', '.....##', '....##.', '....##.', '...##..', '..##...', '.##....', '#######', '#######']],
  ['2', ['.####..', '#...##.', '.....##', '.....##', '.....##', '....##.', '....##.', '...##..', '..##...', '.##....', '###.###', '#######']],
];
/** 墨點圖 → 跟畫面上的字一樣縮成小格 @param {string[]} rows */
function cellsOf(rows) {
  const width = Math.max(...rows.map((r) => r.length)), height = rows.length, data = new Uint8Array(4 * width * height);
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') data[4 * (y * width + x)] = 1; }));
  return digitCells({ width, height, data }, { a: 0, b: width - 1, y0: 0, y1: height - 1, w: width, h: height }, (r) => r);
}
/** 寄幣的數字是同一種字型：拿來當對手，3、7 才不會因為只能選 1、2 就變成 2 */
const DIGITS = [...SHAPES.map(([d, rows]) => ({ d, v: cellsOf(rows) })), ...readJson('coins')];
/**
 * 量過 3,539 張有 X 的畫面：看得到整個字的誤差最多 11、跟第二像的差 16 以上；被切掉一截的大多誤差 22 以上、差不到 5，
 * 最難分的是「1」右邊蓋掉 3 像素：像 3，誤差 16.7、差 7.1。
 * 用八種粗體字型畫 0～9 共 720 個，沒有一個讀錯（舊的比法把 7 的 42/72、3 的 27/72 讀成 2）。
 */
const LIMIT = { maxErr: 18, minGap: 8 };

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

/** X 後面的數字；看不清、分不出來回 null @param {Image} im @param {number} x0 @param {number} y0 @returns {number|null} */
function streakDigit(im, x0, y0) {
  const { x: [xa, xb], y: [ya, yb] } = L.streak.digit;
  let a = Infinity, b = -1, top = Infinity, bottom = -1;
  for (let y = y0 + ya; y <= y0 + yb; y++) for (let x = x0 + xa; x <= x0 + xb; x++) if (hit(im, x, y, yellow)) { a = Math.min(a, x); b = Math.max(b, x); top = Math.min(top, y); bottom = Math.max(bottom, y); }
  const w = b - a + 1, h = bottom - top + 1;
  if (b < 0 || h > 15 || h < 9) return null;
  const s = readDigits(im, [{ a, b, y0: top, y1: bottom, w, h }], yellow, DIGITS, LIMIT);
  // 沒連莊就沒有 X：0 一定是看錯
  return Number(s) || null;
}

/** @param {Image} im @returns {{seat:number, streak:number|null, score:number}|null} streak：0 沒連莊；null 有 X 但數字看不清 */
export function readDealer(im) {
  const d = findDealer(im);
  return d && { seat: d.seat, streak: hasX(im, d.x, d.y) ? streakDigit(im, d.x, d.y) : 0, score: d.score };
}
