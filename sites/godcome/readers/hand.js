// @ts-check
/** 自己的手牌：16 格＋剛摸的那張。 */
import { inkedPaper, paperLike } from '../../../src/vision/color.js';
import { classify, tileVector } from '../../../src/vision/tiles.js';
import { layout } from '../layout.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {import('../../../src/vision/tiles.js').Match} Match */
/** @typedef {{hand:string[], drawn:string|null, dx:number, first:number, scores:number[]}} HandRead  first：手牌從第幾格開始；dx：整排左右偏幾像素；scores：每格的分數 */

const L = layout.hand, DRAWN = 16;

/** 某一格的牌面從 y 開始這一段，有幾成是紙色 @param {Image} im @param {number} x @param {number} y @param {number} h */
function paperPart(im, x, y, h) {
  let n = 0, p = 0;
  for (let yy = y; yy < y + h; yy += 2) for (let xx = x + L.top.dx; xx < x + L.top.dx + L.top.w; xx += 2) {
    const i = 4 * (yy * im.width + xx);
    n++;
    if (paperLike(im.data[i], im.data[i + 1], im.data[i + 2])) p++;
  }
  return p / n;
}
/** 手牌比副露高：牌面上緣也是紙色，副露在那裡是背景 @param {Image} im @param {number} x 那一格的左緣 @param {number} y */
export const topIsPaper = (im, x, y) => paperPart(im, x, y, L.top.h) > 0.6;

/**
 * 讀手牌的步驟：每次交出一批向量，等比對結果再往下走。這樣同一份流程可以自己比（readHand），
 * 也可以分給好幾條執行緒一起比（readHandWith），結果完全一樣。
 * @param {Image} im @returns {Generator<Float32Array[], HandRead, Match[]>}
 */
function* steps(im) {
  const vector = (/** @type {number} */ k, /** @type {number} */ dx, /** @type {number} */ dy) => tileVector(im, [L.slots[k] + L.face.dx + dx, L.face.y + dy, L.face.w, L.face.h]);

  // 整排的左右、上下位移（換牌桌時會變）
  /** @type {[number, number][]} */
  const shifts = [];
  const [x0, x1, sx] = L.shift.dx, [y0, y1, sy] = L.shift.dy, probe = L.shift.slots;
  for (let dy = y0; dy <= y1; dy += sy) for (let dx = x0; dx <= x1; dx += sx) shifts.push([dx, dy]);
  const rough = yield shifts.flatMap(([dx, dy]) => probe.map((k) => vector(k, dx, dy)));
  let dx = 0, dy = 0, top = -1;
  shifts.forEach(([x, y], i) => {
    let sum = 0;
    for (let j = 0; j < probe.length; j++) sum += rough[i * probe.length + j].score;
    if (sum > top) { top = sum; dx = x; dy = y; }
  });

  // 每格再微調左右（選起來的牌會把兩邊的牌推開幾像素）：從右往左，跟著右邊那格的位移走
  const { spans, step, lift, drawn } = L.nudge, dys = [dy + lift, dy];
  const found = /** @type {Match[]} */ (new Array(17)), dxs = new Array(17).fill(dx);
  let cur = dx;
  for (let k = DRAWN - 1; k >= 0; k--) {
    /** @type {(Match & {d:number})|null} */
    let b = null;
    for (const span of spans) {
      if (b && b.score > 0.8) break;
      /** @type {[number, number][]} */
      const cand = [];
      for (let d = cur - span; d <= cur + span; d += step) for (const y of dys) cand.push([d, y]);
      const rs = yield cand.map(([d, y]) => vector(k, d, y));
      rs.forEach((r, i) => { if (!b || r.score > b.score) b = { ...r, d: cand[i][0] }; });
    }
    const m = /** @type {Match & {d:number}} */ (/** @type {any} */ (b));
    found[k] = m;
    if (m.score > 0.7) cur = m.d;
    dxs[k] = cur;
  }
  /** @type {[number, number][]} */
  const cand = [];
  for (const y of dys) for (let d = -drawn; d <= drawn; d += step) cand.push([d, y]);
  const last = yield cand.map(([d, y]) => vector(DRAWN, d, y));
  found[DRAWN] = last.reduce((a, b) => (b.score > a.score ? b : a));

  // 選起來抬高的牌從上緣一路都是紙色；自己的花牌排在副露正上方，跟副露中間隔著桌面
  const lifted = (/** @type {number} */ x) => topIsPaper(im, x, L.top.liftedY + dy) && paperPart(im, x, L.top.liftedY + L.top.h, L.top.gap) > 0.2;
  const isTile = (/** @type {number} */ x) => (topIsPaper(im, x, L.top.y + dy) || lifted(x)) && inkedPaper(im, x + L.paper.dx, L.paper.y + dy, L.paper.w, L.paper.h);
  // 手牌是靠右連續的一段（左邊是副露，位置對不上格子）
  /** @type {string[]} */
  const hand = [];
  let first = -1;
  for (let k = DRAWN - 1; k >= 0 && isTile(L.slots[k] + dxs[k]); k--) { hand.unshift(found[k].label); first = k; }
  return { hand, drawn: isTile(L.slots[DRAWN]) ? found[DRAWN].label : null, dx, first, scores: found.map((r) => r.score) };
}

/** @param {import('../../../src/vision/tiles.js').TileTemplates} T @param {Image} im @returns {HandRead} */
export function readHand(T, im) {
  const it = steps(im);
  let r = it.next();
  while (!r.done) r = it.next(r.value.map((v) => classify(T, v)));
  return r.value;
}

/** 比對交給別人做（好幾條執行緒） @param {(vs: Float32Array[]) => Promise<Match[]>} compare @param {Image} im @returns {Promise<HandRead>} */
export async function readHandWith(compare, im) {
  const it = steps(im);
  let r = it.next();
  while (!r.done) r = it.next(await compare(r.value));
  return r.value;
}

/** 每格牌面上緣的亮度（沒亮是淡藍、亮的是白） @param {Image} im @param {number} [dx] 手牌整排的左右位移 */
export function edgeLights(im, dx = 0) {
  const E = L.edge;
  return L.slots.map((slot, k) => {
    let sum = 0, n = 0;
    const x = slot + (k < DRAWN ? dx : 0) + E.dx;
    for (let y = E.y; y < E.y + E.h; y++) for (let xx = x; xx < x + E.w; xx += E.step) { const i = 4 * (y * im.width + xx); sum += im.data[i] + im.data[i + 1] + im.data[i + 2]; n++; }
    return Math.round(sum / 3 / n);
  });
}

/** 手牌那一帶的指紋：沒變就不用重讀 @param {Image} im */
export function stripKey(im) {
  const S = L.strip;
  let s = '';
  for (let y = S.y0; y < S.y1; y += S.stepY) for (let x = S.x0; x < S.x1; x += S.stepX) { const i = 4 * (y * im.width + x); s += String.fromCharCode(32 + (im.data[i] >> 3) * 32 + (im.data[i + 2] >> 3)); }
  return s;
}
