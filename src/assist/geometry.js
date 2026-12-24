// @ts-check
/**
 * 畫面辨識要看的每一格牌在 1150×720 邏輯座標裡的位置（全部照 src/view/layout.js 的公式，跟畫面同一份）。
 *
 * 一格（Slot）有兩種：
 *   - rect：軸向對齊的牌，牌面是 rect 扣掉下緣 edge（牌身）；turn = 圖案倒過來（對家那邊）
 *   - affine：平躺在斜帶上的牌（左右兩家的副露與花），牌面四邊形由 P0（圖案左上）、PX（圖案右上）、PY（圖案左下）決定
 */
import * as L from '../view/layout.js';

/** 動作列（吃碰槓聽胡、取消、選吃法的框）的位置：沙盒轉接層從這裡拿 */
export { ACTION_BAR } from '../view/layout.js';

/**
 * @typedef {{kind:'rect', x:number, y:number, w:number, h:number, edge:number, top?:number, turn?:boolean}} RectSlot
 *   top：牌面上方另外扣掉的高度（站著的手牌上緣是牌背色）
 * @typedef {{kind:'affine', P0:number[], PX:number[], PY:number[]}} AffineSlot
 * @typedef {RectSlot|AffineSlot} Slot
 * @typedef {{farOuter:number[], farInner:number[], nearOuter:number[], nearInner:number[]}} Quad
 */

/** 牌面取樣時往內縮的比例（避開圓角與外框） */
const INSET = 0.1;

/**
 * 牌面上 (u, v) ∈ [0,1]²（圖案正向，u 向右、v 向下）對應的邏輯座標。
 * @param {Slot} s @param {number} u @param {number} v
 * @returns {[number, number]}
 */
export function facePoint(s, u, v) {
  const uu = INSET + u * (1 - 2 * INSET);
  const vv = INSET + v * (1 - 2 * INSET);
  if (s.kind === 'affine') {
    return [s.P0[0] + uu * (s.PX[0] - s.P0[0]) + vv * (s.PY[0] - s.P0[0]), s.P0[1] + uu * (s.PX[1] - s.P0[1]) + vv * (s.PY[1] - s.P0[1])];
  }
  const top = s.top ?? 0;
  const fu = s.turn ? 1 - uu : uu;
  const fv = s.turn ? 1 - vv : vv;
  return [s.x + fu * s.w, s.y + top + fv * (s.h - top - s.edge)];
}

/** @param {Quad} q @param {boolean} left @returns {AffineSlot} */
function laid(q, left) {
  // 同 scene.js laidTile：左家圖案左上在遠內、橫向往近端、直向往外緣；右家左上在近內、橫向往遠端
  const [P0, PX, PY] = left ? [q.farInner, q.nearInner, q.farOuter] : [q.nearInner, q.farInner, q.nearOuter];
  return { kind: 'affine', P0, PX, PY };
}

// ── 你（下方）───────────────────────────────────────────────────────

/**
 * 下方暗手：主牌由右往左排，第 i 格（0 = 最右）；extra = 剛摸到／吃碰後待打的那張。
 * @param {number} meldCount @param {number} mainCount
 * @returns {RectSlot[]}
 */
export function handSlots(meldCount, mainCount) {
  return L.bottomHandXs(meldCount, mainCount).map((x) => ({ kind: 'rect', x, y: L.HAND.top, w: L.HAND.tileW, h: L.HAND.tileH, edge: L.HAND.edge, top: 10 }));
}

/** @returns {RectSlot} */
export function drawnSlot() {
  return { kind: 'rect', x: L.HAND.extraX, y: L.HAND.top, w: L.HAND.tileW, h: L.HAND.tileH, edge: L.HAND.edge, top: 10 };
}

/**
 * 下方第 k 組副露的第 j 張（j = 3：槓疊上去的那張）。
 * @param {number} k @param {number} j @returns {RectSlot}
 */
export function bottomMeldSlot(k, j) {
  const M = L.MELD;
  const start = L.meldStartX(k);
  if (j === 3) return { kind: 'rect', x: start + M.pitch, y: M.raisedTop, w: M.tileW, h: M.raisedH, edge: M.raisedEdge };
  return { kind: 'rect', x: start + j * M.pitch, y: M.top, w: M.tileW, h: M.h, edge: M.edge };
}

/** @param {number} i @param {number} count @returns {RectSlot} */
export function bottomFlowerSlot(i, count) {
  const r = L.bottomFlowerRect(i, count);
  return { kind: 'rect', ...r, edge: L.FLOWER.edge };
}

// ── 別家 ───────────────────────────────────────────────────────────

/**
 * 某個畫面位置第 k 組副露第 j 張。
 * @param {number} position 1 右、2 上、3 左
 * @param {number} k @param {number} j
 * @returns {Slot}
 */
export function opponentMeldSlot(position, k, j) {
  if (position === L.POSITION.TOP) {
    const r = L.topMeldRect(k, j);
    return { kind: 'rect', ...r, edge: L.MELD_STRIP.top.edge, turn: true };
  }
  const left = position === L.POSITION.LEFT;
  if (j === 3) {
    const G = left ? L.MELD_STRIP.left : L.MELD_STRIP.right;
    const mid = L.meldQuad(position, k, 1);
    const up = (/** @type {number[]} */ p) => [p[0] - G.down[0], p[1] - G.down[1]];
    return laid({ farOuter: up(mid.farOuter), farInner: up(mid.farInner), nearOuter: up(mid.nearOuter), nearInner: up(mid.nearInner) }, left);
  }
  return laid(L.meldQuad(position, k, j), left);
}

/**
 * 別家第 i 張花。
 * @param {number} position @param {number} i @param {number} count
 * @returns {Slot}
 */
export function opponentFlowerSlot(position, i, count) {
  if (position === L.POSITION.LEFT) return laid(L.leftFlowerQuad(i, count), true);
  const r = L.opponentFlowerRect(position, i, count);
  if (position === L.POSITION.TOP) return { kind: 'rect', ...r, edge: 0, turn: true };
  // 下家的花：平躺、圖案朝他（逆時針轉 90° 看是正的）；當成一般框取樣，樣板也用同一種取法
  return { kind: 'rect', ...r, edge: 0 };
}

// ── 牌河與放大圈 ───────────────────────────────────────────────────

/**
 * 某家牌河有 count 張時每張的格子。
 * @param {number} position @param {number} count @param {number} bottomFlowerCount
 * @returns {RectSlot[]}
 */
export function riverSlots(position, count, bottomFlowerCount) {
  const g = L.RIVER_GRIDS[position];
  return L.riverPositions(position, count, position === 0 ? bottomFlowerCount : 0).map((p) => ({ kind: 'rect', x: p.x, y: p.y, w: g.w, h: g.h, edge: g.edge }));
}

/**
 * 出牌放大圈（停住時）裡的那張牌。
 * @param {number} position @returns {RectSlot}
 */
export function popSlot(position) {
  const P = L.DISCARD_POP;
  const s = P.spots[position];
  return { kind: 'rect', x: s.cx - P.tileW / 2 + P.tileDx, y: s.cy - P.tileH / 2 + P.tileDy, w: P.tileW, h: P.tileH, edge: 0 };
}
