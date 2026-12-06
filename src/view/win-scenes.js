// @ts-check
/**
 * 胡牌之後的畫面。位置、大小、顏色與時間逐格量自參考影片第一局（97.7–110.8 秒）：
 *   winGrab    0–0.3 秒   按下自摸：提示列收起，畫面轉暗，一圈很粗的綠光從下方繞一圈；
 *                          0.25 秒綠光換成「自摸」印章，一隻手捏著發光的胡牌從桌面中間往下放
 *   winText    0.3–1.9 秒 綠色「自摸」大字（直排 → 橫排 →「自摸！」），牌放在你的手牌上、手張開往右下收；
 *                          0.6 秒起你的手牌換成整排（副露、手牌、隔開的胡牌），0.66 秒別家的手牌一起翻開
 *   winPush    1.9–2.5 秒 畫面更暗，雙手把整排牌推倒
 *   winCutIn   2.5–5.05 秒 綠色橫幅過場：名字緞帶、金色「自摸」、推倒的整排牌一高一低；白光一閃後贏家人物出現
 *   settlement 5.05–7.6 秒 紅底結算面板：戰力往上數、輸家的幣飛向贏家
 *   reveal     7.6 秒起    全開看牌
 * 時間由 ui.winSequence（{stage, stageAge}）帶進來；人物、元寶與手是本沙盒自己畫的，只對齊位置與大小。
 */
import { kindOf } from '../core/tiles.js';
import * as L from './layout.js';
import { SEAT_LOOKS, THEME } from './theme.js';

/** @typedef {import('../core/contracts.js').HandResult} HandResult */

/**
 * @typedef {Object} Builder 場景建構器（scene.js 的 SceneBuilder）用到的部分
 * @property {import('../core/contracts.js').Observation} obs
 * @property {import('../core/contracts.js').UiState & Record<string, any>} ui
 * @property {number} viewer
 * @property {(item: any) => any} push
 * @property {(x:number, y:number, text:string, o?: any) => any} text
 * @property {(r:{x:number,y:number,w:number,h:number}, id:number|null, style:string, o:any) => any} tile
 * @property {(region:any, target:any) => void} hit
 * @property {any[]} items
 * @property {(position:number) => any} seatAt
 * @property {(seat:number) => number} positionOf
 */

const fmt = (/** @type {number} */ n) => Math.round(n).toLocaleString('en-US');
const signed = (/** @type {number} */ n) => (n > 0 ? '+' : n < 0 ? '-' : '') + fmt(Math.abs(n));
const clamp01 = (/** @type {number} */ v) => Math.max(0, Math.min(1, v));

/** 各階段蓋在整個畫面上的黑色透明度（影片同一點的亮度只剩 0.29、0.09、0.21 倍） */
export const WIN_DIM = Object.freeze({ winText: 0.71, winPush: 0.91, winCutIn: 0.91, settlement: 0.79, reveal: 0.79 });

/** 「自摸」大字出現多久後，你的手牌換成整排（影片 98.6 秒） */
const ROW_SWITCH = 0.6;

const WIN_WORDS = Object.freeze({ tsumo: '自摸', ron: '胡牌', robKong: '搶槓', eightFlowers: '八仙', robFlower: '搶花' });

/** @param {HandResult|null|undefined} result */
const winWord = (result) => WIN_WORDS[/** @type {keyof typeof WIN_WORDS} */ (result?.winType ?? 'ron')] ?? '胡牌';

/** 金色按鈕（結算、全開看牌左上角） @param {number} y0 @param {number} y1 */
const goldButton = (y0, y1) => ({ kind: 'linear', x0: 0, y0, x1: 0, y1, stops: [[0, '#f6ef90'], [0.45, '#f8c42c'], [1, '#d97800']] });

/** @param {Builder} b @param {number} alpha */
function dim(b, alpha) {
  if (alpha > 0) b.push({ type: 'rect', x: 0, y: 0, w: L.WIDTH, h: L.HEIGHT, fill: `rgba(0,0,0,${Math.round(alpha * 1000) / 1000})` });
}

/** 依花色排序（萬筒條字） @param {number[]} ids */
const sortTiles = (ids) => ids.slice().sort((a, b) => kindOf(a) - kindOf(b) || a - b);

/**
 * 一家攤開的牌：副露、排好的手牌、胡的那張（只有贏家有）、花牌。
 * @param {HandResult} result @param {number} seat
 */
export function revealedSet(result, seat) {
  const r = result.revealed?.[seat];
  if (!r) return null;
  const win = result.winner === seat && result.tile != null ? result.tile : null;
  const hand = r.hand.slice();
  if (win != null) {
    const i = hand.indexOf(win);
    if (i >= 0) hand.splice(i, 1);
  }
  return { melds: r.melds ?? [], concealed: sortTiles(hand), win, flowers: r.flowers ?? [] };
}

/**
 * 一排（或一欄）牌的位置：每組副露三張（槓的第四張疊在中間那張上）→ 手牌 → 胡的那張；組與組之間留 gap。
 * 回傳沿排列方向的位置（從 0 起）。
 * @param {{melds: Array<{tiles:number[]}>, concealed: number[], win: number|null}} set
 * @param {{pitch:number, meldPitch?:number, gap:number, winGap:number}} g
 */
export function rowSlots(set, g) {
  /** @type {Array<{id:number, at:number, raised:boolean, group:'meld'|'hand'|'win'}>} */
  const out = [];
  const mp = g.meldPitch ?? g.pitch;
  let at = 0;
  for (const m of set.melds) {
    m.tiles.slice(0, 3).forEach((id, i) => out.push({ id, at: at + i * mp, raised: false, group: 'meld' }));
    if (m.tiles.length === 4) out.push({ id: m.tiles[3], at: at + mp, raised: true, group: 'meld' });
    at += 3 * mp + g.gap;
  }
  set.concealed.forEach((id, i) => out.push({ id, at: at + i * g.pitch, raised: false, group: 'hand' }));
  at += set.concealed.length * g.pitch;
  if (set.win != null) out.push({ id: set.win, at: at + g.winGap, raised: false, group: 'win' });
  return out;
}

/** 誰的資料：重播用劇本的玩家，一般牌局用名字與籌碼 @param {Builder} b @param {number} seat */
function profileOf(b, seat) {
  const p = /** @type {Record<string, any>|undefined} */ (b.ui.replay?.players?.[seat]);
  const match = b.obs.match;
  if (p) return { name: String(p.name), title: String(p.title ?? ''), level: Number(p.level ?? 1), coins: Number(p.coins ?? 0), rating: Number(p.rating ?? 0), live: false };
  // 一般牌局：結算時這一局已經記進累計
  return { name: match.names[seat] ?? `座位${seat}`, title: '', level: 1, coins: match.startingChips + (match.scores[seat] ?? 0), rating: 0, live: true };
}

// ── 你的整排牌 ────────────────────────────────────────────────────────

/** 「自摸」大字之後你的整排牌（影片 98.8 秒：白 35、六萬 229、胡的 4 條 1000；每張 57×82） */
export const WIN_ROW = Object.freeze({ x: 35, y: 583, w: 57, h: 82, edge: 14, pitch: 57, gap: 23, winGap: 30 });

/**
 * 過場時推倒的整排（影片 100.8 秒：白 22、六萬 227、4 條 1065；每張 63 寬）。
 * 副露的頂緣 570；手牌依序往下錯開 drops（量自影片 101.5 秒），胡的那張往下 winDrop。
 */
const CUT_IN_ROW = Object.freeze({
  x: 22, y: 570, w: 62, h: 100, edge: 15, pitch: 63, gap: 16, winGap: 19,
  drops: Object.freeze([9, 0, 12, 6, 12, 6, 12, 6, 12, 9, 0, 12, 6]), winDrop: 12,
});

/** 這一刻你的手牌要不要換成整排 @param {Record<string, any>} ui */
export function winRowActive(ui) {
  const w = ui.winSequence;
  if (!w) return false;
  if (w.stage === 'winGrab') return false;
  if (w.stage === 'winText') return (w.stageAge ?? 0) >= ROW_SWITCH;
  return true;
}

/** 你的整排牌（畫在變暗之前，之後的效果蓋在上面） @param {Builder} b */
export function winHandRow(b) {
  const result = b.obs.result;
  if (!result) return;
  const viewer = b.viewer < 0 ? 0 : b.viewer;
  const set = revealedSet(result, viewer);
  if (!set) return;
  const G = WIN_ROW;
  for (const s of rowSlots(set, G)) {
    b.tile({ x: G.x + s.at, y: G.y - (s.raised ? 16 : 0), w: G.w, h: G.h }, s.id, 'flat', { edge: G.edge, area: 'winRow', seat: viewer, index: Math.round(s.at) });
  }
}

// ── 胡牌動畫 ──────────────────────────────────────────────────────────

/**
 * 綠色毛筆大字：上白下綠、深綠外框。
 * @param {Builder} b @param {number} x @param {number} y @param {string} text @param {number} size @param {any} [gt]
 */
function greenWord(b, x, y, text, size, gt) {
  const fill = { kind: 'linear', x0: 0, y0: y - size / 2, x1: 0, y1: y + size / 2, stops: [[0, '#f4fff8'], [0.32, '#c9f7dc'], [0.68, '#45d283'], [1, '#12a04c']] };
  const item = b.text(x, y, text, { size, weight: 900, align: 'center', family: 'tile', color: fill, stroke: '#08301a', strokeWidth: Math.round(size * 0.1) });
  if (gt) item.gt = gt;
  return item;
}

/**
 * 金色大字（過場的「自摸」）。
 * @param {Builder} b @param {number} x @param {number} y @param {string} text @param {number} size @param {number} [alpha]
 */
function goldWord(b, x, y, text, size, alpha = 1) {
  const fill = { kind: 'linear', x0: 0, y0: y - size / 2, x1: 0, y1: y + size / 2, stops: [[0, '#fffbe6'], [0.45, '#ffe066'], [0.56, '#ffce05'], [1, '#e59a00']] };
  return b.text(x, y, text, { size, weight: 900, align: 'center', family: 'tile', color: fill, stroke: '#5a2d00', strokeWidth: Math.max(4, Math.round(size * 0.08)), alpha });
}

/** 卡通手張開的手指（根部、指尖、粗細）：推牌、放下胡牌之後 */
const OPEN_FINGERS = Object.freeze(/** @type {Array<[number[], number[], number]>} */ ([
  [[-30, -30], [-40, -108], 24], [[-6, -34], [-8, -124], 25], [[18, -32], [24, -110], 23], [[38, -22], [50, -84], 20], [[-42, 8], [-86, -38], 26],
]));

/**
 * 捏著牌的拳頭（手背朝外，食指與中指往上夾著牌，其他手指彎著）。外形量自影片 98.0 秒
 * （掌心 (621,371)、放大 1.4 倍）：中指尖 176、食指尖 190，大拇指往左鼓到 488，右緣 703，
 * 手腕寬約 140、底下斜斜淡掉（左 556、右 597）；食指與中指之間露出一條發白光的牌（568–586 × 198–239）。
 * 沒有描邊，膚色中間亮、邊緣偏橘（影片 (255,213,171) → (255,170,130)）。
 */
const FIST = Object.freeze({
  back: /** @type {number[][]} */ ([
    [-56, -92], [-38, -96], [-24, -98], [-6, -100], [10, -98], [26, -92], [46, -78], [56, -58], [59, -30], [59, 0], [55, 25], [51, 48],
    [-50, 48], [-55, 39], [-61, 32], [-69, 25], [-76, 18], [-82, 4], [-86, -4], [-91, -11], [-95, -18], [-95, -32], [-89, -46], [-78, -61], [-70, -75], [-58, -78],
  ]),
  /** 無名指、小指彎著的指節 */
  knuckles: /** @type {Array<[number[], number[], number]>} */ ([[[8, -80], [6, -96], 22], [[32, -64], [30, -82], 20]]),
  /** 食指、中指 */
  fingers: /** @type {Array<[number[], number[], number]>} */ ([[[-47, -84], [-47, -122], 17], [[-12, -90], [-18, -131], 19]]),
  /** 捏著的牌（大半被手指擋住） */
  tile: /** @type {number[][]} */ ([[-56, -125], [-25, -125], [-25, -92], [-56, -92]]),
  wrist: /** @type {number[][]} */ ([[-50, 40], [50, 40], [49, 128], [40, 160], [-48, 132], [-56, 118]]),
});

/**
 * 卡通手（指尖朝 angle 方向；angle = 0 指尖朝上，正值順時針）。
 * @param {Builder} b
 * @param {{x:number, y:number, angle:number, scale:number, flip?:boolean, wrist?:number, closed?:boolean}} o
 *   x、y 是掌心；wrist：手腕往下多長；closed：捏著發光的牌的拳頭
 */
function cartoonHand(b, o) {
  const c = Math.cos(o.angle);
  const s = Math.sin(o.angle);
  const f = o.flip ? -1 : 1;
  const P = (/** @type {number} */ x, /** @type {number} */ y) => [o.x + (f * x * c - y * s) * o.scale, o.y + (f * x * s + y * c) * o.scale];
  if (o.closed) {
    fist(b, P, o.scale);
    return;
  }
  const skin = '#f7c9a8';
  const edge = '#d9987a';
  if (o.wrist) b.push({ type: 'polygon', points: [[-58, 55], [48, 55], [46, 96 + o.wrist], [-58, 96 + o.wrist]].map(([x, y]) => P(x, y)), fill: skin, stroke: edge, lineWidth: 2 });
  for (const [a, z, w] of OPEN_FINGERS) {
    const [x1, y1] = P(a[0], a[1]);
    const [x2, y2] = P(z[0], z[1]);
    b.push({ type: 'line', x1, y1, x2, y2, stroke: edge, lineWidth: (w + 3) * o.scale, lineCap: 'round' });
    b.push({ type: 'line', x1, y1, x2, y2, stroke: skin, lineWidth: w * o.scale, lineCap: 'round' });
  }
  const palm = [[-50, 14], [-42, -34], [44, -36], [56, 2], [50, 96], [-44, 96]];
  b.push({ type: 'polygon', points: palm.map(([x, y]) => P(x, y)), fill: skin, stroke: edge, lineWidth: 2 });
}

/**
 * 捏著發光的牌的拳頭（見 FIST）。
 * @param {Builder} b @param {(x: number, y: number) => number[]} P 手的座標 → 畫面 @param {number} scale
 */
function fist(b, P, scale) {
  const pts = (/** @type {number[][]} */ list) => list.map(([x, y]) => P(x, y));
  // 手背中間亮、往外偏橘；手腕接著同一個顏色往下變淡
  const [cx, cy] = P(0, 0);
  const skin = { kind: 'radial', x0: cx, y0: cy, r0: 0, x1: cx, y1: cy, r1: 130 * scale, stops: [[0, '#ffd8b0'], [0.6, '#ffc69e'], [1, '#ffae86']] };
  const [wx0, wy0] = P(0, 96);
  const [wx1, wy1] = P(0, 160);
  b.push({ type: 'polygon', points: pts(FIST.wrist), fill: { kind: 'linear', x0: wx0, y0: wy0, x1: wx1, y1: wy1, stops: [[0, '#ffcda4'], [0.45, '#ffdcc2'], [1, 'rgba(255,236,222,0)']] } });
  b.push({ type: 'polygon', points: pts(FIST.back), fill: skin });
  const finger = (/** @type {[number[], number[], number]} */ [a, z, w]) => {
    const [x1, y1] = P(a[0], a[1]);
    const [x2, y2] = P(z[0], z[1]);
    b.push({ type: 'line', x1, y1, x2, y2, stroke: skin, lineWidth: w * scale, lineCap: 'round' });
  };
  FIST.knuckles.forEach(finger);
  b.push({ type: 'polygon', points: pts(FIST.tile), fill: '#fffaf3', shadow: { color: 'rgba(150,205,255,0.95)', blur: 14 } });
  FIST.fingers.forEach(finger);
}

/**
 * 自摸那隻手的路徑（量自影片 97.97–98.21 秒每格膚色的框）：按下自摸後第 15 格（0.251 秒）拳頭捏著發光的牌、
 * 指尖朝上出現在桌面中間，逐格往下滑到你的手牌；第 21 格（0.352 秒）牌已經放在桌上，手張開
 * 一邊往右下一邊歪向左上，0.606 秒收到右下角。
 * [按下後幾秒, 掌心 x, 掌心 y, 角度]（掌心 = 框的中間往右 14.5、指尖往下 195；發光的牌在掌心左 43、上 160）
 */
const GRAB_PATH = Object.freeze(/** @type {Array<[number, number, number, number]>} */ ([
  [0.251, 621, 355, 0], [0.268, 621, 371, 0], [0.285, 622, 429, 0], [0.301, 622.5, 456, 0], [0.318, 623.5, 548, 0], [0.335, 623.5, 575, 0],
  [0.352, 639, 668, -0.05], [0.368, 641.5, 694, -0.08], [0.385, 657, 714, -0.12], [0.402, 660, 714, -0.15],
  [0.419, 678.5, 749, -0.2], [0.452, 694.5, 747, -0.25], [0.606, 790, 705, -0.45],
]));
/** 手的大小與手腕長度（張開之後手腕伸出畫面） */
const GRAB_HAND = Object.freeze({ scale: 1.4, wrist: 110 });
/** 胡的那張放到桌上的時間（影片第 5855 格還捏在手上、第 5856 格已經在桌上） */
const GRAB_PLACE = 0.345;

/**
 * 自摸那隻手：按下自摸後 age 秒的位置（還沒出現回 null）。
 * @param {number} age
 * @returns {{x:number, y:number, angle:number, scale:number, wrist:number, closed:boolean}|null}
 */
export function grabHandPose(age) {
  if (!(age >= GRAB_PATH[0][0])) return null;
  const lerp = (/** @type {number} */ a, /** @type {number} */ z, /** @type {number} */ p) => a + (z - a) * p;
  const i = GRAB_PATH.findIndex((k) => k[0] > age);
  const [a0, x0, y0, r0] = GRAB_PATH[i < 0 ? GRAB_PATH.length - 1 : i - 1];
  const [a1, x1, y1, r1] = i < 0 ? GRAB_PATH[GRAB_PATH.length - 1] : GRAB_PATH[i];
  const p = a1 > a0 ? (age - a0) / (a1 - a0) : 0;
  return { x: lerp(x0, x1, p), y: lerp(y0, y1, p), angle: lerp(r0, r1, p), scale: GRAB_HAND.scale, wrist: GRAB_HAND.wrist, closed: age < GRAB_PLACE };
}

/** @param {Builder} b @param {number} age 按下自摸後幾秒 */
function grabHand(b, age) {
  const pose = grabHandPose(age);
  if (pose) cartoonHand(b, pose);
}

/**
 * 按下自摸後的綠光：很粗的一圈從下方沿左邊、上方繞到右邊（影片第 5834–5843 格，0.134 秒繞完），
 * 中間空的地方偏右下，右下留一個缺口。外緣橢圓 (575,510) 85×80、內緣 (592,513) 50×43，角度 80° 起（0° 朝右、順時針）。
 */
const WIN_SWIRL = Object.freeze({ cx: 575, cy: 510, rx: 85, ry: 80, ix: 592, iy: 513, irx: 50, iry: 43, from: 80, to0: 240, to: 370, grow: 0.134 });
/**
 * 手出現那一格（0.251 秒）綠光換成「自摸」印章：綠色圓盤 (574,515) 半徑 87，左上「自」(545,471)、右下「摸」(607,524)，字高約 68，
 * 到 0.888 秒（影片 98.61）消失。綠光與印章都畫在變暗那層底下（影片裡跟著整個畫面變暗：圓盤剩 (0,62,35)）。
 */
const WIN_STAMP = Object.freeze({ cx: 574, cy: 515, r: 87, from: 0.251, to: 0.888, words: /** @type {number[][]} */ ([[545, 471, 80], [607, 524, 78]]) });
const WIN_GREEN = '#22d979';

/** 綠光或印章（畫在變暗之前） @param {Builder} b @param {number} age 按下自摸後幾秒 @param {string} word */
function winGlow(b, age, word) {
  if (age >= WIN_STAMP.to) return;
  if (age < WIN_STAMP.from) {
    const S = WIN_SWIRL;
    const to = S.to0 + (S.to - S.to0) * clamp01(age / S.grow);
    /** @type {number[][]} */
    const outer = [];
    /** @type {number[][]} */
    const inner = [];
    for (let deg = S.from; ; deg = Math.min(to, deg + 6)) {
      const a = (deg * Math.PI) / 180;
      outer.push([S.cx + S.rx * Math.cos(a), S.cy + S.ry * Math.sin(a)]);
      inner.push([S.ix + S.irx * Math.cos(a), S.iy + S.iry * Math.sin(a)]);
      if (deg >= to) break;
    }
    b.push({ type: 'polygon', points: [...outer, ...inner.reverse()], fill: WIN_GREEN, gt: { type: 'winGlow', label: 'swirl', area: 'win', seat: null, index: 0 } });
    return;
  }
  const M = WIN_STAMP;
  b.push({ type: 'circle', cx: M.cx, cy: M.cy, r: M.r, fill: WIN_GREEN, shadow: { color: WIN_GREEN, blur: 10 }, gt: { type: 'winGlow', label: 'stamp', area: 'win', seat: null, index: 1 } });
  M.words.forEach(([x, y, size], i) => {
    const fill = { kind: 'linear', x0: 0, y0: y - size / 2, x1: 0, y1: y + size / 2, stops: [[0, '#f8fff0'], [1, '#dff35a']] };
    b.text(x, y, word[i] ?? '', { size, weight: 900, align: 'center', family: 'tile', color: fill, stroke: '#226100', strokeWidth: Math.round(size * 0.12) });
  });
}

/** 「實際胡牌的台數，以結算畫面為主」（右下角小字） @param {Builder} b */
function disclaimer(b) {
  b.text(L.WIDTH - 3, 707, '實際胡牌的台數，以結算畫面為主', { size: 19, align: 'right', color: '#ffffff' });
}

/** 元寶（取代影片的神獸，佔同一塊位置） @param {Builder} b @param {number} cx @param {number} cy */
function ingot(b, cx, cy) {
  const gold = { kind: 'linear', x0: 0, y0: cy - 110, x1: 0, y1: cy + 80, stops: [[0, '#fff6c2'], [0.4, '#ffd34a'], [0.75, '#e09a10'], [1, '#9a5a00']] };
  b.push({ type: 'circle', cx, cy: cy - 18, r: 86, fill: gold, stroke: '#7a4500', lineWidth: 3, gt: { type: 'emblem', label: '元寶', area: 'win', seat: null, index: 0 } });
  b.push({ type: 'circle', cx: cx - 26, cy: cy - 52, r: 22, fill: 'rgba(255,255,240,0.55)' });
  b.push({
    type: 'polygon',
    points: [[cx - 175, cy - 50], [cx - 120, cy + 72], [cx + 120, cy + 72], [cx + 175, cy - 50], [cx + 104, cy + 8], [cx - 104, cy + 8]],
    fill: gold, stroke: '#7a4500', lineWidth: 3,
  });
  b.push({ type: 'polygon', points: [[cx - 150, cy - 34], [cx - 112, cy + 40], [cx - 70, cy + 40], [cx - 98, cy + 12]], fill: 'rgba(255,255,230,0.45)' });
  for (const [x, y, r] of [[cx - 190, cy - 120, 14], [cx + 150, cy - 140, 18], [cx + 205, cy + 10, 11], [cx - 60, cy - 160, 10]]) {
    b.push({ type: 'polygon', points: [[x, y - r], [x + r * 0.25, y - r * 0.25], [x + r, y], [x + r * 0.25, y + r * 0.25], [x, y + r], [x - r * 0.25, y + r * 0.25], [x - r, y], [x - r * 0.25, y - r * 0.25]], fill: '#fffbe0' });
  }
}

/** @param {Builder} b */
export function winOverlay(b) {
  const w = b.ui.winSequence;
  const result = b.obs.result;
  if (!w || !result || result.type !== 'win') return;
  const word = winWord(result);
  const t = w.stageAge ?? 0;
  const winner = result.winner;
  // 按下自摸後幾秒（winGrab 從 0 起算）
  const age = w.age ?? (w.stage === 'winGrab' ? t : t + 0.28);
  if (w.stage === 'winGrab') {
    winGlow(b, age, word);
    dim(b, WIN_DIM.winText * clamp01(t / 0.2));
    grabHand(b, age);
    return;
  }
  if (w.stage === 'winText') {
    winGlow(b, age, word);
    dim(b, WIN_DIM.winText);
    // 胡的那張牌放到桌上（剛放下時發白光）
    if (result.tile != null && age >= GRAB_PLACE) {
      const glow = t < 0.45;
      b.tile({ x: 541, y: glow ? 535 : 541, w: 66, h: 93 }, result.tile, 'flat', { edge: 13, area: 'win', seat: winner, index: 0 });
      if (glow) b.push({ type: 'roundRect', x: 541, y: 535, w: 66, h: 93, r: 7, fill: 'rgba(255,255,255,0.7)', shadow: { color: 'rgba(210,240,255,0.95)', blur: 26, x: 0, y: 0 } });
    }
    grabHand(b, age);
    const gt = (/** @type {number} */ index) => ({ type: 'winText', label: word, area: 'win', seat: winner, index });
    if (t < 0.4) {
      greenWord(b, 753, 322, word[0], 140, gt(0));
      greenWord(b, 808, 415, word[1] ?? '', 140);
    } else if (t < 0.6) {
      greenWord(b, 840, 361, word, 140, gt(1));
    } else {
      greenWord(b, 845, 383, word, 150, gt(2));
      greenWord(b, 1006, 383, '!', 130);
    }
    return;
  }
  if (w.stage === 'winPush') {
    dim(b, WIN_DIM.winText + (WIN_DIM.winPush - WIN_DIM.winText) * clamp01(t / 0.15));
    // 整排牌被推倒：躺平的牌，上半是牌背、下半是牌面那一側
    const viewer = b.viewer < 0 ? 0 : b.viewer;
    const set = revealedSet(result, viewer);
    const n = set ? rowSlots(set, WIN_ROW).filter((s) => !s.raised).length : 17;
    const pitch = Math.min(62.4, 1060 / Math.max(1, n));
    const T = THEME.tile;
    for (let i = 0; i < n; i++) {
      b.push({
        type: 'roundRect', x: 45 + i * pitch, y: 631, w: pitch - 1.5, h: 30, r: 4,
        fill: { kind: 'linear', x0: 0, y0: 631, x1: 0, y1: 661, stops: [[0, T.backLight], [0.46, T.back], [0.5, T.face], [1, T.faceShade]] },
        stroke: 'rgba(20,30,40,0.55)', lineWidth: 1,
        ...(i === 0 ? { gt: { type: 'pushRow', label: String(n), area: 'win', seat: viewer, index: 0 } } : {}),
      });
    }
    cartoonHand(b, { x: -22, y: 668, angle: Math.PI / 2, scale: 0.85 });
    cartoonHand(b, { x: L.WIDTH + 22, y: 652, angle: -Math.PI / 2, scale: 0.85, flip: true });
    disclaimer(b);
    return;
  }
  if (w.stage === 'winCutIn') {
    dim(b, WIN_DIM.winCutIn);
    // 從下方中間放射的光（影片 100.2–101.0，之後淡掉）
    const rays = Math.round(220 * (1 - clamp01((t - 0.6) / 0.2))) / 1000;
    for (let i = 0; rays > 0 && i < 9; i++) {
      const a = -Math.PI * (0.18 + 0.08 * i);
      const a0 = a - 0.025;
      const a1 = a + 0.025;
      b.push({ type: 'polygon', points: [[575, 700], [575 + Math.cos(a0) * 260, 700 + Math.sin(a0) * 260], [575 + Math.cos(a1) * 260, 700 + Math.sin(a1) * 260]], fill: `rgba(255,255,255,${rays})` });
    }
    // 綠色橫幅與上下兩條灰線
    b.push({ type: 'rect', x: 0, y: 286, w: L.WIDTH, h: 10, fill: 'rgba(140,140,140,0.8)' });
    b.push({ type: 'rect', x: 0, y: 484, w: L.WIDTH, h: 9, fill: 'rgba(140,140,140,0.8)' });
    b.push({
      type: 'rect', x: 0, y: 308, w: L.WIDTH, h: 164,
      fill: { kind: 'linear', x0: 0, y0: 308, x1: 0, y1: 472, stops: [[0, '#6f8a65'], [0.06, '#a4e17d'], [0.14, '#c8ebad'], [0.5, '#eef8e4'], [0.86, '#c8ebad'], [0.94, '#a4d585'], [1, '#676d5e']] },
      gt: { type: 'banner', label: word, area: 'win', seat: winner, index: 0 },
    });
    // 橫幅中間的藍色光圈（影片 100.65–101.05、101.5 起）
    if ((t >= 0.45 && t < 0.85) || t >= 1.3) {
      b.push({ type: 'ellipse', cx: 690, cy: 412, rx: 305, ry: 54, fill: 'rgba(96,108,255,0.2)' });
      b.push({ type: 'ellipse', cx: 690, cy: 412, rx: 262, ry: 40, fill: 'rgba(130,145,255,0.22)', stroke: 'rgba(180,192,255,0.8)', lineWidth: 5 });
    }
    ingot(b, 672, 250);
    // 白光一閃之後，贏家的人物出現在緞帶上方（影片 101.5 秒起，101.6 起周圍有粉紅光）
    const p = profileOf(b, /** @type {number} */ (winner));
    if (t >= 1.3) {
      if (t >= 1.4) b.push({ type: 'circle', cx: 215, cy: 195, r: 155, fill: { kind: 'radial', x0: 215, y0: 195, r0: 20, x1: 215, y1: 195, r1: 155, stops: [[0, 'rgba(255,140,220,0.55)'], [1, 'rgba(255,140,220,0)']] } });
      const look = SEAT_LOOKS[/** @type {number} */ (winner)] ?? SEAT_LOOKS[0];
      b.push({ type: 'avatar', kind: look.avatar, outfit: look.outfit, cx: 215, cy: 205, r: 105, mood: 'happy', active: false, facing: 0, gt: { type: 'winnerArt', label: p.name, area: 'win', seat: winner, index: 0 } });
    }
    // 名字緞帶
    b.push({ type: 'polygon', points: [[8, 350], [66, 350], [66, 420], [8, 420], [28, 385]], fill: '#7a0006', stroke: '#e8b84a', lineWidth: 2 });
    b.push({ type: 'polygon', points: [[397, 350], [339, 350], [339, 420], [397, 420], [377, 385]], fill: '#7a0006', stroke: '#e8b84a', lineWidth: 2 });
    b.push({
      type: 'roundRect', x: 38, y: 362, w: 325, h: 88, r: 8,
      fill: { kind: 'linear', x0: 0, y0: 362, x1: 0, y1: 450, stops: [[0, '#d0161c'], [1, '#7e000a']] }, stroke: '#ffd86a', lineWidth: 3,
      gt: { type: 'ribbon', label: p.name, area: 'win', seat: winner, index: 0 },
    });
    b.text(201, 397, p.name, { size: 22, weight: 'bold', align: 'center', color: '#ffffff' });
    if (p.title) b.text(201, 431, p.title, { size: 19, weight: 'bold', align: 'center', color: '#ffd84a' });
    // 金色「自摸」：一開始蓋滿畫面，0.5 秒內縮回橫幅中間（影片 100.7 秒：字級 104、兩字中心 613 與 721）
    const k = clamp01(t / 0.5);
    const size = 104 + 620 * Math.pow(1 - k, 1.2);
    const chars = [...word];
    chars.forEach((ch, i) => {
      const x = 600 + 67 * k + (i - (chars.length - 1) / 2) * size * 1.04;
      const item = goldWord(b, x, 383 + 32 * k, ch, size, 0.55 + 0.45 * k);
      if (i === 0) item.gt = { type: 'cutInText', label: word, area: 'win', seat: winner, index: 0 };
    });
    // 推倒後的整排牌：副露排齊，手牌一張高一張低（影片 100.6–102.75 秒整排不動），出現時往上移 3 px 定位
    const viewer = b.viewer < 0 ? 0 : b.viewer;
    const set = revealedSet(result, viewer);
    if (set) {
      const G = CUT_IN_ROW;
      const settle = 3 * (1 - clamp01(t / 0.4));
      let k = 0;
      rowSlots(set, G).forEach((s, i) => {
        const drop = s.group === 'meld' ? 0 : s.group === 'win' ? G.winDrop : G.drops[k++ % G.drops.length];
        b.tile({ x: G.x + s.at, y: G.y + drop + settle - (s.raised ? 16 : 0), w: G.w, h: G.h }, s.id, 'flat', { edge: G.edge, area: 'cutInRow', seat: viewer, index: i });
      });
    }
    disclaimer(b);
    // 載入中的小圈（影片 100.95–101.45）
    if (t >= 0.75 && t < 1.3) {
      for (let i = 0; i < 10; i++) {
        const a = Math.PI * 2 * (i / 12) + t * 6;
        b.push({ type: 'circle', cx: 204 + Math.cos(a) * 30, cy: 278 + Math.sin(a) * 30, r: 2.5 + i * 0.45, fill: '#ffffff' });
      }
    }
    // 白光一閃（影片 101.25–101.35）
    if (t >= 1.05 && t < 1.15) b.push({ type: 'rect', x: 0, y: 0, w: L.WIDTH, h: L.HEIGHT, fill: 'rgba(255,255,255,0.3)', gt: { type: 'flash', label: '白光', area: 'win', seat: null, index: 0 } });
  }
}

// ── 結算面板 ──────────────────────────────────────────────────────────

/**
 * 結算台數的排列（參考影片 5 局歸納：白板 < 聽牌 < 自摸 < 花牌 < 莊家 < 門清，莊家 < 青發）。
 * 沒看過的台照計分程式的順序排在後面。
 */
export const SETTLEMENT_ORDER = Object.freeze(['白板', '聽牌', '自摸', '花牌', '莊家', '連莊', '門清', '青發']);

/**
 * 結算面板的台數明細與總台數：計分項目照影片排列；莊家有付或有胡時列出莊家台（影片閒家自摸也列莊家 1 台）。
 * @param {HandResult} result
 * @returns {{rows: Array<{name:string, tai:number}>, total:number}}
 */
export function settlementRows(result) {
  const rows = (result.items ?? []).map((i) => ({ name: i.name, tai: i.tai }));
  const dealerTai = result.dealerTai ?? 0;
  const involved = (result.payments ?? []).some((p) => p.tai > (result.tai ?? 0));
  if (dealerTai > 0 && involved) {
    const streak = Math.max(0, Math.round((dealerTai - 1) / 2));
    rows.push({ name: '莊家', tai: dealerTai - 2 * streak });
    if (streak > 0) rows.push({ name: `連${streak}拉${streak}`, tai: 2 * streak });
  }
  const rank = (/** @type {string} */ name) => {
    const i = SETTLEMENT_ORDER.indexOf(name);
    if (i >= 0) return i;
    return /^連\d+拉\d+$/.test(name) ? SETTLEMENT_ORDER.indexOf('連莊') : SETTLEMENT_ORDER.length;
  };
  const ordered = rows.map((r, i) => ({ r, i })).sort((a, b) => rank(a.r.name) - rank(b.r.name) || a.i - b.i).map((x) => x.r);
  return { rows: ordered, total: ordered.reduce((s, r) => s + r.tai, 0) };
}

/** 卡片上方的「上家／對家／下家」（相對於你） */
const SEAT_WORDS = Object.freeze(['自己', '下家', '對家', '上家']);

/** 等級盾牌 @param {Builder} b @param {number} cx @param {number} cy @param {number} level */
function levelShield(b, cx, cy, level) {
  b.push({
    type: 'polygon', points: [[cx - 20, cy - 17], [cx, cy - 24], [cx + 20, cy - 17], [cx + 19, cy + 7], [cx, cy + 22], [cx - 19, cy + 7]],
    fill: { kind: 'linear', x0: 0, y0: cy - 24, x1: 0, y1: cy + 22, stops: [[0, '#8fa6ff'], [1, '#2c3f9e']] }, stroke: '#e8ecff', lineWidth: 3,
  });
  b.text(cx, cy, String(level), { size: 22, weight: 'bold', align: 'center', color: '#ffffff', stroke: 'rgba(0,0,40,0.55)', strokeWidth: 3 });
}

/** 圓圈裡一個字的小圖示（幣、戰） @param {Builder} b @param {number} cx @param {number} cy @param {string} ch */
function ringIcon(b, cx, cy, ch) {
  b.push({ type: 'circle', cx, cy, r: 12, fill: 'rgba(0,0,0,0)', stroke: '#ffffff', lineWidth: 2 });
  b.text(cx, cy + 1, ch, { size: 14, weight: 'bold', align: 'center', color: '#ffffff' });
}

/** 金幣 @param {Builder} b @param {number} cx @param {number} cy @param {number} r @param {number} alpha @param {any} [gt] */
function coin(b, cx, cy, r, alpha, gt) {
  b.push({
    type: 'circle', cx, cy, r, alpha,
    fill: { kind: 'radial', x0: cx - r * 0.3, y0: cy - r * 0.35, r0: 2, x1: cx, y1: cy, r1: r, stops: [[0, '#fff2a0'], [0.6, '#f4b800'], [1, '#b87400']] },
    stroke: '#7a4a00', lineWidth: 1.5, ...(gt ? { gt } : {}),
  });
  b.push({ type: 'circle', cx, cy, r: r * 0.63, alpha, fill: 'rgba(0,0,0,0)', stroke: 'rgba(120,70,0,0.7)', lineWidth: 1.5 });
}

/** 卡片左上的圓章（自摸、胡牌、放槍） @param {Builder} b @param {number} cx @param {number} cy @param {string} word @param {boolean} won */
function cardBadge(b, cx, cy, word, won) {
  b.push({
    type: 'circle', cx, cy, r: 27,
    fill: { kind: 'radial', x0: cx - 6, y0: cy - 8, r0: 3, x1: cx, y1: cy, r1: 27, stops: won ? [[0, '#e8302a'], [1, '#8c0a08']] : [[0, '#6a6a7a'], [1, '#2c2c38']] },
    stroke: won ? '#ffd24a' : '#d8d8e0', lineWidth: 3,
    gt: { type: 'badge', label: word, area: 'settlement', seat: null, index: 0 },
  });
  b.text(cx - 8, cy - 8, word[0], { size: 22, weight: 900, align: 'center', family: 'tile', color: '#ffffff', stroke: '#5a0000', strokeWidth: 3 });
  b.text(cx + 8, cy + 11, word[1] ?? '', { size: 22, weight: 900, align: 'center', family: 'tile', color: '#ffffff', stroke: '#5a0000', strokeWidth: 3 });
}

/** 結算面板的位置（量自影片 103.5 秒） */
export const SETTLEMENT_LAYOUT = Object.freeze({
  panel: Object.freeze({ x: 15, y: 100, w: 1120, h: 578 }),
  me: Object.freeze({ x: 82, y: 113, w: 223, h: 295 }),
  others: Object.freeze([388, 646, 905]),
  other: Object.freeze({ y: 157, w: 185, h: 248 }),
  info: Object.freeze({ x: 370, y: 500, w: 738, h: 165 }),
});

/**
 * 紅底結算面板（胡牌時）。一般牌局（沒有 ui.replay）點面板任何地方都進下一局，右下角是「下一局」。
 * @param {Builder} b @param {HandResult} result @param {number|null} countdown
 */
export function redSettlement(b, result, countdown) {
  const S = SETTLEMENT_LAYOUT;
  const viewer = b.viewer < 0 ? 0 : b.viewer;
  const net = result.netDeltas ?? result.deltas;
  const live = !b.ui.replay;
  // 重播：面板出現後 0.25 秒畫面由更暗轉回、0.3 秒內輸贏淡入、0.58 秒內戰力數上去、0.05–1.1 秒輸家的幣飛向贏家
  const w = b.ui.winSequence;
  const sa = w && w.stage === 'settlement' ? w.stageAge ?? 0 : Infinity;
  dim(b, WIN_DIM.settlement + (WIN_DIM.winCutIn - WIN_DIM.settlement) * (1 - clamp01(sa / 0.25)));
  // 左上：清單看牌、牌桌看牌、全開看牌、相機
  ['清單看牌', '牌桌看牌', '全開看牌'].forEach((label, i) => {
    const x = 14 + i * 106;
    b.push({ type: 'roundRect', x, y: 12, w: 96, h: 38, r: 6, fill: goldButton(12, 50), stroke: '#fff3c4', lineWidth: 1.2, gt: { type: 'button', label, area: 'settlement', seat: null, index: i, enabled: false } });
    b.text(x + 48, 32, label, { size: 19, weight: 'bold', align: 'center', color: '#5a3200' });
  });
  b.push({ type: 'roundRect', x: 332, y: 12, w: 42, h: 38, r: 6, fill: goldButton(12, 50), stroke: '#fff3c4', lineWidth: 1.2 });
  b.push({ type: 'roundRect', x: 340, y: 22, w: 26, h: 19, r: 3, fill: '#6a4200' });
  b.push({ type: 'circle', cx: 353, cy: 31, r: 6, fill: '#f8c42c' });
  // 面板
  const P = S.panel;
  b.push({
    type: 'roundRect', x: P.x, y: P.y, w: P.w, h: P.h, r: 10,
    fill: {
      kind: 'linear', x0: 0, y0: P.y, x1: 0, y1: P.y + P.h,
      stops: [[0, '#f87060'], [0.04, '#f76a58'], [0.08, '#e83e2a'], [0.12, '#da1100'], [0.29, '#c30c00'], [0.41, '#b90800'], [0.62, '#a60300'], [0.785, '#970100'], [0.91, '#830000'], [0.96, '#780003'], [1, '#8a0300']],
    },
    stroke: '#ff3a00', lineWidth: 3,
    gt: { type: 'panel', label: '結算', area: 'settlement', seat: null, index: 0 },
  });
  if (live) b.hit({ shape: 'rect', ...P }, { kind: 'settlementNext' });

  /** @type {Record<number, {x:number,y:number,w:number,h:number}>} */
  const rects = {};
  /** 要付錢的人（幣等所有卡片畫完再畫，飛過別人的卡片時蓋在上面） @type {number[]} */
  const payers = [];
  /** @param {number} seat @param {{x:number,y:number,w:number,h:number}} r @param {boolean} big */
  const card = (seat, r, big) => {
    rects[seat] = r;
    const winner = result.winner === seat;
    b.push({
      type: 'roundRect', ...r, r: 3,
      fill: big
        ? { kind: 'radial', x0: r.x + r.w / 2, y0: r.y + r.h * 0.45, r0: 10, x1: r.x + r.w / 2, y1: r.y + r.h * 0.45, r1: r.h * 0.75, stops: [[0, '#fffaf6'], [1, '#e8e1ec']] }
        : { kind: 'radial', x0: r.x + r.w / 2, y0: r.y + r.h * 0.3, r0: 8, x1: r.x + r.w / 2, y1: r.y + r.h * 0.3, r1: r.h * 0.8, stops: [[0, 'rgba(120,100,150,0.95)'], [0.5, '#dcd6e2'], [1, '#f2f2f2']] },
      stroke: winner ? '#e0a020' : '#ffffff', lineWidth: winner ? 4 : 1.5,
      gt: { type: 'card', label: profileOf(b, seat).name, area: 'settlement', seat, index: big ? 0 : 1 },
    });
    const look = SEAT_LOOKS[seat] ?? SEAT_LOOKS[0];
    const lost = result.loser === seat || (result.winType === 'tsumo' && !winner);
    const mood = winner ? 'happy' : lost ? 'sad' : 'normal';
    b.push({ type: 'avatar', kind: look.avatar, outfit: look.outfit, cx: r.x + r.w / 2, cy: r.y + r.h * 0.46, r: big ? 70 : 56, mood, active: false, facing: 0 });
    if (winner) cardBadge(b, big ? 57 : r.x - 25, big ? 135 : r.y + 22, winWord(result), true);
    else if (result.loser === seat) cardBadge(b, big ? 57 : r.x - 25, big ? 135 : r.y + 22, '放槍', false);
    if (!lost) return;
    payers.push(seat);
    // 輸家頭上的烏雲線（影片 103.0 秒起）
    if (sa >= 0.25) {
      for (let i = 0; i < 7; i++) {
        const x = r.x + r.w / 2 - 45 + i * 15;
        b.push({ type: 'line', x1: x, y1: r.y + 46 + (i % 2) * 4, x2: x, y2: r.y + 82, stroke: 'rgba(60,60,72,0.6)', lineWidth: 3 });
      }
    }
  };
  /** @param {number} seat @param {number} x 名字左緣 @param {number} shieldX @param {boolean} big */
  const info = (seat, x, shieldX, big) => {
    const p = profileOf(b, seat);
    const d = net[seat] ?? 0;
    levelShield(b, shieldX, 391, p.level);
    b.text(x, 427, p.name, { size: 23, weight: 'bold', color: '#ffd84a', maxWidth: big ? 220 : 185 });
    ringIcon(b, x + 12, 455, '幣');
    const after = p.live ? p.coins : p.coins + d;
    const coins = b.text(x + 35, 455, fmt(after), { size: 25, weight: 'bold', color: '#ffffff' });
    coins.gt = { type: 'coins', label: fmt(after), area: 'settlement', seat, index: 0 };
    if (d) {
      const delta = b.text(x, 484, signed(d), { size: 24, weight: 'bold', color: '#ffb7c8', alpha: 0.35 + 0.65 * clamp01(sa / 0.3) });
      delta.gt = { type: 'delta', label: signed(d), area: 'settlement', seat, index: 0 };
    }
    if (big) {
      const gain = result.winner === seat && !p.live ? Math.round(30 * clamp01(sa / 0.58)) : 0;
      ringIcon(b, x + 12, 513, '戰');
      b.text(x + 35, 513, fmt(p.rating + gain), { size: 25, weight: 'bold', color: '#ffffff' });
      if (gain) b.text(x, 542, `+${gain}`, { size: 24, weight: 'bold', color: '#ffb7c8' });
    }
  };
  // 你自己（大卡）
  card(viewer, S.me, true);
  info(viewer, 80, 65, true);
  // 上家、對家、下家
  [3, 2, 1].forEach((rel, i) => {
    const seat = (viewer + rel) % 4;
    const x = S.others[i];
    const header = b.text(x + S.other.w / 2, 132, SEAT_WORDS[rel], {
      size: 26, weight: 900, align: 'center', family: 'tile',
      color: { kind: 'linear', x0: 0, y0: 118, x1: 0, y1: 146, stops: [[0, '#fff6c8'], [0.5, '#ffd24a'], [1, '#e08a00']] }, stroke: '#7a1a00', strokeWidth: 4,
    });
    header.gt = { type: 'cardHeader', label: SEAT_WORDS[rel], area: 'settlement', seat, index: i };
    card(seat, { x, y: S.other.y, w: S.other.w, h: S.other.h }, false);
    info(seat, x, x - 15, false);
  });
  // 輸家的幣：先出現在胸前（影片 102.8 秒），103.35 秒起排成一串加速飛向贏家，103.9 秒前飛完
  const goal = result.winner != null ? rects[result.winner] : undefined;
  const fade = 1 - clamp01((sa - 0.95) / 0.15);
  if (goal && sa >= 0.05 && fade > 0) {
    const gx = goal.x + goal.w / 2;
    const radius = 10 + 8 * clamp01((sa - 0.05) / 0.15);
    for (const seat of payers) {
      const r = rects[seat];
      const cx0 = r.x + r.w / 2;
      const cy0 = r.y + 121;
      for (let j = sa < 0.6 ? 0 : 5; j >= 0; j--) {
        const u = clamp01((sa - 0.6 - 0.035 * j) / 0.45);
        coin(b, cx0 + (gx - cx0) * u * u, cy0 - 28 * u, radius, fade, j === 0 ? { type: 'coinFly', label: '幣', area: 'settlement', seat, index: 0 } : undefined);
      }
    }
  }
  // 贏家資訊、台數、牌局獎勵
  const I = S.info;
  b.push({ type: 'roundRect', x: I.x, y: I.y, w: I.w, h: I.h, r: 4, fill: '#320000', gt: { type: 'infoBox', label: '贏家資訊', area: 'settlement', seat: null, index: 0 } });
  const won = result.winner != null ? Math.max(0, net[result.winner] ?? 0) : 0;
  b.text(388, 522, '贏家資訊', { size: 21, weight: 'bold', color: '#ffd84a' });
  b.text(383, 556, '當手贏得：', { size: 21, weight: 'bold', color: '#ffffff' });
  b.text(605, 556, fmt(won), { size: 23, weight: 'bold', align: 'right', color: '#ffe14a' });
  b.push({ type: 'line', x1: 380, y1: 632, x2: 607, y2: 632, stroke: 'rgba(255,255,255,0.35)', lineWidth: 1 });
  b.text(383, 650, '共得幣數：', { size: 21, weight: 'bold', color: '#ffffff' });
  b.text(605, 650, fmt(won), { size: 23, weight: 'bold', align: 'right', color: '#ffe14a' });
  const { rows, total } = settlementRows(result);
  // 影片一欄四列；超過四項時分兩欄，再多就縮小列距
  const cols = rows.length > 4 ? 2 : 1;
  const perCol = Math.ceil(rows.length / cols);
  const pitch = perCol <= 4 ? 31 : 107 / (perCol - 1);
  const size = cols === 1 ? 21 : Math.min(19, Math.floor(pitch - 5));
  rows.forEach((row, i) => {
    const c = Math.floor(i / perCol);
    const y = 518 + (i % perCol) * pitch;
    const x0 = 641 + c * 118;
    const x1 = cols === 1 ? 865 : x0 + 104;
    const name = b.text(x0, y, row.name, { size, weight: 'bold', color: '#ffffff' });
    name.gt = { type: 'taiItem', label: `${row.name} ${row.tai}`, area: 'settlement', seat: null, index: i };
    b.text(x1, y, `${row.tai}台`, { size, weight: 'bold', align: 'right', color: '#ffe14a' });
  });
  const totalText = b.text(641, 650, '總台數：', { size: 21, weight: 'bold', color: '#ffffff' });
  totalText.gt = { type: 'taiTotal', label: String(total), area: 'settlement', seat: null, index: 0 };
  b.text(865, 650, `${total}台`, { size: 21, weight: 'bold', align: 'right', color: '#ffe14a' });
  b.push({ type: 'line', x1: 888, y1: 510, x2: 888, y2: 655, stroke: 'rgba(255,255,255,0.35)', lineWidth: 1 });
  if (live) {
    // 一般牌局：右下角是「下一局」
    const label = countdown != null ? `下一局（${countdown}）` : '下一局';
    b.push({ type: 'roundRect', x: 912, y: 560, w: 180, h: 52, r: 8, fill: goldButton(560, 612), stroke: '#fff3c4', lineWidth: 1.2, gt: { type: 'button', label: '下一局', area: 'panel', seat: null, index: 0, enabled: true } });
    b.text(1002, 587, label, { size: 21, weight: 'bold', align: 'center', color: '#5a3200' });
    return;
  }
  b.text(918, 522, '牌局獎勵', { size: 21, weight: 'bold', color: '#ffd84a' });
  b.push({ type: 'circle', cx: 1048, cy: 522, r: 13, fill: '#ffffff' });
  b.text(1048, 523, '?', { size: 19, weight: 'bold', align: 'center', color: '#5a0a0a' });
  const reward = Number(b.ui.replay?.reward ?? 0);
  if (reward > 0) {
    b.push({ type: 'polygon', points: [[926, 557], [954, 550], [965, 590], [937, 597]], fill: { kind: 'linear', x0: 926, y0: 550, x1: 965, y1: 597, stops: [[0, '#f0b8ff'], [1, '#9a44cc']] }, stroke: '#ffffff', lineWidth: 1.5, gt: { type: 'reward', label: String(reward), area: 'settlement', seat: null, index: 0 } });
    b.text(973, 572, `x${reward}`, { size: 21, weight: 'bold', color: '#ffffff' });
  }
}

// ── 全開看牌 ──────────────────────────────────────────────────────────

/** 全開看牌的位置（量自影片 108.5 秒） */
export const REVEAL_LAYOUT = Object.freeze({
  /** 牌河往桌心移（同樣 35×51 的牌，間距 37） */
  rivers: Object.freeze([
    Object.freeze({ x: 398, y: 391, dx: 37 }),
    Object.freeze({ x: 807, y: 265, dx: -37 }),
    Object.freeze({ x: 721, y: 180, dx: -37 }),
    Object.freeze({ x: 308, y: 265, dx: 37 }),
  ]),
  /** 剩下的牌牆收進四塊半透明綠色面板 */
  panels: Object.freeze([
    Object.freeze({ x: 355, y: 492, w: 485, h: 71 }),
    Object.freeze({ x: 892, y: 150, w: 71, h: 483 }),
    Object.freeze({ x: 297, y: 103, w: 486, h: 72 }),
    Object.freeze({ x: 187, y: 80, w: 71, h: 482 }),
  ]),
  /** 每墩間距 */
  stackPitch: 26.25,
  sidePitch: 26.3,
  /** 四家亮牌：下排、上排是橫的，左右是直的一欄 */
  bottom: Object.freeze({ x: 204.7, y: 668, w: 30.6, h: 46, edge: 6, pitch: 31.4, meldPitch: 31.35, gap: 4.5, winGap: 11.8 }),
  top: Object.freeze({ x: 413, y: 18, w: 31, h: 45, edge: 6, pitch: 31.6, meldPitch: 32, gap: 3, winGap: 11.8 }),
  left: Object.freeze({ x: 5.5, y: 99, w: 46.5, h: 31, pitch: 31.5, gap: 4.5, winGap: 11.8 }),
  right: Object.freeze({ x: 1097.5, bottom: 660, w: 46.5, h: 31, pitch: 31.5, gap: 4.5, winGap: 11.8 }),
  /** 花牌 */
  flowers: Object.freeze([
    Object.freeze({ x: 203, y: 605, dx: 26.5, dy: 0, w: 26.5, h: 32 }),
    Object.freeze({ x: 1036, y: 576.5, dx: 0, dy: -26.5, w: 34, h: 26.5 }),
    Object.freeze({ x: 795, y: 73, dx: 26.5, dy: 0, w: 26.5, h: 33 }),
    Object.freeze({ x: 80, y: 117, dx: 0, dy: 26.5, w: 34, h: 26.5 }),
  ]),
  /** 莊家標記（下家坐莊時量自影片；其他位置依對稱） */
  dealer: Object.freeze([
    Object.freeze({ x: 150, y: 672 }),
    Object.freeze({ x: 998, y: 399 }),
    Object.freeze({ x: 372, y: 25 }),
    Object.freeze({ x: 122, y: 290 }),
  ]),
});

/**
 * 全開看牌。b.ui.revealWall：依座位 0..3、每家 18 墩的 [上層, 下層] 牌 id（摸掉的是 null）。
 * 四塊面板都是上層畫在靠桌心那一側、下層在外側（影片第二局：牌頭那墩只剩下層，在左方面板外側一欄的最下面；
 * 牌尾那墩只剩上層，在上方面板靠桌心那一列的最右邊；開門骰子 4、5、4 合計 13 也只跟這個排法對得上）。
 * @param {Builder} b
 */
export function revealOverlay(b) {
  const result = b.obs.result;
  if (!result) return;
  const R = REVEAL_LAYOUT;
  dim(b, WIN_DIM.reveal);
  // 左上：返回、相機
  b.push({ type: 'roundRect', x: 14, y: 12, w: 44, h: 40, r: 6, fill: goldButton(12, 52), stroke: '#fff3c4', lineWidth: 1.2, gt: { type: 'button', label: '返回', area: 'reveal', seat: null, index: 0, enabled: false } });
  b.push({ type: 'arc', cx: 37, cy: 34, r: 10, start: -Math.PI * 0.95, end: Math.PI * 0.55, stroke: '#7a4a00', lineWidth: 4 });
  b.push({ type: 'triangle', cx: 25, cy: 27, size: 10, dir: 'left', fill: '#7a4a00' });
  b.push({ type: 'roundRect', x: 62, y: 12, w: 44, h: 40, r: 6, fill: goldButton(12, 52), stroke: '#fff3c4', lineWidth: 1.2 });
  b.push({ type: 'roundRect', x: 71, y: 22, w: 26, h: 20, r: 3, fill: '#6a4200' });
  b.push({ type: 'circle', cx: 84, cy: 32, r: 6, fill: '#f8c42c' });

  // 剩下的牌牆
  const wall = /** @type {Array<Array<[number|null, number|null]>>|undefined} */ (b.ui.revealWall);
  for (let position = 0; position < 4; position++) {
    const P = R.panels[position];
    b.push({ type: 'rect', ...P, fill: 'rgba(119,176,22,0.62)', stroke: 'rgba(160,200,80,0.7)', lineWidth: 1, gt: { type: 'wallPanel', label: String(position), area: 'reveal', seat: null, index: position } });
    const seat = L.seatAtPosition(position, b.viewer);
    const stacks = wall?.[seat] ?? [];
    stacks.forEach((pair, k) => {
      pair.forEach((id, layer) => {
        if (id == null) return;
        const upper = layer === 0;
        const o = { edge: 4, area: 'revealWall', seat, index: k * 2 + layer };
        if (position === L.POSITION.TOP) {
          b.tile(upper ? { x: 302.5 + R.stackPitch * k, y: 138, w: 26, h: 34.5 } : { x: 307 + R.stackPitch * k, y: 107, w: 26, h: 34 }, id, 'flat', o);
        } else if (position === L.POSITION.BOTTOM) {
          const j = 17 - k;
          b.tile(upper ? { x: 367.5 + R.stackPitch * j, y: 496, w: 26, h: 34 } : { x: 363 + R.stackPitch * j, y: 527, w: 26.5, h: 34.5 }, id, 'flat', o);
        } else if (position === L.POSITION.LEFT) {
          const y = 87.3 + R.sidePitch * (17 - k);
          b.tile(upper ? { x: 221, y: y - 4, w: 34, h: 26 } : { x: 189, y, w: 32, h: 26 }, id, 'flat', { ...o, rotation: Math.PI / 2 });
        } else {
          const y = 599.7 - R.sidePitch * (17 - k);
          b.tile(upper ? { x: 895, y: y + 4, w: 34, h: 26 } : { x: 929, y, w: 32, h: 26 }, id, 'flat', { ...o, rotation: -Math.PI / 2 });
        }
      });
    });
  }

  // 牌河移到桌心
  for (let position = 0; position < 4; position++) {
    const seat = b.seatAt(position);
    if (!seat) continue;
    const g = L.RIVER_GRIDS[position];
    const to = R.rivers[position];
    const river = seat.discards.filter((/** @type {any} */ d) => !d.claimed);
    const spots = L.riverPositions(position, river.length, 0);
    river.forEach((/** @type {any} */ d, /** @type {number} */ i) => {
      const p = spots[i];
      const col = (p.x - g.x) / g.dx;
      b.tile({ x: to.x + col * to.dx, y: to.y + p.row * g.dy, w: g.w, h: g.h }, d.tile, 'flat', { edge: g.edge, area: 'revealRiver', seat: seat.seat, index: i });
    });
  }

  // 四家亮牌
  for (let position = 0; position < 4; position++) {
    const seatView = b.seatAt(position);
    if (!seatView) continue;
    const seat = seatView.seat;
    const set = revealedSet(result, seat);
    if (!set) continue;
    const o = (/** @type {number} */ i) => ({ edge: 5, area: 'revealHand', seat, index: i });
    /** @type {{x:number, y:number}|null} */
    let end = null;
    if (position === L.POSITION.TOP || position === L.POSITION.BOTTOM) {
      const G = position === L.POSITION.TOP ? R.top : R.bottom;
      const slots = rowSlots(set, G);
      slots.forEach((s, i) => b.tile({ x: G.x + s.at, y: G.y - (s.raised ? 15 : 0), w: G.w, h: G.h }, s.id, 'flat', { ...o(i), edge: G.edge }));
      const last = slots.at(-1);
      end = last ? { x: G.x + last.at + G.w, y: G.y + G.h / 2 } : null;
    } else if (position === L.POSITION.LEFT) {
      const G = R.left;
      const slots = rowSlots(set, G);
      slots.forEach((s, i) => b.tile({ x: G.x + (s.raised ? 15 : 0), y: G.y + s.at, w: G.w, h: G.h }, s.id, 'flat', { ...o(i), rotation: Math.PI / 2 }));
      const last = slots.at(-1);
      end = last ? { x: G.x + G.w / 2, y: G.y + last.at + G.h } : null;
    } else {
      const G = R.right;
      const slots = rowSlots(set, G);
      slots.forEach((s, i) => b.tile({ x: G.x - (s.raised ? 15 : 0), y: G.bottom - G.h - s.at, w: G.w, h: G.h }, s.id, 'flat', { ...o(i), rotation: -Math.PI / 2 }));
      const last = slots.at(-1);
      end = last ? { x: G.x + G.w / 2, y: G.bottom - G.h - last.at } : null;
    }
    const F = R.flowers[position];
    set.flowers.forEach((id, i) => b.tile({ x: F.x + F.dx * i, y: F.y + F.dy * i, w: F.w, h: F.h }, id, 'flat', { edge: 4, area: 'revealFlower', seat, index: i }));
    // 贏家旁邊的「自摸／胡牌」金章（你贏時在整排右邊，量自影片）
    if (result.winner === seat && end) {
      const at = position === L.POSITION.BOTTOM ? { cx: end.x + 59, cy: 686 }
        : position === L.POSITION.TOP ? { cx: end.x + 40, cy: 40 }
          : position === L.POSITION.LEFT ? { cx: 80, cy: Math.min(650, end.y + 40) } : { cx: 1070, cy: Math.max(80, end.y - 40) };
      const word = winWord(result);
      b.push({
        type: 'circle', cx: at.cx, cy: at.cy, r: 29,
        fill: { kind: 'radial', x0: at.cx - 6, y0: at.cy - 8, r0: 3, x1: at.cx, y1: at.cy, r1: 29, stops: [[0, '#6a5a2a'], [1, '#2a2008']] },
        stroke: '#ffe27a', lineWidth: 4,
        gt: { type: 'winBadge', label: word, area: 'reveal', seat, index: 0 },
      });
      b.text(at.cx - 8, at.cy - 8, word[0], { size: 24, weight: 900, align: 'center', family: 'tile', color: '#fff3a8', stroke: '#3a2200', strokeWidth: 3 });
      b.text(at.cx + 9, at.cy + 11, word[1] ?? '', { size: 24, weight: 900, align: 'center', family: 'tile', color: '#ffe066', stroke: '#3a2200', strokeWidth: 3 });
    }
  }
  // 莊家標記
  const dealer = b.obs.seats.find((/** @type {any} */ s) => s.isDealer);
  if (dealer) {
    const spot = R.dealer[b.positionOf(dealer.seat)];
    b.push({
      type: 'roundRect', x: spot.x, y: spot.y, w: 30, h: 31, r: 4,
      fill: { kind: 'linear', x0: 0, y0: spot.y, x1: 0, y1: spot.y + 31, stops: [[0, '#e0105a'], [1, '#a4053a']] },
      gt: { type: 'dealer', label: '莊', area: 'reveal', seat: dealer.seat, index: 0 },
    });
    b.text(spot.x + 15, spot.y + 16, '莊', { size: 21, weight: 'bold', align: 'center', family: 'tile', color: '#ffe14a' });
  }
}
