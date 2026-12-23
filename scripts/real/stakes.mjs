// 底台：畫面左下狀態列「東風東局100底50台」。白字二值化（不看底色），切字；寬的是中文字、窄的是數字。
// 「局」之後、「底」之前的數字＝底；「底」之後、「台」之前＝台。
// readStakes(im) → { base, perTai } 或 null。數字字形樣板在 stakes.json（從截圖切出，二值化後縮成 8×12）
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const TF = fileURLToPath(new URL('./stakes.json', import.meta.url));
let TPL = existsSync(TF) ? JSON.parse(readFileSync(TF, 'utf8')) : [];
export const setTemplates = (t) => { TPL = t; };
export const GW = 8, GH = 12;
const X0 = 10, X1 = 330, Y0 = 717, Y1 = 750;
const on = (im, x, y) => { const i = 4 * (y * im.width + x); return Math.min(im.data[i], im.data[i + 1], im.data[i + 2]) > 170; };
// 灰階（反鋸齒的邊緣算一半），比二值化穩：同一個字在不同位置會差半像素
const gray = (im, x, y) => { const i = 4 * (y * im.width + x); return Math.max(0, Math.min(1, (Math.min(im.data[i], im.data[i + 1], im.data[i + 2]) - 90) / 140)); };
export function glyphs(im) {
  const segs = []; let s = -1;
  for (let x = X0; x <= X1; x++) { let c = 0; if (x < X1) for (let y = Y0; y < Y1; y++) c += on(im, x, y); if (c && s < 0) s = x; if (!c && s >= 0) { segs.push([s, x - 1]); s = -1; } }
  return segs.map(([a, b]) => { let y0 = 999, y1 = -1; for (let y = Y0; y < Y1; y++) for (let x = a; x <= b; x++) if (on(im, x, y)) { if (y < y0) y0 = y; y1 = y; } return { a, b, y0, y1, w: b - a + 1, h: y1 - y0 + 1 }; });
}
export function bits(im, g) {
  const out = [];
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const x0 = g.a + Math.floor(i * g.w / GW), x1 = Math.max(g.a + Math.floor((i + 1) * g.w / GW), x0 + 1), y0 = g.y0 + Math.floor(j * g.h / GH), y1 = Math.max(g.y0 + Math.floor((j + 1) * g.h / GH), y0 + 1);
    let c = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; c += gray(im, x, y); } out.push(c / n);
  }
  return out;
}
const wide = (g) => g.w >= 16 && g.h >= 17;
const digitLike = (g) => g.w >= 3 && g.w <= 13 && g.h >= 13 && g.h <= 19;
// 最像的數字、誤差，和最像的「別的數字」的誤差（看分不分得開）
export function matchDigit(v) { const by = {}; for (const t of TPL) { let e = 0; for (let q = 0; q < v.length; q++) e += (v[q] - t.v[q]) ** 2; if (!(e >= by[t.d])) by[t.d] = e; } const r = Object.entries(by).sort((a, b) => a[1] - b[1]); return { d: r[0]?.[0] ?? null, err: r[0]?.[1] ?? 1e9, other: r[1]?.[1] ?? 1e9 }; }
/** 回 { base, perTai } 或 null；debug 時回切出來的數字字形 */
export function readStakes(im, debug = false) {
  if (!im || im.width < X1 || im.height < Y1) return null;
  // 從右邊數：最後三個寬字是「局」「底」「台」（前面的「東風X」有的字會斷成兩段，不從左邊數）
  const gs = glyphs(im); const wi = []; gs.forEach((g, i) => { if (wide(g) && g.a < 300) wi.push(i); });
  if (wi.length < 3) return null;
  const [w1, w2, w3] = wi.slice(-3), nums = [];
  for (const [p, q] of [[w1, w2], [w2, w3]]) {
    const ds = gs.slice(p + 1, q); if (!ds.length || ds.length > 5 || !ds.every(digitLike)) return null;
    for (let k = 1; k < ds.length; k++) if (ds[k].a - ds[k - 1].b > 6) return null;
    if (debug) { nums.push(ds); continue; }
    let s = ''; for (const g of ds) { const m = matchDigit(bits(im, g)); if (m.d == null || m.err > 6) return null; s += m.d; }
    if (s.length > 1 && s[0] === '0') return null; nums.push(Number(s));
  }
  if (debug) return nums;
  return { base: nums[0], perTai: nums[1] };
}
if (process.argv[1]?.endsWith('stakes.mjs')) { const { load } = await import('./hand.mjs'); for (const f of process.argv.slice(2)) console.log(f, JSON.stringify(readStakes(load(f)))); }
