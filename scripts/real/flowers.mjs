// 花牌：readFlowers(im) → [自己, 下家, 對家, 上家]，標籤 f1..f8（src/core/tiles.js：f1..f4 春夏秋冬、f5..f8 梅蘭竹菊）
// 自己的花：副露左上方，第一張左緣 x=213、每張寬 32、白面 y≈574~615、底下藍邊 y≈619，往右排。
// 樣板 flowers.json：從截圖切出的 28×40 二值圖（暗＝R+G+B<500），每種花一張以上。
// 別家只在讀得到剩餘張數（牌局進行中）時才讀，避免結算框誤判。
// 別家的花是很小的側放／倒放牌，疊在一起，認不出是哪張，只數張數，每張回 '?'：
//   下家：右側 x≈877~905，最底一張白面底緣 y≈570，往上疊、每多一張上緣上移 6（單張上緣 561）
//   對家：上方 y≈335~355，最右一張右緣 x≈697，往左排、每張 18~19（單張左緣 680）
//   上家：左側 x≈287~307，最上一張上緣 y≈362，往下疊、每多一張底緣下移 6（單張白面底 371）
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { readWallCount } from './counter.mjs';
const TPL = JSON.parse(readFileSync(fileURLToPath(new URL('./flowers.json', import.meta.url)), 'utf8'));
export const OWN = { x0: 213, dx: 32, w: 28, y0: 574, h: 40, max: 8 };
export function ownVec(im, x0) {
  const v = new Uint8Array(OWN.w * OWN.h); let k = 0;
  for (let y = OWN.y0; y < OWN.y0 + OWN.h; y++) for (let x = x0; x < x0 + OWN.w; x++) { const i = 4 * (y * im.width + x); v[k++] = im.data[i] + im.data[i + 1] + im.data[i + 2] < 500 ? 1 : 0; }
  return v;
}
function isTile(im, x0) {
  let ok = 0;
  for (let x = x0 + 3; x < x0 + 27; x++) { const b = 4 * (619 * im.width + x), w = 4 * (613 * im.width + x), d = im.data; ok += d[b + 2] > 220 && d[b] < 140 && d[w] > 215 && d[w + 1] > 215 && d[w + 2] > 215; }
  return ok >= 20;
}
export function readOwnFlowers(im) {
  const out = [];
  for (let k = 0; k < OWN.max; k++) {
    const x0 = OWN.x0 + OWN.dx * k; if (!isTile(im, x0)) break;
    const v = ownVec(im, x0); let bd = 1e9, best = null;
    for (const t of TPL) { let e = 0; for (let i = 0; i < v.length; i++) e += v[i] !== (t.v.charCodeAt(i) - 48); if (e < bd) { bd = e; best = t.f; } }
    out.push(bd <= 220 ? best : '?');
  }
  return out;
}
const W = (im, x, y) => { const i = 4 * (y * im.width + x), d = im.data; return d[i] > 215 && d[i + 1] > 215 && d[i + 2] > 215; };
// 從 start 沿 step 方向走，回傳連續白面（容許 ≤3 格非白：字、邊線）的 [起點位移, 終點位移]；第一格白要在 first 範圍內
function run(at, from, to, first) {
  let a = -1, b = -1, gap = 0, w = 0, n = 0;
  for (let t = from; t !== to; t += Math.sign(to - from)) {
    const k = Math.abs(t - from); if (at(t)) { if (a < 0) { if (k > first) return null; a = t; } b = t; gap = 0; w++; } else if (a >= 0 && ++gap > 4) break;
    if (a >= 0) n++;
  }
  if (a < 0 || n === 0 || w / Math.max(1, Math.abs(b - a) + 1) < 0.5) return null;
  return [a, b];
}
function count(lines, at, from, to, first, near, far, n0, pitch) {
  let best = 0;
  for (const L of lines) {
    const r = run((t) => at(L, t), from, to, first); if (!r) continue;
    const d0 = (r[0] - near) * Math.sign(to - from); if (d0 > 3 || d0 < -3) continue; // 起點固定
    const n = Math.round((Math.abs(r[1] - near) - Math.abs(far - near)) / pitch) + 1;
    if (n < 1 || n > 8 || Math.abs(Math.abs(r[1] - near) - Math.abs(far - near) - (n - 1) * pitch) > 2) continue;
    best = Math.max(best, n);
  }
  return best;
}
export function oppCounts(im) {
  // 下家：直線 x，從 y=574 往上
  const side = (x, y0, y1) => { let w = 0; for (let y = y0; y < y1; y++) w += W(im, x, y); return w / (y1 - y0) < 0.3; };
  const R = !side(872, 548, 572) ? 0 : count([891, 893], (x, y) => W(im, x, y), 574, 500, 8, 570, 561, 1, 6);
  // 對家：橫線 y，從 x=701 往左
  const T = count([344, 346], (y, x) => W(im, x, y), 701, 600, 7, 697, 680, 1, 18.5);
  // 上家：直線 x，從 y=358 往下
  const Lc = !side(314, 360, 376) ? 0 : count([296, 298], (x, y) => W(im, x, y), 358, 430, 6, 362, 371, 1, 6);
  return [R, T, Lc];
}
export function readFlowers(im) {
  if (!im || im.width < 950 || im.height < 625) return [[], [], [], []];
  const [r, t, l] = readWallCount(im) != null ? oppCounts(im) : [0, 0, 0]; const q = (n) => Array(n).fill('?');
  return [readOwnFlowers(im), q(r), q(t), q(l)];
}
