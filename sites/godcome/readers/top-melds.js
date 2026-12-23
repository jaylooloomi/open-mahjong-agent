// @ts-check
/** 對家的副露：在對家手牌前面一排，牌是倒過來的（轉 180 度）。從右往左掃，分數高的地方就是一張牌，三張一組。 */
import { backRun } from '../../../src/vision/back.js';
import { classify, packAbove, tileVector } from '../../../src/vision/tiles.js';
import { layout } from '../layout.js';
import { noMelds } from './bare.js';
import { legalGroup, sortTiles } from './groups.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {import('../../../src/vision/tiles.js').TileTemplates} TileTemplates */

const L = layout.topMelds, { y: Y, w: W, h: H } = L.face, PITCH = L.pitch, [X0, X1] = L.x;
const box = (/** @type {number} */ x, /** @type {number} */ dy) => /** @type {[number, number, number, number]} */ ([x, Y + dy, W, H]);

/** @type {WeakMap<TileTemplates, ReturnType<typeof packAbove>>} */
const ABOVE = new WeakMap();

/** 牌背段（暗槓）：[{ x: 最右邊那張牌背的左緣, n: 幾張 }]，由右到左 @param {Image} im */
function backs(im) {
  const count = (/** @type {number} */ x) => backRun(im, (k) => (a, c) => [x - k * PITCH + a * W, Y + c * H], /** @type {[number, number]} */ (L.joint));
  const isBack = (/** @type {number} */ x) => count(x) >= 2;
  const out = [];
  for (let x = X1; x >= X0; x--) {
    if (!isBack(x)) continue;
    let e = x;
    while (e > x - 8 && isBack(e - 1)) e--;
    const mid = Math.round((x + e) / 2), n = count(mid);
    if (n >= 2) { out.push({ x: mid, n }); x = Math.floor(mid - n * PITCH); } else x = e;
  }
  return out;
}

/** 一組都沒認出來、又看不到那裡是空的，回 null（讀不到） @param {TileTemplates} T @param {Image} im @returns {{tiles:string[], score:number}[]|null} */
export function readTopMelds(T, im) {
  let above = ABOVE.get(T);
  if (!above) ABOVE.set(T, (above = packAbove(T, 0.75)));
  /** @typedef {{x:number, label:string, score:number}} Hit */
  /** @type {Hit[]} */
  const hits = [];
  for (let x = X1; x >= X0; x--) {
    /** @type {{label:string, score:number}|null} */
    let b = null;
    for (const dy of L.dy) { const r = above(tileVector(im, box(x, dy), 180)); if (r && (!b || r.score > b.score)) b = r; }
    if (b) hits.push({ x, ...b });
  }
  // 每 16 像素內只留分數最高的
  /** @type {Hit[]} */
  const tiles = [];
  for (const h of hits.sort((a, b) => b.score - a.score)) if (tiles.every((k) => Math.abs(k.x - h.x) >= 16)) tiles.push(h);
  tiles.sort((a, b) => a.x - b.x);
  // 中間那張被出牌的小標記蓋到、分數不夠：兩張隔了約兩格，就補讀中間那張
  for (let i = 0; i + 1 < tiles.length; i++) {
    const gap = tiles[i + 1].x - tiles[i].x;
    if (gap < 36 || gap > 46) continue;
    const x = Math.round((tiles[i].x + tiles[i + 1].x) / 2);
    let b = { label: '?', score: -2 };
    for (let d = -3; d <= 3; d++) for (const dy of L.dy) { const r = classify(T, tileVector(im, box(x + d, dy), 180)); if (r.score > b.score) b = r; }
    tiles.splice(++i, 0, { x, label: b.label, score: b.score });
  }
  // 暗槓：連續 4 張牌背，或 3 張背＋旁邊一張正面，或 2 張背＋兩邊一樣的正面。用掉的正面、落在牌背上的雜訊都拿掉
  /** @type {{x:number, tiles:string[], score:number}[]} */
  const groups = [];
  for (const b of backs(im)) {
    const near = (/** @type {number} */ x) => tiles.find((k) => Math.abs(k.x - x) <= 5);
    const right = near(b.x + PITCH), left = near(b.x - b.n * PITCH);
    const faces = b.n === 3 ? [right ?? left].filter((t) => t != null) : b.n === 2 && right && left && right.label === left.label ? [right, left] : [];
    if (b.n + faces.length !== 4) continue;
    const lo = Math.min(b.x - (b.n - 1) * PITCH, ...faces.map((f) => f.x)) - 8, hi = Math.max(b.x, ...faces.map((f) => f.x)) + 8;
    for (let i = tiles.length - 1; i >= 0; i--) if (tiles[i].x >= lo && tiles[i].x <= hi) tiles.splice(i, 1);
    groups.push({ x: lo, tiles: [...faces.map((f) => f.label), ...Array(b.n).fill('back')], score: Math.min(1, ...faces.map((f) => f.score)) });
  }
  for (let i = 0; i + 3 <= tiles.length; i += 3) {
    const g = tiles.slice(i, i + 3), labels = sortTiles(g.map((t) => t.label));
    if (legalGroup(labels)) groups.push({ x: g[0].x, tiles: labels, score: Math.min(...g.map((t) => t.score)) });
  }
  if (!groups.length && !noMelds(im, layout.noMelds[2])) return null;
  return groups.sort((a, b) => a.x - b.x).map(({ tiles: t, score }) => ({ tiles: t, score }));
}
