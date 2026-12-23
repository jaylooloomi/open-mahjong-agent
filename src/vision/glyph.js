// @ts-check
/**
 * 讀字：切字、數字比對、字形遮罩比對、亮度樣板比對。
 * 所有網站的讀字都用這一份，網站只給「看哪一塊、什麼顏色算字、樣板」。純函式，不讀檔。
 */

/** @typedef {import('./color.js').Image} Image */
/** @typedef {import('./color.js').Test} Test */
/** @typedef {{x0:number, x1:number, y0:number, y1:number}} Region  x1、y1 不含 */
/** @typedef {{a:number, b:number, y0:number, y1:number, w:number, h:number}} Segment  一個字的外框（a～b、y0～y1 都含） */
/** @typedef {{d:string, v:number[]}} DigitTemplate */
/** @typedef {{w:number, h:number, m:Uint8Array, n:number}} Mask */
/** @typedef {[from:number, to:number, step?:number]} Range  to 含 */

/** 數字字形縮成幾格 */
export const DIGIT_GRID = Object.freeze({ w: 8, h: 12 });

/** 由左到右切字：連續有字的直行算一個字 @param {Image} im @param {Region} r @param {Test} on @returns {Segment[]} */
export function segments(im, { x0, x1, y0, y1 }, on) {
  /** @type {Segment[]} */
  const out = [];
  let a = -1, top = 0, bottom = 0;
  for (let x = x0; x <= x1; x++) {
    let first = -1, last = -1;
    if (x < x1) for (let y = y0; y < y1; y++) { const i = 4 * (y * im.width + x); if (on(im.data[i], im.data[i + 1], im.data[i + 2])) { if (first < 0) first = y; last = y; } }
    if (first >= 0) {
      if (a < 0) { a = x; top = first; bottom = last; } else { top = Math.min(top, first); bottom = Math.max(bottom, last); }
    } else if (a >= 0) {
      out.push({ a, b: x - 1, y0: top, y1: bottom, w: x - a, h: bottom - top + 1 });
      a = -1;
    }
  }
  return out;
}

/**
 * 把一個字縮成 8×12 格，每格是裡面像素的平均。
 * @param {Image} im @param {Segment} s @param {(r:number, g:number, b:number) => number|boolean} value 一個像素算多少（0～1）
 * @returns {number[]}
 */
export function digitCells(im, s, value) {
  const { w: GW, h: GH } = DIGIT_GRID, out = [];
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const x0 = s.a + Math.floor((i * s.w) / GW), x1 = Math.max(s.a + Math.floor(((i + 1) * s.w) / GW), x0 + 1);
    const y0 = s.y0 + Math.floor((j * s.h) / GH), y1 = Math.max(s.y0 + Math.floor(((j + 1) * s.h) / GH), y0 + 1);
    let c = 0, n = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const p = 4 * (y * im.width + x); n++; c += Number(value(im.data[p], im.data[p + 1], im.data[p + 2])); }
    out.push(c / n);
  }
  return out;
}

/**
 * 最像的數字。err：誤差平方和；gap：第二像的「別的數字」差多少（太小就是分不出來）。
 * @param {number[]} v @param {DigitTemplate[]} templates @returns {{d:string|null, err:number, gap:number}}
 */
export function nearestDigit(v, templates) {
  /** @type {Map<string, number>} */
  const by = new Map();
  let d = null, err = Infinity;
  for (const t of templates) {
    let e = 0;
    for (let q = 0; q < v.length; q++) e += (v[q] - t.v[q]) ** 2;
    if (e < (by.get(t.d) ?? Infinity)) by.set(t.d, e);
    if (e < err) { err = e; d = t.d; }
  }
  let second = Infinity;
  for (const [k, e] of by) if (k !== d && e < second) second = e;
  return { d, err, gap: second - err };
}

/**
 * 一串數字。有一個字不夠像、或跟別的數字分不出來，就整串不算（回 null），不猜。
 * @param {Image} im @param {Segment[]} segs @param {(r:number, g:number, b:number) => number|boolean} value
 * @param {DigitTemplate[]} templates @param {{maxErr:number, minGap:number}} o
 */
export function readDigits(im, segs, value, templates, { maxErr, minGap }) {
  let s = '';
  for (const g of segs) {
    const r = nearestDigit(digitCells(im, g, value), templates);
    if (r.d == null || r.err > maxErr || r.gap < minGap) return null;
    s += r.d;
  }
  return s || null;
}

/** 一塊畫面裡符合條件的像素（畫面外的當作不符合） @param {Image} im @param {number} x0 @param {number} y0 @param {number} w @param {number} h @param {Test} on @returns {Mask} */
export function maskOf(im, x0, y0, w, h, on) {
  const m = new Uint8Array(w * h);
  let n = 0;
  for (let y = Math.max(0, -y0); y < h && y0 + y < im.height; y++) {
    for (let x = Math.max(0, -x0); x < w && x0 + x < im.width; x++) {
      const i = 4 * ((y0 + y) * im.width + x0 + x);
      if (on(im.data[i], im.data[i + 1], im.data[i + 2])) { m[y * w + x] = 1; n++; }
    }
  }
  return { w, h, m, n };
}

/**
 * 在一個範圍裡找字形：回最像的位置與分數 j（重疊 ÷ 聯集，1＝一模一樣）。best 可以接著上一次的結果繼續找。
 * @param {Image} im @param {Mask} tpl @param {Test} on @param {Range} xs @param {Range} ys
 * @param {{j:number, x:number, y:number}} [best]
 */
export function findMask(im, tpl, on, [xa, xb, sx = 1], [ya, yb, sy = 1], best = { j: 0, x: 0, y: 0 }) {
  if (xb < xa || yb < ya) return best;
  const area = maskOf(im, xa, ya, xb - xa + tpl.w, yb - ya + tpl.h, on), A = area.m, W = area.w, t = tpl.m;
  for (let y = ya; y <= yb; y += sy) for (let x = xa; x <= xb; x += sx) {
    let both = 0, n = 0;
    for (let v = 0; v < tpl.h; v++) {
      const o = (y - ya + v) * W + x - xa, k = v * tpl.w;
      for (let u = 0; u < tpl.w; u++) { const a = A[o + u]; n += a; both += a & t[k + u]; }
    }
    const any = n + tpl.n - both, j = any ? both / any : 0;
    if (j > best.j) best = { j, x, y };
  }
  return best;
}

/** 減平均、長度變 1（就地改）；兩個這樣的向量內積就是相關係數 @template {Float32Array|Float64Array} T @param {T} v @returns {T} */
export function unit(v) {
  let m = 0;
  for (const x of v) m += x;
  m /= v.length;
  let s = 0;
  for (let i = 0; i < v.length; i++) { v[i] -= m; s += v[i] * v[i]; }
  s = Math.sqrt(s) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= s;
  return v;
}

/** @param {ArrayLike<number>} a @param {ArrayLike<number>} b */
export function dot(a, b) {
  let d = 0;
  for (let i = 0; i < a.length; i++) d += a[i] * b[i];
  return d;
}
