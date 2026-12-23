// @ts-check
/** PNG 讀寫（zlib 是 Node 內建）。解碼的純函式在 src/assist/image.js，這裡只接上檔案與 zlib。 */
import { readFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';
import { decodePng } from '../src/assist/image.js';

/** @typedef {{width:number, height:number, data:Uint8Array|Uint8ClampedArray}} Image */

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
/** @param {Buffer} b */
function crc32(b) {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 讀一張 PNG @param {string|URL} file @returns {Image} */
export const loadPng = (file) => decodePng(readFileSync(file), (b) => inflateSync(b));

/** @param {number} a @param {number} b @param {number} c */
function paeth(a, b, c) {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/**
 * 逐列挑最省的濾波（跟一般 PNG 工具一樣：差值絕對值總和最小的那種）。
 * @param {Uint8Array} px 去掉列首的像素 @param {number} stride @param {number} h @param {number} bpp
 */
function filterRows(px, stride, h, bpp) {
  const out = Buffer.alloc((stride + 1) * h);
  const cand = Array.from({ length: 5 }, () => new Uint8Array(stride));
  for (let y = 0; y < h; y++) {
    const o = y * stride;
    const sum = [0, 0, 0, 0, 0];
    for (let i = 0; i < stride; i++) {
      const x = px[o + i];
      const a = i >= bpp ? px[o + i - bpp] : 0;
      const b = y ? px[o + i - stride] : 0;
      const c = y && i >= bpp ? px[o + i - stride - bpp] : 0;
      const vs = [x, x - a, x - b, x - ((a + b) >> 1), x - paeth(a, b, c)];
      for (let k = 0; k < 5; k++) {
        const v = vs[k] & 255;
        cand[k][i] = v;
        sum[k] += v < 128 ? v : 256 - v;
      }
    }
    let best = 0;
    for (let k = 1; k < 5; k++) if (sum[k] < sum[best]) best = k;
    out[y * (stride + 1)] = best;
    out.set(cand[best], y * (stride + 1) + 1);
  }
  return out;
}

/**
 * 把 RGBA 影像存成 PNG。small：去掉透明度、逐列挑濾波、壓到最小（進 repo 的樣板用；比較慢）。
 * @param {Image} img @param {{small?: boolean}} [o]
 */
export function encodePng(img, { small = false } = {}) {
  const { width: w, height: h, data } = img;
  const bpp = small ? 3 : 4;
  /** @type {Buffer} */
  let raw;
  if (small) {
    const px = new Uint8Array(w * h * 3);
    for (let i = 0, j = 0; i < w * h * 4; i += 4) { px[j++] = data[i]; px[j++] = data[i + 1]; px[j++] = data[i + 2]; }
    raw = filterRows(px, w * 3, h, 3);
  } else {
    raw = Buffer.alloc((w * 4 + 1) * h);
    for (let y = 0; y < h; y++) Buffer.from(data.buffer, data.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const chunk = (/** @type {string} */ type, /** @type {Buffer} */ body) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(body.length);
    const tb = Buffer.concat([Buffer.from(type, 'ascii'), body]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(tb));
    return Buffer.concat([len, tb, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = bpp === 3 ? 2 : 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, small ? { level: 9 } : {})), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * 只留下 rects，其他塗黑，再裁到剛好包住 rects 的大小。截圖進 repo 前一定要過這一步（docs/refactor.md D2）。
 * @param {Image} im @param {number[][]} rects [x, y, w, h]
 * @returns {{img: Image, at: [number, number]}} at：裁下來那塊的左上角在原圖的位置
 */
export function cropMask(im, rects) {
  const rs = rects.map(([x, y, w, h]) => { const x0 = Math.max(0, x), y0 = Math.max(0, y); return [x0, y0, Math.min(im.width, x + w) - x0, Math.min(im.height, y + h) - y0]; });
  const x0 = Math.min(...rs.map((r) => r[0])), y0 = Math.min(...rs.map((r) => r[1]));
  const x1 = Math.max(...rs.map((r) => r[0] + r[2])), y1 = Math.max(...rs.map((r) => r[1] + r[3]));
  const width = x1 - x0, height = y1 - y0, data = new Uint8Array(width * height * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  for (const [x, y, w, h] of rs) for (let yy = y; yy < y + h; yy++) {
    const s = 4 * (yy * im.width + x);
    data.set(im.data.subarray(s, s + 4 * w), 4 * ((yy - y0) * width + x - x0));
  }
  return { img: { width, height, data }, at: [x0, y0] };
}

/**
 * 把裁過的小圖貼回原本的位置（其他是黑的），座標就跟整張截圖一樣。
 * @param {Image} img @param {number[]} at @param {number} width @param {number} height @returns {Image}
 */
export function placeAt(img, [x0, y0], width, height) {
  const data = new Uint8Array(width * height * 4);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  for (let y = 0; y < img.height; y++) data.set(img.data.subarray(4 * y * img.width, 4 * (y + 1) * img.width), 4 * ((y + y0) * width + x0));
  return { width, height, data };
}
