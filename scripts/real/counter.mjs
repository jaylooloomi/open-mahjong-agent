// 牌牆剩餘張數：畫面上方中間偏右深色框裡的青色數字（x≈730 起，左對齊，每字寬≈13、間距≈15）
// readWallCount(im) → 數字或 null。樣板在 digits.json（從 shots/purple/play 截圖切出的字形，二值化後縮成 8×12）
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const TPL = JSON.parse(readFileSync(fileURLToPath(new URL('./digits.json', import.meta.url)), 'utf8'));
export const GW = 8, GH = 12;
const X0 = 720, X1 = 800, Y0 = 178, Y1 = 216;
const on = (im, x, y) => { const i = 4 * (y * im.width + x), r = im.data[i], g = im.data[i + 1], b = im.data[i + 2]; return g > 160 && b > 160 && r < 140 && g - r > 70; };
const dark = (im, x, y) => { const i = 4 * (y * im.width + x); return im.data[i] + im.data[i + 1] + im.data[i + 2] < 200; };
export function glyphs(im) {
  const segs = []; let s = -1;
  for (let x = X0; x <= X1; x++) { let c = 0; if (x < X1) for (let y = Y0; y < Y1; y++) c += on(im, x, y); if (c && s < 0) s = x; if (!c && s >= 0) { segs.push([s, x - 1]); s = -1; } }
  return segs.map(([a, b]) => { let y0 = 999, y1 = -1; for (let y = Y0; y < Y1; y++) for (let x = a; x <= b; x++) if (on(im, x, y)) { if (y < y0) y0 = y; y1 = y; } return { a, b, y0, y1 }; });
}
export function bits(im, g) {
  const out = [], w = g.b - g.a + 1, h = g.y1 - g.y0 + 1;
  for (let j = 0; j < GH; j++) for (let i = 0; i < GW; i++) {
    const x0 = g.a + Math.floor(i * w / GW), x1 = Math.max(g.a + Math.floor((i + 1) * w / GW), x0 + 1), y0 = g.y0 + Math.floor(j * h / GH), y1 = Math.max(g.y0 + Math.floor((j + 1) * h / GH), y0 + 1);
    let c = 0, n = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { n++; c += on(im, x, y); } out.push(c / n);
  }
  return out;
}
export function readWallCount(im) {
  if (!im || im.width < X1 || im.height < Y1) return null;
  // 深色框：數字左邊（圖示和數字之間）要是暗的
  let d = 0; for (let y = 185; y < 210; y += 3) d += dark(im, 724, y) + dark(im, 726, y);
  if (d < 14) return null;
  const gs = glyphs(im).filter((g) => g.y1 - g.y0 >= 14);
  if (!gs.length || gs.length > 3 || Math.abs(gs[0].a - 730) > 3) return null;
  let s = '';
  for (let k = 0; k < gs.length; k++) {
    const g = gs[k]; if (g.y1 - g.y0 > 24 || g.b - g.a > 18 || (k && g.a - gs[k - 1].b > 8)) return null;
    const v = bits(im, g); let best = null, bd = 1e9;
    for (const t of TPL) { let e = 0; for (let q = 0; q < v.length; q++) e += (v[q] - t.v[q]) ** 2; if (e < bd) { bd = e; best = t.d; } }
    if (bd > 8) return null; s += best;
  }
  return Number(s);
}
