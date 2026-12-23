// @ts-check
/**
 * 自己的副露：直接用手牌樣板認（比手牌小、而且壓扁）。不寫死起點和組距：每一組先掃出最左邊那張，再照牌距往右讀 3～4 張。
 * 吃碰來的那張可能往上凸，或中間蓋了小箭頭；暗槓的牌背記 'back'。只留合理的組。
 */
import { backRun } from '../../../src/vision/back.js';
import { classify, thin, tileVector } from '../../../src/vision/tiles.js';
import { LABELS } from '../../../src/core/tiles.js';
import { layout } from '../layout.js';
import { kindOf, legalGroup, sortTiles } from './groups.js';
import { topIsPaper } from './hand.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {import('../../../src/vision/tiles.js').TileTemplates} TileTemplates */
/** @typedef {{label:string, score:number, x:number, dy:number}} Found */

const L = layout.ownMelds, { w: W, h: H, y: Y } = L.face, PITCH = L.pitch, MAX = 5;
/** 粗找時像牌的分數；確定是牌的分數 */
const MAYBE = 0.7, SURE = 0.86;

/** 找位置用的精簡樣板 @type {WeakMap<TileTemplates, TileTemplates>} */
const LITE = new WeakMap();
const lite = (/** @type {TileTemplates} */ T) => { let t = LITE.get(T); if (!t) LITE.set(T, (t = thin(T, 3))); return t; };

/** 一組都沒認出來時：最左邊那格是手牌（16 張都在手上）才是真的沒有，不然回 null（讀不到） @param {TileTemplates} T @param {Image} im @returns {{tiles:string[], score:number}[]|null} */
export function readOwnMelds(T, im) {
  const quick = lite(T);
  const at = (/** @type {number} */ x, /** @type {number} */ dy) => classify(quick, tileVector(im, [x, Y + dy, W, H]));
  const refine = (/** @type {Found} */ b) => {
    for (const [ddx, ddy] of [[-1, 0], [1, 0], [0, -2], [0, 2]]) { const r = at(b.x + ddx, b.dy + ddy); if (r.score > b.score) b = { ...r, x: b.x + ddx, dy: b.dy + ddy }; }
    return b;
  };
  // 位置定了再跟全部樣板比一次
  const full = (/** @type {Found} */ b) => ({ ...b, ...classify(T, tileVector(im, [b.x, Y + b.dy, W, H])) });
  const tile = (/** @type {number} */ x) => {
    /** @type {Found|null} */
    let b = null;
    for (const dy of L.lift) { if (b && b.score > 0.85) break; for (const dx of [-2, 0, 2]) { const r = at(x + dx, dy); if (!b || r.score > b.score) b = { ...r, x: x + dx, dy }; } }
    return full(refine(/** @type {Found} */ (b)));
  };

  // 暗槓：連續 4 張牌背，或 3 張背＋前／後一張正面，或 2 張背＋前後各一張一樣的正面
  const backs = (/** @type {number} */ x) => backRun(im, (k) => (a, c) => [x + k * PITCH + a * W, Y + c * H], /** @type {[number, number]} */ (L.joint));
  const isBack = (/** @type {number} */ x) => backs(x) >= 2;
  const backGroup = (/** @type {number} */ x) => {
    const n = backs(x);
    if (n < 2) return null;
    if (n === 4) return { x0: x, end: x + 3 * PITCH, faces: /** @type {Found[]} */ ([]), n };
    const face = (/** @type {number} */ xx) => { if (xx < 0) return null; const t = tile(xx); return t.score > SURE && kindOf(t.label) >= 0 ? t : null; };
    const before = face(x - PITCH), after = face(x + n * PITCH);
    const faces = n === 3 ? [after ?? before].filter((t) => t != null) : before && after && before.label === after.label ? [before, after] : [];
    if (n + faces.length !== 4) return null;
    return { x0: before && faces.includes(before) ? x - PITCH : x, end: after && faces.includes(after) ? x + n * PITCH : x + (n - 1) * PITCH, faces, n };
  };
  // 找第一張牌背；取「還算是牌背」那段位置的中間
  const findBack = (/** @type {number} */ x0, /** @type {number} */ x1) => {
    for (let x = x0; x <= x1; x += 4) if (isBack(x)) { let e = x; while (e < x + 16 && isBack(e + 2)) e += 2; return backGroup(Math.round((x + e) / 2)); }
    return null;
  };

  /** @type {{tiles:string[], score:number}[]} */
  const out = [];
  let [from, to] = L.first;
  const next = (/** @type {number} */ lastX) => { from = lastX + PITCH + L.gap[0]; to = lastX + PITCH + L.gap[1]; };
  const pushBack = (/** @type {NonNullable<ReturnType<typeof backGroup>>} */ g) => { out.push({ tiles: [...g.faces.map((f) => f.label), ...Array(g.n).fill('back')], score: Math.min(1, ...g.faces.map((f) => f.score)) }); next(g.end); };

  while (out.length < MAX) {
    // 這一段先有牌背（而且左邊沒有正面的牌）→ 這組是暗槓
    const bk = findBack(from, to);
    if (bk) {
      let faceFirst = false;
      for (let x = from; x < bk.x0 - 8 && !faceFirst; x += 4) faceFirst = L.lift.some((dy) => at(x, dy).score > MAYBE);
      if (!faceFirst) { pushBack(bk); continue; }
    }
    // 這一組最左邊那張：每 4 像素看一次（牌面對準時分數高的範圍約 6 像素寬）
    /** @type {Found|null} */
    let head = null;
    for (let x = from; x <= to && !head; x += 4) for (const dy of L.lift) { const r = at(x, dy); if (r.score > MAYBE) { head = { ...r, x, dy }; break; } }
    if (!head) break;
    for (const ddx of [-2, 2, 4]) { const r = at(head.x + ddx, head.dy); if (r.score > head.score) head = { ...r, x: head.x + ddx, dy: head.dy }; }
    head = full(refine(head));
    if (head.score < SURE) break;
    // 正面那張後面接著牌背（暗槓亮一張在最左邊）
    const d = [0, -4, 4].find((q) => isBack(/** @type {Found} */ (head).x + PITCH + q));
    const tail = d == null ? null : backGroup(head.x + PITCH + d);
    if (tail && tail.x0 < head.x + PITCH - 20) { pushBack(tail); continue; }

    const t1 = tile(head.x + PITCH), t2 = tile(head.x + 2 * PITCH);
    if (t2.score < 0.75) break;
    const mid = middle(head.label, t1, t2.label);
    if (!mid || (t1.score > 0.9 && t1.label !== mid)) break;
    const g = [head, { ...t1, label: mid, score: t1.label === mid ? t1.score : Math.min(head.score, t2.score) }, t2];
    // 第 4 張要跟前三張一樣才算槓（不然是下一組的頭，不拿）
    if (mid === head.label) { const t3 = tile(t2.x + PITCH); if (t3.score > SURE && t3.label === mid) g.push(t3); }
    if (!legalGroup(g.map((t) => t.label))) break;
    out.push({ tiles: sortTiles(g.map((t) => t.label)), score: Math.min(...g.map((t) => t.score)) });
    next(g[g.length - 1].x);
  }
  return out.length || topIsPaper(im, layout.hand.slots[0], layout.hand.top.y) ? out : null;
}

/**
 * 中間那張常被小箭頭蓋住：碰 → 跟兩邊一樣；吃 → 三張同花色連續（吃來的那張不一定放中間，所以兩邊可能差 1 或 2）。
 * @param {string} left @param {{label:string, score:number}} t @param {string} right @returns {string|null}
 */
function middle(left, t, right) {
  const a = kindOf(left), b = kindOf(right), suit = (/** @type {number} */ k) => (k >= 0 && k < 27 ? Math.floor(k / 9) : -1);
  if (a >= 0 && a === b) return left;
  if (suit(a) < 0 || suit(a) !== suit(b)) return null;
  const lo = Math.min(a, b), hi = Math.max(a, b);
  const cand = hi - lo === 2 ? [lo + 1] : hi - lo === 1 ? [lo - 1, hi + 1].filter((k) => suit(k) === suit(lo)) : [];
  if (cand.includes(kindOf(t.label))) return t.label;
  return cand.length === 1 && !(t.score > 0.9) ? LABELS[cand[0]] : null;
}
