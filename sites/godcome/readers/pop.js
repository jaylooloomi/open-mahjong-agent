// @ts-check
/** 出牌放大圈：剛打出的牌會在打牌那家前面放大（金色外框、深色圓底、中間一張大牌）。 */
import { ringScore } from '../../../src/vision/blob.js';
import { classify, tileVector } from '../../../src/vision/tiles.js';
import { layout } from '../layout.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {import('../../../src/vision/tiles.js').TileTemplates} TileTemplates */

const L = layout.pop, MIN_RING = 0.6, MIN_SCORE = 0.9;
/**
 * 上家那格要多像才算有牌：有牌的 283 次都在 0.963 以上、沒有牌的 4,679 次最高 0.506。
 * 不看跟第二像的差距：萬子之間本來就只差 0.005（牌真的在時也一樣），用差距擋會把對的也擋掉。
 */
const MIN_SPOT = 0.75;
const gold = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 150 && g > 110 && r - b > 80;
const dark = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r + g + b < 200;

/** @param {TileTemplates} T @param {Image} im @returns {{seat:number, tile:string, score:number, ring:number}|null} 沒有放大圈回 null；看不清是哪張 tile = '?' */
export function readPop(T, im) {
  /** @type {{seat:number, ring:number, x:number, y:number}|null} */
  let p = null;
  const [a, b, s] = L.ring.jitter;
  L.centers.forEach(([cx, cy], seat) => {
    for (let dy = a; dy <= b; dy += s) for (let dx = a; dx <= b; dx += s) {
      const ring = ringScore(im, cx + dx, cy + dy, { outer: L.ring.outer, inner: L.ring.inner, rim: gold, base: dark });
      if (!p || ring > p.ring) p = { seat, ring, x: cx + dx, y: cy + dy };
    }
  });
  const found = /** @type {{seat:number, ring:number, x:number, y:number}|null} */ (/** @type {unknown} */ (p));
  if (!found || found.ring < MIN_RING) return null;
  // 粗找 9 格，再在最好的位置上下左右各 2 像素、窄一點的框細找
  const F = L.face, at = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ w) => ({ ...classify(T, tileVector(im, [x, y, w, F.h])), x, y });
  let top = at(found.x + F.dx[0], found.y + F.dy[0], F.w);
  for (const dx of F.dx) for (const dy of F.dy) { const r = at(found.x + dx, found.y + dy, F.w); if (r.score > top.score) top = r; }
  const c = top;
  for (const [ox, oy, w] of [[-2, 0, F.w], [2, 0, F.w], [0, -2, F.w], [0, 2, F.w], [0, 0, F.narrow], [3, 0, F.narrow]]) { const r = at(c.x + ox, c.y + oy, w); if (r.score > top.score) top = r; }
  return { seat: found.seat, tile: top.score >= MIN_SCORE ? top.label : '?', score: top.score, ring: found.ring };
}

/** 上家放大圈的位置像哪張牌（不管有沒有圈：圈剛收起、牌還在時也讀得到）；看不出有牌 tile = '?' @param {TileTemplates} T @param {Image} im */
export function readPopSpot(T, im) {
  const S = L.loose, [cx, cy] = L.centers[S.seat], [x0, x1, sx] = S.dx, [y0, y1, sy] = S.dy;
  let b = { label: '?', score: -2 };
  for (let x = x0; x <= x1; x += sx) for (let y = y0; y <= y1; y += sy) for (const w of S.ws) { const r = classify(T, tileVector(im, [cx + x, cy + y, w, S.h])); if (r.score > b.score) b = r; }
  return { tile: b.score >= MIN_SPOT ? b.label : '?', score: b.score };
}
