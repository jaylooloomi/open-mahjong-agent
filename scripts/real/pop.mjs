// 出牌放大圈：剛打出的牌會在打牌那家前面放大顯示（金色外框、深色圓底、中間一張大牌）
// readPop(im, T) → { position, label, score } 或 null；position 0 自己、1 下家、2 對家、3 上家；讀不清 label = '?'
import { classify, vec } from './hand.mjs';
// 四家放大圈圓心（1053 寬的視窗截圖）
export const POP_CENTERS = [[527, 612], [797, 430], [527, 324], [273, 430]];
const MIN_RING = 0.6, MIN_SCORE = 0.9;
const COS = Array.from({ length: 32 }, (_, a) => [Math.cos(a * Math.PI / 16), Math.sin(a * Math.PI / 16)]);
/** 金框分數：外圈 (r 62~68) 有金色、內側 (r 55) 是深色圓底，兩者都要有 */
export function ringScore(im, cx, cy) {
  let g = 0, d = 0; const W = im.width, H = im.height;
  for (const [c, s] of COS) {
    let gg = 0;
    for (const r of [62, 65, 68]) { const x = Math.round(cx + r * c), y = Math.round(cy + r * s); if (x < 0 || y < 0 || x >= W || y >= H) continue; const i = 4 * (y * W + x), R = im.data[i], G = im.data[i + 1], B = im.data[i + 2]; if (R > 150 && G > 110 && R - B > 80) { gg = 1; break; } }
    g += gg;
    const x = Math.round(cx + 55 * c), y = Math.round(cy + 55 * s);
    if (x >= 0 && y >= 0 && x < W && y < H) { const i = 4 * (y * W + x); if (im.data[i] + im.data[i + 1] + im.data[i + 2] < 200) d++; }
  }
  return Math.min(g, d) / COS.length;
}
export function findPop(im) {
  if (im.width !== 1053) return null;
  let best = null;
  POP_CENTERS.forEach(([x0, y0], position) => {
    for (let dy = -4; dy <= 4; dy += 2) for (let dx = -4; dx <= 4; dx += 2) { const s = ringScore(im, x0 + dx, y0 + dy); if (!best || s > best.ring) best = { position, ring: s, cx: x0 + dx, cy: y0 + dy }; }
  });
  return best && best.ring >= MIN_RING ? best : null;
}
export function readPop(im, T) {
  const p = findPop(im); if (!p) return null;
  // 粗找 9 格，再在最好的位置上下左右各 2 像素、窄一點的框細找（約 14 次比對）
  const at = (x, y, w) => { const r = classify(T, vec(im, 0, 0, [x, y, w, 92])); return { ...r, x, y, w }; };
  let b = null;
  for (const dx of [-35, -31, -27]) for (const dy of [-48, -44, -40]) { const r = at(p.cx + dx, p.cy + dy, 64); if (!b || r.score > b.score) b = r; }
  const c = b;
  for (const [ox, oy, w] of [[-2, 0, 64], [2, 0, 64], [0, -2, 64], [0, 2, 64], [0, 0, 58], [3, 0, 58]]) { const r = at(c.x + ox, c.y + oy, w); if (r.score > b.score) b = r; }
  return { position: p.position, label: b.score >= MIN_SCORE ? b.label : '?', score: b.score, ring: p.ring };
}
