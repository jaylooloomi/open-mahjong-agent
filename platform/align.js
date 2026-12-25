// @ts-check
/**
 * 遊戲畫面在視窗裡的高低：瀏覽器有沒有書籤列，畫面會整個上下移（實測差 17 像素）。
 * 認牌、按鈕的座標是照固定位置量的，所以截圖先移回那個位置，點的時候再換算回去。
 */
/** @typedef {import('../src/vision/color.js').Image} Image */
/** @typedef {{top:number, bottom:number, gray:number}} Canvas  畫面上緣、下緣（不含）應該在哪；gray：上下留白的灰色 */

/** 最多差多少還算同一種排法、上下留白至少多高 */
const MOST = 60, BAND = 12;

/** 畫面要往下移幾像素才會回到該在的位置；看不出來回 null @param {Image} im @param {Canvas} c @returns {number|null} */
export function canvasShift(im, { top, bottom, gray }) {
  const flat = (/** @type {number} */ y) => {
    if (y < 0 || y >= im.height) return false;
    for (const f of [0.006, 0.28, 0.5, 0.72, 0.99]) { const i = 4 * (y * im.width + Math.floor(f * im.width)); if ([0, 1, 2].some((k) => Math.abs(im.data[i + k] - gray) > 1)) return false; }
    return true;
  };
  const band = (/** @type {number} */ y, /** @type {number} */ way) => { for (let k = 0; k < BAND; k++) if (!flat(y + way * k)) return false; return true; };
  // 上緣上面一整段留白、下緣下面也是，兩邊差的一樣多才算
  for (let d = 0; d <= MOST; d++) for (const dy of d ? [d, -d] : [0]) {
    if (!flat(top - dy) && band(top - dy - 1, -1) && !flat(bottom - 1 - dy) && band(bottom - dy, 1)) return dy;
  }
  return null;
}

/** 整張往下移 dy（負的往上），原地改 @param {Image} im @param {number} dy */
export function shiftDown(im, dy) {
  const row = 4 * im.width;
  if (dy > 0) im.data.copyWithin(dy * row, 0, (im.height - dy) * row);
  else if (dy < 0) im.data.copyWithin(0, -dy * row);
  return im;
}
