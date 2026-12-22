// 莊家標記與連莊數：牌桌上紅色「莊」方塊（四家各有固定位置），旁邊黃字「X2」= 連 2 莊（只在連莊時顯示）
// readStreak(im) → { seat, streak } 或 null；seat 0 自己、1 下家、2 對家、3 上家；streak 0 = 沒連莊
import { load } from './hand.mjs';
const W0 = 1053;
// 四家方塊中心（同一張圖、同樣大小）
export const ANCHORS = [[168, 572], [796, 508], [718, 392], [330, 403]];
const HW = 13, HH = 10; // 只取方塊中央菱形內部，不吃到桌面顏色
const OFF = [];
for (let dy = -HH; dy <= HH; dy++) for (let dx = -HW; dx <= HW; dx++) if (Math.abs(dx) / HW + Math.abs(dy) / HH <= 1) OFF.push([dx, dy]);
function patch(im, cx, cy) { const v = new Float32Array(OFF.length * 3); let k = 0; for (const [dx, dy] of OFF) { const i = 4 * ((cy + dy) * im.width + cx + dx); v[k++] = im.data[i]; v[k++] = im.data[i + 1]; v[k++] = im.data[i + 2]; } return v; }
function norm(v) { let m = 0; for (const x of v) m += x; m /= v.length; let s = 0; for (let i = 0; i < v.length; i++) { v[i] -= m; s += v[i] * v[i]; } s = Math.sqrt(s) || 1; for (let i = 0; i < v.length; i++) v[i] /= s; return v; }
let TPL = null;
function tpl() { if (!TPL) { const im = load(new URL('./streak-ref.png', import.meta.url)); TPL = norm(patch(im, 20, 20)); } return TPL; }
function ncc(im, cx, cy) { const v = norm(patch(im, cx, cy)), t = tpl(); let s = 0; for (let i = 0; i < v.length; i++) s += v[i] * t[i]; return s; }
export function findDealer(im) {
  if (im.width !== W0) return null;
  let best = null;
  for (let seat = 0; seat < 4; seat++) { const [ax, ay] = ANCHORS[seat];
    for (let dy = -4; dy <= 4; dy += 2) for (let dx = -4; dx <= 4; dx += 2) { const s = ncc(im, ax + dx, ay + dy); if (!best || s > best.score) best = { seat, score: s, x: ax + dx, y: ay + dy }; } }
  if (best.score < 0.8) return null;
  // 細調
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const s = ncc(im, best.x + dx, best.y + dy); if (s > best.score) best = { ...best, score: s, x: best.x + dx, y: best.y + dy }; }
  return best;
}
export { patch };

// 連莊字：方塊中心右邊 (+26..+44, +3..+14) 的黃字「X」+ 數字
const yellow = (im, x, y) => { const i = 4 * (y * im.width + x), r = im.data[i], g = im.data[i + 1], b = im.data[i + 2]; return r > 35 && g > 0.78 * r && g < 1.05 * r && b < 0.45 * g; };
// 數字樣板（實際截圖二值化，12 列；目前只看過 1、2）
const DIG = {
  1: ['..##..', '####..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '..##..', '#######'],
  2: ['.#####.', '##..###', '.....##', '.....##', '.....##', '.....##', '....##.', '...###.', '...##..', '..##...', '.##.###', '.#######'],
};
function glyph(im, x0, y0) { // 回傳數字區二值圖（已裁到外框）
  const pts = [];
  for (let y = y0; y <= y0 + 17; y++) for (let x = x0 + 36; x <= x0 + 48; x++) if (yellow(im, x, y)) pts.push([x, y]);
  if (pts.length < 8) return null;
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const L = Math.min(...xs), T = Math.min(...ys), R = Math.max(...xs), B = Math.max(...ys);
  if (R - L > 12 || B - T > 14 || B - T < 8) return null;
  const set = new Set(pts.map(([x, y]) => `${x - L},${y - T}`));
  return { w: R - L + 1, h: B - T + 1, set };
}
function matchDigit(g) {
  let best = null;
  for (const [d, rows] of Object.entries(DIG)) {
    const th = rows.length, tw = Math.max(...rows.map((r) => r.length));
    let inter = 0, uni = 0;
    for (let y = 0; y < Math.max(th, g.h); y++) for (let x = 0; x < Math.max(tw, g.w); x++) {
      const a = rows[Math.round(y * th / g.h)]?.[Math.round(x * tw / g.w)] === '#' && y < g.h && x < g.w, b = g.set.has(`${x},${y}`);
      if (a && b) inter++; if (a || b) uni++;
    }
    const s = inter / (uni || 1); if (!best || s > best.s) best = { d: +d, s };
  }
  return best && best.s >= 0.45 ? best.d : null;
}
function hasX(im, x0, y0) { // 「X」：兩條斜線，左上→右下、右上→左下
  let a = 0, b = 0;
  for (let t = 0; t <= 10; t++) {
    const y = y0 + 4 + t;
    for (let dx = -2; dx <= 2; dx++) { if (yellow(im, x0 + 27 + Math.round(t * 0.55) + dx, y)) { a++; break; } }
    for (let dx = -2; dx <= 2; dx++) { if (yellow(im, x0 + 33 - Math.round(t * 0.55) + dx, y)) { b++; break; } }
  }
  return a >= 8 && b >= 6;
}
/** @returns {{seat:number, streak:number|null, score:number}|null} streak：0 沒連莊；null 看到 X 但數字被蓋住 */
export function readStreak(im) {
  const d = findDealer(im); if (!d) return null;
  if (!hasX(im, d.x, d.y)) return { seat: d.seat, streak: 0, score: d.score };
  const g = glyph(im, d.x, d.y);
  return { seat: d.seat, streak: g ? matchDigit(g) : null, score: d.score };
}
