// @ts-check
/**
 * 牌型分析：胡牌判斷、拆解、聽牌、向聽數與有效進張。
 * 十六張麻將的胡牌型 = 5 組面子 + 1 對將（暗手需要 need = 5 - 明牌組數 組）。
 * 全部以 34 格張數表運算，不碰實體 id。
 */

/** @typedef {Uint8Array|number[]} Counts */
/** @typedef {{type:'triplet'|'sequence', kind:number}} SetPart */
/** @typedef {{pair:number, sets:SetPart[]}} Decomposition */

/** @param {Counts} counts */
function total(counts) {
  let n = 0;
  for (let k = 0; k < 34; k++) n += counts[k];
  return n;
}

/**
 * 暗手（含胡的那張）能否拆成 need 組面子 + 1 對將。
 * @param {Counts} counts
 * @param {number} need
 */
export function isComplete(counts, need) {
  if (total(counts) !== need * 3 + 2) return false;
  const c = Uint8Array.from(counts);
  for (let k = 0; k < 34; k++) {
    if (c[k] < 2) continue;
    c[k] -= 2;
    const ok = formsSets(c, 0, need);
    c[k] += 2;
    if (ok) return true;
  }
  return false;
}

/** @param {Uint8Array} c @param {number} start @param {number} need @returns {boolean} */
function formsSets(c, start, need) {
  let k = start;
  while (k < 34 && c[k] === 0) k++;
  if (k === 34) return need === 0;
  if (need === 0) return false;
  if (c[k] >= 3) {
    c[k] -= 3;
    const ok = formsSets(c, k, need - 1);
    c[k] += 3;
    if (ok) return true;
  }
  if (k < 27 && k % 9 <= 6 && c[k + 1] > 0 && c[k + 2] > 0) {
    c[k]--; c[k + 1]--; c[k + 2]--;
    const ok = formsSets(c, k, need - 1);
    c[k]++; c[k + 1]++; c[k + 2]++;
    if (ok) return true;
  }
  return false;
}

/**
 * 列出所有拆法（計台時取最高分的一種）。
 * @param {Counts} counts
 * @param {number} need
 * @returns {Decomposition[]}
 */
export function decompositions(counts, need) {
  /** @type {Decomposition[]} */
  const out = [];
  if (total(counts) !== need * 3 + 2) return out;
  const c = Uint8Array.from(counts);
  /** @type {SetPart[]} */
  const acc = [];
  for (let pair = 0; pair < 34; pair++) {
    if (c[pair] < 2) continue;
    c[pair] -= 2;
    collect(c, 0, need, acc, (sets) => out.push({ pair, sets: sets.map((s) => ({ ...s })) }));
    c[pair] += 2;
  }
  return out;
}

/**
 * @param {Uint8Array} c @param {number} start @param {number} need
 * @param {SetPart[]} acc @param {(sets: SetPart[]) => void} emit
 */
function collect(c, start, need, acc, emit) {
  let k = start;
  while (k < 34 && c[k] === 0) k++;
  if (k === 34) {
    if (need === 0) emit(acc);
    return;
  }
  if (need === 0) return;
  if (c[k] >= 3) {
    c[k] -= 3;
    acc.push({ type: 'triplet', kind: k });
    collect(c, k, need - 1, acc, emit);
    acc.pop();
    c[k] += 3;
  }
  if (k < 27 && k % 9 <= 6 && c[k + 1] > 0 && c[k + 2] > 0) {
    c[k]--; c[k + 1]--; c[k + 2]--;
    acc.push({ type: 'sequence', kind: k });
    collect(c, k, need - 1, acc, emit);
    acc.pop();
    c[k]++; c[k + 1]++; c[k + 2]++;
  }
}

/**
 * 聽哪些牌（暗手 3*need+1 張）。ownVisible 為自己手上與明牌的張數，四張都在自己手上的牌不算聽張。
 * @param {Counts} counts
 * @param {number} need
 * @param {Counts|null} [ownVisible]
 * @returns {number[]}
 */
export function waitingKinds(counts, need, ownVisible = null) {
  if (total(counts) !== need * 3 + 1) return [];
  const c = Uint8Array.from(counts);
  /** @type {number[]} */
  const waits = [];
  for (let k = 0; k < 34; k++) {
    if (c[k] >= 4) continue;
    if (ownVisible && ownVisible[k] >= 4) continue;
    if (!isRelevant(c, k)) continue;
    c[k]++;
    if (isComplete(c, need)) waits.push(k);
    c[k]--;
  }
  return waits;
}

/** 加入一張離所有牌都很遠的牌不可能改善牌型。 @param {Uint8Array|number[]} c @param {number} k */
function isRelevant(c, k) {
  if (c[k] > 0) return true;
  if (k >= 27) return false;
  const r = k % 9;
  for (let d = -2; d <= 2; d++) {
    if (d === 0) continue;
    const rr = r + d;
    if (rr >= 0 && rr <= 8 && c[k + d] > 0) return true;
  }
  return false;
}

// ---------------------------------------------------------------------------
// 向聽數：每個花色用動態規劃求 (面子數 m, 搭子數 t) 的柏拉圖前緣，再跨花色合併。
// 公式：向聽 = 2*need - 2*m - t - p（m ≤ need、m + t ≤ need，p = 是否有將），-1 表示已胡。
// ---------------------------------------------------------------------------

const CAP = 5;
/** @typedef {Array<[number, number]>} Front */
/** @type {Front} */
const BASE = [[0, 0]];
/** @type {Front} */
const EMPTY = [];

/** @param {Front} front @param {number} m @param {number} t */
function addPoint(front, m, t) {
  if (m > CAP) m = CAP;
  if (t > CAP) t = CAP;
  for (let i = 0; i < front.length; i++) {
    if (front[i][0] >= m && front[i][1] >= t) return;
  }
  for (let i = front.length - 1; i >= 0; i--) {
    if (m >= front[i][0] && t >= front[i][1]) front.splice(i, 1);
  }
  front.push([m, t]);
}

/** @param {Front} a @param {Front} b @returns {Front} */
function combine(a, b) {
  /** @type {Front} */
  const out = [];
  for (const [m1, t1] of a) for (const [m2, t2] of b) addPoint(out, m1 + m2, t1 + t2);
  return out;
}

/** @param {Front} a @param {Front} b @returns {Front} */
function union(a, b) {
  /** @type {Front} */
  const out = [];
  for (const [m, t] of a) addPoint(out, m, t);
  for (const [m, t] of b) addPoint(out, m, t);
  return out;
}

// 不同的前緣沒有幾種，各給一個編號；兩組合併的結果記下來，向聽數就變成查表
/** @typedef {{id: number, f0: Front, f1: Front, best: number[]}} Group  best[need]：只有這些牌時的向聽 */
/** @type {Group[]} */
const groups = [];
/** @type {Map<string, Group>} */
const groupOf = new Map();
/** @type {Map<number, number>} */
const merged = new Map();

/** @param {Front} f0 @param {Front} f1 @returns {Group} */
function group(f0, f1) {
  const text = (/** @type {Front} */ f) => f.map(([m, t]) => m * 10 + t).sort((a, b) => a - b).join();
  const key = `${text(f0)}|${text(f1)}`;
  let g = groupOf.get(key);
  if (!g) groupOf.set(key, g = groups[groups.length] = { id: groups.length, f0, f1, best: [] });
  return g;
}

/** 兩組合起來的編號 @param {number} a @param {number} b */
function merge(a, b) {
  const key = a * 1048576 + b;
  let id = merged.get(key);
  if (id === undefined) {
    const x = groups[a], y = groups[b];
    merged.set(key, id = group(combine(x.f0, y.f0), union(combine(x.f1, y.f0), combine(x.f0, y.f1))).id);
  }
  return id;
}

/** @type {Map<number, Group>} */
const suitCache = new Map();
/** @type {Map<number, Group>} */
const honorCache = new Map();

/** @param {Counts} counts @param {number} offset */
function suitFronts(counts, offset) {
  let key = 0;
  for (let i = 0; i < 9; i++) key = key * 5 + counts[offset + i];
  const cached = suitCache.get(key);
  if (cached) return cached;
  const c = new Uint8Array(11);
  for (let i = 0; i < 9; i++) c[i] = counts[offset + i];
  const result = group(suitDp(c, false), suitDp(c, true));
  if (suitCache.size > 400000) suitCache.clear();
  suitCache.set(key, result);
  return result;
}

/**
 * 單一花色的前緣。wantHead=true 時要求在此花色取一對將。
 * 狀態 (i, x, y, p)：x、y 為第 i、i+1 點剩餘張數，第 i+2 點之後尚未動用。
 * @param {Uint8Array} c @param {boolean} wantHead @returns {Front}
 */
function suitDp(c, wantHead) {
  /** @type {Map<number, Front>} */
  const memo = new Map();
  const target = wantHead ? 1 : 0;
  /** @param {number} i @param {number} x @param {number} y @param {number} p @returns {Front} */
  function solve(i, x, y, p) {
    if (i >= 9) return p === target ? BASE : EMPTY;
    const key = ((i * 5 + x) * 5 + y) * 2 + p;
    const hit = memo.get(key);
    if (hit) return hit;
    const z = i + 2 < 9 ? c[i + 2] : 0;
    /** @type {Front} */
    const front = [];
    for (let k3 = 0; k3 * 3 <= x; k3++) {
      const x1 = x - k3 * 3;
      const maxSeq = i <= 6 ? Math.min(x1, y, z) : 0;
      for (let ks = 0; ks <= maxSeq; ks++) {
        const x2 = x1 - ks;
        const maxHead = wantHead && p === 0 && x2 >= 2 ? 1 : 0;
        for (let kp = 0; kp <= maxHead; kp++) {
          const x3 = x2 - kp * 2;
          for (let kq = 0; kq * 2 <= x3; kq++) {
            const x4 = x3 - kq * 2;
            const maxAdj = i <= 7 ? Math.min(x4, y - ks) : 0;
            for (let ka = 0; ka <= maxAdj; ka++) {
              const x5 = x4 - ka;
              const maxGap = i <= 6 ? Math.min(x5, z - ks) : 0;
              for (let kg = 0; kg <= maxGap; kg++) {
                const child = solve(i + 1, y - ks - ka, z - ks - kg, p + kp);
                if (!child.length) continue;
                const dm = k3 + ks;
                const dt = kq + ka + kg;
                for (const [m, t] of child) addPoint(front, m + dm, t + dt);
              }
            }
          }
        }
      }
    }
    memo.set(key, front);
    return front;
  }
  return solve(0, c[0], c[1], 0);
}

/** @param {Counts} counts */
function honorFronts(counts) {
  let key = 0;
  for (let k = 27; k < 34; k++) key = key * 5 + counts[k];
  const cached = honorCache.get(key);
  if (cached) return cached;
  /** @type {Front} */
  let f0 = BASE;
  /** @type {Front} */
  let f1 = EMPTY;
  for (let k = 27; k < 34; k++) {
    const x = counts[k];
    if (x < 2) continue;
    /** @type {Front} */
    const noHead = x === 2 ? [[0, 1]] : x === 3 ? [[1, 0], [0, 1]] : [[1, 0], [0, 2]];
    /** @type {Front} */
    const head = x === 4 ? [[0, 1]] : [[0, 0]];
    const n1 = union(combine(f1, noHead), combine(f0, head));
    f0 = combine(f0, noHead);
    f1 = n1;
  }
  const result = group(f0, f1);
  honorCache.set(key, result);
  return result;
}

/**
 * 向聽數。暗手 3*need+2 張時是「打一張後」的向聽；3*need+1 張時是目前的向聽。
 * -1 = 已胡，0 = 聽牌。
 * @param {Counts} counts
 * @param {number} need
 */
export function shanten(counts, need) {
  let g = merge(suitFronts(counts, 0).id, suitFronts(counts, 9).id);
  g = merge(merge(g, suitFronts(counts, 18).id), honorFronts(counts).id);
  const { f0, f1, best } = groups[g];
  if (best[need] !== undefined) return best[need];
  let low = 2 * need + 1;
  for (const [m, t] of f0) low = Math.min(low, value(m, t, 0, need));
  for (const [m, t] of f1) low = Math.min(low, value(m, t, 1, need));
  best[need] = low;
  return low;
}

/** @param {number} m @param {number} t @param {number} p @param {number} need */
function value(m, t, p, need) {
  const mm = Math.min(m, need);
  const tt = Math.min(t, need - mm);
  return 2 * need - 2 * mm - tt - p;
}

/**
 * 有效進張：摸到哪些牌會降低向聽數，以及還看不到的張數合計。
 * @param {Counts} counts 暗手 3*need+1 張
 * @param {number} need
 * @param {Counts|null} [unseen] 每種牌仍看不到的張數；省略時以 4 - 手上張數估計
 */
export function effectiveTiles(counts, need, unseen = null) {
  const base = shanten(counts, need);
  const c = Uint8Array.from(counts);
  let count = 0;
  /** @type {number[]} */
  const kinds = [];
  for (let k = 0; k < 34; k++) {
    if (c[k] >= 4) continue;
    const available = unseen ? unseen[k] : 4 - c[k];
    if (available <= 0) continue;
    if (!isRelevant(c, k)) continue;
    c[k]++;
    const s = shanten(c, need);
    c[k]--;
    if (s < base) {
      count += available;
      kinds.push(k);
    }
  }
  return { shanten: base, count, kinds };
}
