// 「自摸」兩個字：不看按鈕顏色，只看白字字形（官方換按鈕顏色也認得）。整條動作列橫向搜尋
import { load } from './hand.mjs';
import { glyph } from '../../sites/godcome/assets.js';
const W = 78, H = 40, X0 = 745, Y0 = 530; // 樣板：tsumo1 的字框
const mask = (im, x0, y0) => { const m = new Uint8Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const xx = x0 + x, yy = y0 + y; if (xx < 0 || yy < 0 || xx >= im.width || yy >= im.height) continue; const i = 4 * (yy * im.width + xx); m[y * W + x] = Math.min(im.data[i], im.data[i + 1], im.data[i + 2]) > 200 ? 1 : 0; } return m; };
let TPL = null;
export function tsumoScore(im) {
  TPL ??= mask(glyph('tsumo'), X0, Y0);
  let best = { j: 0, x: 0, y: 0 };
  const tryAt = (x, y) => { const m = mask(im, x, y); let both = 0, any = 0; for (let i = 0; i < m.length; i++) { if (m[i] && TPL[i]) both++; if (m[i] || TPL[i]) any++; } const j = any ? both / any : 0; if (j > best.j) best = { j, x, y }; };
  // 只在動作列各格附近找（吃碰槓聽胡兩種排法的 7 個位置），快很多
  for (const cx of [126, 259, 291, 392, 455, 526, 619, 784, 815]) for (let y = Y0 - 12; y <= Y0 + 12; y += 4) for (let x = cx - W / 2 - 16; x <= cx - W / 2 + 16; x += 4) tryAt(x, y);
  const c = { ...best }; for (let y = c.y - 3; y <= c.y + 3; y++) for (let x = c.x - 3; x <= c.x + 3; x++) tryAt(x, y);
  return best;
}
export function findTsumo(im) { const b = tsumoScore(im); return b.j > 0.6 ? { x: b.x + W / 2, y: b.y + H / 2, j: b.j } : null; }
if (process.argv[1]?.endsWith('tsumo.mjs')) for (const f of process.argv.slice(2)) { const im = load(f); const a = Date.now(); const b = tsumoScore(im); console.log(f.split('/').pop(), b.j.toFixed(2), JSON.stringify(findTsumo(im)), Date.now() - a, 'ms'); }
