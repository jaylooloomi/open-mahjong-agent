// @ts-check
/** 日麻沙盒的認法：找畫布、把一張牌攤平取樣、跟樣板比。樣板由 scripts/riichisandbox-train.js 從沙盒自己的畫面學來。 */
import { rgbAt } from '../../src/vision/color.js';
import { EDGES, MIN_WIDTH, SIZE } from './layout.js';

/** @typedef {import('../../src/vision/color.js').Image} Image */
/** @typedef {import('./layout.js').Quad} Quad */
/** @typedef {import('./layout.js').Rect} Rect */
/** 畫布座標 × s + (ox, oy) = 截圖座標 @typedef {{s:number, ox:number, oy:number}} Place */

const near = (/** @type {number[]|null} */ c, /** @type {readonly number[]} */ want, tol = 5) => c != null && c.every((v, i) => Math.abs(v - want[i]) <= tol);

/** 畫布在截圖的哪裡：最上面一列是固定的顏色，左右到底、往下 9/16 的地方也要對 @param {Image} im @returns {Place|null} */
export function findCanvas(im) {
  // 從左邊四分之一處往下找：正中間可能有別家的牌
  const mid = im.width >> 1, probe = im.width >> 2;
  for (let y = 0; y < im.height / 2; y++) {
    const c = rgbAt(im, probe, y);
    const edge = EDGES.find((e) => near(c, e.top));
    if (!edge) continue;
    const top = (/** @type {number} */ x) => near(rgbAt(im, x, y), edge.top);
    let left = 0, right = im.width - 1;
    while (left < mid && !top(left)) left++;
    // 牌桌右邊的東西（建議欄上的設定鈕）可能剛好同色：大小不合就再往左找下一段
    while (right > mid) {
      while (right > mid && !top(right)) right--;
      const w = right - left + 1, h = Math.round((w * SIZE.h) / SIZE.w);
      if (w < MIN_WIDTH) break;
      if (y + h <= im.height + 2 && near(rgbAt(im, left + 3, Math.min(im.height - 1, y + h - 2)), edge.bottom, 8)) return { s: w / SIZE.w, ox: left, oy: y };
      while (right > mid && top(right)) right--;
    }
  }
  return null;
}

/** 牌面分成幾格 */
export const COLS = 10, ROWS = 14;
const SUB = 2, INSET = 0.08;

/** 把一塊四邊形攤平，平均成 cols×rows 格 @param {Image} im @param {Place} p @param {(a:number, b:number) => [number, number]} point 兩個 0～1 → 畫布座標 @param {number} cols @param {number} rows */
function grid(im, p, point, cols, rows) {
  const out = new Float32Array(cols * rows * 3), { data, width, height } = im;
  for (let j = 0; j < rows * SUB; j++) for (let i = 0; i < cols * SUB; i++) {
    const [lx, ly] = point((i + 0.5) / (cols * SUB), (j + 0.5) / (rows * SUB)), x = lx * p.s + p.ox - 0.5, y = ly * p.s + p.oy - 0.5;
    const x0 = Math.max(0, Math.min(width - 2, Math.floor(x))), y0 = Math.max(0, Math.min(height - 2, Math.floor(y))), fx = Math.max(0, Math.min(1, x - x0)), fy = Math.max(0, Math.min(1, y - y0));
    const o = 4 * (y0 * width + x0), q = ((j / SUB | 0) * cols + (i / SUB | 0)) * 3;
    for (let c = 0; c < 3; c++) out[q + c] += ((data[o + c] * (1 - fx) + data[o + 4 + c] * fx) * (1 - fy) + (data[o + 4 * width + c] * (1 - fx) + data[o + 4 * width + 4 + c] * fx) * fy) / (SUB * SUB);
  }
  return out;
}

/** 牌：每格比牌底色暗多少（0～1）。整張變暗、上了一層顏色都不影響 */
/** @typedef {{ink:Float32Array, base:number[]}} Face  base：牌底的顏色 */
/** @param {Image} im @param {Place} p @param {Quad} q @returns {Face} */
export function sampleTile(im, p, [tl, tr, br, bl]) {
  const cut = (/** @type {number} */ a) => INSET + a * (1 - 2 * INSET);
  const v = grid(im, p, (a, b) => { const x = cut(a), y = cut(b); return /** @type {[number, number]} */ ([0, 1].map((k) => (tl[k] * (1 - x) + tr[k] * x) * (1 - y) + (bl[k] * (1 - x) + br[k] * x) * y)); }, COLS, ROWS);
  const base = [0, 1, 2].map((c) => { const all = []; for (let i = c; i < v.length; i += 3) all.push(v[i]); return all.sort((a, b) => a - b)[Math.floor(all.length * 0.85)]; });
  const ink = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) ink[i] = Math.max(0, Math.min(1, 1 - v[i] / Math.max(1, base[i % 3])));
  return { ink, base };
}
/** 牌底像象牙白（變暗、上金色也算）；牌背是橘的、桌布是藍綠的都不像 @param {Face} f */
export const isFace = ({ base: [r, g, b] }) => r > 100 && g > r * 0.85 && g < r * 1.03 && b > r * 0.62;
/** 牌背 @param {Face} f */
export const isBack = ({ base: [r, g, b] }) => r > 150 && g > r * 0.55 && g < r * 0.85 && b < r * 0.5;

/** 字：一格一個亮度，減平均、除以長度 @param {Image} im @param {Place} p @param {(a:number, b:number) => [number, number]} point @param {number} cols @param {number} rows */
export function sampleText(im, p, point, cols, rows) {
  const v = grid(im, p, point, cols, rows), out = new Float32Array(cols * rows);
  let mean = 0, ss = 0;
  for (let i = 0; i < out.length; i++) { out[i] = v[3 * i] + v[3 * i + 1] + v[3 * i + 2]; mean += out[i] / out.length; }
  for (let i = 0; i < out.length; i++) { out[i] -= mean; ss += out[i] ** 2; }
  // 幾乎沒有明暗：沒有字
  const n = Math.sqrt(ss), flat = n / Math.sqrt(out.length) < 9;
  for (let i = 0; i < out.length; i++) out[i] = flat ? 0 : out[i] / n;
  return out;
}
/** 一個字佔幾格 */
export const GLYPH = Object.freeze({ cols: 8, rows: 12 });
/** 按鈕上的字佔幾格 */
export const LABEL = Object.freeze({ cols: 24, rows: 10 });

/** 一段字裡的一個字 @param {Image} im @param {Place} p @param {number[]} m @param {number} x 從哪裡開始（單位是字高） @param {number} w 多寬 */
export const sampleGlyph = (im, p, m, x, w) => sampleText(im, p, (a, b) => { const ex = x + a * w, ey = (b - 0.5) * 0.96; return [m[0] * ex + m[2] * ey + m[4], m[1] * ex + m[3] * ey + m[5]]; }, GLYPH.cols, GLYPH.rows);
/** @param {Image} im @param {Place} p @param {Rect} r */
export const sampleLabel = (im, p, r) => sampleText(im, p, (a, b) => [r.x + a * r.w, r.y + b * r.h], LABEL.cols, LABEL.rows);

/** 樣板：每一組裡，每個名稱一個向量。tiles 比差多少，其他的比像不像 */
export class Templates {
  /** @param {{groups:Record<string, Record<string, Float32Array>>, widths:Record<string, Record<string, number>>}} o widths：每種字型每個字多寬（單位是字高） */
  constructor({ groups, widths }) { this.groups = groups; this.widths = widths; }

  /** @param {any} json */
  static fromJSON(json) {
    /** @type {Record<string, Record<string, Float32Array>>} */
    const groups = {};
    for (const [g, set] of Object.entries(json.groups)) {
      groups[g] = {};
      for (const [name, text] of Object.entries(/** @type {Record<string, string>} */ (set))) {
        const raw = Buffer.from(text, 'base64'), v = Float32Array.from(raw, (x) => (g.startsWith('tile') ? x / 255 : x - 128));
        if (!g.startsWith('tile')) { const n = Math.hypot(...v) || 1; for (let i = 0; i < v.length; i++) v[i] /= n; }
        groups[g][name] = v;
      }
    }
    return new Templates({ groups, widths: json.widths });
  }

  /** 這張是什麼牌；off：差多少（0 是一模一樣），gap：第二像的多差多少 @param {string} group @param {Face} f */
  tile(group, { ink }) {
    let label = '?', off = Infinity, second = Infinity;
    for (const [name, t] of Object.entries(this.groups[group])) {
      let d = 0;
      for (let i = 0; i < ink.length; i++) d += (ink[i] - t[i]) ** 2;
      d = Math.sqrt(d / ink.length);
      if (d < off) { second = off; off = d; label = name; } else if (d < second) second = d;
    }
    return { label, off, gap: second - off };
  }

  /** 最像哪個字 @param {string} group @param {Float32Array} v @param {string} [only] 只從這些裡面挑 @returns {{label:string, score:number}} */
  glyph(group, v, only) {
    let label = '', score = -1;
    for (const [name, t] of Object.entries(this.groups[group] ?? {})) {
      if (only && !only.includes(name)) continue;
      let s = 0;
      for (let i = 0; i < v.length; i++) s += v[i] * t[i];
      if (s > score) { score = s; label = name; }
    }
    return { label, score };
  }
}

/**
 * 認一段字：格式是固定的幾種（d 是數字，w 是東南西北，其他照字面），每種都試，挑最像的。
 * @param {Image} im @param {Place} p @param {Templates} T @param {import('./layout.js').TextAt} at @param {string} group @param {string} font @param {string[]} formats
 * @returns {{text:string, score:number}}
 */
export function readText(im, p, T, { m, left = false }, group, font, formats) {
  const wide = T.widths[font];
  let best = { text: '', score: -1 };
  for (const f of formats) {
    const ws = [...f].map((c) => wide[c === 'd' ? '0' : c === 'w' ? '東' : c]), all = ws.reduce((a, b) => a + b, 0);
    let x = left ? 0 : -all / 2, text = '', sum = 0, n = 0, low = 1;
    [...f].forEach((c, i) => {
      if (c !== ' ') { const g = T.glyph(group, sampleGlyph(im, p, m, x, ws[i]), c === 'd' ? '0123456789' : c === 'w' ? '東南西北' : c); text += g.label; sum += g.score; n++; low = Math.min(low, g.score); } else text += ' ';
      x += ws[i];
    });
    // 格式外面還有字：是比較長的一段中間剛好像（100 的中間那個 0）
    const more = [x, ...(left ? [] : [-all / 2 - wide['0']])].some((at) => T.glyph(group, sampleGlyph(im, p, m, at, wide['0']), '0123456789').score > 0.6);
    const score = Math.min(sum / n, low + 0.15) - (more ? 0.4 : 0);
    if (score > best.score) best = { text, score };
  }
  return best;
}

/** 牌面朝哪個方向：0 正的、1 頭朝左、2 顛倒、3 頭朝右。同一個方向的牌變形差不多，用同一組樣板 @param {readonly (readonly number[])[]} q */
export const wayOf = ([tl, tr]) => { const dx = tr[0] - tl[0], dy = tr[1] - tl[1]; return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy < 0 ? 1 : 3; };
