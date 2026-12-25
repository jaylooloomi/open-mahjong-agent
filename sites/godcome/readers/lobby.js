// @ts-check
/** 不在牌桌上時：廣告的關閉鈕、「放棄優惠？」確認框、大廳、選底台清單、結算的「再玩一局」。 */
import { rowRuns } from '../../../src/vision/blob.js';
import { hit } from '../../../src/vision/color.js';
import { dot, findMask, maskOf, readDigits, segments, unit } from '../../../src/vision/glyph.js';
import { glyph, picture, readJson } from '../assets.js';
import { layout } from '../layout.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {{x:number, y:number, what:string}} Spot */
/** @typedef {Spot & {size:{w:number, h:number}}} Buy  付費鈕：以中心算，多大的範圍都不能點 */
/** @typedef {{close:Spot|null, buys:Buy[]}} Popup  close：認得出來的關閉鈕 */
/** @typedef {import('../../../src/vision/glyph.js').Mask} Mask */
/** @typedef {import('../../../src/vision/glyph.js').Range} Range */

const white = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 215 && g > 215 && b > 215;
const dark = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r < 90 && g < 90 && b < 90;
const yellow = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 200 && g > 160 && b < 90;
/** 鮮豔的按鈕色 */
const vivid = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.max(r, g, b) - Math.min(r, g, b) > 90 && Math.max(r, g, b) > 170;

const PAY = '付費鈕，不能按';
/** 「確定關閉」多像才算（一樣的 1，同字型重畫的 0.9，「把握機會」0.29），兩顆至少差多少 */
const CLOSE_TEXT = { min: 0.6, gap: 0.2 };
/** 前半「確定」、後半「關閉」 @type {Mask[]|null} */
let closeText = null;
/** 這顆鈕上的字多像「確定關閉」：兩半分開比，取比較不像的那一半（整串一起比，「確定加購」光靠前兩個字就有 0.6） @param {Image} im @param {number} x 鈕的中心 @param {number} y 找到鈕的那條線 */
function closeScore(im, x, y) {
  const { w, h, at: [tx, ty], dx, dy } = layout.close.pair.text, left = x - w / 2;
  const half = w / 2;
  closeText ??= [0, half].map((d) => maskOf(glyph('confirm-close'), tx + d, ty, half, h, white));
  return Math.min(...closeText.map((m, k) => findMask(im, m, white, [left + k * half + dx[0], left + k * half + dx[1]], [y + dy[0], y + dy[1]]).j));
}

/**
 * 「放棄優惠？」：中間左右並排、一樣大的兩顆鈕。寫「確定關閉」的才是關閉鈕（不管在哪邊），其他都當付費鈕（把握機會）；認不出來就兩顆都是付費鈕。
 * 單獨一顆大按鈕（儲值、購買、馬上去）不會被當成這種框。
 * @param {Image} im @returns {Popup|null}
 */
export function findConfirmPair(im) {
  const P = layout.close.pair, [y0, y1, step] = P.y;
  const longest = (/** @type {number} */ y, /** @type {number[]} */ [x0, x1]) => {
    let len = 0, cur = 0, a = 0, start = 0;
    for (let x = x0; x < x1; x++) { if (!hit(im, x, y, vivid)) { cur = 0; continue; } if (!cur) a = x; if (++cur > len) { len = cur; start = a; } }
    return { len, mid: start + (len >> 1) };
  };
  for (let y = y0; y <= y1; y += step) {
    const a = longest(y, P.left), b = longest(y, P.right), sized = (/** @type {number} */ n) => n > P.width[0] && n < P.width[1];
    if (!sized(a.len) || !sized(b.len) || Math.abs(a.len - b.len) >= 0.3 * a.len || a.mid + (a.len >> 1) >= P.leftEnd) continue;
    let gap = false;
    for (let x = P.gap[0]; x < P.gap[1] && !gap; x++) gap = hit(im, x, y, vivid);
    // 按鈕只有 50 像素高：再上去、再下來就不是按鈕色了（大廳的遊戲卡片很高，會被排除）
    if (gap || [a.mid, b.mid].some((x) => hit(im, x, y + P.above, vivid) || hit(im, x, y + P.below, vivid))) continue;
    const xs = [a.mid, b.mid], like = xs.map((x) => closeScore(im, x, y)), best = Math.max(...like);
    const k = best > CLOSE_TEXT.min && best - Math.min(...like) > CLOSE_TEXT.gap ? like.indexOf(best) : -1;
    return {
      close: k < 0 ? null : { x: xs[k], y: y + P.dy, what: '確認框按「確定關閉」' },
      buys: xs.filter((_, i) => i !== k).map((x) => ({ x, y: y + P.dy, what: PAY, size: { w: P.width[1], h: 2 * P.h } })),
    };
  }
  return null;
}

/** 廣告的關閉鈕：右上角的 X（白 X，或黃底黑 X） @param {Image} im @returns {Spot|null} */
export function findCloseX(im) {
  const C = layout.close;
  for (let y = C.y[0]; y <= C.y[1]; y++) for (let x = C.x[0]; x <= C.x[1]; x++) {
    const cross = (/** @type {number[]} */ ds, /** @type {import('../../../src/vision/color.js').Test} */ test) => ds.every((d) => hit(im, x + d, y + d, test) && hit(im, x + d, y - d, test));
    const beside = (/** @type {import('../../../src/vision/color.js').Test} */ test) => C.white.reduce((n, d) => n + Number(hit(im, x + d, y, test)) + Number(hit(im, x, y + d, test)), 0);
    if (cross(C.white, white) && beside(white) <= 2) return { x, y, what: '關閉廣告（白 X）' };
    if (cross(C.dark, dark) && beside(yellow) >= 6) return { x, y, what: '關閉廣告（黃底 X）' };
  }
  return null;
}

/** 用 X 關的廣告：中下方鮮豔的大按鈕（NTD 70 購買…）都當付費鈕 @param {Image} im @returns {Buy[]} */
function findBuys(im) {
  const { x: [x0, x1], y: [y0, y1, step], w: [minW, maxW], h: [minH, maxH], edge, margin } = layout.close.buy;
  /** @type {Buy[]} */
  const out = [];
  for (let y = y0; y < y1; y += step) for (const [a, b] of rowRuns(im, y, vivid, x0, x1)) {
    const x = (a + b) >> 1, w = b - a;
    if (w < minW || w > maxW || out.some((o) => Math.abs(x - o.x) < o.size.w / 2 && y < o.y + o.size.h / 2)) continue;
    let end = y;
    while (end < y1 && hit(im, a + edge, end, vivid) && hit(im, b - edge, end, vivid)) end++;
    if (end - y >= minH && end - y <= maxH) out.push({ x, y: (y + end) >> 1, what: PAY, size: { w: w + 2 * margin, h: end - y + 2 * margin } });
  }
  return out;
}

/** 不看鈕的顏色、直接找字的關閉鈕：字形樣板與說明 */
const CLOSE_WORDS = /** @type {const} */ ([['confirm-close', '確認框按「確定關閉」'], ['got-it', '活動通知按「知道了」'], ['confirm', '領獎通知按「確認」'], ['shut', '免費補幣按「關閉」'], ['confirm-close-big', '確認框按「確定關閉」']]);
/** 「確認」也可能是「確認購買」：另一顆真的是「馬上去」（領獎通知）才能按 */
const BESIDE = /** @type {Record<string, 'go-now'|undefined>} */ ({ confirm: 'go-now' });
/**
 * 字要多像才算（一樣的 1），比另一邊那顆至少像多少。同樣的字畫面偏半個像素就只剩 0.74，所以沒有相近付費字的放寬到 min（其他彈窗實測最高 0.42）；
 * 「確定關閉」和「確定加購」「確定開通」有一半的字一樣（0.60、0.67），要 strict
 */
const WORD = { min: 0.6, strict: 0.75, gap: 0.3 };
/** @type {Map<string, Mask>} */
const closeWords = new Map();
/** 字的顏色：白字，或黃底上的深咖啡字（字形一樣，實測 0.95，另一顆 0.34） */
const CLOSE_INKS = [white, (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.max(r, g, b) < 110];
/**
 * 並排兩顆鈕、但顏色分不出來（底是鮮豔的粉紅色）、字是深色的，或寫的是「知道了」：在兩顆鈕的固定位置找字。只有一邊找到才算，另一邊當付費鈕（把握機會、馬上前往）。
 * @param {Image} im @returns {Popup|null}
 */
export function findCloseWord(im) {
  const { dx } = layout.close.words, P = layout.close.pair;
  const wordOf = (/** @type {(typeof CLOSE_WORDS)[number][0]|'go-now'} */ name) => {
    let tpl = closeWords.get(name);
    if (!tpl) { const { at: [x, y], w, h } = layout.close.words[name]; closeWords.set(name, (tpl = maskOf(glyph(name), x, y, w, h, white))); }
    return tpl;
  };
  const find = (/** @type {Mask} */ t, /** @type {number} */ x, /** @type {import('../../../src/vision/color.js').Test} */ ink, /** @type {readonly number[]} */ [y0, y1]) => { const left = x - (t.w >> 1); return findMask(im, t, ink, [left - dx, left + dx], [y0, y1 - t.h]); };
  for (const ink of CLOSE_INKS) for (const [name, what] of CLOSE_WORDS) {
    const { xs, y: ys } = { ...layout.close.words, ...layout.close.words[name] }, t = wordOf(name), found = xs.map((x) => find(t, x, ink, ys));
    const k = found[0].j >= found[1].j ? 0 : 1;
    if (found[k].j < (name.startsWith('confirm-close') ? WORD.strict : WORD.min) || found[k].j - found[1 - k].j < WORD.gap) continue;
    const beside = BESIDE[name];
    if (beside && find(wordOf(beside), xs[1 - k], ink, ys).j < WORD.min) continue;
    const y = found[k].y + (t.h >> 1);
    return { close: { x: xs[k], y, what }, buys: [{ x: xs[1 - k], y, what: PAY, size: { w: P.width[1], h: 2 * P.h } }] };
  }
  return null;
}

/** 廣告或確認框：關閉鈕，和絕不能按的付費鈕 @param {Image} im @returns {Popup|null} */
export function findPopup(im) {
  const close = findCloseX(im);
  if (close) return { close, buys: findBuys(im) };
  const pair = findConfirmPair(im);
  return pair?.close ? pair : findCloseWord(im) ?? pair;
}

// ── 大廳、選底台頁：跟存下來的縮圖比 ──────────────────────
/** @param {Image} im @param {{x0:number, y0:number, x1:number, y1:number, step:number}} r */
function thumb(im, { x0, y0, x1, y1, step }) {
  const v = [];
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) { const i = 4 * (y * im.width + x); v.push(im.data[i] + im.data[i + 1] + im.data[i + 2]); }
  return unit(Float64Array.from(v));
}
/** @type {Map<string, Float64Array>} */
const thumbs = new Map();
/** 樣板已經是縮圖：整張讀 @param {string} name */
function template(name) {
  let v = thumbs.get(name);
  if (!v) { const im = picture(name); thumbs.set(name, (v = thumb(im, { x0: 0, y0: 0, x1: im.width, y1: im.height, step: 1 }))); }
  return v;
}
/** 像不像大廳 @param {Image} im */
export const lobbyScore = (im) => dot(thumb(im, layout.lobby.thumb), template('lobby'));
/** 像不像「自選底台」頁 @param {Image} im */
export const pickScore = (im) => dot(thumb(im, layout.lobby.thumb), template('pick'));

/** 卡片上的字：上白下黃 */
const cardInk = (/** @type {number} */ r, /** @type {number} */ g) => r > 200 && g > 190;
/** 「自選底台」多像才算（一樣的 1，畫面暗一成還有 0.87，別的卡片最高 0.46），跟別張卡至少差多少 */
const CARD = { min: 0.6, gap: 0.2 };
/** @type {Mask|null} */
let card = null;
/**
 * 大廳的「自選底台」卡：卡片會換位置，所以在那一排裡找這四個字，找不到回 null（隔壁「馬上玩」會直接開打，底台不是我們選的）。
 * 樣板只有縮圖（每 step 像素取一點），畫面也照樣取點，但每個像素位置都比一次。
 * @param {Image} im @returns {{x:number, y:number, score:number}|null}
 */
export function findPickCard(im) {
  const { thumb: { x0, y0, step }, pickTable: [cx, cy], pickText: { at: [tx, ty], w, h, x: [left, right], dy, apart } } = layout.lobby;
  card ??= maskOf(picture('lobby'), (tx - x0) / step, (ty - y0) / step, w, h, cardInk);
  const tpl = card, search = (/** @type {number} */ from, /** @type {number} */ to) => {
    let best = { j: 0, x: 0, y: 0 };
    for (let y = ty + dy[0]; y <= ty + dy[1]; y++) for (let x = from; x < from + step; x++) {
      const b = findMask(everyNth(im, x, y, Math.floor((to - x) / step), h, step), tpl, cardInk, [0, Math.floor((to - x) / step) - w], [0, 0]);
      if (b.j > best.j) best = { j: b.j, x: x + step * b.x, y };
    }
    return best;
  };
  const best = search(left, right), other = Math.max(search(left, best.x - apart + w * step).j, search(best.x + apart, right).j);
  return best.j > CARD.min && best.j - other > CARD.gap ? { x: best.x + cx - tx, y: best.y + cy - ty, score: best.j } : null;
}
/** 每 step 像素取一點的小圖 @param {Image} im @param {number} x0 @param {number} y0 @param {number} w @param {number} h @param {number} step @returns {Image} */
function everyNth(im, x0, y0, w, h, step) {
  const data = new Uint8Array(4 * Math.max(0, w) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = 4 * ((y0 + step * y) * im.width + x0 + step * x); data.set(im.data.subarray(i, i + 4), 4 * (y * w + x)); }
  return { width: Math.max(0, w), height: h, data };
}

const rowInk = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 200 && g > 190 && b < 120;
/** 黃字在紅底上：看綠色有多亮（邊緣算一部分） */
const rowShade = (/** @type {number} */ r, /** @type {number} */ g) => Math.max(0, Math.min(1, (g - 60) / 170));
const ROWS = readJson('rows');
/** 同一個數字最多差 2.6，別的數字至少差 11 */
const ROW_LIMIT = { maxErr: 5, minGap: 4 };

/**
 * 選底台清單裡每一列的「N 底 M 台」（列數、位置會變，也能捲動）：把黃色的數字真的讀出來。
 * 不能整列比像不像：「120 底 60 台」跟「100 底 50 台」很像，曾經因此進錯桌。有一個數字讀不出來，那一列就不算。
 * rounds 是打幾圈（「1/4」是 0.25），讀不出來是 null。
 * @param {Image} im @returns {{x:number, y:number, score:number, stakes:{base:number, perTai:number}, rounds:number|null}[]}
 */
export function stakesRows(im) {
  const { x: [x0, mid, x1], rounds: [r0, r1], slash, y: [top, bottom], h: [min, max], click } = layout.lobby.row;
  const cut = (/** @type {number} */ from, /** @type {number} */ to, /** @type {number} */ y0, /** @type {number} */ y1) => segments(im, { x0: from, x1: to, y0, y1 }, rowInk);
  const number = (/** @type {import('../../../src/vision/glyph.js').Segment[]} */ ds) => {
    if (!ds.length || ds.length > 5 || ds.some((d, k) => d.h < min || (k > 0 && d.a - ds[k - 1].b > 6))) return null;
    const s = readDigits(im, ds, rowShade, ROWS, ROW_LIMIT);
    return s == null || s[0] === '0' ? null : Number(s);
  };
  const rounds = (/** @type {number} */ y0, /** @type {number} */ y1) => {
    const ds = cut(r0, r1, y0 - 4, y1 + 4), k = ds.findIndex((d) => d.h >= slash);
    if (k < 0) return number(ds);
    const n = number(ds.slice(0, k)), of = number(ds.slice(k + 1));
    return n == null || of == null ? null : n / of;
  };
  const out = [];
  let a = -1;
  for (let y = top; y < bottom; y++) {
    let ink = false;
    for (let x = x0; x < x1 && !ink; x++) ink = hit(im, x, y, rowInk);
    if (ink) { if (a < 0) a = y; continue; }
    if (a > top && y - a >= min && y - a <= max) {
      const base = number(cut(x0, mid, a, y)), perTai = base == null ? null : number(cut(mid, x1, a, y));
      if (base != null && perTai != null) out.push({ x: click, y: Math.round((a + y - 1) / 2), score: 1, stakes: { base, perTai }, rounds: rounds(a, y) });
    }
    a = -1;
  }
  return out;
}

// ── 結算：「再玩一局」「返回」「玩大局」───────────────────────────
const blackInk = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.max(r, g, b) < 90;
/** @type {Map<string, Mask>} */
const words = new Map();
/** 位置會變（多了「玩大局」就往左移）：整條底部粗掃，再在最像的附近細掃 @param {Image} im @param {'again'|'back'|'bigger'} name @returns {{j:number, x:number, y:number}} 左上角 */
function wordScore(im, name) {
  const { w, h, at: [ax, ay], x, y } = layout[name];
  let mask = words.get(name);
  if (!mask) words.set(name, (mask = maskOf(glyph(name), ax, ay, w, h, blackInk)));
  const b = findMask(im, mask, blackInk, /** @type {Range} */ (/** @type {unknown} */ (x)), /** @type {Range} */ (/** @type {unknown} */ (y)));
  return findMask(im, mask, blackInk, [b.x - 4, b.x + 4], [b.y - 4, b.y + 4], b);
}
/** @param {Image} im @param {'again'|'back'|'bigger'} name @param {number} [min] 多像才算 @returns {{x:number, y:number, score:number}|null} 中心 */
function findWord(im, name, min = 0.55) {
  const b = wordScore(im, name);
  return b.j > min ? { x: b.x + layout[name].w / 2, y: b.y + layout[name].h / 2, score: b.j } : null;
}
/** 「再玩一局」 @param {Image} im */
export const findAgain = (im) => findWord(im, 'again');
/** 「返回」：回去重新選桌 @param {Image} im */
export const findBack = (im) => findWord(im, 'back');
/**
 * 「玩大局」：直接換到更大的桌（寄幣夠多才有）。「再玩一局」跟它有兩個字一樣，沒有「玩大局」時也有 0.64 分：門檻要高，而且要在「再玩一局」右邊另一顆鈕上。
 * @param {Image} im @param {{x:number}} again 「再玩一局」的中心
 */
export function findBigger(im, again) {
  const b = findWord(im, 'bigger', 0.75);
  return b && b.x - again.x > layout.bigger.apart ? b : null;
}
