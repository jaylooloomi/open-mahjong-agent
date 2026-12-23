// @ts-check
/** 動作鈕（吃碰槓聽胡、取消）、「自摸」兩個字、多種吃法的選擇框、取消自動、聽牌提示。 */
import { densestBlob, rowRuns } from '../../../src/vision/blob.js';
import { hit } from '../../../src/vision/color.js';
import { findMask, maskOf } from '../../../src/vision/glyph.js';
import { glyph } from '../assets.js';
import { layout } from '../layout.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {'chow'|'pong'|'kong'|'ready'|'win'} Action */
/** @typedef {{layout:'claim'|'turn', fit:number, lit:Action[], held:Action[], x:Partial<Record<Action, number>>, late?:boolean}} Bar  layout：等別人出牌／輪到自己的排法；held：按下去了、在等別家決定；x：每顆鈕的位置；late：只有「補聽、補槓」兩顆 */

const L = layout.bar;
/** 亮著的鈕：橘、藍、綠、粉紅（自摸）；灰的是不能按 */
const lit = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => (r > 180 && g > 50 && g < 150 && b < 70) || (b > 170 && r < 90) || (g > 120 && g > r + 60 && g > b + 40) || (r > 180 && b > 90 && g < 120 && r > g + 80);
const grey = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.abs(r - g) < 12 && Math.abs(g - b) < 12 && r > 40 && r < 120;
/** 按下去之後顏色還在，但壓暗成原本的六成（等別家決定要不要碰、胡） */
const DIM = 0.59;
const dimmed = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => !lit(r, g, b) && lit(r / DIM, g / DIM, b / DIM);
const cancelRed = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 160 && g < 60 && b < 60;

/** 紅色取消鈕在不在：在才有動作列 @param {Image} im */
export const hasBar = (im) => hit(im, L.cancel.probe[0], L.cancel.probe[1], cancelRed);

/** 圓鈕外圈 4 點裡：亮的幾點、壓暗的幾點、像按鈕的幾點 @param {Image} im @param {number} x */
function ring(im, x) {
  let on = 0, dim = 0, any = 0;
  for (const [dx, dy] of L.ring) { if (hit(im, x + dx, L.y + dy, lit)) { on++; any++; } else if (hit(im, x + dx, L.y + dy, dimmed)) { dim++; any++; } else if (hit(im, x + dx, L.y + dy, grey)) any++; }
  return { on, dim, any };
}

/** 胡是綠的、自摸是粉紅的（一閃一閃，亮的時候偏淡）；吃碰槓是橘的（藍一定比綠少）、聽是藍的 */
const winInk = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => (g > 120 && g > r + 60 && g > b + 40) || (r > 150 && b > g + 10 && r > g + 80);
/** 這顆亮著的鈕是不是胡專用的顏色 @param {Image} im @param {number} x */
export const isWinColor = (im, x) => L.ring.filter(([dx, dy]) => hit(im, x + dx, L.y + dy, winInk)).length >= 3;

/** 某個 x 的圓鈕是不是亮的（不管版面認成哪一種） @param {Image} im @param {number} x */
export const litAt = (im, x) => hasBar(im) && ring(im, x).on >= 2;

/** 動作列；沒有動作列回 null @param {Image} im @returns {Bar|null} */
export function readBar(im) {
  if (!hasBar(im)) return null;
  /** @type {(Bar & {on:number[]})|null} */
  let best = null;
  for (const kind of /** @type {const} */ (['claim', 'turn'])) {
    const xs = L.xs[kind], rings = xs.map((x) => ring(im, x)), fit = rings.reduce((s, r) => s + r.any, 0);
    if (best && fit <= best.fit) continue;
    const names = /** @type {Action[]} */ (L.names);
    best = { layout: kind, fit, on: rings.map((r) => r.on), lit: names.filter((_, i) => rings[i].on >= 2), held: names.filter((_, i) => rings[i].dim === L.ring.length), x: /** @type {Record<Action, number>} */ (Object.fromEntries(names.map((n, i) => [n, xs[i]]))) };
  }
  if (!best) return null;
  // 「補聽、補槓」兩顆：別的排法對不齊、這兩個位置卻完整是圓鈕
  const late = /** @type {[Action, number][]} */ (Object.entries(L.late)), rings = late.map(([, x]) => ring(im, x));
  if (best.fit < 12 && rings.every((r) => r.any === L.ring.length)) return { layout: 'turn', late: true, fit: 2 * L.ring.length, lit: late.filter((_, i) => rings[i].on >= 2).map(([n]) => n), held: [], x: L.late };
  const { on: _, ...bar } = best;
  return bar;
}

const white = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.min(r, g, b) > 200;
/** @type {import('../../../src/vision/glyph.js').Mask|null} */
let tsumo = null;
/** 「自摸」兩個字：只看白字字形，不看按鈕顏色（官方換顏色也認得） @param {Image} im @returns {{j:number, x:number, y:number}} 左上角 */
export function tsumoScore(im) {
  const { w, h, at: [tx, ty], dx, dy } = L.tsumo;
  tsumo ??= maskOf(glyph('tsumo'), tx, ty, w, h, white);
  let best = { j: 0, x: 0, y: 0 };
  // 兩種排法每顆鈕的附近都找
  const xs = [...new Set([...L.xs.claim, ...L.xs.turn])].sort((a, b) => a - b);
  for (const cx of xs) best = findMask(im, tsumo, white, [cx - w / 2 + dx[0], cx - w / 2 + dx[1], dx[2]], [ty + dy[0], ty + dy[1], dy[2]], best);
  return findMask(im, tsumo, white, [best.x - 3, best.x + 3], [best.y - 3, best.y + 3], best);
}
/** @param {Image} im @returns {{x:number, y:number, score:number}|null} 中心 */
export function findTsumo(im) {
  const { j, x, y } = tsumoScore(im);
  return j > 0.6 ? { x: x + L.tsumo.w / 2, y: y + L.tsumo.h / 2, score: j } : null;
}

const readyInk = (/** @type {number} */ r, /** @type {number} */ g) => r > 200 && g > 200;
/** @type {import('../../../src/vision/glyph.js').Mask|null} */
let pressed = null;
/** 報聽鈕按過了沒（字從「聽」變成「取消聽」） @param {Image} im */
export function readyPressedScore(im) {
  const { w, h, at: [x, y], shift: [a, b] } = L.readyPressed;
  pressed ??= maskOf(glyph('ready-pressed'), x, y, w, h, readyInk);
  return findMask(im, pressed, readyInk, [x + a, x + b], [y + a, y + b]).j;
}
/** @param {Image} im */
export const isReadyPressed = (im) => readyPressedScore(im) > 0.6;

const orange = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 220 && g > 60 && g < 150 && b < 60;
/** 亮著的橘色圓鈕（槓、補槓），不寫死位置 @param {Image} im */
export const findLitBlob = (im) => densestBlob(im, orange, layout.litArea);

const frameOrange = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 200 && g > 90 && g < 180 && b < 80;
/** 多種吃法的選擇框，由左到右每個框的中心 x @param {Image} im */
export const choiceBoxes = (im) => rowRuns(im, layout.choices.y, frameOrange).filter(([a, b]) => b - a > layout.choices.minWidth).map(([a, b]) => (a + b) >> 1);

const stopRed = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 190 && g < 80 && b < 60;
/** 「取消自動」鈕（超時被代打）在不在 @param {Image} im */
export const hasCancelAuto = (im) => layout.cancelAuto.probes.every(([x, y]) => hit(im, x, y, stopRed));

const hintGreen = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => g > 80 && g > r + 40 && g > b + 40;
/** 「聽牌提示」綠鈕在不在 @param {Image} im */
export const hasHint = (im) => layout.hint.probes.every(([x, y]) => hit(im, x, y, hintGreen));
