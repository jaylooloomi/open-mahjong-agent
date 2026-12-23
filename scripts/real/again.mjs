// 一將結束的結算畫面：右下「再玩一局」黃鈕。比對按鈕上的深色字形（Jaccard），上下左右小範圍位移搜尋
import { load } from './hand.mjs';
import { glyph } from '../../sites/godcome/assets.js';
const W = 100, H = 28, X0 = 840, Y0 = 718; // 樣板：again-end1 的字框（左上角）
const mask = (im, x0, y0) => { const m = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const xx = x0 + x, yy = y0 + y; if (xx < 0 || yy < 0 || xx >= im.width || yy >= im.height) continue; const i = 4 * (yy * im.width + xx); m[y * W + x] = Math.max(im.data[i], im.data[i + 1], im.data[i + 2]) < 90 ? 1 : 0; } return m; };
let TPL = null;
export function againScore(im) {
  if (!TPL) TPL = mask(glyph('again'), X0, Y0);
  // 按鈕位置會變（有「玩大局」時「再玩一局」往左移）：整條底部橫向粗掃，再在最佳點附近細掃
  let best = { j: 0, x: 0, y: 0 };
  const tryAt = (x, y) => { const m = mask(im, x, y); let both = 0, any = 0; for (let i = 0; i < m.length; i++) { if (m[i] && TPL[i]) both++; if (m[i] || TPL[i]) any++; } const j = any ? both / any : 0; if (j > best.j) best = { j, x, y }; };
  for (let y = Y0 - 24; y <= Y0 + 24; y += 4) for (let x = 20; x <= im.width - W - 10; x += 4) tryAt(x, y);
  const c = { ...best }; for (let y = c.y - 4; y <= c.y + 4; y++) for (let x = c.x - 4; x <= c.x + 4; x++) tryAt(x, y);
  return best;
}
export function findAgain(im) { const b = againScore(im); return b.j > 0.55 ? { x: b.x + W / 2, y: b.y + H / 2 } : null; }
if (process.argv[1]?.endsWith('again.mjs')) for (const f of process.argv.slice(2)) { const im = load(f); const b = againScore(im); console.log(f.split('/').pop(), b.j.toFixed(2), JSON.stringify(findAgain(im))); }
