import { load, SLOTS } from './hand.mjs';
// 手牌每格牌面邊緣（避開圖案）的顏色：沒亮是淡藍，亮的是白
export function lights(im, dx = 0) {
  return SLOTS.map((x0, k) => { let r = 0, g = 0, b = 0, n = 0; const x = x0 + (k < 16 ? dx : 0); for (let y = 624; y < 630; y++) for (let xx = x + 8; xx < x + 50; xx += 3) { const i = 4 * (y * im.width + xx); r += im.data[i]; g += im.data[i + 1]; b += im.data[i + 2]; n++; } return Math.round((r + g + b) / 3 / n); });
}
if (process.argv[1]?.endsWith('hl.mjs')) for (const f of process.argv.slice(2)) console.log(f, lights(load(f)).join(' '));
