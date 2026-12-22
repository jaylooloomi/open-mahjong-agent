// 別家頭上的「聽」標記（宣告聽牌）：只比亮度，深色字配淺色底；座位 1 下家（右）、2 對家（上）、3 上家（左）
import { load } from './hand.mjs';
export const BADGE = { 1: [844, 356], 2: [617, 231], 3: [207, 357] };
const W = 28, H = 30;
function lum(im, x0, y0) { const v = new Float32Array(W * H); let k = 0; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 4 * ((y0 + y) * im.width + x0 + x); v[k++] = im.data[i] + im.data[i + 1] + im.data[i + 2]; } let m = 0; for (const a of v) m += a; m /= v.length; let s = 0; for (let i = 0; i < v.length; i++) { v[i] -= m; s += v[i] ** 2; } s = Math.sqrt(s) || 1; for (let i = 0; i < v.length; i++) v[i] /= s; return v; }
let TPL = null;
const tpl = () => (TPL ??= [['output/real/shots/lobby1.png', 1], ['output/real/shots/lobby1.png', 2], ['output/real/shots/chowpick1.png', 3]].map(([f, seat]) => lum(load(f), BADGE[seat][0] - W / 2, BADGE[seat][1] - H / 2)));
export function badgeScores(im) {
  const out = {};
  for (const [seat, [cx, cy]] of Object.entries(BADGE)) { let best = -1; for (let dy = -6; dy <= 6; dy += 2) for (let dx = -6; dx <= 6; dx += 2) { const v = lum(im, cx - W / 2 + dx, cy - H / 2 + dy); for (const t of tpl()) { let d = 0; for (let i = 0; i < v.length; i++) d += v[i] * t[i]; if (d > best) best = d; } } out[seat] = +best.toFixed(2); }
  return out;
}
export const readyBadges = (im) => { const s = badgeScores(im); return [false, s[1] > 0.7, s[2] > 0.7, s[3] > 0.7]; };
if (process.argv[1]?.endsWith('badges.mjs')) for (const f of process.argv.slice(2)) console.log(f, badgeScores(load(f)));
