// 大廳／開新局前的各種廣告（盡量通用）：
// 1. 右上區域的關閉「X」（白 X 或黃底黑 X）
// 2. 「放棄優惠？」確認框：畫面中間左右並排兩顆按鈕 → 一律按左邊（確定關閉），絕不按右邊（把握機會）
// 不碰任何單獨的大按鈕（儲值、購買、馬上去）
import { glyph, picture } from '../../sites/godcome/assets.js';
const px = (im, x, y) => { const i = 4 * (y * im.width + x); return [im.data[i], im.data[i + 1], im.data[i + 2]]; };
const white = ([r, g, b]) => r > 215 && g > 215 && b > 215;
const dark = ([r, g, b]) => r < 90 && g < 90 && b < 90;
const yellow = ([r, g, b]) => r > 200 && g > 160 && b < 90;
const button = ([r, g, b]) => Math.max(r, g, b) - Math.min(r, g, b) > 90 && Math.max(r, g, b) > 170; // 鮮豔的按鈕色
function confirmPair(im) {
  for (let y = 500; y <= 650; y += 4) {
    const run = (x0, x1) => { let best = 0, cur = 0, s = 0, bs = 0; for (let x = x0; x < x1; x++) { if (button(px(im, x, y))) { if (!cur) s = x; cur++; if (cur > best) { best = cur; bs = s; } } else cur = 0; } return { len: best, mid: bs + (best >> 1) }; };
    const L = run(260, 520), R = run(535, 800);
    let gap = 0; for (let x = 510; x < 545; x++) gap += button(px(im, x, y)) ? 1 : 0;
    // 兩顆分開的鈕：中間 510～545 完全沒有按鈕色、兩顆一樣大小（±30%）
    if (L.len > 130 && R.len > 130 && L.len < 260 && R.len < 260 && gap === 0 && Math.abs(L.len - R.len) < 0.3 * L.len && L.mid + (L.len >> 1) < 515
      // 按鈕只有 ~50 高：上下 45 像素就不是按鈕色了（大廳的遊戲卡片很高，會被排除）
      && !button(px(im, L.mid, y - 45)) && !button(px(im, L.mid, y + 75)) && !button(px(im, R.mid, y - 45)) && !button(px(im, R.mid, y + 75))) return { x: L.mid, y: y + 4, what: '確認框按左邊（確定關閉）' };
  }
  return null;
}
export function findClose(im) {
  for (let cy = 175; cy <= 300; cy++) for (let cx = 850; cx <= 1042; cx++) {
    const diag = [], off = [];
    for (const d of [-10, -6, 6, 10]) { diag.push(px(im, cx + d, cy + d), px(im, cx + d, cy - d)); off.push(px(im, cx + d, cy), px(im, cx, cy + d)); }
    if (diag.every(white) && off.filter(white).length <= 2) return { x: cx, y: cy, what: '關閉廣告（白 X）' };
    { const dg = []; for (const d of [-7, -4, 4, 7]) dg.push(px(im, cx + d, cy + d), px(im, cx + d, cy - d));
      if (dg.every(dark) && off.filter(yellow).length >= 6) return { x: cx, y: cy, what: '關閉廣告（黃底 X）' }; }
  }
  return confirmPair(im);
}
// 大廳：跟存下來的大廳畫面比（標誌＋「馬上玩」卡），像就按「馬上玩」
let LOBBY = null;
// 樣板已經是每 6 像素取一點的縮圖：整張讀；截圖則在那個範圍每 6 像素取一點
const region = (im, thumb = false) => { const v = []; const [x0, y0, x1, y1, d] = thumb ? [0, 0, im.width, im.height, 1] : [20, 180, 900, 620, 6]; for (let y = y0; y < y1; y += d) for (let x = x0; x < x1; x += d) { const p = px(im, x, y); v.push(p[0] + p[1] + p[2]); } const m = v.reduce((a, b) => a + b) / v.length; let s = 0; for (let i = 0; i < v.length; i++) { v[i] -= m; s += v[i] ** 2; } s = Math.sqrt(s) || 1; return v.map((a) => a / s); };
export function lobbyScore(im) { LOBBY ??= region(picture('lobby'), true); const v = region(im); let d = 0; for (let i = 0; i < v.length; i++) d += v[i] * LOBBY[i]; return d; }
export const PLAY_NOW = { x: 198, y: 480 }; // 使用者要點「自選底台」（不是「馬上玩」）
// 「自選底台」頁：跟存下來的畫面比（標題列＋第一排 100 底 50 台），像就按第一排
let PICK = null;
export function pickScore(im) { PICK ??= region(picture('pick'), true); const v = region(im); let d = 0; for (let i = 0; i < v.length; i++) d += v[i] * PICK[i]; return d; }
export const PICK_100_50 = { x: 660, y: 307 };
// 「100 底 50 台」那一列的位置會變（金幣多了會多出別的場次、清單會捲動）：不寫死位置，
// 用 pick1 那一列的字形（亮字：數字黃、字白）整個清單上下掃，找到吻合的那列才點；找不到就不點。
const RW = 250, RH = 40, RX = 400, RY = 288;
const textMask = (im, x0, y0) => { const m = new Uint8Array(RW * RH); for (let y = 0; y < RH; y++) for (let x = 0; x < RW; x++) { const xx = x0 + x, yy = y0 + y; if (yy < 0 || yy >= im.height || xx >= im.width) continue; const i = 4 * (yy * im.width + xx); const r = im.data[i], g = im.data[i + 1], b = im.data[i + 2]; m[y * RW + x] = (r > 200 && g > 190) ? 1 : 0; } return m; };
let ROW = null;
export function find100x50(im) {
  ROW ??= textMask(glyph('row100x50'), RX, RY);
  let best = { j: 0, x: 0, y: 0 };
  for (let y = 230; y <= im.height - RH - 2; y += 2) for (let x = RX - 40; x <= RX + 40; x += 4) { const m = textMask(im, x, y); let both = 0, any = 0; for (let i = 0; i < m.length; i++) { if (m[i] && ROW[i]) both++; if (m[i] || ROW[i]) any++; } const j = any ? both / any : 0; if (j > best.j) best = { j, x, y }; }
  return best.j > 0.75 ? { x: best.x + 260, y: best.y + RH / 2, j: best.j } : { j: best.j };
}
