// 上家（左）副露：沿著左邊牌牆斜斜往下排，牌橫躺。用斜的取樣框（vecAffine）對齊牌面，再跟手牌樣板比
import { vecAffine, packTemplates } from './hand.mjs';
// 先看取樣框裡是不是大多是紙色（亮、不飽和）：不是就不用比樣板（省時間；桌面什麼顏色都一樣不像紙）
function papery(im, o, U, V) { let p = 0, n = 0; for (const a of [0.2, 0.5, 0.8]) for (const c of [0.15, 0.4, 0.65, 0.9]) { const x = Math.round(o[0] + a * U[0] + c * V[0]), y = Math.round(o[1] + a * U[1] + c * V[1]); const i = 4 * (y * im.width + x); const r = im.data[i], g = im.data[i + 1], b = im.data[i + 2]; n++; if (Math.min(r, g, b) > 120 && Math.max(r, g, b) - Math.min(r, g, b) < 60) p++; } return p / n >= 0.4; }
const NONE = { label: null, score: 0 };
const PK = new WeakMap(); const classify = (T, v) => { let p = PK.get(T); if (!p) PK.set(T, p = packTemplates(T)); return p.classify(v); };
import { kindFromLabel as kindOf } from '../../src/core/tiles.js';
const SK = -0.45, N = Math.hypot(SK, 1);
function at(T, im, ox, oy, ul = 10, vl = 28) {
  const U = [SK / N * ul, 1 / N * ul], V = [-vl, 0];
  const o = [ox + vl, oy]; return papery(im, o, U, V) ? classify(T, vecAffine(im, o, U, V)) : NONE;
}
export function readLeftMelds(T, im) {
  // 起點：最上面那張（第一組放在最靠牌牆上端）
  let b = null;
  for (let oy = 296; oy <= 340; oy += 2) for (let ox = 240; ox <= 300; ox += 2) { const r = at(T, im, ox, oy); if (r.score > 0.8 && (!b || oy < b.oy - 4 || (Math.abs(oy - b.oy) <= 4 && r.score > b.score))) b = { ...r, ox, oy }; }
  if (!b) return { tiles: [], groups: [] };
  const tiles = [b]; let { ox, oy } = b;   while (tiles.length < 20 && oy < 560) {
    // 下一張大約在 (−4.5, +10.5)；組跟組之間多一點空隙
    // 同一組裡的下一張先找近的（dy 8～13），找不到才當作換組、往遠一點找（dy 14～22）
    let nb = null;
    for (const [d0, d1] of [[8, 13], [14, 22]]) { if (nb && nb.score >= 0.7) break; for (let dy = d0; dy <= d1; dy++) for (let dx = -14; dx <= 0; dx += 2) { const r = at(T, im, ox + dx, oy + dy); if (!nb || r.score > nb.score) nb = { ...r, ox: ox + dx, oy: oy + dy, gap: dy > 13 }; } }
    if (nb.score < 0.55) break;
    tiles.push(nb); ({ ox, oy } = nb);
  }
  // 依空隙分組；只留合理的（三張一樣、四張一樣、同花色連續三張）
  // 越往下透視越大，間距會變：比前一個間距大 2.5 像素以上就是換組
  const raw = [[tiles[0].label]]; let prev = null;
  for (let i = 1; i < tiles.length; i++) { const dy = tiles[i].oy - tiles[i - 1].oy; if (prev != null && dy - prev >= 2.5) { raw.push([]); prev = null; } else prev = dy; raw[raw.length - 1].push(tiles[i].label); }
  const ok = (g) => { const k = g.map(kindOf).sort((a, b) => a - b); if ((g.length === 3 || g.length === 4) && k.every((x) => x === k[0])) return true; return g.length === 3 && k[0] < 27 && Math.floor(k[0] / 9) === Math.floor(k[2] / 9) && k[1] === k[0] + 1 && k[2] === k[0] + 2; };
  const groups = raw.filter(ok).map((g) => g.sort((a, b) => kindOf(a) - kindOf(b)));
  return { tiles: tiles.map((t) => `${t.label}${t.score.toFixed(2)}@${t.ox},${t.oy}`), groups };
}

// 下家（右）副露：右下角開始，沿著右邊牌牆往左上排；牌橫躺，方向跟上家相反（轉 180 度）
const SKR = 0.6, NR = Math.hypot(SKR, 1);
function atR(T, im, ox, oy, ul = 13, vl = 32) {
  const U = [-SKR / NR * ul, -1 / NR * ul], V = [vl, 0];
  const o = [ox - U[0], oy - U[1]]; return papery(im, o, U, V) ? classify(T, vecAffine(im, o, U, V)) : NONE;
}
export function readRightMelds(T, im) {
  // 起點：最下面那張（第一組靠近我們這邊）
  let b = null;
  for (let oy = 610; oy >= 520; oy -= 2) for (let ox = 880; ox <= 960; ox += 2) { const r = atR(T, im, ox, oy); if (r.score > 0.8 && (!b || oy > b.oy + 4 || (Math.abs(oy - b.oy) <= 4 && r.score > b.score))) b = { ...r, ox, oy }; }
  if (!b) return { tiles: [], groups: [] };
  const tiles = [b]; let { ox, oy } = b;
  while (tiles.length < 20 && oy > 300) {
    let nb = null;
    for (const [d0, d1] of [[8, 17], [18, 26]]) { if (nb && nb.score >= 0.7) break; for (let dy = d0; dy <= d1; dy++) for (let dx = 0; dx <= 16; dx += 2) { const r = atR(T, im, ox - dx, oy - dy); if (!nb || r.score > nb.score) nb = { ...r, ox: ox - dx, oy: oy - dy }; } }
    if (nb.score < 0.55) break;
    tiles.push(nb); ({ ox, oy } = nb);
  }
  return group(tiles, (a, b) => a.oy - b.oy);
}
function group(tiles, dist) {
  const raw = [[tiles[0].label]]; let prev = null;
  for (let i = 1; i < tiles.length; i++) { const d = Math.abs(dist(tiles[i], tiles[i - 1])); if (prev != null && d - prev >= 2.5) { raw.push([]); prev = null; } else prev = d; raw[raw.length - 1].push(tiles[i].label); }
  const ok = (g) => { const k = g.map(kindOf).sort((a, b) => a - b); if ((g.length === 3 || g.length === 4) && k.every((x) => x === k[0])) return true; return g.length === 3 && k[0] < 27 && Math.floor(k[0] / 9) === Math.floor(k[2] / 9) && k[1] === k[0] + 1 && k[2] === k[0] + 2; };
  return { tiles: tiles.map((t) => `${t.label}${t.score.toFixed(2)}@${t.ox},${t.oy}`), groups: raw.filter(ok).map((g) => g.sort((a, b) => kindOf(a) - kindOf(b))) };
}

// 第二版：不假設從哪裡開始排（花牌、槓會讓起點不一樣），沿著整條牌牆斜線掃，找分數高的點
function scanLine(T, im, atFn, lineX, y0, y1) {
  const hits = [];
  for (let oy = y0; oy <= y1; oy += 2) { let b = null; const lx = Math.round(lineX(oy)); for (let ox = lx - 14; ox <= lx + 14; ox += 2) { const r = atFn(T, im, ox, oy); if (!b || r.score > b.score) b = { ...r, ox, oy }; } if (b.score > 0.75) hits.push(b); }
  const keep = []; for (const h of hits.sort((a, b) => b.score - a.score)) if (keep.every((k) => Math.abs(k.oy - h.oy) >= 8)) keep.push(h);
  keep.sort((a, b) => a.oy - b.oy);
  if (!keep.length) return { tiles: [], groups: [] };
  return group(keep, (a, b) => a.oy - b.oy);
}
export const readLeftMelds2 = (T, im) => scanLine(T, im, at, (y) => 265 - 0.67 * (y - 318), 296, 520);
export const readRightMelds2 = (T, im) => scanLine(T, im, atR, (y) => 875 + 0.6 * (y - 490), 330, 610);

// 第三版下家：沿斜線找最上面那張，再往右下一張一張走
export function readRightMelds3(T, im) {
  let b = null;
  for (let oy = 330; oy <= 610 && !b; oy += 2) { const lx = Math.round(875 + 0.6 * (oy - 490)); for (let ox = lx - 16; ox <= lx + 16; ox += 2) { const r = atR(T, im, ox, oy); if (r.score > 0.8 && (!b || r.score > b.score)) b = { ...r, ox, oy }; } }
  if (!b) return { tiles: [], groups: [] };
  // 起點附近再細找一次
  for (let oy = b.oy; oy <= b.oy + 4; oy++) for (let ox = b.ox - 3; ox <= b.ox + 3; ox++) { const r = atR(T, im, ox, oy); if (r.score > b.score) b = { ...r, ox, oy }; }
  const tiles = [b]; let { ox, oy } = b;
  while (tiles.length < 20 && oy < 620) {
    let nb = null;
    for (const [d0, d1] of [[8, 17], [18, 26]]) { if (nb && nb.score >= 0.7) break; for (let dy = d0; dy <= d1; dy++) for (let dx = 0; dx <= 16; dx += 2) { const r = atR(T, im, ox + dx, oy + dy); if (!nb || r.score > nb.score) nb = { ...r, ox: ox + dx, oy: oy + dy }; } }
    if (nb.score < 0.55) break;
    tiles.push(nb); ({ ox, oy } = nb);
  }
  return group(tiles, (a, b) => a.oy - b.oy);
}
