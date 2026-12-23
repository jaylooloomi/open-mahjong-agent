// 牌桌：畫面中間上方的「場次」兩個字（白字黑邊）。後面的場次代碼長短不一，整串置中，所以左右掃一段
import { load } from './hand.mjs';
import { glyph } from '../../sites/godcome/assets.js';
const W = 52, H = 26;
// 字是白芯加黑邊：背景很淺時白芯看不出來，就看黑邊；背景很深時黑邊看不出來，就看白芯。兩種都比，取高的
const mask = (im, x0, y0, dark) => { const m = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 4 * ((y0 + y) * im.width + x0 + x); const v = dark ? Math.max(im.data[i], im.data[i + 1], im.data[i + 2]) < 90 : Math.min(im.data[i], im.data[i + 1], im.data[i + 2]) > 225; m[y * W + x] = v ? 1 : 0; } return m; };
let TPL = null;
export function tableScore(im) {
  // 樣板：紫色桌、藍綠色桌各一張（找出各自「場次」的位置）
  if (!TPL) TPL = [['table-purple', 404, 170], ['table-teal', 403, 170]].map(([f, x, y]) => { const t = glyph(f); return [mask(t, x, y, false), mask(t, x, y, true)]; });
  let best = 0;
  for (let y0 = 166; y0 <= 176; y0 += 2) for (let x0 = 370; x0 <= 440; x0 += 1) for (const k of [0, 1]) { const m = mask(im, x0, y0, k === 1); for (const tp of TPL) { const t = tp[k]; let both = 0, any = 0; for (let i = 0; i < m.length; i++) { if (m[i] && t[i]) both++; if (m[i] || t[i]) any++; } const j = any ? both / any : 0; if (j > best) best = j; } }
  return best;
}
if (process.argv[1]?.endsWith('table.mjs')) for (const f of process.argv.slice(2)) console.log(f.split('/').pop(), tableScore(load(f)).toFixed(2));

// 自我測試：把截圖的背景換成很淺／很深的顏色（字本身不動），看還認不認得
export function fakeBackground(im, rgb) {
  const out = { width: im.width, height: im.height, data: new Uint8ClampedArray(im.data) };
  for (let y = 160; y < 205; y++) for (let x = 360; x < 700; x++) { const i = 4 * (y * im.width + x); const mn = Math.min(out.data[i], out.data[i + 1], out.data[i + 2]), mx = Math.max(out.data[i], out.data[i + 1], out.data[i + 2]); if (mn <= 225 && mx >= 90) { out.data[i] = rgb[0]; out.data[i + 1] = rgb[1]; out.data[i + 2] = rgb[2]; } }
  return out;
}
