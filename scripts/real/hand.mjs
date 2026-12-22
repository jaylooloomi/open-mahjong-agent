// 神來也手牌辨識（實驗）：固定格子、牌面取樣成小格向量、跟樣板比相關
import { readFileSync, readdirSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { decodePng } from '../../src/assist/image.js';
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

// 自己的副露：第 k 組第 j 張（每組 3 張寬 52，組距 176），吃碰來的那張往上凸；另外一套樣板
export const meldBox = (k, j, dx = 0, dy = 0) => [12 + 176 * k + 52 * j + 6 + dx, 636 + dy, 40, 56];
export function trainMelds(labels, dir) {
  const T = {};
  for (const [f, l] of Object.entries(labels)) {
    if (!l.melds) continue;
    const im = load(`${dir}/${f}`);
    l.melds.forEach((g, k) => g.forEach((lab, j) => {
      // 凸起來的那張：上下找最像牌面的位置（用跟同組其他張的相似度）
      for (const dy of [-26, -24, -2, 0, 2]) for (const dx of [-2, 0, 2]) (T[lab] ??= []).push(vec(im, 0, 0, meldBox(k, j, dx, dy)));
    }));
  }
  return T;
}
export function readMelds(TM, im) {
  const out = [];
  for (let k = 0; k < 5; k++) {
    const grp = [];
    for (let j = 0; j < 3; j++) {
      let b = null;
      for (const dx of [-3, 0, 3]) for (const dy of [-27, -24, -21, -3, 0, 3]) { const r = classify(TM, vec(im, 0, 0, meldBox(k, j, dx, dy))); if (!b || r.score > b.score) b = r; }
      grp.push(b);
    }
    if (grp.some((g) => g.score < 0.85)) break;
    out.push(grp);
  }
  return out;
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
