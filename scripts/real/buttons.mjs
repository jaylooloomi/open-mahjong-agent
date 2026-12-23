import { load } from './hand.mjs';
// 動作列兩種排法（輪到你能聽時中間多一段說明，碰槓聽往左、胡往右）
export const LAYOUTS = { claim: [126, 291, 455, 619, 784], turn: [126, 259, 392, 526, 815] };
export const NAMES = ['chow', 'pong', 'kong', 'ready', 'win'];
const kindOf = (p) => { const [r, g, b] = p; if (r > 180 && g > 50 && g < 150 && b < 70) return 'lit'; if (b > 170 && r < 90) return 'lit'; if (g > 120 && g > r + 60 && g > b + 40) return 'lit'; if (r > 180 && b > 90 && g < 120 && r > g + 80) return 'lit'; /* 粉紅「自摸」 */ if (Math.abs(r - g) < 12 && Math.abs(g - b) < 12 && r > 40 && r < 120) return 'dark'; return 'none'; };
export const CANCEL = { x: 947, y: 551 };
const Y = 550;
// 某個 x 位置的按鈕是不是亮的（不管版面認成哪一種）
export function litAt(im, x) {
  const px = (a, b) => { const i = 4 * (b * im.width + a); return [im.data[i], im.data[i + 1], im.data[i + 2]]; };
  const c = px(CANCEL.x - 30, CANCEL.y); if (!(c[0] > 160 && c[1] < 60 && c[2] < 60)) return false;
  return [[x - 40, Y - 12], [x + 40, Y + 12], [x - 40, Y + 12], [x + 40, Y - 12]].filter(([a, b]) => kindOf(px(a, b)) === 'lit').length >= 2;
}
export function buttons(im) {
  const px = (x, y) => { const i = 4 * (y * im.width + x); return [im.data[i], im.data[i + 1], im.data[i + 2]]; };
  const c = px(CANCEL.x - 30, CANCEL.y);
  const bar = c[0] > 160 && c[1] < 60 && c[2] < 60;
  if (!bar) return null;
  const kind = kindOf;
  const ring = (x) => [[x - 40, Y - 12], [x + 40, Y + 12], [x - 40, Y + 12], [x + 40, Y - 12]].map(([a, b]) => kind(px(a, b)));
  let best = null;
  for (const [name, xs] of Object.entries(LAYOUTS)) {
    const rs = xs.map(ring);
    const fit = rs.reduce((s, r) => s + r.filter((k) => k !== 'none').length, 0);
    if (!best || fit > best.fit) best = { name, fit, rs, xs };
  }
  const out = { layout: best.name, fit: best.fit };
  NAMES.forEach((n, i) => { const r = best.rs[i]; out[n] = r.filter((k) => k === 'lit').length >= 2 ? 'lit' : 'dark'; out[`${n}X`] = best.xs[i]; });
  return out;
}
if (process.argv[1]?.endsWith('buttons.mjs')) for (const f of process.argv.slice(2)) { const b = buttons(load(`output/real/shots/${f}`)); console.log(f, b ? `${b.layout}(${b.fit}) ` + NAMES.filter((n) => b[n] === 'lit').join(',') : '沒有動作列'); }
