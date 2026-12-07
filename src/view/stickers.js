// @ts-check
/**
 * 貼圖：某家傳的貼圖三張一組直排在他那一側（參考影片：上家傳的，在畫面左緣 x=45、y=310/390/470，半徑 40，
 * 黑底灰框，約 3 秒，出現與消失各 0.1 秒）。圖案是本沙盒自己畫的小狗與短句。
 */
import * as L from './layout.js';

/** @typedef {import('./win-scenes.js').Builder} Builder */

const clamp01 = (/** @type {number} */ v) => Math.max(0, Math.min(1, v));

/** 各種貼圖的字與小狗的表情 */
export const STICKERS = Object.freeze({
  feed: Object.freeze({ text: '給我牌', mood: 'beg' }),
  god: Object.freeze({ text: '神來了', mood: 'happy' }),
  come: Object.freeze({ text: '來吧!', mood: 'happy' }),
  long: Object.freeze({ text: '好久喔', mood: 'shout' }),
  grr: Object.freeze({ text: '嗚嚕嚕', mood: 'angry' }),
  cry: Object.freeze({ text: '哭哭', mood: 'cry' }),
  play: Object.freeze({ text: '打牌囉', mood: 'happy' }),
  tile: Object.freeze({ text: '好牌!', mood: 'happy' }),
});

/** 貼圖直排的位置（依螢幕位置；影片只看過左邊那家） */
const COLUMN = Object.freeze({ x: 45, ys: Object.freeze([310, 390, 470]), r: 40 });

/**
 * 收起之後留下的殘影（影片第四局 375.877–378.825，第 22444–22619 格）：三張都縮成約 0.72 倍、整張剩 0.42 的不透明度
 * （跟沒有貼圖的格子比，圓盤範圍內亮度剩 0.58；圖案淡淡的看得出來）。
 */
const GHOST = Object.freeze({ scale: 0.72, alpha: 0.42 });

/**
 * 把剛畫的幾個圖元以 (cx, cy) 為中心縮放 k 倍。
 * @param {Array<Record<string, any>>} items @param {number} cx @param {number} cy @param {number} k
 */
function scaleItems(items, cx, cy, k) {
  const sx = (/** @type {number} */ x) => cx + (x - cx) * k;
  const sy = (/** @type {number} */ y) => cy + (y - cy) * k;
  for (const it of items) {
    for (const key of ['x', 'cx', 'x1', 'x2']) if (typeof it[key] === 'number') it[key] = sx(it[key]);
    for (const key of ['y', 'cy', 'y1', 'y2']) if (typeof it[key] === 'number') it[key] = sy(it[key]);
    for (const key of ['r', 'rx', 'ry', 'w', 'h', 'size', 'lineWidth', 'strokeWidth']) if (typeof it[key] === 'number') it[key] *= k;
    if (Array.isArray(it.points)) it.points = it.points.map((/** @type {number[]} */ [x, y]) => [sx(x), sy(y)]);
  }
}

/**
 * 一張貼圖：黑底灰框的圓、一隻小狗、上方的短句。scale：殘影縮小（以圓心為中心）。
 * @param {Builder} b @param {number} cx @param {number} cy @param {string} kind @param {number} alpha @param {number} seat @param {number} index @param {number} [scale]
 */
function sticker(b, cx, cy, kind, alpha, seat, index, scale = 1) {
  const s = STICKERS[/** @type {keyof typeof STICKERS} */ (kind)] ?? STICKERS.come;
  const start = b.items.length;
  b.push({ type: 'circle', cx, cy, r: COLUMN.r, fill: '#070707', stroke: '#6e6e72', lineWidth: 3.5, gt: { type: 'sticker', label: kind, area: 'sticker', seat, index } });
  // 小狗：米色的頭、褐色耳朵與頭頂
  const hx = cx;
  const hy = cy + 10;
  b.push({ type: 'polygon', points: [[hx - 20, hy - 8], [hx - 15, hy - 26], [hx - 5, hy - 14]], fill: '#d98f43' });
  b.push({ type: 'polygon', points: [[hx + 20, hy - 8], [hx + 15, hy - 26], [hx + 5, hy - 14]], fill: '#d98f43' });
  b.push({ type: 'ellipse', cx: hx, cy: hy, rx: 21, ry: 18, fill: '#fff6ea', stroke: '#e3b07a', lineWidth: 1.5 });
  b.push({ type: 'ellipse', cx: hx, cy: hy - 12, rx: 13, ry: 6, fill: '#e8a457' });
  const eye = (/** @type {number} */ dx) => {
    if (s.mood === 'angry') b.push({ type: 'line', x1: hx + dx - 4, y1: hy - 5, x2: hx + dx + 4, y2: hy - 2 * Math.sign(dx) - 3, stroke: '#2a1a10', lineWidth: 2.5, lineCap: 'round' });
    else if (s.mood === 'happy' || s.mood === 'shout') b.push({ type: 'arc', cx: hx + dx, cy: hy - 2, r: 3.5, start: Math.PI * 1.1, end: Math.PI * 1.9, stroke: '#2a1a10', lineWidth: 2.2 });
    else b.push({ type: 'circle', cx: hx + dx, cy: hy - 3, r: 2.8, fill: '#2a1a10' });
  };
  eye(-8);
  eye(8);
  if (s.mood === 'cry') {
    b.push({ type: 'line', x1: hx - 8, y1: hy, x2: hx - 9, y2: hy + 12, stroke: '#7ac8ff', lineWidth: 3, lineCap: 'round' });
    b.push({ type: 'line', x1: hx + 8, y1: hy, x2: hx + 9, y2: hy + 12, stroke: '#7ac8ff', lineWidth: 3, lineCap: 'round' });
  }
  const open = s.mood === 'shout' || s.mood === 'happy' || s.mood === 'beg';
  if (open) b.push({ type: 'ellipse', cx: hx, cy: hy + 7, rx: s.mood === 'shout' ? 6 : 5, ry: s.mood === 'shout' ? 6 : 4, fill: '#c8343c' });
  else b.push({ type: 'arc', cx: hx, cy: hy + 9, r: 5, start: Math.PI * 1.15, end: Math.PI * 1.85, stroke: '#2a1a10', lineWidth: 2 });
  b.push({ type: 'circle', cx: hx - 14, cy: hy + 4, r: 3.5, fill: 'rgba(255,140,150,0.6)' });
  b.push({ type: 'circle', cx: hx + 14, cy: hy + 4, r: 3.5, fill: 'rgba(255,140,150,0.6)' });
  if (kind === 'tile') {
    b.push({ type: 'roundRect', x: cx + 12, y: cy - 4, w: 16, h: 22, r: 3, fill: '#fbf6e8', stroke: '#9a8a6a', lineWidth: 1 });
    b.text(cx + 20, cy + 7, '中', { size: 14, weight: 900, align: 'center', family: 'tile', color: '#c81e24' });
  }
  // 短句（上方，黃字黑邊）
  b.text(cx, cy - 25, s.text, { size: 16, weight: 900, align: 'center', color: '#ffe46a', stroke: '#2a1800', strokeWidth: 3 });
  if (scale !== 1) scaleItems(b.items.slice(start), cx, cy, scale);
  if (alpha < 1) {
    for (let i = start; i < b.items.length; i++) b.items[i].alpha = Math.round((b.items[i].alpha ?? 1) * alpha * 1000) / 1000;
  }
}

/** 畫面上的貼圖（ui.stickers） @param {Builder} b */
export function stickerColumn(b) {
  const st = /** @type {{seat:number, kinds:string[], age:number, left:number, fadeIn?:number, fadeOut?:number, ghost?:boolean}|null|undefined} */ (b.ui.stickers);
  if (!st || !st.kinds.length) return;
  // 淡入、淡出各 0.1 秒；劇本可以照影片那一次寫別的秒數（0 = 當格出現或收起）
  const fadeIn = st.fadeIn ?? 0.1;
  const fadeOut = st.fadeOut ?? 0.1;
  const fade = Math.min(fadeIn > 0 ? clamp01(st.age / fadeIn) : 1, fadeOut > 0 ? clamp01(st.left / fadeOut) : 1);
  const alpha = st.ghost ? fade * GHOST.alpha : fade;
  if (alpha <= 0) return;
  const position = b.positionOf(st.seat);
  const x = position === L.POSITION.RIGHT ? L.WIDTH - COLUMN.x : COLUMN.x;
  const kinds = st.kinds.slice(-COLUMN.ys.length);
  const offset = COLUMN.ys.length - kinds.length;
  kinds.forEach((kind, i) => sticker(b, x, COLUMN.ys[offset + i], kind, alpha, st.seat, i, st.ghost ? GHOST.scale : 1));
}
