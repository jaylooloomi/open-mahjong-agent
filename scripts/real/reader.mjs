// 神來也畫面讀取（手牌、牌河），play.mjs 和回歸測試共用
import { classify, vec, SLOTS, trainBox, packTemplates } from './hand.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { cells as rivCells } from './rivgeo.mjs';
import { kindFromLabel as kindOf } from '../../src/core/tiles.js';
import { backRun } from './backs.mjs';
// 對家副露的牌背：框 [x, 313, 18, 20]，每張約 20.5 像素，往左排（k 越大越左）
const TP = 20.5;
const tcell = (x) => (k) => (a, c) => [x - k * TP + a * 18, 313 + c * 20];
const TJ = [-0.3, 0.1];
/** 對家副露裡的牌背段：從右往左掃，回 [{ x: 最右邊那張牌背的框左緣, n: 幾張 }] */
export function topBacks(im) {
  const out = []; const isB = (x) => backRun(im, tcell(x), TJ, -0.45).n >= 2;
  for (let x = 740; x >= 440; x--) {
    if (!isB(x)) continue;
    let e = x; while (e > x - 8 && isB(e - 1)) e--;
    const xc = Math.round((x + e) / 2), { n } = backRun(im, tcell(xc), TJ, -0.45);
    if (n >= 2) { out.push({ x: xc, n }); x = Math.floor(xc - n * TP); } else x = e;
  }
  return out;
}
export function makeReader(T) {
  // 這一塊像不像一張牌的牌面：一大半是「紙色」（亮、不太飽和），而且有墨跡（亮度起伏大）。
  // 不看桌面是什麼顏色（桌面會換色），桌面是平的、沒有墨跡。
  function paper(im, x0, y0, w, h) {
    let n = 0, p = 0, s = 0, s2 = 0;
    for (let y = y0; y < y0 + h; y += 2) for (let x = x0; x < x0 + w; x += 2) { const i = 4 * (y * im.width + x); const r = im.data[i], g = im.data[i + 1], b = im.data[i + 2]; const mx = Math.max(r, g, b), mn = Math.min(r, g, b); n++; if (mn > 120 && mx - mn < 50) p++; const l = (r + g + b) / 3; s += l; s2 += l * l; }
    const sd = Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2));
    return p / n > 0.35 && sd > 22;
  }
  function readHand(im) {
    // 整排的左右、上下位移都不寫死（換牌桌時會變）：用最右邊 3 格（一定有手牌）掃出最吻合的位移
    let bestDx = 0, bestDy = 0, bs = -1;
    for (let dy = -20; dy <= 4; dy += 4) for (let dx = -14; dx <= 10; dx += 2) { let sum = 0; for (let k = 13; k < 16; k++) sum += classify(T, vec(im, SLOTS[k] + dx, dy)).score; if (sum > bs) { bs = sum; bestDx = dx; bestDy = dy; } }
    // 每格再各自微調左右位移（選起來的牌會把兩邊的牌推開幾像素）：從右往左，跟著右邊那格的位移走
    const DYS = [bestDy - 20, bestDy];
    const rs = new Array(17), dxs = new Array(17).fill(bestDx);
    let cur = bestDx;
    for (let k = 15; k >= 0; k--) { let b = null; for (const span of [6, 16]) { if (b && b.score > 0.8) break; for (let d = cur - span; d <= cur + span; d += 2) for (const dy of DYS) { const r = classify(T, vec(im, SLOTS[k] + d, dy)); if (!b || r.score > b.score) b = { ...r, d }; } } rs[k] = b; if (b.score > 0.7) cur = b.d; dxs[k] = b.score > 0.7 ? b.d : cur; }
    { let b = null; for (const dy of DYS) for (let d = -6; d <= 6; d += 2) { const r = classify(T, vec(im, SLOTS[16] + d, dy)); if (!b || r.score > b.score) b = r; } rs[16] = b; }
    return finishHand(im, rs, dxs, bestDx, bestDy);
  }
  function finishHand(im, rs, dxs, bestDx, bestDy) {
    // 手牌比副露高：牌面上緣（y 628～640）也是紙色；副露在那裡是背景
    const top = (x, y0 = 628 + bestDy) => { let n = 0, p = 0; for (let y = y0; y < y0 + 12; y += 2) for (let xx = x + 10; xx < x + 48; xx += 2) { const i = 4 * (y * im.width + xx); const r = im.data[i], g = im.data[i + 1], b = im.data[i + 2]; n++; if (Math.min(r, g, b) > 120 && Math.max(r, g, b) - Math.min(r, g, b) < 50) p++; } return p / n > 0.6; };
    const isTile = (x) => (top(x) || top(x, 606 + bestDy)) && paper(im, x + 8, 645 + bestDy, 42, 60);
    const hand = [];
    let firstHand = -1;
    // 手牌是靠右連續的一段（左邊是副露，位置對不上格子）
    for (let k = 15; k >= 0 && isTile(SLOTS[k] + dxs[k]); k--) { hand.unshift(rs[k].label); firstHand = k; }
    const drawn = isTile(SLOTS[16]) ? rs[16].label : null;
    return { hand, drawn, dx: bestDx, firstHand, scores: rs.map((r) => r.score) };
  }

  // 牌河：每排容量：對家 10、上下家 7；自己那排看過 11 張還在同一排，最多讀到 12。
  // 牌小，用「下半段」樣板（trainBox）兩種框的平均分數來認；整張比的話萬子的數字（三、五）分不開，也比較不怕出牌箭頭。
  // 格子不像牌面：後面（同一排再 4 格內、或下一排第一格）還有認得出的牌 → 這格是被計時器、放大圈、箭頭蓋住，記「?」繼續；
  // 後面都沒牌 → 這家牌河到這裡結束。不看桌面顏色。
  const CAP = { 0: 12, 1: 7, 2: 10, 3: 7 };
  const RB = (() => { try { const L = JSON.parse(readFileSync('output/real/labels.json', 'utf8')); const dir = 'output/real/shots';
    return [[packTemplates(trainBox(L, dir, 24, 58)), 8, 23], [packTemplates(trainBox(L, dir, 32, 50)), 10, 20]]; } catch { return null; } })();
  function rivCls(im, c) {
    if (!RB) return classify(T, vec(im, 0, 0, [c.x + 3, c.y, 26, 31]));
    let sum = null; for (const [P, ry, rh] of RB) { const s = P.scores(vec(im, 0, 0, [c.x + 3, c.y + ry, 26, rh])); if (!sum) sum = Float32Array.from(s); else for (let i = 0; i < s.length; i++) sum[i] += s[i]; }
    for (let i = 0; i < sum.length; i++) sum[i] /= RB.length; return RB[0][0].pick(sum);
  }
  // 出牌放大圈：圓心 (273,430)／(797,430)，半徑約 67 的金色外框；在圈裡的格子不認（大牌會被認成別的）
  const POPS = [[273, 430], [797, 430]];
  const popOn = (im, [cx, cy]) => { let g = 0, n = 0; for (let a = 0; a < 48; a++) for (const r of [63, 66, 69]) { const x = Math.round(cx + r * Math.cos(a * Math.PI / 24)), y = Math.round(cy + r * Math.sin(a * Math.PI / 24)); const i = 4 * (y * im.width + x); n++; const R = im.data[i], G = im.data[i + 1], B = im.data[i + 2]; if (R > 190 && G > 140 && R - B > 90) g++; } return g / n > 0.3; };
  function readRivers(im) {
    const pops = POPS.filter((p) => popOn(im, p));
    return [0, 1, 2, 3].map((seat) => {
      const rows = rivCells(seat, CAP[seat]).reduce((a, c) => ((a[c.r] ??= []).push(c), a), []);
      const covered = (c) => pops.some(([px, py]) => Math.hypot(c.x + 16 - px, c.y + 22 - py) < 70);
      const memo = new Map(); const look = (c) => { const k = c.r * 100 + c.i; if (!memo.has(k)) { const t = !covered(c) && paper(im, c.x + 3, c.y + 2, 26, 32); memo.set(k, t ? rivCls(im, c) : null); } return memo.get(k); };
      const sure = (c) => { const r = c && look(c); return !!r && r.score >= 0.75; };
      const out = [];
      outer: for (let r = 0; r < rows.length; r++) for (let i = 0; i < rows[r].length; i++) {
        const c = rows[r][i], got = look(c);
        if (got) { out.push(got.score >= 0.75 ? got.label : '?'); continue; }
        const ahead = [...rows[r].slice(i + 1, i + 5), rows[r + 1]?.[0]];
        if (ahead.some(sure)) { out.push('?'); continue; }
        break outer;
      }
      while (out.length && out[out.length - 1] === '?') out.pop(); return out;
    });
  }
  // 對家副露：在對家手牌前面一排（y≈313），牌是倒過來的（轉 180 度），每張約 20.5 像素寬。
  // 從右往左掃，分數高的地方就是一張牌；三張一組
  // 加速（結果不變）：樣板先分群（每群中心 m、半徑 r）。v 是長度 1 的向量，所以群裡任何樣板的分數 ≤ v·m + r。
  // 三個上下位移的上限都 ≤ 0.75 就一定不是牌，不用細比（約 98% 的位置）；
  // 要細比時也只比「上限還可能超過目前最高分」的群，照上限由高到低比。分數算法跟 classify 一樣（Float32 樣板、同樣順序加總），結果一模一樣
  let TC = null;
  // 兩層分群：大群（半徑約 R1）裡面再分小群（R2）。大群上限不到門檻，整個大群的小群都不用算
  const R1 = 0.8, R2 = 0.4;
  function topClusters() {
    if (TC) return TC;
    const labs = Object.keys(T), all = labs.flatMap((l, li) => T[l].map((t) => ({ t, li }))), L = all[0].t.length;
    const dist = (a, b) => { let s = 0; for (let i = 0; i < L; i++) s += (a[i] - b[i]) ** 2; return Math.sqrt(s); };
    const group = (es, R) => { const cl = []; for (const e of es) { let c = cl.find((c) => dist(c.c, e.t) <= R); if (!c) cl.push(c = { c: e.t, m: [] }); c.m.push(e); } return cl.map((c) => c.m); };
    const center = (es) => { const m = new Float64Array(L); for (const e of es) for (let i = 0; i < L; i++) m[i] += e.t[i] / es.length; let r = 0; for (const e of es) r = Math.max(r, dist(m, e.t)); return { m, r }; };
    const big = group(all, R1).map((es) => ({ ...center(es), kids: group(es, R2).map((ks) => { const F = new Float32Array(ks.length * L); ks.forEach((e, j) => F.set(e.t, j * L)); return { ...center(ks), F, li: ks.map((e) => e.li) }; }) }));
    return (TC = { labs, big, L });
  }
  const EPS = 1e-4, TH = 0.75;
  const dotm = (v, m, L) => { let d = 0; for (let i = 0; i < L; i++) d += v[i] * m[i]; return d; };
  // 上限可能超過門檻的小群：[{ ub, F, li }]
  const candidates = (v) => { const { big, L } = topClusters(); const out = []; for (const g of big) { if (dotm(v, g.m, L) + g.r <= TH - EPS) continue; for (const c of g.kids) { const ub = dotm(v, c.m, L) + c.r; if (ub > TH - EPS) out.push({ ub, F: c.F, li: c.li }); } } return out; };
  // 分數 > TH 時回 { label, score }（跟 classify 一樣），否則 null
  function bestAbove(v, cs) {
    const { labs, L } = topClusters(); cs.sort((a, b) => b.ub - a.ub);
    let bs = -2, bl = -1;
    for (const { ub, F, li } of cs) { if (ub < bs - EPS) break;
      for (let j = 0; j < li.length; j++) { let d = 0; const o = j * L; for (let i = 0; i < L; i++) d += v[i] * F[o + i]; if (d > bs || (d === bs && li[j] < bl)) { bs = d; bl = li[j]; } } }
    return bs > TH ? { label: labs[bl], score: bs } : null;
  }
  function readTopMelds(im) {
    const hits = [];
    for (let x = 740; x >= 440; x -= 1) { let b = null; for (const dy of [-2, 0, 2]) { const v = vec(im, 0, 0, [x, 313 + dy, 18, 20], 180); const cs = candidates(v); if (!cs.length) continue; const r = bestAbove(v, cs); if (r && (!b || r.score > b.score)) b = r; } if (b) hits.push({ x, ...b }); }
    // 每 16 像素內只留分數最高的
    const keep = []; for (const h of hits.sort((a, b) => b.score - a.score)) if (keep.every((k) => Math.abs(k.x - h.x) >= 16)) keep.push(h);
    keep.sort((a, b) => a.x - b.x);
    // 中間那張被東西蓋到（例如出牌的小標記）分數不夠：兩張隔了約兩格，就補讀中間那張
    for (let i = 0; i + 1 < keep.length; i++) { const gap = keep[i + 1].x - keep[i].x; if (gap >= 36 && gap <= 46) { const x = Math.round((keep[i].x + keep[i + 1].x) / 2); let b = null; for (let d = -3; d <= 3; d++) for (const dy of [-2, 0, 2]) { const r = classify(T, vec(im, 0, 0, [x + d, 313 + dy, 18, 20], 180)); if (!b || r.score > b.score) b = r; } keep.splice(i + 1, 0, { x, ...b }); i++; } }
    // 暗槓（牌背朝上，backs.mjs 只看形狀）：連續 4 張牌背，或 3 張背＋旁邊一張正面，或 2 張背＋兩邊一樣的正面。
    // 用到的正面、落在牌背上的雜訊都從 keep 拿掉；牌背記 'back'
    const backGroups = [];
    for (const bg of topBacks(im)) {
      const near = (x) => keep.find((k) => Math.abs(k.x - x) <= 5);
      const right = near(bg.x + TP), left = near(bg.x - bg.n * TP), fs = [];
      if (bg.n === 3) { if (right) fs.push(right); else if (left) fs.push(left); }
      else if (bg.n === 2 && right && left && right.label === left.label) fs.push(right, left);
      if (bg.n + fs.length !== 4) continue;
      const lo = Math.min(bg.x - (bg.n - 1) * TP, ...fs.map((f) => f.x)) - 8, hi = Math.max(bg.x, ...fs.map((f) => f.x)) + 8;
      for (let i = keep.length - 1; i >= 0; i--) if (keep[i].x >= lo && keep[i].x <= hi) keep.splice(i, 1);
      backGroups.push({ x: lo, g: [...fs.map((f) => f.label), ...Array(bg.n).fill('back')] });
    }
    const groups = []; for (let i = 0; i + 3 <= keep.length; i += 3) groups.push(keep.slice(i, i + 3).map((k) => k.label).sort((a, b) => kindOf(a) - kindOf(b)));
    // 只留合理的一組：三張一樣（碰），或同花色連續三張（吃）；認錯的就不要，免得餵錯資料
    const ok = groups.filter((g) => { const k = g.map(kindOf); if (k[0] === k[1] && k[1] === k[2]) return true; return k[0] < 27 && Math.floor(k[0] / 9) === Math.floor(k[2] / 9) && k[1] === k[0] + 1 && k[2] === k[0] + 2; });
    if (!backGroups.length) return ok;
    // 暗槓照畫面位置（左到右）插回去
    const xs = []; for (let i = 0; i + 3 <= keep.length; i += 3) xs.push(keep[i].x);
    const all = groups.map((g, i) => ({ x: xs[i], g })).filter((o) => ok.includes(o.g));
    return [...all, ...backGroups].sort((a, b) => a.x - b.x).map((o) => o.g);
  }
  return { readHand, finishHand, readRivers, readTopMelds };
}
