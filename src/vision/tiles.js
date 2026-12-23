// @ts-check
/**
 * 牌面比對：牌面取樣成小格向量，跟樣板比相似度（cosine，1＝一模一樣）。
 * 樣板是 { 牌名: 向量[] }，由網站自己的截圖學出來。純函式，不讀檔。
 */

/** @typedef {import('./color.js').Image} Image */
/** @typedef {Record<string, ArrayLike<number>[]>} TileTemplates */
/** @typedef {{label:string, score:number, margin:number}} Match */
/** @typedef {[x:number, y:number, w:number, h:number]} Box */

/** 取樣格數與通道（亮度、偏紅、偏綠、偏藍） */
export const GRID = Object.freeze({ w: 10, h: 16, channels: 4 });
const { w: GW, h: GH, channels: CH } = GRID;
/** 向量長度 */
export const DIM = GW * GH * CH;

/** 每格平均色 → 各通道標準化 → 長度 1。去掉整體色調（輪到你亮白、沒輪到淡藍），換牌桌也不受影響 @param {number[]} v */
function finish(v) {
  const out = new Float32Array(v.length);
  for (let c = 0; c < CH; c++) {
    let m = 0, k = 0;
    for (let i = c; i < v.length; i += CH) { m += v[i]; k++; }
    m /= k;
    let s = 0;
    for (let i = c; i < v.length; i += CH) s += (v[i] - m) ** 2;
    // 色彩通道變化很小時（字牌）不放大雜訊
    s = Math.max(Math.sqrt(s), c === 0 ? 1 : 60);
    for (let i = c; i < v.length; i += CH) out[i] = (v[i] - m) / s;
  }
  let n2 = 0;
  for (const a of out) n2 += a * a;
  n2 = Math.sqrt(n2) || 1;
  for (let i = 0; i < out.length; i++) out[i] /= n2;
  return out;
}
/** @param {number[]} v @param {number} r @param {number} g @param {number} b @param {number} n */
function cell(v, r, g, b, n) {
  const l = (r + g + b) / 3 / n;
  v.push(l, (r / n - l) * 1.5, (g / n - l) * 1.5, (b / n - l) * 0.5);
}

/**
 * 正放（或轉 90 度的倍數）的牌面。
 * @param {Image} im @param {Box} box 牌面在畫面上的框 @param {0|90|180|270} [turned] 牌在畫面上順時針轉了幾度，取樣時轉回正的
 */
export function tileVector(im, [X, Y, W, H], turned = 0) {
  /** @type {number[]} */
  const v = [];
  const IW = turned % 180 ? GH : GW, IH = turned % 180 ? GW : GH;
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    const [cx, cy] = turned === 0 ? [gx, gy] : turned === 180 ? [GW - 1 - gx, GH - 1 - gy] : turned === 90 ? [GH - 1 - gy, gx] : [gy, GW - 1 - gx];
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = Math.floor(Y + (cy * H) / IH); y < Y + ((cy + 1) * H) / IH; y++) for (let x = Math.floor(X + (cx * W) / IW); x < X + ((cx + 1) * W) / IW; x++) {
      const i = 4 * (y * im.width + x);
      r += im.data[i]; g += im.data[i + 1]; b += im.data[i + 2]; n++;
    }
    cell(v, r, g, b, n);
  }
  return finish(v);
}

/**
 * 斜放的牌面：左上角 o，往牌面右邊的向量 U、往牌面下面的向量 V（畫面像素）。取樣格子跟 tileVector 一樣，可以直接比。
 * @param {Image} im @param {number[]} o @param {number[]} U @param {number[]} V
 */
export function tileVectorAffine(im, o, U, V) {
  /** @type {number[]} */
  const v = [];
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    let r = 0, g = 0, b = 0, n = 0;
    for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) {
      const a = (gx + (sx + 0.5) / 3) / GW, c = (gy + (sy + 0.5) / 3) / GH;
      const x = Math.round(o[0] + a * U[0] + c * V[0]), y = Math.round(o[1] + a * U[1] + c * V[1]);
      const i = 4 * (y * im.width + x);
      r += im.data[i]; g += im.data[i + 1]; b += im.data[i + 2]; n++;
    }
    cell(v, r, g, b, n);
  }
  return finish(v);
}

/**
 * 樣板攤平成一塊記憶體。scores：每種牌的最高分；pick：最高分那種與第二名的差距。
 * @param {TileTemplates} T
 */
export function pack(T) {
  const labels = Object.keys(T), D = DIM;
  let n = 0;
  for (const l of labels) n += T[l].length;
  const M = new Float32Array(n * D), owner = new Int32Array(n);
  let j = 0;
  labels.forEach((l, k) => { for (const t of T[l]) { M.set(t, j * D); owner[j++] = k; } });
  const scores = (/** @type {ArrayLike<number>} */ v) => {
    const best = new Float32Array(labels.length).fill(-2);
    for (let r = 0; r < n; r++) {
      let d = 0;
      const o = r * D;
      for (let i = 0; i < D; i++) d += v[i] * M[o + i];
      if (d > best[owner[r]]) best[owner[r]] = d;
    }
    return best;
  };
  const pick = (/** @type {ArrayLike<number>} */ best) => {
    let b = 0, second = -2;
    for (let i = 1; i < labels.length; i++) if (best[i] > best[b]) b = i;
    for (let i = 0; i < labels.length; i++) if (i !== b && best[i] > second) second = best[i];
    return { label: labels[b], score: best[b], margin: best[b] - second };
  };
  return { labels, scores, pick, classify: (/** @type {ArrayLike<number>} */ v) => pick(scores(v)) };
}

/** @type {WeakMap<TileTemplates, ReturnType<typeof pack>>} */
const PACKED = new WeakMap();
/** 最像哪一種牌 @param {TileTemplates} T @param {ArrayLike<number>} v @returns {Match} */
export function classify(T, v) {
  let p = PACKED.get(T);
  if (!p) PACKED.set(T, (p = pack(T)));
  return p.classify(v);
}

/** 找位置用的精簡樣板：每種牌每 every 個留一個（全部種類都留） @param {TileTemplates} T @param {number} every @returns {TileTemplates} */
export const thin = (T, every) => Object.fromEntries(Object.entries(T).map(([k, vs]) => [k, vs.filter((_, i) => i % every === 0)]));

/** 兩段式比對的門檻：粗算低於 low 就當作不是牌；粗算跟第一名差 gap 以內的才細算 */
const COARSE = { low: 0.45, gap: 0.12 };
/**
 * 兩段式比對：先用 1/4 的維度粗算每種牌，只把前段班拿去細算（細算的分數跟 classify 一樣）。
 * alt：前四名 [牌名, 分數]，一組牌不合法時拿來換。
 * @param {TileTemplates} T
 */
export function packCoarse(T) {
  const labels = Object.keys(T), D = DIM;
  /** @type {number[]} */
  const sub = [];
  for (let gy = 0; gy < GH; gy += 2) for (let gx = 0; gx < GW; gx += 2) for (let q = 0; q < CH; q++) sub.push((gy * GW + gx) * CH + q);
  const S = sub.length;
  const length = (/** @type {ArrayLike<number>} */ t) => { let z = 0; for (const d of sub) z += t[d] * t[d]; return Math.sqrt(z) || 1; };
  const small = labels.map((l) => { const m = new Float32Array(T[l].length * S); T[l].forEach((t, j) => { const z = length(t); sub.forEach((d, i) => { m[j * S + i] = t[d] / z; }); }); return m; });
  const full = labels.map((l) => { const m = new Float32Array(T[l].length * D); T[l].forEach((t, j) => m.set(t, j * D)); return m; });
  const bestOf = (/** @type {Float32Array} */ m, /** @type {ArrayLike<number>} */ v, /** @type {number} */ L) => {
    let b = -9;
    for (let o = 0; o < m.length; o += L) { let d = 0; for (let i = 0; i < L; i++) d += v[i] * m[o + i]; if (d > b) b = d; }
    return b;
  };
  const vs = new Float32Array(S);
  return (/** @type {ArrayLike<number>} */ v) => {
    let z = 0;
    for (let i = 0; i < S; i++) { vs[i] = v[sub[i]]; z += vs[i] * vs[i]; }
    z = Math.sqrt(z) || 1;
    for (let i = 0; i < S; i++) vs[i] /= z;
    const rough = new Float32Array(labels.length);
    let top = -9;
    for (let k = 0; k < labels.length; k++) { const b = bestOf(small[k], vs, S); rough[k] = b; if (b > top) top = b; }
    if (top < COARSE.low) {
      let k = 0;
      for (let i = 1; i < labels.length; i++) if (rough[i] > rough[k]) k = i;
      return { label: labels[k], score: top * 0.5, margin: 0, alt: /** @type {[string, number][]} */ ([]) };
    }
    /** @type {[string, number][]} */
    const out = [];
    for (let k = 0; k < labels.length; k++) if (rough[k] >= top - COARSE.gap) out.push([labels[k], bestOf(full[k], v, D)]);
    out.sort((a, b) => b[1] - a[1]);
    return { label: out[0][0], score: out[0][1], margin: out.length > 1 ? out[0][1] - out[1][1] : 1, alt: out.slice(0, 4) };
  };
}

/**
 * 只關心「分數有沒有超過 floor」的比對：樣板先分群（中心 m、半徑 r），群裡任何樣板的分數 ≤ v·m + r，
 * 上限不到門檻的整群跳過（約 98% 的位置）。超過 floor 時分數跟 classify 一樣，否則回 null。
 * @param {TileTemplates} T @param {number} floor
 */
export function packAbove(T, floor) {
  const labels = Object.keys(T), L = DIM, EPS = 1e-4;
  /** @typedef {{t:ArrayLike<number>, k:number}} Entry */
  const all = labels.flatMap((l, k) => T[l].map((t) => ({ t, k })));
  const dist = (/** @type {ArrayLike<number>} */ a, /** @type {ArrayLike<number>} */ b) => { let s = 0; for (let i = 0; i < L; i++) s += (a[i] - b[i]) ** 2; return Math.sqrt(s); };
  const group = (/** @type {Entry[]} */ es, /** @type {number} */ R) => {
    /** @type {{c:ArrayLike<number>, m:Entry[]}[]} */
    const cl = [];
    for (const e of es) { let c = cl.find((x) => dist(x.c, e.t) <= R); if (!c) cl.push((c = { c: e.t, m: [] })); c.m.push(e); }
    return cl.map((c) => c.m);
  };
  const center = (/** @type {Entry[]} */ es) => {
    const m = new Float64Array(L);
    for (const e of es) for (let i = 0; i < L; i++) m[i] += e.t[i] / es.length;
    let r = 0;
    for (const e of es) r = Math.max(r, dist(m, e.t));
    return { m, r };
  };
  // 兩層：大群上限不到門檻，裡面的小群都不用算。中心攤平成一塊記憶體，掃起來快很多
  const big = group(all, 0.8).map((es) => ({ ...center(es), kids: group(es, 0.4).map((ks) => { const F = new Float32Array(ks.length * L); ks.forEach((e, j) => F.set(e.t, j * L)); return { ...center(ks), F, k: ks.map((e) => e.k) }; }) }));
  const kids = big.flatMap((g) => g.kids), first = [0];
  for (const g of big) first.push(first[first.length - 1] + g.kids.length);
  const flat = (/** @type {{m:Float64Array}[]} */ gs) => { const M = new Float64Array(gs.length * L); gs.forEach((g, j) => M.set(g.m, j * L)); return M; };
  const bigM = flat(big), kidM = flat(kids), bigR = Float64Array.from(big, (g) => g.r), kidR = Float64Array.from(kids, (g) => g.r), low = floor - EPS;
  return (/** @type {ArrayLike<number>} */ v) => {
    /** @type {{ub:number, F:Float32Array, k:number[]}[]} */
    const cand = [];
    for (let g = 0; g < bigR.length; g++) {
      let d = bigR[g];
      for (let i = 0, o = g * L; i < L; i++, o++) d += v[i] * bigM[o];
      if (d <= low) continue;
      for (let c = first[g]; c < first[g + 1]; c++) {
        let ub = kidR[c];
        for (let i = 0, o = c * L; i < L; i++, o++) ub += v[i] * kidM[o];
        if (ub > low) cand.push({ ub, F: kids[c].F, k: kids[c].k });
      }
    }
    if (!cand.length) return null;
    cand.sort((a, b) => b.ub - a.ub);
    let score = -2, best = -1;
    for (const { ub, F, k } of cand) {
      if (ub < score - EPS) break;
      for (let j = 0; j < k.length; j++) { let d = 0; const o = j * L; for (let i = 0; i < L; i++) d += v[i] * F[o + i]; if (d > score || (d === score && k[j] < best)) { score = d; best = k[j]; } }
    }
    return score > floor ? { label: labels[best], score } : null;
  };
}
