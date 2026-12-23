// @ts-check
/** 顏色判斷的小工具。純函式，不知道是哪個網站；顏色門檻由呼叫的人給。 */

/** @typedef {{width:number, height:number, data:Uint8Array|Uint8ClampedArray}} Image */
/** @typedef {[number, number, number]} RGB */
/** @typedef {(r:number, g:number, b:number) => boolean} Test  一個像素符不符合 */

/** 一個像素（要在畫面內） @param {Image} im @param {number} x @param {number} y @returns {RGB} */
export function rgb(im, x, y) {
  const i = 4 * (y * im.width + x);
  return [im.data[i], im.data[i + 1], im.data[i + 2]];
}

/** 一個像素；座標四捨五入，畫面外回 null @param {Image} im @param {number} x @param {number} y @returns {RGB|null} */
export function rgbAt(im, x, y) {
  const xx = Math.round(x), yy = Math.round(y);
  return xx < 0 || yy < 0 || xx >= im.width || yy >= im.height ? null : rgb(im, xx, yy);
}

/** 這個像素符不符合 @param {Image} im @param {number} x @param {number} y @param {Test} test */
export function hit(im, x, y, test) {
  const i = 4 * (y * im.width + x);
  return test(im.data[i], im.data[i + 1], im.data[i + 2]);
}

/** 兩個顏色差多少（畫面外的當成差很多） @param {RGB|null} a @param {RGB|null} b */
export const colorDistance = (a, b) => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 999);

/** 紙色：亮、不太飽和（牌面）。不看桌面是什麼顏色 @type {(r:number, g:number, b:number, spread?:number) => boolean} */
export function paperLike(r, g, b, spread = 50) {
  const mn = Math.min(r, g, b);
  return mn > 120 && Math.max(r, g, b) - mn < spread;
}

/**
 * 這一塊像不像一張牌的牌面：一大半是紙色，而且有墨跡（亮度起伏大）。桌面是平的、沒有墨跡，換色也不影響。
 * @param {Image} im @param {number} x0 @param {number} y0 @param {number} w @param {number} h @param {number} [step] 每幾個像素取一點
 */
export function inkedPaper(im, x0, y0, w, h, step = 2) {
  let n = 0, paper = 0, sum = 0, sum2 = 0;
  for (let y = y0; y < y0 + h; y += step) {
    for (let x = x0; x < x0 + w; x += step) {
      const i = 4 * (y * im.width + x);
      const r = im.data[i], g = im.data[i + 1], b = im.data[i + 2];
      n++;
      if (paperLike(r, g, b)) paper++;
      const l = (r + g + b) / 3;
      sum += l;
      sum2 += l * l;
    }
  }
  return paper / n > 0.35 && Math.sqrt(Math.max(0, sum2 / n - (sum / n) ** 2)) > 22;
}
