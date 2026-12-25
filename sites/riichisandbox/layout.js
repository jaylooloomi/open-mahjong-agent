// @ts-check
/** 日麻沙盒畫面的位置：全部由畫牌桌的公式（src/view/riichi）算，單位是 1280×720 的畫布座標。 */
import { at, project } from '../../src/view/riichi/camera.js';
import { HEIGHT, HUD, MINE, PANEL_TEXT, POINTER, STICK_AT, WIDTH, lying, myTiles, riverSpots, sideMelds, tileBox, variantBoxes } from '../../src/view/riichi/scene.js';

/** @typedef {[number, number]} P2 */
/** 牌面的四個角：左上、右上、右下、左下（照牌面的方向，不管牌怎麼擺） @typedef {P2[]} Quad */
/** @typedef {{x:number, y:number, w:number, h:number}} Rect */
/** 一段字：m 把「幾個字寬、幾個字高」換成畫布座標；left：靠左寫，不寫是置中 @typedef {{m:number[], left?:boolean}} TextAt */

/** 視窗標題 */
export const TITLE = '日本麻將沙盒';
/** 手牌滿的時候幾張（不含摸牌） */
export const HAND = 13;
export const SIZE = Object.freeze({ w: WIDTH, h: HEIGHT });
/** 畫布最上面、最下面那一列的顏色：平常、結算面板打開時（蓋了一層暗的） */
export const EDGES = Object.freeze([{ top: [38, 54, 74], bottom: [16, 22, 31] }, { top: [17, 25, 37], bottom: [9, 13, 20] }]);
/** 畫布最少多寬才認得出牌（像素） */
export const MIN_WIDTH = 800;

/** 平面的牌 @param {Rect & {side?:boolean}} t side：頭朝左橫放，w、h 還是直的寬高 @returns {Quad} */
export function flatQuad({ x, y, w, h, side = false }) {
  const lip = h * 0.05;
  return side ? [[x + lip, y + w], [x + lip, y], [x + h, y], [x + h, y + w]] : [[x, y + lip], [x + w, y + lip], [x + w, y + h], [x, y + h]];
}
/** 桌上的牌朝上的那一面 @param {number} seat @param {number} u @param {number} v @param {boolean} side @returns {Quad} */
const topQuad = (seat, u, v, side) => /** @type {any} */ (tileBox(seat, u, v, { tile: 0, pose: side ? 'side' : 'up' }).print).pts;

/** 自己的手牌第 i 張（浮起來的時候高一點） @param {number} i @param {{gap?:boolean, up?:boolean}} [o] gap：摸到的那張，跟手牌隔開 @returns {Rect} */
export const handTile = (i, { gap = false, up = false } = {}) => ({ x: MINE.x + i * MINE.w + (gap ? MINE.gap : 0), y: MINE.y - (up ? 16 : 0), w: MINE.w, h: MINE.h });

/** @typedef {'plain'|'side'|'after'} Lay  plain：同一排前面沒有橫放的；side：橫放；after：同一排前面有橫放的 */
const ROW = 6, spots = new Map();
export const rowOf = (/** @type {number} */ i) => Math.min(2, Math.floor(i / ROW));
/** 牌河第 i 張 @param {number} seat @param {number} i @param {Lay} lay @returns {{quad:Quad, tips:P2[]}} tips：剛打出的箭頭尖端，最高和最低時在哪 */
export function riverTile(seat, i, lay) {
  const key = `${seat}/${i}/${lay}`, have = spots.get(key);
  if (have) return have;
  const sideAt = lay === 'plain' ? -1 : lay === 'side' ? i : rowOf(i) * ROW, list = riverSpots(Array.from({ length: i + 1 }, (_, k) => ({ tile: 0, claimed: false, readyDeclared: k === sideAt }))), { u, v } = list[i];
  const out = { quad: topQuad(seat, u, v, lay === 'side'), tips: [1, -1].map((s) => project(at(seat, u, v, POINTER.z + s * POINTER.swing))) };
  spots.set(key, out);
  return out;
}

/**
 * 一組副露可能的樣子。called：橫放的（拿來的）排第幾；added：加槓，多一張疊在橫放的上面；back：暗槓，兩邊蓋著。
 * @typedef {{n:number, called:number|null, added:boolean, back:boolean}} Shape
 */
/** @type {readonly Shape[]} */
export const SHAPES = Object.freeze([
  ...[0, 1, 2].map((called) => ({ n: 3, called, added: false, back: false })), ...[0, 1, 3].map((called) => ({ n: 4, called, added: false, back: false })),
  ...[0, 1, 2].map((called) => ({ n: 3, called, added: true, back: false })), { n: 4, called: null, added: false, back: true },
]);
/** 拿來的那張排第幾 → 跟誰拿的（從自己算起第幾家） @param {Shape} s */
export const fromOf = (s) => (s.called === 0 ? 3 : s.called === 1 ? 2 : 1);
/** 做一組假的副露，只為了算位置 @param {Shape} s @param {number} seat */
function fake(s, seat) {
  if (s.back) return { type: 'kong', kong: 'concealed', tiles: [0, 1, 2, 3], claimedTile: null, fromSeat: null };
  const n = s.n + (s.added ? 1 : 0);
  return { type: n === 4 ? 'kong' : 'pong', kong: s.added ? 'added' : n === 4 ? 'exposed' : null, tiles: [0, 1, 2, 3].slice(0, n), claimedTile: 0, fromSeat: (seat + fromOf(s)) % 4 };
}
/**
 * 最後一組副露的每張在哪（前面幾組已經知道長怎樣）。照由左到右的順序，加槓疊著的那張在最後。
 * @param {number} seat @param {Shape[]} shapes @returns {{quad:Quad, side:boolean, down:boolean}[]}
 */
export function meldQuads(seat, shapes) {
  const melds = shapes.map((s) => fake(s, seat)), last = melds.length - 1;
  const list = seat ? sideMelds(seat, melds).tiles.filter((t) => t.group === last).map((t) => ({ quad: topQuad(seat, t.u, t.v, t.pose === 'side'), side: t.pose === 'side', down: t.pose === 'down', stacked: t.v < 11 }))
    : myTiles({ hand: [], drawn: null, melds }).melds.slice(-(shapes[last].n + (shapes[last].added ? 1 : 0))).map((t) => ({ quad: flatQuad(t), side: t.side, down: t.down, stacked: t.stacked }));
  return [...list.filter((t) => !t.stacked), ...list.filter((t) => t.stacked)];
}

/** 寶牌指示牌 @param {number} i */
export const doraQuad = (i) => flatQuad({ x: HUD.dora.x + i * HUD.dora.step, y: HUD.dora.y, w: HUD.dora.w, h: HUD.dora.h });

/** 面板上的字 @param {number} seat @param {keyof typeof PANEL_TEXT} what @returns {TextAt} */
export const panelText = (seat, what) => { const [u, v, size] = PANEL_TEXT[what], [a, b, c, d, e, f] = lying(seat, u, v, size, '', '').m; return { m: [a * size, b * size, c * size, d * size, e, f] }; };
/** 左上角的字（y 是字的底線：換成字的中間） @param {'honba'|'deposits'} what @returns {TextAt} */
export const hudText = (what) => { const { x, y, size } = HUD[what]; return { m: [size, 0, 0, size, x, y - size * 0.36], left: true }; };
/** 立直棒：白色的地方（紅點左右各一） @param {number} seat @returns {P2[]} */
export const stickSpots = (seat) => [-0.8, 0.8].map((u) => project(at(seat, STICK_AT[0] + u, STICK_AT[1], 0.17)));

/** 右邊數來第 i 顆按鈕 @param {number} i @returns {Rect} */
export const buttonAt = (i) => ({ x: HUD.button.right - (i + 1) * (HUD.button.w + HUD.button.gap), y: HUD.button.y, w: HUD.button.w, h: HUD.button.h });
/** 結算面板的確認鈕 @type {Rect} */
export const NEXT = HUD.next;
/** 按鈕上的字在哪 @param {Rect} b @param {number} w 字多寬 @returns {Rect} */
export const labelOf = (b, w) => ({ x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - 17, w, h: 34 });
/** 按鈕底色取樣的點：左右兩邊、沒有字的地方 @param {Rect} b @returns {P2[]} */
export const fillSpots = (b) => [[b.x + 13, b.y + b.h / 2], [b.x + b.w - 13, b.y + b.h / 2]];

/** 選吃法（每框 2 張）、選槓哪一種（每框 4 張）：n 個框 @param {number} n @param {number} tiles @returns {{box:Rect, quads:Quad[]}[]} */
export const choiceBoxes = (n, tiles) => { const V = HUD.variants; return variantBoxes(Array(n).fill(tiles)).map((b) => ({ box: { x: b.x, y: V.y, w: b.w, h: V.h }, quads: b.tiles.map((x) => flatQuad({ x, y: V.y + V.top, w: V.w, h: V.tileH })) })); };
