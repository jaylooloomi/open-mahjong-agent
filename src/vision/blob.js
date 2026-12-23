// @ts-check
/** 找一團同色的東西、一排同色的框、圓圈外框。顏色由呼叫的人給，不寫死位置。純函式。 */

/** @typedef {import('./color.js').Image} Image */
/** @typedef {import('./color.js').Test} Test */

/**
 * 範圍裡最密的一團（避免兩團平均到中間）。少於 min 個取樣點就當作沒有。
 * @param {Image} im @param {Test} on @param {{y0:number, y1:number, step?:number, cell?:number, min?:number}} o
 * @returns {{x:number, y:number, n:number}|null}
 */
export function densestBlob(im, on, { y0, y1, step = 2, cell = 40, min = 250 }) {
  const W = im.width, bottom = Math.min(y1, im.height);
  /** @type {Map<number, number>} */
  const cols = new Map();
  let total = 0;
  const scan = (/** @type {number} */ x0, /** @type {number} */ x1, /** @type {(x:number, y:number) => void} */ f) => {
    for (let y = y0; y < bottom; y += step) for (let x = x0; x < x1; x += step) { const i = 4 * (y * W + x); if (on(im.data[i], im.data[i + 1], im.data[i + 2])) f(x, y); }
  };
  scan(0, W, (x) => { total++; const c = Math.floor(x / cell); cols.set(c, (cols.get(c) ?? 0) + 1); });
  if (total < min) return null;
  /** @type {[number, number]|null} */
  let best = null;
  for (const e of cols) if (!best || e[1] > best[1]) best = e;
  if (!best) return null;
  let n = 0, sx = 0, sy = 0;
  scan(Math.max(0, (best[0] - 2) * cell), Math.min(W, (best[0] + 3) * cell), (x, y) => { n++; sx += x; sy += y; });
  return { x: Math.round(sx / n), y: Math.round(sy / n), n };
}

/**
 * 一條橫線上每一段同色的 [起點, 終點（不含）]。
 * @param {Image} im @param {number} y @param {Test} on @param {number} [x0] @param {number} [x1] @returns {[number, number][]}
 */
export function rowRuns(im, y, on, x0 = 0, x1 = im.width) {
  /** @type {[number, number][]} */
  const out = [];
  let a = -1;
  for (let x = x0; x <= x1; x++) {
    const i = 4 * (y * im.width + x);
    const o = x < x1 && on(im.data[i], im.data[i + 1], im.data[i + 2]);
    if (o && a < 0) a = x;
    if (!o && a >= 0) { out.push([a, x]); a = -1; }
  }
  return out;
}

/**
 * 圓圈外框：outer 半徑上有框的顏色、inner 半徑上是圓底的顏色，兩者都要。回比較少的那個的比例（0～1）。
 * @param {Image} im @param {number} cx @param {number} cy
 * @param {{outer:number[], inner:number, points?:number, rim:Test, base:Test}} o
 */
export function ringScore(im, cx, cy, { outer, inner, points = 32, rim, base }) {
  const W = im.width, H = im.height;
  const test = (/** @type {number} */ r, /** @type {number} */ a, /** @type {Test} */ on) => {
    const x = Math.round(cx + r * Math.cos((a * 2 * Math.PI) / points)), y = Math.round(cy + r * Math.sin((a * 2 * Math.PI) / points));
    if (x < 0 || y < 0 || x >= W || y >= H) return false;
    const i = 4 * (y * W + x);
    return on(im.data[i], im.data[i + 1], im.data[i + 2]);
  };
  let g = 0, d = 0;
  for (let a = 0; a < points; a++) {
    if (outer.some((r) => test(r, a, rim))) g++;
    if (test(inner, a, base)) d++;
  }
  return Math.min(g, d) / points;
}

/**
 * 圓周上有多少比例是框的顏色（好幾個半徑一起算）。
 * @param {Image} im @param {number} cx @param {number} cy @param {{radii:number[], points:number, rim:Test}} o
 */
export function rimShare(im, cx, cy, { radii, points, rim }) {
  let g = 0;
  for (let a = 0; a < points; a++) for (const r of radii) {
    const x = Math.round(cx + r * Math.cos((a * 2 * Math.PI) / points)), y = Math.round(cy + r * Math.sin((a * 2 * Math.PI) / points));
    const i = 4 * (y * im.width + x);
    if (rim(im.data[i], im.data[i + 1], im.data[i + 2])) g++;
  }
  return g / (points * radii.length);
}
