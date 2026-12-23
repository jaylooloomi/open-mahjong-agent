// @ts-check
/** 測試用的小畫布：一塊純色底，畫方塊、畫點陣字。 */

/** @param {number} width @param {number} height @param {number[]} [bg] */
export function canvas(width, height, bg = [0, 0, 0]) {
  const data = new Uint8Array(width * height * 4);
  const im = { width, height, data };
  const set = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number[]} */ c) => { if (x < 0 || y < 0 || x >= width || y >= height) return; const i = 4 * (y * width + x); data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255; };
  const rect = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w, /** @type {number} */ h, /** @type {number[]} */ c) => { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) set(xx, yy, c); };
  rect(0, 0, width, height, bg);
  /** 點陣字：'#' 畫成 k×k 的方塊 */
  const text = (/** @type {number} */ x, /** @type {number} */ y, /** @type {string[]} */ rows, /** @type {number[]} */ c, k = 1) => rows.forEach((r, j) => [...r].forEach((ch, i) => { if (ch === '#') rect(x + i * k, y + j * k, k, k, c); }));
  const disc = (/** @type {number} */ cx, /** @type {number} */ cy, /** @type {number} */ r0, /** @type {number} */ r1, /** @type {number[]} */ c) => { for (let y = cy - r1; y <= cy + r1; y++) for (let x = cx - r1; x <= cx + r1; x++) { const d = Math.hypot(x - cx, y - cy); if (d >= r0 && d <= r1) set(x, y, c); } };
  return { im, set, rect, text, disc };
}
export const WHITE = [255, 255, 255];
