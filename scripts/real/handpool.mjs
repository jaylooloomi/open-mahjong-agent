// 手牌平行辨識：開幾條比對執行緒，每一輪要比的格子一次丟出去，分給各執行緒同時算。結果跟 reader.readHand 完全一樣。
import { Worker } from 'node:worker_threads';
import { vec, SLOTS } from './hand.mjs';
export async function makePool(n = 4) {
  const ws = []; const wait = new Map(); let seq = 0;
  await Promise.all(Array.from({ length: n }, () => new Promise((ok) => { const w = new Worker(new URL('./clsworker.mjs', import.meta.url)); w.on('message', (m) => { if (m.ready) { ws.push(w); ok(); return; } const f = wait.get(m.id); wait.delete(m.id); f(m.out); }); })));
  async function many(vs) {
    if (!vs.length) return [];
    const L = vs[0].length, k = Math.min(ws.length, vs.length), per = Math.ceil(vs.length / k), jobs = [];
    for (let j = 0; j < k; j++) { const part = vs.slice(j * per, (j + 1) * per); if (!part.length) continue; const a = new Float64Array(part.length * L); part.forEach((v, i) => a.set(v, i * L)); const id = ++seq; jobs.push(new Promise((ok) => { wait.set(id, ok); ws[j].postMessage({ id, buf: a.buffer, L }, [a.buffer]); })); }
    return (await Promise.all(jobs)).flat().map(([label, score, margin]) => ({ label, score, margin }));
  }
  return { many, close: () => ws.forEach((w) => w.terminate()) };
}
// 跟 reader.readHand 一樣的流程；paper/top 用 reader 匯出的同一套判斷
export function makeAsyncHand(pool, R) {
  return async function readHandP(im) {
    const pos = []; for (let dy = -20; dy <= 4; dy += 4) for (let dx = -14; dx <= 10; dx += 2) pos.push([dx, dy]);
    const rs0 = await pool.many(pos.flatMap(([dx, dy]) => [13, 14, 15].map((k) => vec(im, SLOTS[k] + dx, dy))));
    let bestDx = 0, bestDy = 0, bs = -1;
    pos.forEach(([dx, dy], i) => { const sum = rs0[3 * i].score + rs0[3 * i + 1].score + rs0[3 * i + 2].score; if (sum > bs) { bs = sum; bestDx = dx; bestDy = dy; } });
    const DYS = [bestDy - 20, bestDy]; const rs = new Array(17), dxs = new Array(17).fill(bestDx); let cur = bestDx;
    for (let k = 15; k >= 0; k--) {
      let b = null;
      for (const span of [6, 16]) {
        if (b && b.score > 0.8) break;
        const c = []; for (let d = cur - span; d <= cur + span; d += 2) for (const dy of DYS) c.push([d, dy]);
        const r = await pool.many(c.map(([d, dy]) => vec(im, SLOTS[k] + d, dy)));
        r.forEach((x, i) => { if (!b || x.score > b.score) b = { ...x, d: c[i][0] }; });
      }
      rs[k] = b; if (b.score > 0.7) cur = b.d; dxs[k] = b.score > 0.7 ? b.d : cur;
    }
    { const c = []; for (const dy of DYS) for (let d = -6; d <= 6; d += 2) c.push([d, dy]); const r = await pool.many(c.map(([d, dy]) => vec(im, SLOTS[16] + d, dy))); let b = null; for (const x of r) if (!b || x.score > b.score) b = x; rs[16] = b; }
    return R.finishHand(im, rs, dxs, bestDx, bestDy);
  };
}
