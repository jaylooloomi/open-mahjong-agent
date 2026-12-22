// 圈風與門風：左下「東風X局」第一個字＝圈風；右下綠框「門風X」第三個字＝自己的門風（由此反推莊家）。
// 白字二值化（不看底色），跟截圖切出的東南西北字形比 Jaccard，上下左右小範圍位移。
import { load } from './hand.mjs';
const GW = 24, GH = 24;
const mask = (im, x0, y0) => { const m = new Uint8Array(GW * GH); for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const xx = x0 + x, yy = y0 + y; if (xx < 0 || yy < 0 || xx >= im.width || yy >= im.height) continue; const i = 4 * (yy * im.width + xx); m[y * GW + x] = Math.min(im.data[i], im.data[i + 1], im.data[i + 2]) > 190 ? 1 : 0; } return m; };
const ROUND = { x: 22, y: 722 }, SEAT = { x: 1020, y: 722 };
// 樣板來源：[檔名, 位置, 字]
const SRC = [['three-s-left1', ROUND, '東'], ['three-s-left1', { x: 70, y: 722 }, '西'], ['three-s-left1', SEAT, '北'], ['now', SEAT, '東'], ['purple1', SEAT, '南']];
let TPL = null;
function tpl() {
  if (TPL) return TPL; TPL = [];
  const path = (f) => (f === 'now' ? 'output/real/shots/wind-east.png' : f === 'end-south' ? 'output/real/shots/wind-south.png' : `output/real/shots/${f}.png`);
  for (const [f, p, ch] of SRC) { const im = load(path(f)); let best = null; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const m = mask(im, p.x + dx, p.y + dy); const n = m.reduce((a, b) => a + b, 0); if (!best || n > best.n) best = { m, n }; } TPL.push({ ch, m: best.m }); }
  return TPL;
}
function readAt(im, p) {
  let best = { ch: null, j: 0 };
  for (const t of tpl()) for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) { const m = mask(im, p.x + dx, p.y + dy); let both = 0, any = 0; for (let i = 0; i < m.length; i++) { if (m[i] && t.m[i]) both++; if (m[i] || t.m[i]) any++; } const j = any ? both / any : 0; if (j > best.j) best = { ch: t.ch, j }; }
  return best.j > 0.6 ? best.ch : null;
}
export const readRoundWind = (im) => readAt(im, ROUND);
export const readSeatWind = (im) => readAt(im, SEAT);
// 自己的門風 → 莊家在哪一家（0 自己、1 下家、2 對家、3 上家）：門風東＝莊家是自己；南＝莊家是上家…
export function dealerSeat(seatWind) { const w = '東南西北'.indexOf(seatWind); return w < 0 ? null : (4 - w) % 4; }
if (process.argv[1]?.endsWith('wind.mjs')) for (const f of process.argv.slice(2)) { const im = load(f); console.log(f.split('/').pop(), readRoundWind(im), readSeatWind(im), dealerSeat(readSeatWind(im))); }
