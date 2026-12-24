// @ts-check
/**
 * 在整張螢幕截圖裡找出牌桌畫布：位置與縮放。
 *
 * 畫布是 1150×720 等比例縮放、置中（layout.js 的 letterbox），四周是頁面的底色（index.html 是 #0d0f12，dev.html 的牌桌區是 (7,27,34)）。
 * 底色不寫死：取截圖裡最常見的幾種顏色逐一當底色試，取找到的最大畫布。
 * 做法：每一列找出「不是底色」的最長一段（中間允許短暫的深色空隙），左右端相同的連續列歸成一組，
 * 寬高比接近 1150:720 的最大那組就是畫布。畫布剛好塞滿寬度、上面又緊貼工具列時，同一組會多出工具列那幾列，
 * 這時取該組最下面、高度 = 寬 ÷ 比例 的那塊（畫布在工具列下方）。
 * 最後要求底色真的夾住畫布（左右兩側或上下兩側，畫面邊界不算），排除把畫布裡的顏色當成底色、整個視窗剛好符合比例的情形。
 *
 * 只看像素，跟瀏覽器、Windows 顯示縮放無關：回傳的是截圖裡的像素座標。
 */
import { ASPECT, HEIGHT, WIDTH } from '../view/layout.js';

/** @typedef {import('./image.js').Image} Image */
/** @typedef {{x:number, y:number, w:number, h:number, sx:number, sy:number}} CanvasRect */

/**
 * 轉場變暗時，邊緣可能被當成底色。定位容許 3% 的誤差，長期沿用的位置只容許等比例縮放時的像素取整誤差。
 * @param {CanvasRect} rect
 */
export function isWholeCanvas({ w, h }) {
  return Math.abs(h - w / ASPECT) <= 1.5;
}

/**
 * @param {Image} img
 * @param {{background?: number[], candidates?: number, tolerance?: number, gap?: number, minWidth?: number}} [o]
 *   background 指定底色；沒指定就試最常見的 candidates 種顏色
 * @returns {CanvasRect|null}
 */
export function locateCanvas(img, o = {}) {
  const all = canvasCandidates(img, o);
  // 包住別的候選的不算：瀏覽器的整個內容區（工具列到狀態列）有時也剛好接近 1150:720，畫布在它裡面
  const contains = (/** @type {CanvasRect} */ a, /** @type {CanvasRect} */ b) => a !== b && b.x >= a.x && b.y >= a.y && b.x + b.w <= a.x + a.w && b.y + b.h <= a.y + a.h;
  let found = null;
  for (const r of all) if (!all.some((q) => contains(r, q)) && (!found || r.w > found.w)) found = r;
  return found;
}

/**
 * 所有符合形狀的候選（每種底色各一個）。
 * @param {Image} img
 * @param {{background?: number[], candidates?: number, tolerance?: number, gap?: number, minWidth?: number}} [o]
 * @returns {CanvasRect[]}
 */
export function canvasCandidates(img, { background, candidates = 6, ...o } = {}) {
  const colors = background ? [background] : commonColors(img, candidates);
  /** @type {CanvasRect[]} */
  const out = [];
  for (const c of colors) {
    for (const r of locateWithBackground(img, c, o)) if (!out.some((q) => q.x === r.x && q.y === r.y && q.w === r.w)) out.push(r);
  }
  return out;
}

/** 截圖裡最常見的幾種顏色（每 3 個像素取一個） @param {Image} img @param {number} n */
export function commonColors(img, n) {
  /** @type {Map<number, number>} */
  const count = new Map();
  const { data } = img;
  for (let i = 0; i < data.length; i += 12) {
    const k = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
    count.set(k, (count.get(k) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => [k >> 16, (k >> 8) & 255, k & 255]);
}

/**
 * @param {Image} img @param {number[]} background
 * @param {{tolerance?: number, gap?: number, minWidth?: number}} o
 * @returns {CanvasRect[]}
 */
function locateWithBackground(img, background, { tolerance = 12, gap = 24, minWidth = 300 }) {
  const { width, height, data } = img;
  const [br, bg, bb] = background;
  // 每一列「不是底色」的各段（中間允許 gap 以內的空隙），只留夠長的
  /** @type {[number, number][][]} */
  const rows = [];
  for (let y = 0; y < height; y++) {
    /** @type {[number, number][]} */
    const list = [];
    let start = -1;
    let last = -1;
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const fg = Math.abs(data[i] - br) > tolerance || Math.abs(data[i + 1] - bg) > tolerance || Math.abs(data[i + 2] - bb) > tolerance;
      if (!fg) continue;
      if (start < 0 || x - last > gap) {
        if (start >= 0 && last - start + 1 >= minWidth) list.push([start, last]);
        start = x;
      }
      last = x;
    }
    if (start >= 0 && last - start + 1 >= minWidth) list.push([start, last]);
    rows.push(list);
  }

  const isBg = (/** @type {number} */ i) => Math.abs(data[i] - br) <= tolerance && Math.abs(data[i + 1] - bg) <= tolerance && Math.abs(data[i + 2] - bb) <= tolerance;
  /** 一塊範圍裡底色的比例（超出畫面的部分算不是底色） */
  const bgShare = (/** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1) => {
    let hit = 0;
    for (let y = Math.max(0, y0); y < Math.min(height, y1); y++) {
      for (let x = Math.max(0, x0); x < Math.min(width, x1); x++) if (isBg((y * width + x) * 4)) hit++;
    }
    return hit / ((x1 - x0) * (y1 - y0));
  };

  // 候選的左右端：出現至少 3 列的 (左, 右)
  /** @type {Map<string, number>} */
  const pairs = new Map();
  for (const list of rows) for (const r of list) pairs.set(`${r[0]},${r[1]}`, (pairs.get(`${r[0]},${r[1]}`) ?? 0) + 1);
  const cands = [...pairs.entries()].filter(([, n]) => n >= 3).map(([k]) => k.split(',').map(Number)).sort((p, q) => q[1] - q[0] - (p[1] - p[0]));

  /** @type {CanvasRect[]} */
  const found = [];
  /** @type {Set<string>} */
  const tried = new Set();
  for (const [lo0, hi0] of cands) {
    /** 這一列有沒有左右端相同的一段 @param {number} y */
    const exact = (y) => rows[y].find((r) => Math.abs(r[0] - lo0) <= 2 && Math.abs(r[1] - hi0) <= 2) ?? null;
    /** 這一列跟這個寬度重疊的段都沒有超出去 @param {number} y */
    const inside = (y) => rows[y].every((r) => r[1] < lo0 - 2 || r[0] > hi0 + 2 || (r[0] >= lo0 - 2 && r[1] <= hi0 + 2));
    // 依序把「左右端相同」的列，連同中間「沒有超出這個寬度」的列串成一塊
    for (let y = 0; y < height; y++) {
      const first = exact(y);
      if (!first) continue;
      let top = y;
      let bottom = y;
      let [lo, hi] = first;
      for (let k = y + 1; k < height && inside(k); k++) {
        const r = exact(k);
        if (r) {
          bottom = k;
          lo = Math.min(lo, r[0]);
          hi = Math.max(hi, r[1]);
        }
      }
      y = bottom;
      const key = `${lo},${hi},${top},${bottom}`;
      if (tried.has(key)) continue;
      tried.add(key);
      const w = hi - lo + 1;
      let h = bottom - top + 1;
      const want = w / ASPECT;
      if (h > want * 1.03) {
        top = bottom + 1 - Math.round(want);
        h = Math.round(want);
      }
      if (Math.abs(w / h / ASPECT - 1) > 0.03) continue;
      // 底色要真的夾住畫布：左右兩側或上下兩側，緊貼畫布外的 3 px 大多是底色（不然多半是把畫布裡的顏色當成底色了）
      const sides = bgShare(lo - 3, top, lo, top + h) >= 0.6 && bgShare(hi + 1, top, hi + 4, top + h) >= 0.6;
      const ends = bgShare(lo, top - 3, hi + 1, top) >= 0.6 && bgShare(lo, top + h, hi + 1, top + h + 3) >= 0.6;
      if (!sides && !ends) continue;
      found.push({ x: lo, y: top, w, h, sx: w / WIDTH, sy: h / HEIGHT });
    }
  }
  return found;
}
