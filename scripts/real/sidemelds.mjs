// 上家（左）副露：沿著左邊牌牆斜斜往下排，牌橫躺。用斜的取樣框（vecAffine）對齊牌面，再跟手牌樣板比
import { vecAffine, packTemplates } from './hand.mjs';
import { backFace, cdist } from './backs.mjs';
// 先看取樣框裡是不是大多是紙色（亮、不飽和）：不是就不用比樣板（省時間；桌面什麼顏色都一樣不像紙）
function papery(im, o, U, V) { _cnt.n++; let p = 0, n = 0; for (const a of [0.2, 0.5, 0.8]) for (const c of [0.15, 0.4, 0.65, 0.9]) { const x = Math.round(o[0] + a * U[0] + c * V[0]), y = Math.round(o[1] + a * U[1] + c * V[1]); const i = 4 * (y * im.width + x); const r = im.data[i], g = im.data[i + 1], b = im.data[i + 2]; n++; if (Math.min(r, g, b) > 120 && Math.max(r, g, b) - Math.min(r, g, b) < 60) p++; } return p / n >= 0.4; }
const NONE = { label: null, score: 0 };
export const _cnt = { n: 0, c: 0 };
// 比對加速：先用 1/4 的維度（每隔一格取樣）粗算每種牌的最高分，只留前段班幾種牌再用完整向量精算（精算結果跟原本一模一樣）
const PK = new WeakMap(); let LOW = 0.45, GAP = 0.12;
function pack2(T) {
  const p = packTemplates(T), labs = p.labs, D = 640; const sub = []; for (let gy = 0; gy < 16; gy += 2) for (let gx = 0; gx < 10; gx += 2) for (let q = 0; q < 4; q++) sub.push((gy * 10 + gx) * 4 + q);
  const per = labs.map((l) => T[l]); const S = sub.length;
  const subM = per.map((ts) => { const m = new Float32Array(ts.length * S); ts.forEach((t, j) => { let z = 0; sub.forEach((d) => { z += t[d] * t[d]; }); z = Math.sqrt(z) || 1; sub.forEach((d, i) => { m[j * S + i] = t[d] / z; }); }); return m; });
  const fullM = per.map((ts) => { const m = new Float32Array(ts.length * D); ts.forEach((t, j) => m.set(t, j * D)); return m; });
  const vs = new Float32Array(S);
  return (v) => {
    let z = 0; for (let i = 0; i < S; i++) { vs[i] = v[sub[i]]; z += vs[i] * vs[i]; } z = Math.sqrt(z) || 1; for (let i = 0; i < S; i++) vs[i] /= z;
    const ap = new Float32Array(labs.length); let top = -9;
    for (let li = 0; li < labs.length; li++) { const m = subM[li], n = m.length / S; let b = -9; for (let j = 0; j < n; j++) { let d = 0; const o = j * S; for (let i = 0; i < S; i++) d += vs[i] * m[o + i]; if (d > b) b = d; } ap[li] = b; if (b > top) top = b; }
    // 粗算就很不像（不是牌）：不用精算，直接回低分
    if (top < LOW) { let bi = 0; for (let li = 1; li < labs.length; li++) if (ap[li] > ap[bi]) bi = li; return { label: labs[bi], score: top * 0.5, margin: 0, alt: [] }; }
    const out = [];
    for (let li = 0; li < labs.length; li++) { if (ap[li] < top - GAP) continue; const m = fullM[li], n = m.length / D; let b = -9; for (let j = 0; j < n; j++) { let d = 0; const o = j * D; for (let i = 0; i < D; i++) d += v[i] * m[o + i]; if (d > b) b = d; } out.push([labs[li], b]); }
    out.sort((a, b) => b[1] - a[1]);
    return { label: out[0][0], score: out[0][1], margin: out.length > 1 ? out[0][1] - out[1][1] : 1, alt: out.slice(0, 4) };
  };
}
const classify = (T, v) => { _cnt.c++; let p = PK.get(T); if (!p) PK.set(T, p = pack2(T)); return p(v); };
import { kindFromLabel as kindOf } from '../../src/core/tiles.js';
const SK = -0.45, N = Math.hypot(SK, 1);
function at(T, im, ox, oy, ul = 10, vl = 28) {
  const U = [SK / N * ul, 1 / N * ul], V = [-vl, 0];
  const o = [ox + vl, oy]; return papery(im, o, U, V) ? classify(T, vecAffine(im, o, U, V)) : NONE;
}
export function readLeftMeldsOld(T, im) {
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
export function readRightMelds3Old(T, im) {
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

// ── 第四版（上家、下家共用）：不寫死起點，沿牌牆斜線找到任何一張當種子，再往上、往下兩個方向一張一張走 ──
// 被標記（箭頭、數字圈）蓋住的牌：最多跳過兩格（記成 ?），分組時用同組其他牌補回來。
// 越下面透視越大，取樣框跟著 y 放大。只在「紙色」位置比樣板（papery），跟桌面顏色無關；先粗（2 像素）後細（1 像素）。
function best(f, cands) { let b = null; for (const [ox, oy] of cands) { const r = f(ox, oy); if (r.label && (!b || r.score > b.score)) b = { ...r, ox, oy }; } return b; }
// 細找：附近 ±1 像素再比一次，取最高分；同時把附近每種牌的最高分收進 alt（一組不合法時拿來換）
function refine(f, b, rx = 1, ry = 1) {
  const alt = new Map(); const add = (r) => { for (const [l, sc] of r.alt || []) if (!(alt.get(l) >= sc)) alt.set(l, sc); };
  add(b); let top = b;
  for (let dy = -ry; dy <= ry; dy++) for (let dx = -rx; dx <= rx; dx++) { if (!dx && !dy) continue; const r = f(b.ox + dx, b.oy + dy); if (!r.label) continue; add(r); if (r.score > top.score) top = { ...r, ox: b.ox + dx, oy: b.oy + dy }; }
  return { ...top, alt: [...alt].sort((x, y) => y[1] - x[1]) };
}
function walkSide(f, P) {
  const inb = (y) => y >= P.y0 - 30 && y <= P.y1 + 20;
  // 種子：沿斜線由上往下粗掃，第一個夠像的就停（往上那段之後會再走回去）
  let seed = null;
  for (let oy = P.y0; oy <= P.y1 && !seed; oy += 2) { const lx = Math.round(P.line(oy)); const c = []; for (let ox = lx - 18; ox <= lx + 18; ox += 3) c.push([ox, oy]); const b = best(f, c); if (b && b.score > 0.68) { const r = refine(f, refine(f, b, 2, 2)); if (r.score > 0.78) seed = r; } }
  if (!seed) return [];
  const step = (from, dir, d0, d1) => { const c = []; for (let dy = d0; dy <= d1; dy += 2) for (let j = -4; j <= 4; j += 2) c.push([Math.round(from.ox + dir * P.sx * (P.slope * dy + j)), from.oy + dir * dy]); const b = best(f, c); return b && refine(f, b, 1, 2); };
  // 牌背：同樣的候選位置裡，是牌背的那些取中心
  const bstep = (from, dir, d0, d1) => { let n = 0, sx = 0, sy = 0, C = null; for (let dy = d0; dy <= d1; dy += 2) for (let j = -4; j <= 4; j += 2) { const ox = Math.round(from.ox + dir * P.sx * (P.slope * dy + j)), oy = from.oy + dir * dy, c = P.back(ox, oy); if (c && (!C || cdist(c, C) < 40)) { C ??= c; n++; sx += ox; sy += oy; } } return n ? { ox: sx / n, oy: Math.round(sy / n), C } : null; };
  const go = (dir) => {
    const out = []; let cur = seed;
    while (out.length < 22) {
      // 下一張大約在 P.step(y) 之外；同組近、換組多一點空隙
      const e = P.step(cur.oy);
      let nb = step(cur, dir, Math.round(0.8 * e), Math.round(e + 8));
      if (nb && nb.score >= 0.6 && inb(nb.oy)) { out.push(nb); cur = nb; continue; }
      // 牌背（暗槓）：一張一張往前看，同色牌背 2～4 張（5 張以上是一長條，不算）。
      // 後面接得到正面的牌才收；在靠手牌那一頭（後面沒牌）不收，免得把立著的手牌當成暗槓
      if (P.back) {
        const bs = []; let bc = cur;
        while (bs.length < 5) { const e2 = P.step(bc.oy); const b = bstep(bc, dir, Math.round(0.8 * e2), Math.round(e2 + 8)); if (!b || !inb(b.oy) || (bs.length && cdist(b.C, bs[0].C) > 40)) break; bs.push(b); bc = b; }
        if (bs.length >= 2 && bs.length <= 4) {
          const e2 = P.step(bc.oy), nf = step(bc, dir, Math.round(0.8 * e2), Math.round(e2 + 8)), okNext = !!(nf && nf.score >= 0.6 && inb(nf.oy));
          if (okNext || dir !== P.handDir) {
            for (const b of bs) out.push({ label: 'back', score: 1, ox: b.ox, oy: b.oy, back: true });
            if (okNext) { out.push(nf); cur = nf; continue; }
            break;
          }
        }
      }
      // 這一格（或兩格）被蓋住：往前多跳找，找到很像的才接受，中間補 ?
      nb = step(cur, dir, Math.round(1.8 * e), Math.round(4.2 * e));
      if (nb && nb.score >= 0.8 && inb(nb.oy)) { const m = Math.max(1, Math.min(2, Math.round(Math.abs(nb.oy - cur.oy) / e) - 1)); for (let j = 1; j <= m; j++) out.push({ label: '?', score: 0, ox: cur.ox + (nb.ox - cur.ox) * j / (m + 1), oy: cur.oy + (nb.oy - cur.oy) * j / (m + 1), q: true }); out.push(nb); cur = nb; continue; }
      break;
    }
    return out;
  };
  const tiles = [...go(-1).reverse(), seed, ...go(1)];
  while (tiles.length && tiles[0].q) tiles.shift();
  while (tiles.length && tiles[tiles.length - 1].q) tiles.pop();
  return tiles;
}
const isSet = (k) => k.every((x) => x === k[0]);
const isRun = (k) => k.length === 3 && k[0] < 27 && Math.floor(k[0] / 9) === Math.floor(k[2] / 9) && k[1] === k[0] + 1 && k[2] === k[0] + 2;
// ? 補回：兩張已知一樣 → 刻；同花色差 1～2 → 順（缺在最上面往小補，否則往大補；9 不能再大）
function fill(g) {
  const known = g.filter((x) => x !== '?'); if (known.length === g.length) return g;
  if (g.length !== 3 || known.length !== 2) return null;
  const k = known.map(kindOf).sort((a, b) => a - b);
  if (k[0] === k[1]) return [known[0], known[0], known[0]];
  if (k[0] >= 27 || Math.floor(k[0] / 9) !== Math.floor(k[1] / 9) || k[1] - k[0] > 2) return null;
  const s = known[0].slice(1), n = k.map((x) => (x % 9) + 1);
  let m = n[1] - n[0] === 2 ? n[0] + 1 : g[0] === '?' ? n[0] - 1 : n[1] + 1; if (m < 1) m = n[1] + 1; if (m > 9) m = n[0] - 1;
  return [...known, `${m}${s}`];
}
const legal = (g) => { const k = g.map(kindOf).sort((a, b) => a - b); return ((g.length === 3 || g.length === 4) && isSet(k)) || isRun(k); };
// 一組讀出來不合法（例如 七、九 萬斜放很像）：每張牌拿分數接近的第二、三名來換，挑合法而且總分最高的組合
function solve(p) {
  const opts = p.map((t) => (t.q ? [['?', 0]] : (t.alt && t.alt.length ? t.alt : [[t.label, t.score]]).filter(([, sc], i) => i === 0 || sc >= t.score - 0.12).slice(0, 3)));
  let best = null; const pick = (i, cur, sum) => {
    if (i === opts.length) { const g = fill(cur); if (g && legal(g) && (!best || sum > best.sum + 1e-9)) best = { g, sum }; return; }
    for (const [l, sc] of opts[i]) pick(i + 1, [...cur, l], sum + sc);
  };
  pick(0, [], 0);
  return best && best.g.sort((a, b) => kindOf(a) - kindOf(b));
}
// 分組：組跟組之間比組內間距大 2.5 像素以上；?（間距量不到）所在的段落照 3 張切
function groupQ(tiles) {
  const segs = [[tiles[0]]]; let prev = null;
  for (let i = 1; i < tiles.length; i++) {
    const a = tiles[i - 1], b = tiles[i], d = Math.abs(b.oy - a.oy);
    if (!a.q && !b.q && prev != null && d - prev >= 2.5) { segs.push([b]); prev = null; continue; }
    if (!a.q && !b.q) prev = d; segs[segs.length - 1].push(b);
  }
  const groups = [];
  for (const sg of segs) {
    // 最後一組只看到兩張一樣、又很像（第三張被畫面邊緣或頭像蓋住）→ 當作碰
    if (sg === segs[segs.length - 1] && sg.length === 2 && sg[0].label === sg[1].label && sg.every((t) => t.score >= 0.8)) { groups.push([sg[0].label, sg[0].label, sg[0].label]); continue; }
    const parts = sg.length === 3 || sg.length === 4 ? [sg] : sg.length % 3 === 0 ? Array.from({ length: sg.length / 3 }, (_, i) => sg.slice(3 * i, 3 * i + 3)) : [sg];
    for (const p of parts) {
      let g = solve(p);
      // 頭尾多抓到一張不太像的（旁邊的牌河、特效）：去掉再試
      if (!g && p.length === 4 && !p[3].q && p[3].score < 0.75) g = solve(p.slice(0, 3));
      if (!g && p.length === 4 && !p[0].q && p[0].score < 0.75) g = solve(p.slice(1));
      if (g) groups.push(g);
    }
  }
  return { tiles: tiles.map((t) => `${t.label}${t.score.toFixed(2)}@${Math.round(t.ox)},${Math.round(t.oy)}`), groups };
}
const atL = (T, im) => (ox, oy) => at(T, im, ox, oy, 10 + 0.013 * (oy - 318), 28 + 0.02 * (oy - 318));
const atR4 = (T, im) => (ox, oy) => atR(T, im, ox, oy, 13 + 0.01 * (oy - 490), 32 + 0.04 * (oy - 490));
// 牌背用的取樣框：跟 atL／atR4 同一個斜框（a 沿牌面右邊、c 沿牌面下面）
const affMap = (o, U, V) => (a, c) => [o[0] + a * U[0] + c * V[0], o[1] + a * U[1] + c * V[1]];
export const mapL = (ox, oy) => { const ul = 10 + 0.013 * (oy - 318), vl = 28 + 0.02 * (oy - 318); return affMap([ox + vl, oy], [SK / N * ul, 1 / N * ul], [-vl, 0]); };
export const mapR = (ox, oy) => { const ul = 13 + 0.01 * (oy - 490), vl = 32 + 0.04 * (oy - 490), U = [-SKR / NR * ul, -1 / NR * ul]; return affMap([ox - U[0], oy - U[1]], U, [vl, 0]); };
// 有牌背（暗槓）時：牌背那段 2～4 張，加上旁邊的正面湊滿 4 張成一組（3 背＋1 面：取靠得近的那張；2 背：兩邊要一樣），
// 其他段照原本 groupQ 分組。湊不成 4 張的牌背丟掉
function groupBacks(tiles) {
  if (!tiles.some((t) => t.back)) return groupQ(tiles);
  const items = []; let cur = []; let i = 0;
  const dd = (a, b) => Math.abs(tiles[a].oy - tiles[b].oy);
  while (i < tiles.length) {
    if (!tiles[i].back) { cur.push(tiles[i]); i++; continue; }
    let j = i; while (j < tiles.length && tiles[j].back) j++;
    const n = j - i, pv = i - 1 >= 0 && !tiles[i - 1].back && !tiles[i - 1].q && cur.length ? i - 1 : null, nx = j < tiles.length && !tiles[j].q ? j : null;
    let take = [];
    if (n === 3) { const c = [pv, nx].filter((x) => x != null); c.sort((a, b) => dd(a, a === pv ? i : j - 1) - dd(b, b === pv ? i : j - 1)); if (c.length) take = [c[0]]; }
    else if (n === 2 && pv != null && nx != null && tiles[pv].label === tiles[nx].label) take = [pv, nx];
    else if (n === 4) take = [];
    if (n + take.length === 4) { if (take.includes(pv)) cur.pop(); items.push(cur); items.push({ g: [...take.map((x) => tiles[x].label), ...Array(n).fill('back')] }); cur = []; i = j + (take.includes(nx) ? 1 : 0); }
    else { items.push(cur); cur = []; i = j; }
  }
  items.push(cur);
  const groups = [];
  for (const it of items) { if (it.g) groups.push(it.g); else if (it.length) { const s = it.slice(); while (s.length && s[0].q) s.shift(); while (s.length && s[s.length - 1].q) s.pop(); if (s.length) groups.push(...groupQ(s).groups); } }
  return { tiles: tiles.map((t) => `${t.label}${t.score.toFixed(2)}@${Math.round(t.ox)},${Math.round(t.oy)}`), groups };
}
export function readLeftMelds(T, im) { const t = walkSide(atL(T, im), { line: (y) => 265 - 0.67 * (y - 318), y0: 280, y1: 560, sx: -1, slope: 0.68, step: (y) => 10 + 0.021 * (y - 318), back: (ox, oy) => backFace(im, mapL(ox, oy)), handDir: 1 }); return t.length ? groupBacks(t) : { tiles: [], groups: [] }; }
export function readRightMelds3(T, im) { const t = walkSide(atR4(T, im), { line: (y) => 875 + 0.6 * (y - 490), y0: 320, y1: 620, sx: 1, slope: 0.68, step: (y) => 16 + 0.025 * (y - 550), back: (ox, oy) => backFace(im, mapR(ox, oy)), handDir: -1 }); return t.length ? groupBacks(t) : { tiles: [], groups: [] }; }
export const _atL = atL;
export const _cls = classify;
export const _atR = atR4;
