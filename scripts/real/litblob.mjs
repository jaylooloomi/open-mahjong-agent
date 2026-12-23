// 找畫面下方亮著的橘色圓鈕（槓／碰亮起時的顏色），不寫死位置：在按鈕列高度掃整條，取最大的一團
// findLitBlob(im) → { x, y, n } 或 null
export function findLitBlob(im, y0 = 490, y1 = 610) {
  const W = im.width; let n = 0, sx = 0, sy = 0; const cols = new Map();
  for (let y = y0; y < Math.min(y1, im.height); y += 2) for (let x = 0; x < W; x += 2) {
    const i = 4 * (y * W + x), r = im.data[i], g = im.data[i + 1], b = im.data[i + 2];
    if (r > 220 && g > 60 && g < 150 && b < 60) { n++; sx += x; sy += y; const c = Math.floor(x / 40); cols.set(c, (cols.get(c) || 0) + 1); }
  }
  if (n < 250) return null;
  // 只取最密的那一段（避免兩個亮鈕平均到中間）
  let best = null; for (const [c, k] of cols) if (!best || k > best[1]) best = [c, k];
  let m = 0, ax = 0, ay = 0;
  for (let y = y0; y < Math.min(y1, im.height); y += 2) for (let x = Math.max(0, (best[0] - 2) * 40); x < Math.min(W, (best[0] + 3) * 40); x += 2) {
    const i = 4 * (y * W + x), r = im.data[i], g = im.data[i + 1], b = im.data[i + 2];
    if (r > 220 && g > 60 && g < 150 && b < 60) { m++; ax += x; ay += y; }
  }
  return { x: Math.round(ax / m), y: Math.round(ay / m), n: m };
}
if (process.argv[1]?.endsWith('litblob.mjs')) { const { load } = await import('./hand.mjs'); for (const f of process.argv.slice(2)) console.log(f, JSON.stringify(findLitBlob(load(f)))); }
