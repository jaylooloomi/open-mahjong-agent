// 寄幣：畫面下方狀態列「幣 3,727」。和 stakes.mjs 同做法：白字二值化、切字，寬的是圖示（幣、分），窄而高的是數字，矮的是逗號。
// 底台文字之後、隔一大段空白的第一個寬字是幣圖示，它到下一個寬字（分圖示）之間的數字就是寄幣。不寫死數字的 x 位置。
// readCoins(im) → 數字或 null。字形樣板 coins.json（node scripts/real/coins.mjs train 產生）
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bits } from './stakes.mjs';
import { readJson } from '../../sites/godcome/assets.js';
const TF = fileURLToPath(new URL('../../sites/godcome/assets/coins.json', import.meta.url));
const TPL = readJson('coins');
const Y0 = 717, Y1 = 750;
const on = (im, x, y) => { const i = 4 * (y * im.width + x); return Math.min(im.data[i], im.data[i + 1], im.data[i + 2]) > 170; };
function glyphs(im, X0, X1) {
  const segs = []; let s = -1;
  for (let x = X0; x <= X1; x++) { let c = 0; if (x < X1) for (let y = Y0; y < Y1; y++) c += on(im, x, y); if (c && s < 0) s = x; if (!c && s >= 0) { segs.push([s, x - 1]); s = -1; } }
  return segs.map(([a, b]) => { let y0 = 999, y1 = -1; for (let y = Y0; y < Y1; y++) for (let x = a; x <= b; x++) if (on(im, x, y)) { if (y < y0) y0 = y; y1 = y; } return { a, b, y0, y1, w: b - a + 1, h: y1 - y0 + 1 }; });
}
const wide = (g) => g.w >= 16 && g.h >= 17;
const digitLike = (g) => g.w >= 3 && g.w <= 13 && g.h >= 13 && g.h <= 19;
const comma = (g) => g.h < 10;
// 回傳幣數字的字形（不含逗號）；找不到回 null
export function coinGlyphs(im) {
  if (!im || im.height < Y1) return null;
  const gs = glyphs(im, 0, Math.min(im.width - 1, 760));
  // 幣圖示＝狀態列裡第一個「和前一個字隔很遠」的寬字（底台文字連在一起，圖示前有一大段空白）
  const start = gs.findIndex((g, i) => i > 0 && wide(g) && g.a - gs[i - 1].b > 40);
  if (start < 0) return null;
  const ds = [];
  for (let k = start + 1; k < gs.length && !wide(gs[k]); k++) { if (comma(gs[k])) continue; if (!digitLike(gs[k])) return null; ds.push(gs[k]); }
  return ds.length && ds.length <= 7 ? ds : null;
}
export function readCoins(im) {
  const ds = coinGlyphs(im); if (!ds || !TPL.length) return null;
  let s = '';
  for (const g of ds) { const v = bits(im, g); let best = null, be = 1e9; for (const t of TPL) { let e = 0; for (let q = 0; q < v.length; q++) e += (v[q] - t.v[q]) ** 2; if (e < be) { be = e; best = t.d; } } if (be > 6) return null; s += best; }
  return Number(s);
}
if (process.argv[1]?.endsWith('coins.mjs')) {
  const { load } = await import('./hand.mjs');
  if (process.argv[2] === 'train') { // train <清單檔：每行「檔名 數字」>
    const out = []; for (const ln of readFileSync(process.argv[3], 'utf8').trim().split('\n')) { const [f, n] = ln.split(' '); const im = load(f); const ds = coinGlyphs(im); if (!ds || ds.length !== n.length) { console.log('skip', f, n, ds?.length); continue; } ds.forEach((g, i) => { if (!out.some((t) => t.d === n[i] && t.src === f)) out.push({ d: n[i], src: f, v: bits(im, g).map((x) => +x.toFixed(2)) }); }); }
    // 每個數字留最多 4 個樣板
    const keep = []; for (const d of '0123456789') keep.push(...out.filter((t) => t.d === d).slice(0, 8));
    writeFileSync(TF, `[\n${keep.map(({ d, v }) => JSON.stringify({ d, v })).join(',\n')}\n]\n`); console.log('templates', keep.length, [...new Set(keep.map((t) => t.d))].join(''));
  } else for (const f of process.argv.slice(2)) console.log(f, readCoins(load(f)));
}
