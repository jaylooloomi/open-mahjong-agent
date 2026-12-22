// 牌背（暗槓）辨識：不寫死顏色（官方會換牌背、牌桌），只看形狀：
//  1. 牌面範圍裡大多是同一個顏色（中位數附近），而且不是紙色（不是正面朝上的牌）；
//  2. 大小跟一張牌一樣：牌面外面一點（上下／左右）就不是這個顏色（不是一大片桌面、也不是立著的手牌那一長條）；
//  3. 相鄰兩張之間有邊框（顏色跟牌背不一樣的細線）；
//  4. 連續 3～4 張，再過去一張就不是同色牌背（5 張以上是牌牆／手牌，不算）。
// map(a, c)：牌面座標（a 往牌面右邊、c 往牌面下面，0～1）→ 畫面像素 [x, y]。
const px = (im, x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= im.width || y >= im.height) return null; const i = 4 * (y * im.width + x); return [im.data[i], im.data[i + 1], im.data[i + 2]]; };
export const cdist = (a, b) => (a && b ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 999);
const paperish = (p) => Math.min(p[0], p[1], p[2]) > 120 && Math.max(p[0], p[1], p[2]) - Math.min(p[0], p[1], p[2]) < 50;
const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
export const _n = { calls: 0 };
/** 這一格是不是一張牌背：是 → 回牌背顏色 [r,g,b]；不是 → null */
export function backFace(im, map, need = null) {
  _n.calls++;
  const pts = [];
  for (const a of [0.2, 0.35, 0.5, 0.65, 0.8]) for (const c of [0.15, 0.3, 0.45, 0.6, 0.75, 0.9]) { const p = px(im, ...map(a, c)); if (!p) return null; pts.push(p); }
  const C = [0, 1, 2].map((q) => med(pts.map((p) => p[q])));
  if (paperish(C)) return null;
  let near = 0, pap = 0; for (const p of pts) { if (cdist(p, C) < 45) near++; if (paperish(p)) pap++; }
  if (near < 0.75 * pts.length || pap > 0.15 * pts.length) return null;
  // 大小跟牌一樣：牌面上下外面（c 方向）至少一邊不是這個顏色（另一邊可能是同色的牌側面）；
  // 兩邊都同色＝一大片（桌面、立著的手牌）
  let sides = 0; for (const c of [-0.45, 1.45]) { let same = 0; for (const a of [0.3, 0.5, 0.7]) if (cdist(px(im, ...map(a, c)), C) < 45) same++; if (same >= 2) sides++; }
  if (sides >= 2) return null;
  // need：指定哪一邊（c 值）一定要不同色。平放的牌，畫面上方是桌面、下方是同色的牌側面；立著的手牌上方也是牌背 → 不算
  if (need != null) { let same = 0; for (const a of [0.3, 0.5, 0.7]) if (cdist(px(im, ...map(a, need)), C) < 45) same++; if (same >= 2) return null; }
  return C;
}
/** 兩格之間（a 從 a0 到 a1）有沒有邊框：某一點跟牌背顏色差很多 */
export function joint(im, map, C, a0, a1) {
  for (const c of [0.3, 0.5, 0.7]) for (let k = 0; k <= 8; k++) { const a = a0 + (a1 - a0) * k / 8; if (cdist(px(im, ...map(a, c)), C) > 40) return true; }
  return false;
}
/**
 * 從 start 開始一格一格往後看（cell(k) 回第 k 格的 map），最多 4 張連續同色牌背。
 * 回 { n, C }：n＝連續幾張；前一格（k=-1）或第 5 格也是同色牌背 → 一長條（牌牆、手牌），回 n=0。
 * need：見 backFace。
 * jointA：[a0, a1] 兩張之間邊框在第 k 格 map 的 a 範圍（不檢查就給 null）
 */
export function backRun(im, cell, jointA = null, need = null) {
  const C = backFace(im, cell(0), need); if (!C) return { n: 0 };
  let n = 1;
  while (n < 5) { const c2 = backFace(im, cell(n), need); if (!c2 || cdist(c2, C) > 40) break; if (jointA && !joint(im, cell(n - 1), C, ...jointA)) break; n++; }
  if (n > 4) return { n: 0 };
  const prev = backFace(im, cell(-1)); if (prev && cdist(prev, C) < 40) return { n: 0 };
  return { n, C };
}
