// @ts-check
/** 不在牌桌上時：廣告的關閉鈕、「放棄優惠？」確認框、大廳、選底台清單、結算的「再玩一局」。 */
import { hit } from '../../../src/vision/color.js';
import { dot, findMask, maskOf, unit } from '../../../src/vision/glyph.js';
import { glyph, picture } from '../assets.js';
import { layout } from '../layout.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {{x:number, y:number, what:string, avoid?:{x:number, y:number}}} Spot  avoid：旁邊絕不能按的鈕 */
/** @typedef {import('../../../src/vision/glyph.js').Range} Range */

const white = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 215 && g > 215 && b > 215;
const dark = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r < 90 && g < 90 && b < 90;
const yellow = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 200 && g > 160 && b < 90;
/** 鮮豔的按鈕色 */
const vivid = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.max(r, g, b) - Math.min(r, g, b) > 90 && Math.max(r, g, b) > 170;

/**
 * 「放棄優惠？」：中間左右並排、一樣大的兩顆鈕 → 一律按左邊（確定關閉），絕不按右邊（把握機會）。
 * 單獨一顆大按鈕（儲值、購買、馬上去）不會被當成這種框。
 * @param {Image} im @returns {Spot|null}
 */
export function findConfirmPair(im) {
  const P = layout.close.pair, [y0, y1, step] = P.y;
  const longest = (/** @type {number} */ y, /** @type {number[]} */ [x0, x1]) => {
    let len = 0, cur = 0, a = 0, start = 0;
    for (let x = x0; x < x1; x++) { if (!hit(im, x, y, vivid)) { cur = 0; continue; } if (!cur) a = x; if (++cur > len) { len = cur; start = a; } }
    return { len, mid: start + (len >> 1) };
  };
  for (let y = y0; y <= y1; y += step) {
    const a = longest(y, P.left), b = longest(y, P.right), sized = (/** @type {number} */ n) => n > P.width[0] && n < P.width[1];
    if (!sized(a.len) || !sized(b.len) || Math.abs(a.len - b.len) >= 0.3 * a.len || a.mid + (a.len >> 1) >= P.leftEnd) continue;
    let gap = false;
    for (let x = P.gap[0]; x < P.gap[1] && !gap; x++) gap = hit(im, x, y, vivid);
    // 按鈕只有 50 像素高：再上去、再下來就不是按鈕色了（大廳的遊戲卡片很高，會被排除）
    if (gap || [a.mid, b.mid].some((x) => hit(im, x, y + P.above, vivid) || hit(im, x, y + P.below, vivid))) continue;
    return { x: a.mid, y: y + P.dy, what: '確認框按左邊（確定關閉）', avoid: { x: b.mid, y: y + P.dy } };
  }
  return null;
}

/** 廣告的關閉鈕：右上角的 X（白 X，或黃底黑 X） @param {Image} im @returns {Spot|null} */
export function findCloseX(im) {
  const C = layout.close;
  for (let y = C.y[0]; y <= C.y[1]; y++) for (let x = C.x[0]; x <= C.x[1]; x++) {
    const cross = (/** @type {number[]} */ ds, /** @type {import('../../../src/vision/color.js').Test} */ test) => ds.every((d) => hit(im, x + d, y + d, test) && hit(im, x + d, y - d, test));
    const beside = (/** @type {import('../../../src/vision/color.js').Test} */ test) => C.white.reduce((n, d) => n + Number(hit(im, x + d, y, test)) + Number(hit(im, x, y + d, test)), 0);
    if (cross(C.white, white) && beside(white) <= 2) return { x, y, what: '關閉廣告（白 X）' };
    if (cross(C.dark, dark) && beside(yellow) >= 6) return { x, y, what: '關閉廣告（黃底 X）' };
  }
  return null;
}

/** 能關掉的廣告或確認框 @param {Image} im */
export const findClose = (im) => findCloseX(im) ?? findConfirmPair(im);

// ── 大廳、選底台頁：跟存下來的縮圖比 ──────────────────────
/** @param {Image} im @param {{x0:number, y0:number, x1:number, y1:number, step:number}} r */
function thumb(im, { x0, y0, x1, y1, step }) {
  const v = [];
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) { const i = 4 * (y * im.width + x); v.push(im.data[i] + im.data[i + 1] + im.data[i + 2]); }
  return unit(Float64Array.from(v));
}
/** @type {Map<string, Float64Array>} */
const thumbs = new Map();
/** 樣板已經是縮圖：整張讀 @param {string} name */
function template(name) {
  let v = thumbs.get(name);
  if (!v) { const im = picture(name); thumbs.set(name, (v = thumb(im, { x0: 0, y0: 0, x1: im.width, y1: im.height, step: 1 }))); }
  return v;
}
/** 像不像大廳 @param {Image} im */
export const lobbyScore = (im) => dot(thumb(im, layout.lobby.thumb), template('lobby'));
/** 像不像「自選底台」頁 @param {Image} im */
export const pickScore = (im) => dot(thumb(im, layout.lobby.thumb), template('pick'));

const bright = (/** @type {number} */ r, /** @type {number} */ g) => r > 200 && g > 190;
/** @type {import('../../../src/vision/glyph.js').Mask|null} */
let row = null;
/**
 * 「100 底 50 台」那一列（位置會變、清單會捲動）：用那一列的字形整個清單上下掃。找不到就不點。
 * @param {Image} im @returns {{j:number, x:number, y:number}} 左上角
 */
export function stakesRowScore(im) {
  const { w, h, at: [ax, ay], dx, y } = layout.lobby.row;
  row ??= maskOf(glyph('row100x50'), ax, ay, w, h, bright);
  // 上下要逐像素找：字是橫的，差 1 像素分數就從 0.95 掉到 0.69，跟別列（300 底 100 台 0.67）分不開
  const b = findMask(im, row, bright, [ax + dx[0], ax + dx[1], dx[2]], /** @type {Range} */ (/** @type {unknown} */ (y)));
  return findMask(im, row, bright, [b.x - dx[2], b.x + dx[2]], [b.y - 1, b.y + 1], b);
}
/** 那一列要多像：是的 0.95，別列最高 0.67 */
const ROW = 0.8;
/** 要點的地方；不夠像回 null @param {Image} im @returns {{x:number, y:number, score:number}|null} */
export function findStakesRow(im) {
  const b = stakesRowScore(im), [cx, cy] = layout.lobby.row.click;
  return b.j > ROW ? { x: b.x + cx, y: b.y + cy, score: b.j } : null;
}

// ── 結算：「再玩一局」────────────────────────────────
const blackInk = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.max(r, g, b) < 90;
/** @type {import('../../../src/vision/glyph.js').Mask|null} */
let again = null;
/** 位置會變（多了「玩大局」就往左移）：整條底部粗掃，再在最像的附近細掃 @param {Image} im @returns {{j:number, x:number, y:number}} 左上角 */
export function againScore(im) {
  const { w, h, at: [ax, ay], x, y } = layout.again;
  again ??= maskOf(glyph('again'), ax, ay, w, h, blackInk);
  const b = findMask(im, again, blackInk, /** @type {Range} */ (/** @type {unknown} */ (x)), /** @type {Range} */ (/** @type {unknown} */ (y)));
  return findMask(im, again, blackInk, [b.x - 4, b.x + 4], [b.y - 4, b.y + 4], b);
}
/** @param {Image} im @returns {{x:number, y:number, score:number}|null} 中心 */
export function findAgain(im) {
  const b = againScore(im);
  return b.j > 0.55 ? { x: b.x + layout.again.w / 2, y: b.y + layout.again.h / 2, score: b.j } : null;
}
