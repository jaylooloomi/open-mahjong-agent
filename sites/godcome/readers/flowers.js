// @ts-check
/**
 * 花牌。自己的看得出是哪張（f1..f8：春夏秋冬梅蘭竹菊）；別家的很小、疊在一起，只數張數，每張記 '?'。
 */
import { hit } from '../../../src/vision/color.js';
import { maskOf } from '../../../src/vision/glyph.js';
import { readJson } from '../assets.js';
import { layout } from '../layout.js';
import { isBare } from './bare.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {{axis:string, lines:number[], from:number, to:number, first:number, near:number, far:number, pitch:number, clear:{line:number, from:number, to:number}|null, bare:number[]}} Pile */

const L = layout.ownFlowers;
/** @type {{f:string, v:string}[]} */
const TEMPLATES = readJson('flowers');
const ink = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r + g + b < 500;
const white = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 215 && g > 215 && b > 215;
const blue = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => b > 220 && r < 140;

/** 量過 738 張花（左右對齊之後）：對的最多 54 個點不一樣、比第二像的少 94 個以上；沒對齊時竹、蘭會看成菊 */
const LIMIT = { maxErr: 100, minGap: 40 };

/** 這一格是哪張花：左右各移幾像素找最像的（越右邊的花偏得越多）；不夠像、分不出來是 '?' @param {Image} im @param {number} x0 */
function match(im, x0) {
  const D = L.shift, W = L.w + 2 * D, { m } = maskOf(im, x0 - D, L.y0, W, L.h, ink);
  const found = TEMPLATES.map(({ f, v }) => {
    let err = Infinity;
    for (let d = 0; d <= 2 * D; d++) {
      let e = 0;
      for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (m[y * W + x + d] !== Number(v[y * L.w + x])) e++;
      err = Math.min(err, e);
    }
    return { f, err };
  }).sort((a, b) => a.err - b.err);
  return found[0].err <= LIMIT.maxErr && found[1].err - found[0].err >= LIMIT.minGap ? found[0].f : '?';
}

/** 自己的花；最後一張旁邊看不到桌面（被按鈕列、動畫蓋住，可能還有花）回 null @param {Image} im @returns {string[]|null} */
export function readOwnFlowers(im) {
  /** @type {string[]} */
  const out = [];
  for (let k = 0; k < L.max; k++) {
    const x0 = L.x0 + L.pitch * k;
    // 是不是一張花：上面白面、底下藍邊
    let ok = 0;
    for (let x = x0 + L.edge.from; x < x0 + L.edge.to; x++) if (hit(im, x, L.edge.blueY, blue) && hit(im, x, L.edge.whiteY, white)) ok++;
    if (ok < 20) { if (!isBare(im, [x0 + L.bare.dx, L.y0 + L.bare.dy, L.bare.w, L.bare.h])) return null; break; }
    out.push(match(im, x0));
  }
  return out;
}

/** 沿掃描線找連續的白面（容許 4 格以內的字、邊線），回 [起點, 終點] @param {(t:number) => boolean} at @param {Pile} p @returns {[number, number]|null} */
function run(at, { from, to, first }) {
  const dir = Math.sign(to - from);
  let a = -1, b = -1, gap = 0, n = 0;
  for (let t = from; t !== to; t += dir) {
    if (at(t)) { if (a < 0) { if (Math.abs(t - from) > first) return null; a = t; } b = t; gap = 0; n++; } else if (a >= 0 && ++gap > 4) break;
  }
  return a < 0 || n / (Math.abs(b - a) + 1) < 0.5 ? null : [a, b];
}

/** 別家的花有幾張；數不出來、又看不到桌面（被按鈕列、浮層蓋住）回 null @param {Image} im @param {Pile} p @returns {number|null} */
function countPile(im, p) {
  const at = (/** @type {number} */ line, /** @type {number} */ t) => (p.axis === 'y' ? hit(im, line, t, white) : hit(im, t, line, white));
  if (p.clear) {
    // 花旁邊那條線要是空的（不然是別的浮層，數出來的不能信）
    let w = 0;
    for (let t = p.clear.from; t < p.clear.to; t++) if (at(p.clear.line, t)) w++;
    if (w / (p.clear.to - p.clear.from) >= 0.3) return null;
  }
  const dir = Math.sign(p.to - p.from), one = Math.abs(p.far - p.near);
  let best = 0;
  for (const line of p.lines) {
    const r = run((t) => at(line, t), p);
    if (!r || Math.abs((r[0] - p.near) * dir) > 3) continue;
    const extra = Math.abs(r[1] - p.near) - one, n = Math.round(extra / p.pitch) + 1;
    if (n >= 1 && n <= 8 && Math.abs(extra - (n - 1) * p.pitch) <= 2) best = Math.max(best, n);
  }
  return best || (isBare(im, p.bare) ? 0 : null);
}

/** 別家的花張數 [下家, 對家, 上家]；讀不到是 null @param {Image} im */
export const countOppFlowers = (im) => [1, 2, 3].map((seat) => countPile(im, /** @type {Pile} */ (layout.oppFlowers[/** @type {1|2|3} */ (seat)])));
