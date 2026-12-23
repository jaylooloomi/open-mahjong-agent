// @ts-check
/** 四家的牌河。牌小，只比牌面下半段（兩種框的平均分數）；中間被計時器、放大圈、箭頭蓋住的記 '?'，最後面被蓋住的只數有幾格。 */
import { rimShare } from '../../../src/vision/blob.js';
import { inkedPaper } from '../../../src/vision/color.js';
import { pack, tileVector } from '../../../src/vision/tiles.js';
import { layout } from '../layout.js';
import { isBare } from './bare.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {{x:number, y:number}} Cell */

const L = layout.rivers, SURE = 0.75;
const gold = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 190 && g > 140 && r - b > 90;

/** @param {import('../../../src/vision/tiles.js').TileTemplates[]} parts 跟 layout.rivers.faces 一一對應的樣板 */
export function makeRiverReader(parts) {
  const packs = parts.map(pack);
  const match = (/** @type {Image} */ im, /** @type {Cell} */ c) => {
    /** @type {Float32Array|null} */
    let sum = null;
    packs.forEach((p, i) => {
      const f = L.faces[i], s = p.scores(tileVector(im, [c.x + L.face.dx, c.y + f.dy, L.face.w, f.dh]));
      if (!sum) sum = s; else for (let k = 0; k < s.length; k++) sum[k] += s[k];
    });
    const avg = /** @type {Float32Array} */ (/** @type {unknown} */ (sum));
    for (let k = 0; k < avg.length; k++) avg[k] /= packs.length;
    return packs[0].pick(avg);
  };
  /** @param {Image} im @returns {{tiles:string[], score:number, cut:number}[]} 依座位；score 是認得的牌裡最低的分數；cut：最後面連續幾格被蓋住、看不出有沒有牌 */
  return function readRivers(im) {
    const C = layout.pop.covers;
    const covers = C.seats.map((s) => layout.pop.centers[s]).filter(([x, y]) => rimShare(im, x, y, { radii: C.radii, points: C.points, rim: gold }) > 0.3);
    return L.seats.map(({ x0, dir, rows, cap }) => {
      /** @type {Map<Cell, {label:string, score:number}|null>} */
      const memo = new Map();
      const look = (/** @type {Cell} */ c) => {
        let r = memo.get(c);
        if (r === undefined) {
          const covered = covers.some(([x, y]) => Math.hypot(c.x + L.center.dx - x, c.y + L.center.dy - y) < C.reach);
          r = !covered && inkedPaper(im, c.x + L.paper.dx, c.y + L.paper.dy, L.paper.w, L.paper.h) ? match(im, c) : null;
          memo.set(c, r);
        }
        return r;
      };
      const cells = rows.map((y) => Array.from({ length: cap }, (_, i) => ({ x: x0 + dir * L.pitch * i, y })));
      /** @type {string[]} */
      const out = [];
      let score = 1;
      scan: for (let r = 0; r < cells.length; r++) for (let i = 0; i < cap; i++) {
        const got = look(cells[r][i]);
        if (got && got.score >= SURE) { out.push(got.label); score = Math.min(score, got.score); continue; }
        // 不像牌面：後面（同一排再 4 格內、或下一排第一格）還有認得出的牌 → 這格被蓋住；都沒有 → 這家牌河到這裡結束
        const ahead = [...cells[r].slice(i + 1, i + 5), cells[r + 1]?.[0]];
        if (!got && !ahead.some((c) => c && (look(c)?.score ?? 0) >= SURE)) break scan;
        out.push('?');
      }
      while (out.length && out[out.length - 1] === '?') out.pop();
      // 接下來那格看得到桌面 → 真的到這裡結束；看不到 → 數到第一格看得到桌面的為止
      const rest = cells.flat().slice(out.length), end = rest.findIndex((c) => isBare(im, [c.x + L.bare.dx, c.y + L.bare.dy, L.bare.w, L.bare.h]));
      return { tiles: out, score, cut: end < 0 ? rest.length : end };
    });
  };
}
