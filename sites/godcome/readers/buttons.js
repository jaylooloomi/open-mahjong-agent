// @ts-check
/**
 * 動作鈕（吃碰槓聽胡、取消）、「自摸」兩個字、多種吃法的選擇框、取消自動、聽牌提示。
 * 每顆鈕兩種認法：先看顏色（快）；顏色說不準（官方換顏色、移動位置）才認鈕上的字。
 */
import { SURE } from '../../../src/live/table-state.js';
import { densestBlob, rowRuns } from '../../../src/vision/blob.js';
import { hit } from '../../../src/vision/color.js';
import { findMask, maskOf } from '../../../src/vision/glyph.js';
import { glyph } from '../assets.js';
import { layout } from '../layout.js';

/** @typedef {import('../../../src/vision/color.js').Image} Image */
/** @typedef {'chow'|'pong'|'kong'|'ready'|'win'} Action */
/** 認到的字。x、y：鈕的中心；score：多像；state：亮的、按下去的、不能按的，null 是分不出來；pressed：是「取消聽」 @typedef {{x:number, y:number, score:number, state:'lit'|'held'|'off'|null, pressed?:boolean}} Word */
/** @typedef {{layout:'claim'|'turn', fit:number, lit:Action[], held:Action[], x:Partial<Record<Action, number>>, late?:boolean, words?:Partial<Record<Action, Word>>}} Bar  layout：等別人出牌／輪到自己的排法；held：按下去了、在等別家決定；x：每顆鈕的位置；late：只有「補聽、補槓」兩顆；words：哪幾顆是認字認出來的 */
/** @typedef {{x:number, y:number, score:number, lit:boolean, byText?:boolean}} Spot */

const L = layout.bar;
/** 亮著的鈕：橘、藍、綠、粉紅（自摸）；灰的是不能按 */
const lit = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => (r > 180 && g > 50 && g < 150 && b < 70) || (b > 170 && r < 90) || (g > 120 && g > r + 60 && g > b + 40) || (r > 180 && b > 90 && g < 120 && r > g + 80);
const grey = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.abs(r - g) < 12 && Math.abs(g - b) < 12 && r > 40 && r < 120;
/** 按下去之後顏色還在，但壓暗成原本的六成（等別家決定要不要碰、胡） */
const DIM = 0.59;
const dimmed = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => !lit(r, g, b) && lit(r / DIM, g / DIM, b / DIM);
/** 外圈至少幾點是灰的，才確定是不能按的鈕（少一點是被別的東西蓋到） */
const GREY = 3;
/** 五顆鈕共 20 點，至少幾點像按鈕才算對齊這種排法 */
const ALIGNED = 12;
const cancelRed = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 160 && g < 60 && b < 60;

/** 紅色取消鈕在不在：在才有動作列 @param {Image} im */
const hasBar = (im) => hit(im, L.cancel.probe[0], L.cancel.probe[1], cancelRed);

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

/** 灰鈕，綠色牌桌上會偏綠、偏暗（39,44,44）；桌面本身比較綠，不會算進來 */
const dull = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.max(r, g, b) - Math.min(r, g, b) < 12 && Math.max(r, g, b) > 30 && Math.max(r, g, b) < 120;
/** 顏色說不準：不是亮的，也不是完整的灰鈕（按下去的也算：換了顏色的亮鈕可能剛好像壓暗的） @param {Image} im @param {number} x @param {ReturnType<typeof ring>} r */
const doubtful = (im, x, r) => r.on < 2 && L.ring.filter(([dx, dy]) => hit(im, x + dx, L.y + dy, dull)).length < GREY;

/** 看顏色認動作列。doubt：顏色說不準、要認字的鈕 @param {Image} im @returns {(Bar & {doubt:Action[]})|null} */
function colorBar(im) {
  /** @type {(Bar & {doubt:Action[]})|null} */
  let best = null;
  for (const kind of /** @type {const} */ (['claim', 'turn'])) {
    const xs = L.xs[kind], rings = xs.map((x) => ring(im, x)), fit = rings.reduce((s, r) => s + r.any, 0);
    if (best && fit <= best.fit) continue;
    const names = /** @type {Action[]} */ (L.names);
    best = { layout: kind, fit, doubt: names.filter((_, i) => doubtful(im, xs[i], rings[i])), lit: names.filter((_, i) => rings[i].on >= 2), held: names.filter((_, i) => rings[i].dim === L.ring.length), x: /** @type {Record<Action, number>} */ (Object.fromEntries(names.map((n, i) => [n, xs[i]]))) };
  }
  if (!best) return null;
  // 「補聽、補槓」兩顆：別的排法對不齊、這兩個位置卻完整是圓鈕
  const late = /** @type {[Action, number][]} */ (Object.entries(L.late)), rings = late.map(([, x]) => ring(im, x));
  if (best.fit < ALIGNED && rings.every((r) => r.any === L.ring.length)) return { layout: 'turn', late: true, doubt: late.filter(([, x], i) => doubtful(im, x, rings[i])).map(([n]) => n), fit: 2 * L.ring.length, lit: late.filter((_, i) => rings[i].on >= 2).map(([n]) => n), held: [], x: L.late };
  return best;
}

// ── 第二種認法：認鈕上的字，不看鈕的顏色 ──────────────────────

/** 字是白的：亮的鈕、不能按的鈕字都比 190 亮；按下去的壓暗到 150，要用低一點的門檻才看得到字 */
const INKS = [190, 125];
/** 字的亮度（實測）：亮的 241～255、不能按的 198～213、按下去的 141～151。落在中間的就是分不出來 @type {[Word['state'], number, number][]} */
const STATES = [['lit', 230, 255], ['off', 185, 222], ['held', 130, 165]];
/** 多像才算（實測：真的字 0.79 以上，沒有鈕的 14,806 張畫面最高 0.56）；要比第二像的字多多少；至少要認到幾顆才算動作列 */
const WORD = 0.7, GAP = 0.15, ENOUGH = 3;
/** 分不出亮不亮的鈕多可信：低於 SURE，也不會是亮的 */
const UNSURE = 0.5;

const darkest = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => Math.min(r, g, b);
/** 「取消聽」的「取消」是黃色的：看平均亮度 */
const average = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => (r + g + b) / 3;
/** @typedef {keyof typeof L.words} WordName */
const PRESSED = 'readyPressed';
const lightOf = (/** @type {WordName} */ name) => (name === PRESSED ? average : darkest);
/** 字的樣板；probes：抽幾點先粗看，[左右, 上下, 是不是筆畫]，都離筆畫的邊 1 像素以上，差一點點位置也不變 @typedef {import('../../../src/vision/glyph.js').Mask & {probes:[number, number, number][]}} WordMask */
/** @type {Map<WordName, WordMask>} */
const masks = new Map();
/** 筆畫裡、筆畫外各抽幾點；粗看時至少要對幾成（整片全白或全黑只會對一半） */
const PROBES = 24, ROUGH = 0.75;
/** @param {WordName} name @returns {WordMask} */
function wordMask(name) {
  const done = masks.get(name);
  if (done) return done;
  const { glyph: file, w, h, at: [x, y] } = L.words[name], light = lightOf(name), tpl = maskOf(glyph(file), x, y, w, h, (r, g, b) => light(r, g, b) > INKS[0]);
  const pick = (/** @type {number} */ ink) => {
    /** @type {[number, number, number][]} */
    const safe = [];
    for (let v = 1; v < h - 1; v++) for (let u = 1; u < w - 1; u++) if ([-1, 0, 1].every((dy) => [-1, 0, 1].every((dx) => tpl.m[(v + dy) * w + u + dx] === ink))) safe.push([u, v, ink]);
    return safe.filter((_, i) => Math.floor((i * PROBES) / safe.length) !== Math.floor(((i - 1) * PROBES) / safe.length));
  };
  const made = { ...tpl, probes: [...pick(1), ...pick(0)] };
  masks.set(name, made);
  return made;
}

/**
 * 在範圍裡找這個字：先用抽樣的點粗看（每張截圖都要找「取消」，要很快），像的那個位置才逐點比。
 * @param {Image} im @param {WordName} name @param {number} cx @param {number} cy 鈕的中心 @param {number} ink 多亮才算筆畫 @param {{x:number, y:number}} reach 離中心最多多遠
 * @returns {{j:number, x:number, y:number}|null} 左上角
 */
function match(im, name, cx, cy, ink, reach) {
  const { at, of } = L.words[name], tpl = wordMask(name), light = lightOf(name), { step } = L.wordShift, { width: W, data } = im;
  const x0 = cx + at[0] - of[0], y0 = cy + at[1] - of[1];
  let top = ROUGH * tpl.probes.length, bx = -1, by = 0;
  for (let y = y0 - reach.y; y <= y0 + reach.y; y += step) for (let x = x0 - reach.x; x <= x0 + reach.x; x += step) {
    let n = 0;
    for (const [u, v, want] of tpl.probes) { const i = 4 * ((y + v) * W + x + u); if (Number(light(data[i], data[i + 1], data[i + 2]) > ink) === want) n++; }
    if (n > top) { top = n; bx = x; by = y; }
  }
  if (bx < 0) return null;
  return findMask(im, tpl, (r, g, b) => light(r, g, b) > ink, [bx - step + 1, bx + step - 1], [by - step + 1, by + step - 1]);
}

/** 字的筆畫有多亮（中位數） @param {Image} im @param {WordName} name @param {number} x @param {number} y 左上角 */
function lightness(im, name, x, y) {
  const { w, m } = wordMask(name), light = lightOf(name), v = [];
  for (let k = 0; k < m.length; k++) {
    if (!m[k]) continue;
    const i = 4 * ((y + Math.floor(k / w)) * im.width + x + (k % w));
    v.push(light(im.data[i], im.data[i + 1], im.data[i + 2]));
  }
  return v.sort((a, b) => a - b)[v.length >> 1];
}

/** 鈕的中心在 (cx, cy) 附近時，有沒有這個字 @param {Image} im @param {WordName} name @param {number} cx @param {number} cy @param {number[]} [inks] @returns {Word|null} */
function findWord(im, name, cx, cy, inks = INKS) {
  const { at, of } = L.words[name];
  for (const ink of inks) {
    const found = match(im, name, cx, cy, ink, L.wordShift);
    if (!found || found.j < WORD) continue;
    const { j, x, y } = found, l = lightness(im, name, x, y), state = STATES.find(([, a, b]) => l >= a && l <= b)?.[0] ?? null;
    return { x: x - at[0] + of[0], y: y - at[1] + of[1], score: j, state };
  }
  return null;
}

/** 五顆動作鈕各可能寫什麼字 @type {Record<Action, WordName[]>} */
const SAYS = { chow: ['chow'], pong: ['pong'], kong: ['kong'], ready: ['ready', PRESSED], win: ['win', 'tsumo'] };
const LATE = /** @type {const} */ ({ ready: 'lateReady', kong: 'lateKong' });

/** 這顆鈕上的字；跟別的字也差不多像就不算 @param {Image} im @param {Action} action @param {number} x @param {boolean} [late] @param {(w:Word) => boolean} [use] 用得到的才需要再跟別的字比（比較慢） @returns {Word|null} */
function wordOn(im, action, x, late, use = () => true) {
  const says = late ? [LATE[/** @type {'ready'|'kong'} */ (action)]] : SAYS[action], others = late ? Object.values(LATE) : Object.values(SAYS).flat();
  for (const name of says) {
    const found = findWord(im, name, x, L.y);
    if (!found) continue;
    /** @type {Word} */
    const w = name === PRESSED ? { ...found, state: 'lit', pressed: true } : found;
    if (!use(w)) return null;
    const ink = found.state === 'held' ? INKS[1] : INKS[0], rival = (/** @type {WordName} */ o) => match(im, o, w.x, w.y, ink, { x: L.wordShift.step, y: L.wordShift.step })?.j ?? 0;
    return others.some((o) => !says.includes(o) && rival(o) > w.score - GAP) ? null : w;
  }
  return null;
}

/** 認字版的動作列：認得最多字的那種排法 @param {Image} im @returns {Bar|null} */
function wordBar(im) {
  const names = /** @type {Action[]} */ (L.names);
  /** @type {[Bar['layout'], [Action, number][], boolean][]} */
  const kinds = [['claim', names.map((n, i) => [n, L.xs.claim[i]]), false], ['turn', names.map((n, i) => [n, L.xs.turn[i]]), false], ['turn', /** @type {[Action, number][]} */ (Object.entries(L.late)), true]];
  /** @type {Bar|null} */
  let best = null;
  for (const [layout, spots, late] of kinds) {
    /** @type {Partial<Record<Action, Word>>} */
    const words = {};
    for (const [n, x] of spots) { const w = wordOn(im, n, x, late); if (w) words[n] = w; }
    const fit = Object.keys(words).length;
    if (fit < Math.min(ENOUGH, spots.length) || fit <= (best?.fit ?? 0)) continue;
    // 聽是輪到自己、吃碰是別人出牌，不可能同時能按：是官方把不能按的鈕也改成白字，亮度分不出來了
    const white = (/** @type {Action} */ n) => words[n]?.state === 'lit' && !words[n]?.pressed;
    if (white('ready') && (white('chow') || white('pong'))) for (const w of Object.values(words)) w.state = null;
    best = withWords({ layout, fit, lit: [], held: [], x: {}, ...(late ? { late } : {}) }, words);
  }
  return best;
}

/** 多可信：過了門檻、也看得出亮不亮，就算認得準（別的字離門檻很遠） @param {Word} w */
const trust = (w) => (w.state ? Math.max(w.score, SURE) : UNSURE);
/** 把認到的字填進動作列 @param {Bar} bar @param {Partial<Record<Action, Word>>} words @returns {Bar} */
function withWords(bar, words) {
  const all = /** @type {[Action, Word][]} */ (Object.entries(words)), of = (/** @type {Word['state']} */ s) => all.filter(([, w]) => w.state === s).map(([n]) => n);
  const keep = (/** @type {Action[]} */ list, /** @type {Action[]} */ more) => /** @type {Action[]} */ (L.names).filter((n) => (words[n] ? more : list).includes(n));
  return { ...bar, lit: keep(bar.lit, of('lit')), held: keep(bar.held, of('held')), x: { ...bar.x, ...Object.fromEntries(all.map(([n, w]) => [n, w.x])) }, words: Object.fromEntries(all.map(([n, w]) => [n, { ...w, score: trust(w) }])) };
}

/** @param {Word|null} w @returns {Spot|null} */
const spotOf = (w) => w && { x: w.x, y: w.y, score: trust(w), lit: w.state === 'lit', byText: true };
/** 取消鈕（不要）；沒有回 null。只找亮的：按下去變暗就是已經按了「不要」，按鈕列馬上會收掉，當成沒有（看顏色時也一樣） @param {Image} im @returns {Spot|null} */
export function findCancel(im) {
  if (hasBar(im)) return { x: L.cancel.x, y: L.cancel.y, score: 1, lit: true };
  return spotOf(findWord(im, 'cancel', L.cancel.x, L.cancel.y, [INKS[0]]));
}
/**
 * 動作列；沒有動作列回 null。取消鈕是紅的就照顏色認，說不準的那幾顆才認字。
 * 整列都認字的情形：取消鈕不是紅的（換了顏色或位置），或哪一種排法都對不齊（綠色牌桌上「補聽、補槓」的灰鈕偏綠）。
 * @param {Image} im @param {Spot|null} [cancel] @returns {Bar|null}
 */
export function readBar(im, cancel = findCancel(im)) {
  if (!cancel) return null;
  const color = cancel.byText ? null : colorBar(im);
  if (!color) return wordBar(im);
  const { doubt, ...bar } = color, whole = bar.late || bar.fit >= ALIGNED ? null : wordBar(im);
  if (whole) return whole;
  /** @type {Partial<Record<Action, Word>>} */
  const words = {};
  for (const n of doubt) {
    // 顏色已經說沒亮：字真的是亮的、或看得出按下去了才改
    const w = wordOn(im, n, /** @type {number} */ (bar.x[n]), bar.late, ({ state }) => state === 'lit' || (state === 'held' && !bar.held.includes(n)));
    if (w) words[n] = w;
  }
  return Object.keys(words).length ? withWords(bar, words) : bar;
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
function readyPressedScore(im) {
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
/** 選過的框壓暗，跟按下去的鈕一樣；整排要收掉時再暗一次 */
const frameDark = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => !frameOrange(r, g, b) && (frameOrange(r / DIM, g / DIM, b / DIM) || frameOrange(r / DIM ** 2, g / DIM ** 2, b / DIM ** 2));
const boxes = (/** @type {Image} */ im, /** @type {import('../../../src/vision/color.js').Test} */ on) => rowRuns(im, layout.choices.y, on).filter(([a, b]) => b - a > layout.choices.minWidth).map(([a, b]) => (a + b) >> 1);
/** 多種吃法的選擇框（還能選的），由左到右每個框的中心 x @param {Image} im */
export const choiceBoxes = (im) => boxes(im, frameOrange);
/** 已經選了吃法、在等別家決定：壓暗的那個框的中心 x；沒有回 null @param {Image} im @returns {number|null} */
export function chosenBox(im) {
  const dark = boxes(im, frameDark);
  return dark.length && dark.length + choiceBoxes(im).length > 1 ? dark[0] : null;
}

const stopRed = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => r > 190 && g < 80 && b < 60;
/** 「取消自動」鈕（超時被代打）是不是紅的 @param {Image} im */
const hasCancelAuto = (im) => layout.cancelAuto.probes.every(([x, y]) => hit(im, x, y, stopRed));
/** 「取消自動」鈕：先看顏色，再認「取消代打」四個字 @param {Image} im @returns {Spot|null} */
export function findCancelAuto(im) {
  const [x, y] = layout.cancelAuto.click;
  return hasCancelAuto(im) ? { x, y, score: 1, lit: true } : spotOf(findWord(im, 'cancelAuto', x, y, [INKS[0]]));
}

const hintGreen = (/** @type {number} */ r, /** @type {number} */ g, /** @type {number} */ b) => g > 80 && g > r + 40 && g > b + 40;
/** 「聽牌提示」綠鈕在不在 @param {Image} im */
export const hasHint = (im) => layout.hint.probes.every(([x, y]) => hit(im, x, y, hintGreen));
