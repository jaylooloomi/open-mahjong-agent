// @ts-check
/** 不在牌桌上時：廣告的關閉鈕、「放棄優惠？」確認框、大廳、選底台清單、結算的「再玩一局」。 */
import { hit } from '../../../src/vision/color.js';
import { dot, findMask, maskOf, readDigits, segments, unit } from '../../../src/vision/glyph.js';
import { glyph, picture, readJson } from '../assets.js';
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

const rowInk = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 200 && g > 190 && b < 120;
/** 黃字在紅底上：看綠色有多亮（邊緣算一部分） */
const rowShade = (/** @type {number} */ r, /** @type {number} */ g) => Math.max(0, Math.min(1, (g - 60) / 170));
const ROWS = readJson('rows');
/** 同一個數字最多差 2.6，別的數字至少差 11 */
const ROW_LIMIT = { maxErr: 5, minGap: 4 };

/**
 * 選底台清單裡每一列的「N 底 M 台」（列數、位置會變，也能捲動）：把黃色的數字真的讀出來。
 * 不能整列比像不像：「120 底 60 台」跟「100 底 50 台」很像，曾經因此進錯桌。有一個數字讀不出來，那一列就不算。
 * @param {Image} im @returns {{x:number, y:number, score:number, stakes:{base:number, perTai:number}}[]}
 */
export function stakesRows(im) {
  const { x: [x0, mid, x1], y: [top, bottom], h: [min, max], click } = layout.lobby.row;
  const number = (/** @type {number} */ from, /** @type {number} */ to, /** @type {number} */ y0, /** @type {number} */ y1) => {
    const ds = segments(im, { x0: from, x1: to, y0, y1 }, rowInk);
    if (!ds.length || ds.length > 5 || ds.some((d, k) => d.h < min || (k > 0 && d.a - ds[k - 1].b > 6))) return null;
    const s = readDigits(im, ds, rowShade, ROWS, ROW_LIMIT);
    return s == null || s[0] === '0' ? null : Number(s);
  };
  const out = [];
  let a = -1;
  for (let y = top; y < bottom; y++) {
    let ink = false;
    for (let x = x0; x < x1 && !ink; x++) ink = hit(im, x, y, rowInk);
    if (ink) { if (a < 0) a = y; continue; }
    if (a > top && y - a >= min && y - a <= max) {
      const base = number(x0, mid, a, y), perTai = base == null ? null : number(mid, x1, a, y);
      if (base != null && perTai != null) out.push({ x: click, y: Math.round((a + y - 1) / 2), score: 1, stakes: { base, perTai } });
    }
    a = -1;
  }
  return out;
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
