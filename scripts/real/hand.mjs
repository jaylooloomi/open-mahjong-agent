// 神來也手牌辨識（實驗）：固定格子、牌面取樣成小格向量、跟樣板比相關
import { readFileSync, readdirSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { decodePng } from '../../src/assist/image.js';
import { backRun } from './backs.mjs';
export const SLOTS = [...Array.from({ length: 16 }, (_, i) => 8 + 60 * i), 985];
const GW = 10, GH = 16;
export function vec(im, x0, dy = 0, box = null, rot = 0){
  const [FX, FY, FW, FH] = box ?? [x0 + 4, 628 + dy, 50, 82];
  const v = [];
  // rot：牌在畫面上轉了幾度（順時針；對家 180、上下家 90／270），取樣時轉回正的
  const IW = rot % 180 ? GH : GW, IH = rot % 180 ? GW : GH;
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    const [cx, cy] = rot === 0 ? [gx, gy] : rot === 180 ? [GW - 1 - gx, GH - 1 - gy] : rot === 90 ? [GH - 1 - gy, gx] : [gy, GW - 1 - gx];
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = Math.floor(FY + cy * FH / IH); y < FY + (cy + 1) * FH / IH; y++) for (let x = Math.floor(FX + cx * FW / IW); x < FX + (cx + 1) * FW / IW; x++) {
      const i = 4 * (y * im.width + x); r += im.data[i]; g += im.data[i + 1]; b += im.data[i + 2]; n++;
    }
    // 去掉整體色調（輪到你亮白、沒輪到淡藍）：用與灰的差＋亮度
    const l = (r + g + b) / 3 / n;
    v.push(l, (r / n - l) * 1.5, (g / n - l) * 1.5, (b / n - l) * 0.5);
  }
  // 每個通道各自標準化
  const out = new Float32Array(v.length);
  for (let c = 0; c < 4; c++) { let m = 0, k = 0; for (let i = c; i < v.length; i += 4) { m += v[i]; k++; } m /= k; let s = 0; for (let i = c; i < v.length; i += 4) s += (v[i] - m) ** 2; s = Math.max(Math.sqrt(s), c === 0 ? 1 : 60); for (let i = c; i < v.length; i += 4) out[i] = (v[i] - m) / s; }
  // 整個向量化成長度 1（比對分數＝cosine）；色彩通道變化很小時（字牌）不放大雜訊，換牌桌色調也不受影響
  let n2 = 0; for (const a of out) n2 += a * a; n2 = Math.sqrt(n2) || 1; for (let i = 0; i < out.length; i++) out[i] /= n2;
  return out;
}
export const load = (f) => decodePng(readFileSync(f), (b) => inflateSync(b));
export function train(labels, dir) {
  const T = {};
  for (const [f, l] of Object.entries(labels)) {
    const im = load(`${dir}/${f}`);
    const all = [...l.hand, l.drawn];
    all.forEach((lab, k) => { if (!lab) return; for (const dy of [-6, -3, 0, 3, 6]) (T[lab] ??= []).push(vec(im, SLOTS[k], dy)); });
    if (l.pop) for (let x = l.pop.cx - 36; x <= l.pop.cx - 26; x += 2) for (let y = l.pop.cy - 48; y <= l.pop.cy - 40; y += 4) (T[l.pop.label] ??= []).push(vec(im, 0, 0, [x, y, 64, 92]));
  }
  return T;
}
// 樣板攤平成一整塊 Float32Array（同一份 T 只做一次），比對時一路往下掃，快很多
const FLAT = new WeakMap();
function flat(T) {
  let f = FLAT.get(T); if (f) return f;
  const labs = [], rows = []; const lid = {};
  for (const [lab, vs] of Object.entries(T)) { lid[lab] = labs.length; labs.push(lab); for (const t of vs) rows.push([labs.length - 1, t]); }
  const n = rows.length, L = n ? rows[0][1].length : 0, M = new Float32Array(n * L), who = new Int32Array(n);
  rows.forEach(([k, t], r) => { who[r] = k; M.set(t, r * L); });
  // 粗篩：每種牌的平均向量；先挑最像的幾種，再只跟那幾種的樣板細比
  const C = new Float32Array(labs.length * L), cnt = new Int32Array(labs.length);
  for (let r = 0; r < n; r++) { cnt[who[r]]++; for (let i = 0; i < L; i++) C[who[r] * L + i] += M[r * L + i]; }
  const start = new Int32Array(labs.length + 1); for (let r = 0; r < n; r++) start[who[r] + 1] = r + 1;
  for (let k = 1; k <= labs.length; k++) if (start[k] < start[k - 1]) start[k] = start[k - 1];
  f = { labs, M, who, n, L, C, start, contiguous: true }; FLAT.set(T, f); return f;
}
export const CLS = { top: Number(process.env.CLS_TOP ?? 0) };
export function classify(T, v) {
  const { labs, M, who, n, L, C, start } = flat(T);
  const bestBy = new Float32Array(labs.length).fill(-2);
  const dot = (A, off) => { let d = 0; for (let i = 0; i < L; i++) d += v[i] * A[off + i]; return d; };
  if (CLS.top > 0 && CLS.top < labs.length) {
    const cs = labs.map((_, k) => [k, dot(C, k * L)]).sort((a, b) => b[1] - a[1]).slice(0, CLS.top);
    for (const [k] of cs) for (let r = start[k]; r < start[k + 1]; r++) { const d = dot(M, r * L); if (d > bestBy[k]) bestBy[k] = d; }
  } else for (let r = 0; r < n; r++) { const d = dot(M, r * L); if (d > bestBy[who[r]]) bestBy[who[r]] = d; }
  let b = -1, bs = -2, second = -2;
  for (let k = 0; k < labs.length; k++) { const d = bestBy[k]; if (d > bs) { second = bs; bs = d; b = k; } else if (d > second) second = d; }
  return { label: labs[b], score: bs, margin: bs - second };
}
export function read(T, im) {
  return SLOTS.map((x) => { let b = null; for (const dy of [-12, -8, -4, 0]) { const r = classify(T, vec(im, x, dy)); if (!b || r.score > b.score) b = r; } return b; });
}

// 自己的副露：直接用手牌樣板 T 認（副露的牌比手牌小、而且壓扁：牌面框約 42×52，手牌是 50×82），
// 不寫死起點和組距：每一組先在預期範圍內掃出最左邊那張，再照牌距（約 52）往右讀 3～4 張。
// 吃碰來的那張可能往上凸（約 24 像素），或中間蓋了小箭頭；槓是 4 張。只留合理的組。
// 不看桌面顏色（框裡的向量本來就去掉了整體色調）。
const MW = 42, MH = 52, MY = 636, PITCH = 52;
const MDY = [0, -24], MA = 0.7, MK = 3;
// 找位置用的精簡樣板：每種牌只留約 1/5（訓練時每張牌取了 5 種上下位移，彼此很像），全部種類都比，不會漏掉樣板少的牌
const LITE = new WeakMap();
const lite = (T) => { let t = LITE.get(T); if (!t) { t = Object.fromEntries(Object.entries(T).map(([k, vs]) => [k, vs.filter((_, i) => i % MK === 0)])); LITE.set(T, t); } return t; };
export function trainMelds(labels, dir) { return train(labels, dir); }
export function readMelds(T, im) {
  const saved = CLS.top; CLS.top = 0;
  try {
    const TL = lite(T);
    const at = (x, dy) => classify(TL, vec(im, 0, 0, [x, MY + dy, MW, MH]));
    // 粗找（左右 ±2、平放／凸起），再在最好的位置上下左右微調 1～2 像素
    const tile = (x) => { let b = null; for (const dy of MDY) { if (b && b.score > 0.85) break; for (const dx of [-2, 0, 2]) { const r = at(x + dx, dy); if (!b || r.score > b.score) b = { ...r, x: x + dx, dy }; } } return full(refine(b)); };
    const refine = (b) => { for (const [ddx, ddy] of [[-1, 0], [1, 0], [0, -2], [0, 2]]) { const r = at(b.x + ddx, b.dy + ddy); if (r.score > b.score) b = { ...r, x: b.x + ddx, dy: b.dy + ddy }; } return b; };
    // 找位置用精簡樣板（快）；位置定了再跟全部樣板比一次
    const full = (b) => { const r = classify(T, vec(im, 0, 0, [b.x, MY + b.dy, MW, MH])); return { ...b, ...r }; };
    const kindOf = (l) => { const m = /^([1-9])([mps])$/.exec(l); if (m) return 'mps'.indexOf(m[2]) * 9 + +m[1] - 1; const h = ['E', 'S', 'W', 'N', 'C', 'F', 'P'].indexOf(l); return h < 0 ? null : 27 + h; };
    const legal = (g) => { const k = g.map((t) => kindOf(t.label)); if (k.some((v) => v == null)) return false; if (k.every((v) => v === k[0])) return g.length === 3 || g.length === 4; if (g.length !== 3) return false; const s = [...k].sort((a, b) => a - b); return s[0] < 27 && Math.floor(s[0] / 9) === Math.floor(s[2] / 9) && s[1] === s[0] + 1 && s[2] === s[0] + 2; };
    // 暗槓（牌背朝上，backs.mjs 只看形狀、不看顏色）：x 是第一張牌背；
    // 連續 4 張牌背，或 3 張背＋前／後一張正面，或 2 張背＋前後各一張一樣的正面。牌背回 'back'
    const cellAt = (x) => (k) => (a, c) => [x + k * PITCH + a * MW, MY + c * MH];
    const JA = [0.75, 1.45];
    const backGroup = (x) => {
      const { n } = backRun(im, cellAt(x), JA, -0.45); if (n < 2) return null;
      const face = (xx) => { if (xx < 0) return null; const t = tile(xx); return t.score > 0.86 && kindOf(t.label) != null ? t : null; };
      const B = (k) => Array.from({ length: k }, () => ({ label: 'back', score: 1 }));
      if (n === 4) return { x0: x, end: x + 3 * PITCH, g: B(4) };
      const before = face(x - PITCH), after = face(x + n * PITCH), fs = [];
      if (n === 3) { if (after) fs.push(after); else if (before) fs.push(before); }
      else if (before && after && before.label === after.label) fs.push(before, after);
      if (n + fs.length !== 4) return null;
      const x0 = fs.includes(before) ? x - PITCH : x, end = fs.includes(after) ? x + n * PITCH : x + (n - 1) * PITCH;
      return { x0, end, g: [...fs.map(({ label, score }) => ({ label, score })), ...B(n)] };
    };
    // 在 [x0, x1] 找第一張牌背；找到後取「還算是牌背」那段位置的中間
    const isBack = (x) => backRun(im, cellAt(x), JA, -0.45).n >= 2;
    const findBack = (x0, x1) => {
      for (let x = x0; x <= x1; x += 4) if (isBack(x)) { let e = x; while (e < x + 16 && isBack(e + 2)) e += 2; return backGroup(Math.round((x + e) / 2)); }
      return null;
    };
    const out = []; let from = 0, to = 80;
    while (out.length < 5) {
      // 這一段先有牌背（而且左邊沒有正面的牌）→ 這組是暗槓
      { const bk = findBack(from, to); if (bk) { let f0 = false; for (let x = from; x < bk.x0 - 8 && !f0; x += 4) for (const dy of MDY) if (at(x, dy).score > MA) { f0 = true; break; } if (!f0) { out.push(bk.g); from = bk.end + PITCH + 8; to = bk.end + PITCH + 40; continue; } } }
      // 找這一組最左邊那張：每 4 像素看一次（牌面對準時分數高的範圍約 6 像素寬）
      let b0 = null;
      for (let x = from; x <= to && !b0; x += 4) for (const dy of MDY) { const r = at(x, dy); if (r.score > MA) { b0 = { ...r, x, dy }; break; } }
      if (!b0) break;
      for (const ddx of [-2, 2, 4]) { const r = at(b0.x + ddx, b0.dy); if (r.score > b0.score) b0 = { ...r, x: b0.x + ddx, dy: b0.dy }; }
      b0 = full(refine(b0)); if (b0.score < 0.86) break;
      // 正面那張後面接著牌背（暗槓亮一張在最左邊）
      { let bk = null; for (const d of [0, -4, 4]) if (isBack(b0.x + PITCH + d)) { bk = backGroup(b0.x + PITCH + d); break; } if (bk && bk.x0 < b0.x + PITCH - 20) { out.push(bk.g); from = bk.end + PITCH + 8; to = bk.end + PITCH + 40; continue; } }
      // 第 1、3 張要認得出來；中間那張常被小箭頭蓋住，認不出來就用兩邊推（碰：一樣；吃：中間那張）
      const t1 = tile(b0.x + PITCH), t2 = tile(b0.x + 2 * PITCH);
      if (t2.score < 0.75) break;
      const k0 = kindOf(b0.label), k2 = kindOf(t2.label);
      // 中間那張常被小箭頭蓋住：碰 → 跟兩邊一樣；吃 → 三張同花色連續（吃來的那張不一定放中間，所以兩邊可能差 1 或 2）
      let mid = null;
      const suit = (k) => (k != null && k < 27 ? Math.floor(k / 9) : -1);
      if (k0 != null && k0 === k2) mid = b0.label;
      else if (suit(k0) >= 0 && suit(k0) === suit(k2)) {
        const lo = Math.min(k0, k2), hi = Math.max(k0, k2), name = (k) => `${(k % 9) + 1}${'mps'[suit(k)]}`;
        const cand = hi - lo === 2 ? [lo + 1] : hi - lo === 1 ? [lo - 1, hi + 1].filter((k) => suit(k) === suit(lo)) : [];
        const k1 = kindOf(t1.label);
        mid = cand.includes(k1) ? t1.label : cand.length === 1 && !(t1.score > 0.9) ? name(cand[0]) : null;
      }
      if (!mid || (t1.score > 0.9 && t1.label !== mid)) break;
      const g = [b0, { label: mid, score: t1.label === mid ? t1.score : Math.min(b0.score, t2.score), x: b0.x + PITCH }, t2];
      // 第 4 張：要跟前三張一樣才算槓（不然是下一組的頭，不拿）
      if (mid === b0.label) { const t3 = tile(t2.x + PITCH); if (t3.score > 0.86 && t3.label === mid) g.push(t3); }
      if (!legal(g)) break;
      out.push(g.map(({ label, score }) => ({ label, score })).sort((a, b) => kindOf(a.label) - kindOf(b.label)));
      const end = g[g.length - 1].x + PITCH; from = end + 8; to = end + 40;
    }
    return out;
  } finally { CLS.top = saved; }
}

/**
 * 斜放、轉向的牌面取樣：牌面左上角 o，往牌面右邊的向量 U、往牌面下面的向量 V（畫面像素）。
 * 取樣格子跟 vec 一樣（10×16、4 個通道），所以可以直接跟手牌樣板比。
 */
export function vecAffine(im, o, U, V) {
  const v = [];
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
      const a = (gx + (sx + 0.5) / 3) / GW, c = (gy + (sy + 0.5) / 3) / GH;
      const x = Math.round(o[0] + a * U[0] + c * V[0]), y = Math.round(o[1] + a * U[1] + c * V[1]);
      const i = 4 * (y * im.width + x); r += im.data[i]; g += im.data[i + 1]; b += im.data[i + 2]; n++;
    }
    const l = (r + g + b) / 3 / n;
    v.push(l, (r / n - l) * 1.5, (g / n - l) * 1.5, (b / n - l) * 0.5);
  }
  const out = new Float32Array(v.length);
  for (let c = 0; c < 4; c++) { let m = 0, k = 0; for (let i = c; i < v.length; i += 4) { m += v[i]; k++; } m /= k; let s = 0; for (let i = c; i < v.length; i += 4) s += (v[i] - m) ** 2; s = Math.max(Math.sqrt(s), c === 0 ? 1 : 60); for (let i = c; i < v.length; i += 4) out[i] = (v[i] - m) / s; }
  let n2 = 0; for (const a of out) n2 += a * a; n2 = Math.sqrt(n2) || 1; for (let i = 0; i < out.length; i++) out[i] /= n2;
  return out;
}

/**
 * 跟 train 一樣，但只取牌面的一段（手牌框 [x+4, 628+dy, 50, 82] 裡，從上面 hy 開始、高 hh）。
 * 牌河的牌小，上半部（萬子的數字）在縮小後很像；只比下半段（從上緣往下一點開始）比較分得開，也比較不怕上面的出牌箭頭
 */
export function trainBox(labels, dir, hy, hh) {
  const T = {};
  for (const [f, l] of Object.entries(labels)) {
    const im = load(`${dir}/${f}`);
    [...l.hand, l.drawn].forEach((lab, k) => { if (!lab) return; for (const dy of [-6, -3, 0, 3, 6]) (T[lab] ??= []).push(vec(im, 0, 0, [SLOTS[k] + 4, 628 + dy + hy, 50, hh])); });
    if (l.pop) for (let x = l.pop.cx - 36; x <= l.pop.cx - 26; x += 2) for (let y = l.pop.cy - 48; y <= l.pop.cy - 40; y += 4) (T[l.pop.label] ??= []).push(vec(im, 0, 0, [x, Math.round(y + hy / 82 * 92), 64, Math.round(hh / 82 * 92)]));
  }
  return T;
}

/** 把樣板攤平成一塊記憶體，回傳每一種牌的最高分（結果跟 classify 一樣，快一點） */
export function packTemplates(T) {
  const labs = Object.keys(T), D = GW * GH * 4; let n = 0; for (const l of labs) n += T[l].length;
  const M = new Float32Array(n * D), owner = new Int32Array(n); let j = 0;
  labs.forEach((l, li) => { for (const t of T[l]) { M.set(t, j * D); owner[j++] = li; } });
  const scores = (v) => { const best = new Float32Array(labs.length).fill(-2); for (let k = 0; k < n; k++) { let d = 0; const o = k * D; for (let i = 0; i < D; i++) d += v[i] * M[o + i]; if (d > best[owner[k]]) best[owner[k]] = d; } return best; };
  const pick = (best) => { let bi = 0, s2 = -2; for (let i = 1; i < labs.length; i++) if (best[i] > best[bi]) bi = i; for (let i = 0; i < labs.length; i++) if (i !== bi && best[i] > s2) s2 = best[i]; return { label: labs[bi], score: best[bi], margin: best[bi] - s2 }; };
  return { labs, scores, pick, classify: (v) => pick(scores(v)) };
}
