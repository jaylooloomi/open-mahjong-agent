// @ts-check
/**
 * 胡牌之後的畫面。位置、大小、顏色與時間逐格量自參考影片第一局（97.7–110.8 秒）：
 *   winGrab    0–0.28 秒   按下自摸：提示列收起，畫面轉暗，一圈很粗的綠光從下方繞一圈；
 *                           0.25 秒綠光換成「自摸」印章，一隻手捏著發光的胡牌從桌面中間往下放
 *   winText    0.28–1.78 秒 牌放到你的手牌上（一團煙往左右散開），綠色「自摸」大字逐字飛進來（直排 → 橫排 →「自摸！」），
 *                           手張開移到牌的右邊；0.93 秒起你的手牌換成整排（副露、手牌、隔開的胡牌），0.94 秒別家的手牌一起翻開；
 *                           最後 0.07 秒畫面亮回來、手與大字開始淡掉
 *   winPush    1.78–2.45 秒 雙手把整排牌推倒，0.08 秒後畫面再暗下去；最後 0.1 秒下方的光亮起、贏家的整排浮起來
 *   winCutIn   2.45–5.0 秒 綠色橫幅過場：名字緞帶、金色「自摸」、推倒的整排牌一高一低；白光一閃後贏家人物出現
 *   settlement 5.0–7.54 秒 紅底結算面板：戰力往上數、輸家的幣飛向贏家
 *   reveal     7.54 秒起    全開看牌
 * （以上從按下自摸起算；別家胡的分段見 runtime/taiwan/replay.js 的 WIN_STAGES。）
 * 時間由 ui.winSequence（{stage, stageAge}）帶進來；人物、神獸與手是本沙盒自己畫的，只對齊位置與大小。
 */
import { beast, beastKindOf } from './beasts.js';
import { waitingKinds } from '../core/analysis.js';
import { countsOfIds, kindOf } from '../core/tiles.js';
import * as L from './layout.js';
import { THEME, lookOf } from './theme.js';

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

/** 「自摸」大字那一段開始多久後，你的手牌換成整排（影片第 5891 格起是整排、前一格還是原本的手牌） */
const ROW_SWITCH = 0.649;

const WIN_WORDS = Object.freeze({ tsumo: '自摸', ron: '胡牌', robKong: '搶槓', eightFlowers: '八仙', robFlower: '搶花' });

/** @param {HandResult|null|undefined} result */
const winWord = (result) => WIN_WORDS[/** @type {keyof typeof WIN_WORDS} */ (result?.winType ?? 'ron')] ?? '胡牌';

/** 印章與過場的金色大字：自摸是「自摸」，別家胡是一個「胡」字（影片第二局） @param {HandResult|null|undefined} result */
const stampWord = (result) => (result?.winType === 'tsumo' ? '自摸' : '胡');

/**
 * 過場的大字：這一手有顯眼的牌型就寫牌型（影片 1278 秒「連莊」、1800 秒「三暗刻」），沒有就寫「自摸」「胡」。
 * 牌型挑台數最多的那一個（同台數照下面的順序）；贏家是連莊中的莊家、連莊台不比牌型少時寫「連莊」。
 */
export const CUT_IN_FEATURED = Object.freeze(['天胡', '地胡', '人胡', '大四喜', '小四喜', '大三元', '字一色', '五暗刻', '四暗刻', '清一色', '八仙過海', '七搶一', '小三元', '槓上開花', '海底撈月', '河底撈魚', '碰碰胡', '混一色', '三暗刻', '搶槓', '全求人']);

/**
 * @param {any} result @param {any} [obs] 這一局的觀察（看贏家是不是莊家）
 * @returns {{word:string, featured:boolean}}
 */
/**
 * 放煙火的過場（影片 2250 秒「槓上開花」）：沒有綠色橫幅與神獸，畫面上半放煙火，金色大字一個字一個字跳出來
 * （第 134411 格起每 20 格多一字，字高約 125、字距約 165、中心 (760, 355)）。這些牌型用煙火版。
 * 碰碰胡也是（影片第二十九局第 238359 格起，下家自摸碰碰胡，「碰」「碰」「胡」一個一個跳出來）。
 */
export const CUT_IN_FIREWORKS = Object.freeze({
  words: Object.freeze(['天胡', '地胡', '人胡', '槓上開花', '碰碰胡', '海底撈月', '河底撈魚', '大四喜', '大三元', '字一色', '清一色', '五暗刻', '四暗刻', '八仙過海', '七搶一']),
  x: 760, y: 355, size: 125, pitch: 165, charEvery: 0.335, pop: 0.1,
  /** 煙火：中心、半徑、顏色、開始時間（每 1.1 秒重放一次） */
  bursts: Object.freeze([
    [120, 90, 150, '#2aa8ff', 0.0], [430, 80, 170, '#ff3a2a', 0.25], [670, 175, 125, '#28e0ff', 0.1], [880, 110, 160, '#ff2a4a', 0.45],
    [1060, 140, 150, '#ffb21a', 0.6], [80, 300, 130, '#ffcc22', 0.8], [600, 30, 110, '#a24aff', 0.7],
  ].map(([cx, cy, r, color, at]) => Object.freeze({ cx: Number(cx), cy: Number(cy), r: Number(r), color: String(color), at: Number(at) }))),
  period: 1.1,
});

/** 煙火（放射的光點與一圈淡光） @param {Builder} b @param {number} t */
function fireworks(b, t) {
  const F = CUT_IN_FIREWORKS;
  F.bursts.forEach((f, i) => {
    const u = (((t - f.at) % F.period) + F.period) % F.period / F.period;
    if (t < f.at) return;
    const grow = 1 - (1 - Math.min(1, u * 1.6)) ** 3;
    const alpha = Math.round(Math.max(0, 1 - u) ** 0.7 * 1000) / 1000;
    const R = f.r * (0.25 + 0.75 * grow);
    b.push({ type: 'circle', cx: f.cx, cy: f.cy, r: R, fill: { kind: 'radial', x0: f.cx, y0: f.cy, r0: 0, x1: f.cx, y1: f.cy, r1: R, stops: [[0, 'rgba(255,255,255,0)'], [0.7, f.color], [1, 'rgba(0,0,0,0)']] }, alpha: Math.round(alpha * 0.6 * 1000) / 1000, ...(i === 0 ? { gt: { type: 'fireworks', label: String(F.bursts.length), area: 'win', seat: null, index: 0 } } : {}) });
    const rays = 40;
    for (let k = 0; k < rays; k++) {
      const a = (k / rays) * Math.PI * 2 + i;
      const r0 = R * 0.35;
      b.push({ type: 'line', x1: Math.round((f.cx + r0 * Math.cos(a)) * 10) / 10, y1: Math.round((f.cy + r0 * Math.sin(a)) * 10) / 10, x2: Math.round((f.cx + R * Math.cos(a)) * 10) / 10, y2: Math.round((f.cy + R * Math.sin(a)) * 10) / 10, stroke: f.color, lineWidth: 4, lineCap: 'round', alpha });
      b.push({ type: 'circle', cx: Math.round((f.cx + R * Math.cos(a)) * 10) / 10, cy: Math.round((f.cy + R * Math.sin(a)) * 10) / 10, r: 3.5, fill: '#fff6d8', alpha });
    }
  });
}

/** 煙火版的大字：一個字一個字跳出來 @param {Builder} b @param {string} word @param {number} t @param {number} winner */
function fireworksWord(b, word, t, winner) {
  const F = CUT_IN_FIREWORKS;
  const chars = [...word];
  chars.forEach((ch, i) => {
    const age = t - i * F.charEvery;
    if (age < 0) return;
    const k = clamp01(age / F.pop);
    const size = Math.round(F.size * (1.35 - 0.35 * k) * 10) / 10;
    const x = F.x + (i - (chars.length - 1) / 2) * F.pitch;
    const item = goldWord(b, x, F.y, ch, size, Math.round((0.5 + 0.5 * k) * 1000) / 1000);
    if (i === 0) item.gt = { type: 'cutInText', label: word, area: 'win', seat: winner, index: 1 };
  });
}

/**
 * 過場的大字與要不要用牌型的粉紅字。
 * @param {any} result @param {any} [obs]
 * @returns {{word:string, featured:boolean}}
 */
export function cutInWordOf(result, obs) {
  const items = /** @type {Array<{name:string, tai:number}>} */ (result?.items ?? []);
  let best = null;
  for (const name of CUT_IN_FEATURED) {
    const it = items.find((i) => i.name === name);
    if (it && (!best || it.tai > best.tai)) best = it;
  }
  const dealer = obs?.seats?.find((/** @type {any} */ s) => s.isDealer)?.seat;
  const streakTai = result?.winner != null && result.winner === dealer ? Number(result.dealerTai ?? 0) - 1 : 0;
  if (streakTai > 0 && (!best || streakTai >= best.tai)) return { word: '連莊', featured: true };
  if (best) return { word: best.name, featured: true };
  return { word: stampWord(result), featured: false };
}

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
  // 花照花的順序排（第三局對家先摸到秋、再補到春，全開看牌是春在左、秋在右）
  return { melds: r.melds ?? [], concealed: sortTiles(hand), win, flowers: sortTiles(r.flowers ?? []) };
}

/**
 * 全開看牌時標成金底的牌種：你胡牌時，胡牌前那手牌聽的牌（胡的那張也算）。
 * 影片第一局你自摸四條（聽 4、7 條）、第三局自摸八筒（聽 5、8 筒），這些牌在你手牌以外的每一張都是金底；
 * 第二局別家胡就沒有。
 * @param {HandResult} result @param {number} viewer
 * @returns {Set<number>}
 */
export function revealGoldKinds(result, viewer) {
  // 你胡牌，或流局時你聽著牌（影片第十局：你聽五、八筒，別家手裡與牌牆上的五、八筒都是金底）
  if (result.winner !== viewer && result.type !== 'draw') return new Set();
  const set = revealedSet(result, viewer);
  if (!set) return new Set();
  return new Set(waitingKinds(countsOfIds(set.concealed), 5 - set.melds.length));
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

/** 誰的資料：重播與照劇本自己打用劇本的玩家，一般牌局用名字與籌碼 @param {Builder} b @param {number} seat */
function profileOf(b, seat) {
  // 照劇本自己打（ui.video）也用劇本的玩家：幣是這一局開打前的，結算加上輸贏
  const p = /** @type {Record<string, any>|undefined} */ ((b.ui.replay ?? b.ui.video)?.players?.[seat]);
  const match = b.obs.match;
  if (p) return { name: String(p.name), title: String(p.title ?? ''), level: Number(p.level ?? 1), coins: Number(p.coins ?? 0), rating: Number(p.rating ?? 0), live: false };
  // 一般牌局：結算時這一局已經記進累計
  return { name: match.names[seat] ?? `座位${seat}`, title: '', level: 1, coins: match.startingChips + (match.scores[seat] ?? 0), rating: Number(b.ui.ratings?.[seat] ?? 0), live: true };
}

// ── 你的整排牌 ────────────────────────────────────────────────────────

/** 「自摸」大字之後你的整排牌（影片 98.8 秒：白 35、六萬 229、胡的 4 條 1000；每張 57×82） */
export const WIN_ROW = Object.freeze({ x: 35, y: 583, w: 57, h: 82, edge: 14, pitch: 57, gap: 23, winGap: 30 });

/**
 * 過場時推倒的整排（影片 100.8 秒：白 22、六萬 227、4 條 1065；第二局 11226 格：三萬 22、五條 1065）。
 * 整排撐滿 x 22–1127：組與組之間 gap、胡的那張前面 winGap，其餘平均分（第一局每張 63、第二局 64）。
 * 副露的頂緣 570；手牌依序往下錯開 drops（量自影片 101.5 秒），胡的那張往下 winDrop。
 */
const CUT_IN_ROW = Object.freeze({
  x: 22, right: 1127, y: 570, w: 62, h: 100, edge: 15, gap: 16, winGap: 19,
  drops: Object.freeze([9, 0, 12, 6, 12, 6, 12, 6, 12, 9, 0, 12, 6]), winDrop: 12,
});

/** 這一刻你的手牌要不要換成整排 @param {Record<string, any>} ui */
export function winRowActive(ui) {
  const w = ui.winSequence;
  if (!w) return false;
  // 別家自摸、還沒攤牌：你的手牌照常立著
  if (ui.winHandsCovered) return false;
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
 * 綠色「自摸」大字的動畫（影片第一局第 5857–5955 格逐格量每個字的外框，時間從 winText 開始算）：
 * 每個字一串 [秒, 中心 x, 中心 y, 字級, 不透明]，中間線性內插（字級用字高換算：楷書字高約 0.85 字級）。
 *   第一個字 0.1 秒起在左下淡入、往右上浮（0.27 秒到 (750,325)、字高 142），之後慢慢往下、稍微縮到 (758,382)；
 *   第二個字 0.26 秒起在第一個字的右下淡入，0.31–0.41 秒滑到右邊 (910,354)，之後往下到 (899,411)（比第一個字低 29 px）；
 *   （x 比量到的外框中心多 3、5 px：我們的楷書「自」比較窄、「摸」左邊比較長）
 *   「！」0.46 秒出現在 (993,393)，往右一彈到 (1012,381)，之後往下到 (1013,420)、慢慢縮小；
 *   1.43 秒起整組等速淡掉，1.625 秒（第 5949 格，推倒開始後 0.12 秒）沒了（扣掉同時變亮變暗的底，逐格算不透明：
 *   第 5938 格 0.90、5941 格 0.65、5944 格 0.36、5947 格 0.13、5949 格 0.04）。
 * 測試用的 index：0 = 兩個字還是直排、1 = 橫排、2 = 有「！」。
 */
export const WIN_WORD_MOTION = Object.freeze({
  chars: Object.freeze([
    Object.freeze([[0.097, 693, 420, 90, 0], [0.155, 703, 400, 130, 0.6], [0.189, 718, 376, 153, 1], [0.206, 728, 365, 155, 1], [0.239, 745, 339, 158, 1],
      [0.273, 753, 325, 168, 1], [0.306, 755, 332, 165, 1], [0.373, 755, 344, 161, 1], [0.474, 757, 361, 158, 1], [0.608, 761, 383, 149, 1], [0.641, 761, 382, 151, 1]]),
    Object.freeze([[0.256, 777, 455, 130, 0], [0.289, 790, 440, 140, 0.6], [0.306, 811, 426, 144, 1], [0.323, 821, 424, 150, 1], [0.34, 855, 393, 166, 1],
      [0.356, 869, 386, 168, 1], [0.39, 905, 358, 172, 1], [0.407, 915, 354, 172, 1], [0.474, 912, 362, 172, 1], [0.641, 908, 386, 158, 1], [0.809, 904, 407, 151, 1], [0.892, 904, 411, 151, 1]]),
    Object.freeze([[0.457, 985, 400, 156, 0], [0.474, 993, 393, 156, 1], [0.507, 1012, 381, 156, 1], [0.641, 1013, 393, 149, 1], [0.725, 1012, 401, 144, 1],
      [0.809, 1012, 407, 135, 1], [0.976, 1013, 420, 132, 1]]),
  ]),
  /** 第二個字滑到右邊（橫排，第 5872 格起）、「！」出現（第 5880 格起）：放在前一格與這一格之間 */
  rowAt: 0.331,
  bangAt: 0.465,
  fadeFrom: 1.43,
  fadeTo: 1.625,
});

/**
 * 一串關鍵格在 t 秒的值（t 在第一格之前回傳 null；最後一格之後停在最後一格）。
 * @param {ReadonlyArray<ReadonlyArray<number>>} keys @param {number} t
 */
function keyframeAt(keys, t) {
  if (t < keys[0][0]) return null;
  for (let i = 1; i < keys.length; i++) {
    const [t1] = keys[i];
    if (t < t1) {
      const a = keys[i - 1];
      const k = (t - a[0]) / (t1 - a[0]);
      return a.map((v, j) => v + (keys[i][j] - v) * k);
    }
  }
  return [...keys[keys.length - 1]];
}

/**
 * 你胡牌時的綠色大字（直排 → 橫排 → 加「！」→ 淡掉）。
 * @param {Builder} b @param {string} word @param {number} t 從 winText 開始算的秒數 @param {number} winner
 */
function winWordMotion(b, word, t, winner) {
  const M = WIN_WORD_MOTION;
  const fade = 1 - clamp01((t - M.fadeFrom) / (M.fadeTo - M.fadeFrom));
  if (fade <= 0) return;
  const index = t < M.rowAt ? 0 : t < M.bangAt ? 1 : 2;
  [...[...word].slice(0, 2), '!'].forEach((ch, i) => {
    const k = keyframeAt(M.chars[i], t);
    if (!k || !ch) return;
    const [, x, y, size, alpha] = k;
    const a = Math.round(alpha * fade * 1000) / 1000;
    if (a <= 0) return;
    const item = greenWord(b, Math.round(x * 10) / 10, Math.round(y * 10) / 10, ch, Math.round(size * 10) / 10, i === 0 ? { type: 'winText', label: word, area: 'win', seat: winner, index } : undefined);
    if (a < 1) item.alpha = a;
  });
}

/**
 * 胡的那張牌放到桌上時的一團煙（影片第一局第 5862–5881 格，時間從 winText 開始算）：
 * 一大團藍白的雲從牌的位置往左右散開，蓋住整排手牌和上方：0.21 秒時 x 320–919、0.31 秒時 x 159–1025、y 408–659，
 * 比底下亮 +58 → +33（量法：跟 5884 格相比變亮 20 以上的藍白像素，0.31 秒時約 11 萬像素）；
 * 0.32 秒起一塊一塊散掉，0.52 秒全部不見。手畫在煙上面。下面的數字是照逐格量的範圍、亮度擬合出來的。
 */
const PUFF = Object.freeze({
  from: 0.155, peak: 0.2, grow: 0.16, sink: 0.32, cx: 582, w0: 70, w1: 430, h0: 60, h1: 88, r0: 87, r1: 104, cy0: 572, cy1: 541,
  alpha: 0.2, strength: Object.freeze([[0.27, 0.7], [0.34, 0.6]]), fadeFrom: 0.32, fadeTo: 0.5, fadeFor: 0.02,
});

/** 煙的每一團：[左右（-1 左端、1 右端）, 上下（-1 上、1 下）, 大小, 濃淡, 第幾個散掉（0 最早、1 最晚）] */
const PUFF_BLOBS = Object.freeze([
  [0, 0, 1.15, 1, 0.1], [-0.3, 0.05, 1, 1, 0.5], [0.3, -0.05, 1, 1, 0.3],
  [-0.85, -0.45, 0.8, 0.85, 0.7], [-0.55, -0.5, 0.9, 0.9, 0.2], [-0.25, -0.5, 0.9, 0.9, 0.9], [0.05, -0.55, 0.9, 0.9, 0.4],
  [0.35, -0.5, 0.9, 0.9, 0.8], [0.65, -0.45, 0.85, 0.85, 0.15], [0.92, -0.4, 0.75, 0.8, 0.6],
  [-0.95, 0.4, 0.75, 0.8, 0.35], [-0.68, 0.45, 0.85, 0.85, 0.85], [-0.4, 0.45, 0.9, 0.9, 0.05], [-0.1, 0.5, 0.9, 0.9, 0.65],
  [0.2, 0.45, 0.9, 0.9, 0.25], [0.5, 0.45, 0.9, 0.9, 0.95], [0.78, 0.4, 0.85, 0.85, 0.45], [1, 0.35, 0.7, 0.75, 0.75],
  [-0.62, -1.15, 0.62, 0.75, 0.55], [-0.15, -1.25, 0.7, 0.8, 0], [0.3, -1.2, 0.62, 0.75, 1], [0.75, -1.05, 0.55, 0.7, 0.3],
].map((blob) => Object.freeze(blob)));

/** 煙的整體濃度（0–1）：0.155 秒冒出、0.2 秒最濃，之後慢慢變淡。 @param {number} t */
export function smokeStrength(t) {
  const P = PUFF;
  if (t < P.from) return 0;
  if (t < P.peak) return (t - P.from) / (P.peak - P.from);
  return polyline([[P.peak, 1], ...P.strength], t);
}

/**
 * 這一刻還在的每一團煙（純資料，測試也用）：[x, y, 半徑, 不透明度]。
 * @param {number} t 從 winText 開始算的秒數
 * @returns {[number, number, number, number][]}
 */
export function smokeBlobs(t) {
  const P = PUFF;
  if (t < P.from || t >= P.fadeTo + P.fadeFor) return [];
  const e = 1 - (1 - clamp01((t - P.from) / P.grow)) ** 2;
  const W = P.w0 + (P.w1 - P.w0) * e;
  const H = P.h0 + (P.h1 - P.h0) * e;
  const R = P.r0 + (P.r1 - P.r0) * e;
  const cy = P.cy0 + (P.cy1 - P.cy0) * clamp01((t - P.from) / P.sink);
  const S = P.alpha * smokeStrength(t);
  /** @type {[number, number, number, number][]} */
  const out = [];
  for (const [bx, by, size, k, order] of PUFF_BLOBS) {
    const gone = P.fadeFrom + (P.fadeTo - P.fadeFrom) * order;
    const life = t < gone ? 1 : clamp01(1 - (t - gone) / P.fadeFor);
    const a = Math.round(S * k * life * 1000) / 1000;
    if (a > 0) out.push([Math.round(P.cx + bx * W), Math.round(cy + by * H), Math.round(R * size), a]);
  }
  return out;
}

/** @param {Builder} b @param {number} t 從 winText 開始算的秒數 */
function smokePuff(b, t) {
  for (const [x, y, r, a] of smokeBlobs(t)) {
    const c = (/** @type {number} */ v) => Math.round(a * v * 1000) / 1000;
    b.push({
      type: 'circle', cx: x, cy: y, r,
      fill: { kind: 'radial', x0: x, y0: y, r0: 0, x1: x, y1: y, r1: r, stops: [[0, `rgba(232,240,255,${c(1)})`], [0.6, `rgba(215,228,248,${c(0.85)})`], [0.85, `rgba(185,202,232,${c(0.4)})`], [1, 'rgba(170,190,225,0)']] },
    });
  }
}

/**
 * 金色大字（過場的「自摸」「胡」）：粗黑體（影片是方正的粗黑體，不是毛筆字；定位後「自」連外框寬 83、高 105），上白下金、深棕外框。
 * @param {Builder} b @param {number} x @param {number} y @param {string} text @param {number} size @param {number} [alpha]
 */
function goldWord(b, x, y, text, size, alpha = 1) {
  const fill = { kind: 'linear', x0: 0, y0: y - size / 2, x1: 0, y1: y + size / 2, stops: [[0, '#fffbe6'], [0.45, '#ffe066'], [0.56, '#ffce05'], [1, '#e59a00']] };
  return b.text(x, y, text, { size, weight: 900, align: 'center', family: 'ui', color: fill, stroke: '#5a2d00', strokeWidth: Math.max(4, Math.round(size * 0.08)), alpha });
}

/** 牌型大字（影片「連莊」：白到粉紅再到桃紅，深紅描邊） @param {Builder} b @param {number} x @param {number} y @param {string} text @param {number} size @param {number} [alpha] */
function pinkWord(b, x, y, text, size, alpha = 1) {
  const fill = { kind: 'linear', x0: 0, y0: y - size / 2, x1: 0, y1: y + size / 2, stops: [[0, '#fff0f4'], [0.45, '#ff9ab4'], [0.6, '#ff5a86'], [1, '#d8184e']] };
  return b.text(x, y, text, { size, weight: 900, align: 'center', family: 'ui', color: fill, stroke: '#5a0018', strokeWidth: Math.max(4, Math.round(size * 0.08)), alpha });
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
 * 指尖朝上出現在桌面中間，逐格往下滑到你的手牌；第 21 格（0.352 秒）牌已經放在桌上，手張開、歪向左上，
 * 一邊往右移，0.754 秒停在牌的右邊；推倒前（TSUMO_FADE）淡掉。
 * [按下後幾秒, 掌心 x, 掌心 y, 角度]（掌心 = 框的中間往右 14.5、指尖往下 195；發光的牌在掌心左 43、上 160）
 */
const GRAB_PATH = Object.freeze(/** @type {Array<[number, number, number, number]>} */ ([
  [0.251, 621, 355, 0], [0.268, 621, 371, 0], [0.285, 622, 429, 0], [0.301, 622.5, 456, 0], [0.318, 623.5, 548, 0], [0.335, 623.5, 575, 0],
  [0.352, 639, 668, -0.05], [0.368, 641.5, 694, -0.08], [0.385, 657, 714, -0.12], [0.402, 660, 714, -0.15],
  // 放下牌後手張開、往右移（第 5860–5904 格每格膚色的框反推：0.452 秒 x 526–800、上緣 509，0.754 秒起停在 x 615–859、上緣 521–535）
  [0.419, 668, 676, -0.6], [0.435, 669, 668, -0.65], [0.452, 672, 652, -0.75], [0.502, 683, 646, -0.75], [0.553, 703, 650, -0.7],
  [0.603, 719, 656, -0.65], [0.653, 740, 666, -0.6], [0.703, 755, 670, -0.6], [0.754, 758, 674, -0.6], [0.854, 757, 676, -0.65],
  [1.005, 760, 684, -0.65], [1.156, 761, 685, -0.65],
]));
/** 手的大小與手腕長度（張開之後手腕伸出畫面） */
const GRAB_HAND = Object.freeze({ scale: 1.4, wrist: 110 });
/** 胡的那張放到桌上的時間（影片第 5855 格還捏在手上、第 5856 格已經在桌上） */
const GRAB_PLACE = 0.345;

/**
 * 你自摸時畫面變暗的程度（時間從 winText 開始算，跨過推倒那一格；影片第一局逐格量桌面亮度：沒變暗 157.6）：
 *   「自摸」大字時 0.71（亮度 48）；1.437 秒（第 5938 格）起畫面亮回來，1.529 秒（第 5943 格）只剩 0.31（亮度 108）；
 *   推倒（第 5942 格）之後 1.588 秒（第 5947 格）起再暗下去，1.730 秒（第 5955 格）到 0.91（亮度 15）。
 */
const TSUMO_DIM = Object.freeze([[0, 0.71], [1.437, 0.71], [1.529, 0.31], [1.588, 0.31], [1.73, 0.91]]);
/** 自摸那隻手淡掉（時間從 winText 開始算：第 5938 格起變淡，第 5947 格沒了） */
const TSUMO_FADE = Object.freeze({ from: 1.437, to: 1.588 });

/**
 * 自摸那隻手（推倒前淡掉）。
 * @param {Builder} b @param {number} age 按下自摸後幾秒 @param {number} textAge 從 winText 開始算的秒數
 */
function fadingGrabHand(b, age, textAge) {
  const a = 1 - clamp01((textAge - TSUMO_FADE.from) / (TSUMO_FADE.to - TSUMO_FADE.from));
  if (a <= 0) return;
  const from = b.items.length;
  grabHand(b, age);
  if (a < 1) for (const it of b.items.slice(from)) it.alpha = Math.round(a * 1000) / 1000;
}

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

/**
 * 綠光的弧：外緣、內緣兩個橢圓之間，從 from° 順時針畫到 to°（0° 朝右）。
 * @param {Builder} b @param {{cx:number, cy:number, rx:number, ry:number, ix:number, iy:number, irx:number, iry:number}} S
 * @param {number} from @param {number} to @param {any} gt
 */
function swirlArc(b, S, from, to, gt) {
  /** @type {number[][]} */
  const outer = [];
  /** @type {number[][]} */
  const inner = [];
  for (let deg = from; ; deg = Math.min(to, deg + 6)) {
    const a = (deg * Math.PI) / 180;
    outer.push([S.cx + S.rx * Math.cos(a), S.cy + S.ry * Math.sin(a)]);
    inner.push([S.ix + S.irx * Math.cos(a), S.iy + S.iry * Math.sin(a)]);
    if (deg >= to) break;
  }
  return b.push({ type: 'polygon', points: [...outer, ...inner.reverse()], fill: WIN_GREEN, gt });
}

/** 綠光或印章（畫在變暗之前） @param {Builder} b @param {number} age 按下自摸後幾秒 @param {string} word */
function winGlow(b, age, word) {
  if (age >= WIN_STAMP.to) return;
  if (age < WIN_STAMP.from) {
    const S = WIN_SWIRL;
    const to = S.to0 + (S.to - S.to0) * clamp01(age / S.grow);
    swirlArc(b, S, S.from, to, { type: 'winGlow', label: 'swirl', area: 'win', seat: null, index: 0 });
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

/**
 * 別家胡：贏家位置的綠圈與「胡」字（影片第二局對家胡，第 11082–11133 格逐格量）。
 * 綠圈跟自摸的綠光同一個形狀（右下留缺口）：0.084 秒出現，0.168 秒內尾端從 240° 長到 370°，之後不動；
 * 0.301 秒起圈裡的「胡」字放大出現（0.134 秒到全尺寸，連外框約 110×117、中心 (577,228)），
 * 0.938 秒（第 11134 格）跟綠圈一起消失。對家的位置量自影片；你與左右兩家還沒有影片可量，先放在各自的牌附近。
 */
export const RON_RING = Object.freeze({
  from: 0.084, grow: 0.168, wordAt: 0.301, wordGrow: 0.134, to: 0.938,
  spots: Object.freeze([
    { cx: 575, cy: 510, rx: 85, ry: 80, ix: 592, iy: 513, irx: 50, iry: 43, wx: 578, wy: 502, size: 112 },
    { cx: 905, cy: 330, rx: 86.5, ry: 76.5, ix: 922, iy: 343.5, irx: 60, iry: 46, wx: 908, wy: 322, size: 112 },
    { cx: 574.5, cy: 236.5, rx: 86.5, ry: 76.5, ix: 591.5, iy: 250, irx: 60, iry: 46, wx: 577, wy: 228, size: 112 },
    { cx: 245, cy: 330, rx: 86.5, ry: 76.5, ix: 262, iy: 343.5, irx: 60, iry: 46, wx: 248, wy: 322, size: 112 },
  ]),
});

/**
 * 別家胡時你的整排躺平之後（第 11128 格起）：畫面 0.021–0.219 秒轉暗到 0.08 倍（躺平的牌蓋在暗的上面、不變暗），
 * 0.56 秒（第 11162 格）起放射光與贏家的整排從底下浮現、躺平的牌淡掉，0.67 秒進過場。
 */
const RON_PUSH = Object.freeze({ dimFrom: 0.021, dimTo: 0.219, dim: 0.92, riseFrom: 0.56, riseTo: 0.67 });

/**
 * 自摸推倒的最後（影片第一局第 5975–5981 格，時間從推倒開始算）：橫幅出來前 0.1 秒，下方中間的光先亮起、
 * 贏家的整排浮起來，0.562–0.611 秒淡入到一半（整排牌面亮度 11 → 75，過場開始後才到 150；光是過場時的 0.4 倍），推倒的那排還在。
 */
export const TSUMO_RISE = Object.freeze({ from: 0.562, to: 0.611, row: 0.5, rays: 0.4 });

/**
 * 過場的時間（秒，從過場開始算）。兩局版面一樣，差在：
 *   tsumo（第一局）：橫幅、上下灰線與名字緞帶 0.075–0.26 秒一起淡入（第 5986–5997 格；之前只看得到巨大的金字與底下的桌面）；
 *     0.75–1.3 秒載入小圈，1.05 秒白光一閃之後贏家人物才出現，1.4 秒起粉紅光。
 *   ron（第二局）：橫幅 0.13–0.28 秒從右邊滑進來；贏家人物與名字緞帶 0.1 秒起淡入（0.43 秒全出來）、
 *     0.43–0.55 秒人物背後亮一下黃光、0.97 秒起一直有黃光；1.07、1.21 秒各白光一閃（0.1 秒、最亮 +0.36）；
 *     藍色光圈 0.33 秒起。
 *   金色大字的大小與殘影見 CUT_IN_WORD 與各局的 word。
 */
const CUT_IN = Object.freeze({
  tsumo: Object.freeze({
    bannerIn: null, bannerFade: [0.075, 0.26], avatarAt: 1.3, avatarFade: 0, ribbonFade: 0, spinner: [0.75, 1.3],
    flashes: [[1.05, 1.15, 0.3, false]], rings: [[0.45, 0.85], [1.3, Infinity]],
    glow: { color: '255,140,220', from: 1.4, burst: null },
    word: Object.freeze({ size: 104, y: 415, s0: 900, t1: 0.31, s1: 390, end: 0.453, echo: [0.435, 0.27] }),
  }),
  ron: Object.freeze({
    bannerIn: [0.13, 0.28], bannerFade: null, avatarAt: 0.1, avatarFade: 0.33, ribbonFade: 0.15, spinner: null,
    flashes: [[1.072, 1.172, 0.36, true], [1.206, 1.306, 0.36, true]], rings: [[0.33, Infinity]],
    glow: { color: '255,214,80', from: 0.97, burst: [0.43, 0.55] },
    word: Object.freeze({ size: 127, y: 401, s0: 1670, t1: 0.27, s1: 695, end: 0.471, echo: [0.478, 0.33] }),
  }),
});

/**
 * 過場的金色大字（兩局逐格量，各局的 word）：字的中心一直在定位處（x 667，y 是 word.y），分兩段縮：
 *   0–t1 秒從字級 s0 慢慢（等速）縮到 s1，t1–end 秒照平方曲線縮到定位字級 size；
 *   第一局「自摸」（「自」連外框的高約 0.96 字級）：第 5983 格約 900、5994 格約 560、6000 格約 390、6002 格 275、6004 格 189、6006 格約 130，定位 104；
 *   第二局「胡」（連外框的寬約 0.94 字級）：第 11185 格字框寬 533、11187 格 385、11189 格 272、11191 格 178、11193 格 140，定位 116×117、中心 (665,402)（字級 127）。
 * 一開始只有 0.4 不透明（看得到底下的人物與牌，經過的牌被染黃），0.17–0.33 秒等速變成不透明。
 * 兩個字的字距是字級的 pitch 倍：定位時 1.04，縮的時候拉開到約 1.3（第 6002 格兩字中心 500 與 847、6004 格 556 與 788），
 *   巨大時約 1.15（第 5983 格「自」的右邊一豎在 430–540、「摸」的提手旁一豎在 940–1020）。
 * 落定時（word.echo：開始、秒數）一個白色殘影從原大放大到兩倍、同時淡掉（第一局第 6008–6023 格、第二局第 11196–11215 格）。
 */
const CUT_IN_WORD = Object.freeze({ x: 667, alpha: 0.4, from: 0.17, to: 0.33, echoAlpha: 0.6, echoGrow: 1.05 });

/** 兩個字的字距（字級的倍數）：定位 1.04、縮的時候 1.3、巨大時 1.15 @param {number} size @param {number} final */
function wordPitch(size, final) {
  return 1.04 + 0.26 * clamp01((size - final) / 75) - 0.15 * clamp01((size - 300) / 300);
}

/**
 * 過場金色大字在 t 秒的字級。
 * @param {{size:number, s0:number, t1:number, s1:number, end:number}} W @param {number} t
 */
export function cutInWordSize(W, t) {
  if (t < W.t1) return W.s0 + (W.s1 - W.s0) * clamp01(t / W.t1);
  const u = clamp01((W.end - t) / (W.end - W.t1));
  return W.size + (W.s1 - W.size) * u * u;
}

/**
 * 別家胡：贏家位置的綠圈與「胡」字（畫在變暗之前）。
 * @param {Builder} b @param {number} age 胡牌後幾秒 @param {string} word @param {number} seat 贏家
 */
function ronRing(b, age, word, seat) {
  const R = RON_RING;
  if (age < R.from || age >= R.to) return;
  const S = R.spots[b.positionOf(seat)] ?? R.spots[L.POSITION.TOP];
  const to = 240 + 130 * clamp01((age - R.from) / R.grow);
  swirlArc(b, S, 80, to, { type: 'winGlow', label: 'ring', area: 'win', seat, index: 0 });
  if (age < R.wordAt) return;
  const k = clamp01((age - R.wordAt) / R.wordGrow);
  const size = Math.round(S.size * (0.55 + 0.45 * k) * 10) / 10;
  const fill = { kind: 'linear', x0: 0, y0: S.wy - size / 2, x1: 0, y1: S.wy + size / 2, stops: [[0, '#f8ffe8'], [0.45, '#e2fa96'], [1, '#97de36']] };
  const item = b.text(S.wx, S.wy, word, { size, weight: 900, align: 'center', family: 'tile', color: fill, stroke: '#0c3a10', strokeWidth: Math.round(size * 0.1), alpha: Math.min(1, 0.4 + k) });
  item.gt = { type: 'winText', label: word, area: 'win', seat, index: 0 };
}

/**
 * 推倒的整排：躺平的牌，上半是牌背、下半是牌面那一側（影片兩局都是 17 張、從 x 45 起）。
 * @param {Builder} b @param {number} seat @param {number} [alpha]
 */
function pushBand(b, seat, alpha = 1) {
  const n = 17;
  const pitch = 1060 / n;
  const T = THEME.tile;
  for (let i = 0; i < n; i++) {
    const item = b.push({
      type: 'roundRect', x: 45 + i * pitch, y: 631, w: pitch - 1.5, h: 30, r: 4,
      fill: { kind: 'linear', x0: 0, y0: 631, x1: 0, y1: 661, stops: [[0, T.backLight], [0.46, T.back], [0.5, T.face], [1, T.faceShade]] },
      stroke: 'rgba(20,30,40,0.55)', lineWidth: 1,
      ...(i === 0 ? { gt: { type: 'pushRow', label: String(n), area: 'win', seat, index: 0 } } : {}),
    });
    if (alpha < 1) item.alpha = Math.round(alpha * 1000) / 1000;
  }
}

/** 從下方中間放射的光 @param {Builder} b @param {number} alpha */
function cutInRays(b, alpha) {
  const a = Math.round(alpha * 1000) / 1000;
  for (let i = 0; a > 0 && i < 9; i++) {
    const r = -Math.PI * (0.18 + 0.08 * i);
    const a0 = r - 0.025;
    const a1 = r + 0.025;
    b.push({ type: 'polygon', points: [[575, 700], [575 + Math.cos(a0) * 260, 700 + Math.sin(a0) * 260], [575 + Math.cos(a1) * 260, 700 + Math.sin(a1) * 260]], fill: `rgba(255,255,255,${a})` });
  }
}

/**
 * 過場的金色大字（時間與大小見 CUT_IN_WORD）。
 * @param {Builder} b @param {typeof CUT_IN.tsumo} C @param {string} big @param {number} t 過場開始後幾秒 @param {number} winner
 */
function cutInWord(b, C, big, t, winner, featured = false) {
  const W = CUT_IN_WORD;
  const D = C.word;
  const size = Math.round(cutInWordSize(D, t) * 10) / 10;
  const u = clamp01((t - W.from) / (W.to - W.from));
  const alpha = Math.round((W.alpha + (1 - W.alpha) * u) * 1000) / 1000;
  const chars = [...big];
  const place = (/** @type {number} */ i, /** @type {number} */ pitch) => [W.x + (i - (chars.length - 1) / 2) * pitch, D.y];
  chars.forEach((ch, i) => {
    const [x, y] = place(i, size * wordPitch(size, D.size));
    const item = featured ? pinkWord(b, x, y, ch, size, alpha) : goldWord(b, x, y, ch, size, alpha);
    if (i === 0) item.gt = { type: 'cutInText', label: big, area: 'win', seat: winner, index: 0 };
  });
  const [e0, e1] = D.echo;
  if (t < e0 || t >= e0 + e1) return;
  const e = (t - e0) / e1;
  const grow = 1 + W.echoGrow * e;
  const echoSize = Math.round(D.size * grow * 10) / 10;
  chars.forEach((ch, i) => {
    const [x, y] = place(i, D.size * 1.04 * grow);
    b.text(x, y, ch, { size: echoSize, weight: 900, align: 'center', family: 'ui', color: '#ffffff', stroke: '#8a8a8a', strokeWidth: Math.max(4, Math.round(echoSize * 0.08)), alpha: Math.round(W.echoAlpha * (1 - e) * 1000) / 1000 });
  });
}

/**
 * 過場時贏家推倒的整排：副露排齊，手牌一張高一張低；整排撐滿 x 22–1127（兩局逐格量：第一局有一組副露，
 * 每張間距 63；第二局沒有副露，每張間距 64），出現時往上移 3 px 定位。
 * @param {Builder} b @param {HandResult} result @param {number} seat @param {number} settle @param {number} [alpha]
 */
function cutInRow(b, result, seat, settle, alpha = 1) {
  const set = revealedSet(result, seat);
  if (!set) return;
  const G = CUT_IN_ROW;
  const n = set.melds.length * 3 + set.concealed.length + (set.win != null ? 1 : 0);
  const gaps = set.melds.length * G.gap + (set.win != null ? G.winGap : 0);
  const pitch = (G.right - G.x - G.w - gaps) / Math.max(1, n - 1);
  let k = 0;
  rowSlots(set, { pitch, gap: G.gap, winGap: G.winGap }).forEach((s, i) => {
    const drop = s.group === 'meld' ? 0 : s.group === 'win' ? G.winDrop : G.drops[k++ % G.drops.length];
    const item = b.tile({ x: G.x + s.at, y: G.y + drop + settle - (s.raised ? 16 : 0), w: G.w, h: G.h }, s.id, 'flat', { edge: G.edge, area: 'cutInRow', seat, index: i });
    if (alpha < 1) item.alpha = Math.round(alpha * 1000) / 1000;
  });
}

/** @param {Builder} b */
export function winOverlay(b) {
  const w = b.ui.winSequence;
  const result = b.obs.result;
  if (!w || !result || result.type !== 'win') return;
  if (w.stage === 'table') {
    // 一般牌局結算面板按了「牌桌看牌」：牌桌照胡牌那一刻，左上一個「返回」回結算面板（跟全開看牌的返回同一個位置）
    b.push({ type: 'roundRect', x: 14, y: 12, w: 44, h: 40, r: 6, fill: goldButton(12, 52), stroke: '#fff3c4', lineWidth: 1.2, gt: { type: 'button', label: '返回', area: 'table', seat: null, index: 0, enabled: true } });
    b.push({ type: 'arc', cx: 37, cy: 34, r: 10, start: -Math.PI * 0.95, end: Math.PI * 0.55, stroke: '#7a4a00', lineWidth: 4 });
    b.push({ type: 'triangle', cx: 25, cy: 27, size: 10, dir: 'left', fill: '#7a4a00' });
    b.hit({ shape: 'rect', x: 14, y: 12, w: 44, h: 40 }, { kind: 'settlementView', view: 'list' });
    return;
  }
  const word = winWord(result);
  const t = w.stageAge ?? 0;
  const winner = /** @type {number} */ (result.winner);
  const ron = w.kind === 'ron';
  // 胡牌後幾秒（winGrab 從 0 起算）
  const age = w.age ?? (w.stage === 'winGrab' ? t : t + 0.28);
  if (w.stage === 'winShow') {
    // 別家胡：四家攤牌，贏家位置繞一圈綠光、出「胡」字（畫面不變暗）
    ronRing(b, age, stampWord(result), winner);
    return;
  }
  if (w.stage === 'winGrab') {
    winGlow(b, age, word);
    dim(b, WIN_DIM.winText * clamp01(t / 0.2));
    grabHand(b, age);
    return;
  }
  if (w.stage === 'winText') {
    winGlow(b, age, word);
    dim(b, polyline(TSUMO_DIM, t));
    smokePuff(b, t);
    // 胡的那張牌放到桌上（剛放下時發白光）
    if (result.tile != null && age >= GRAB_PLACE) {
      const glow = t < 0.45;
      b.tile({ x: 541, y: glow ? 535 : 541, w: 66, h: 93 }, result.tile, 'flat', { edge: 13, area: 'win', seat: winner, index: 0 });
      if (glow) b.push({ type: 'roundRect', x: 541, y: 535, w: 66, h: 93, r: 7, fill: 'rgba(255,255,255,0.7)', shadow: { color: 'rgba(210,240,255,0.95)', blur: 26, x: 0, y: 0 } });
    }
    fadingGrabHand(b, age, t);
    winWordMotion(b, word, t, winner);
    return;
  }
  const viewer = b.viewer < 0 ? 0 : b.viewer;
  if (w.stage === 'winPush' && ron) {
    // 別家胡：綠圈與「胡」字留到 0.938 秒（跟著變暗），你的整排躺平、蓋在暗的上面；最後贏家的整排浮現
    ronRing(b, age, stampWord(result), winner);
    const P = RON_PUSH;
    dim(b, P.dim * clamp01((t - P.dimFrom) / (P.dimTo - P.dimFrom)));
    const rise = clamp01((t - P.riseFrom) / (P.riseTo - P.riseFrom));
    if (rise < 1) pushBand(b, viewer, 1 - rise);
    if (rise > 0) {
      cutInRays(b, 0.22 * rise);
      cutInRow(b, result, winner, 3, rise);
    }
    disclaimer(b);
    return;
  }
  if (w.stage === 'winPush') {
    // 從 winText 開始算的秒數：變暗、綠色大字與手的淡出都跨過推倒那一格
    const textAge = (w.age ?? 0) - (w.starts?.winText ?? 0.28);
    dim(b, polyline(TSUMO_DIM, textAge));
    winWordMotion(b, word, textAge, winner);
    // 整排牌被推倒：躺平的牌，上半是牌背、下半是牌面那一側；左右兩隻手把牌推倒
    pushBand(b, viewer);
    // 橫幅出來前：光先亮起、贏家的整排浮起來淡入到一半
    const R = TSUMO_RISE;
    const rise = clamp01((t - R.from) / (R.to - R.from));
    if (rise > 0) {
      cutInRays(b, 0.22 * R.rays * rise);
      cutInRow(b, result, winner, 3, R.row * rise);
    }
    fadingGrabHand(b, age, textAge);
    cartoonHand(b, { x: -22, y: 668, angle: Math.PI / 2, scale: 0.85 });
    cartoonHand(b, { x: L.WIDTH + 22, y: 652, angle: -Math.PI / 2, scale: 0.85, flip: true });
    disclaimer(b);
    return;
  }
  if (w.stage === 'winCutIn') {
    const C = ron ? CUT_IN.ron : CUT_IN.tsumo;
    const { word: big, featured } = cutInWordOf(result, b.obs);
    const fw = CUT_IN_FIREWORKS.words.includes(big);
    dim(b, WIN_DIM.winCutIn);
    if (fw) fireworks(b, t);
    // 從下方中間放射的光（影片第一局 100.2–101.0、第二局從推牌最後就開始，0.6 秒起淡掉）
    cutInRays(b, 0.22 * (1 - clamp01((t - 0.6) / 0.2)));
    // 綠色橫幅與上下兩條灰線（別家胡時從右邊滑進來，自摸時淡入）
    const slide = C.bannerIn ? Math.round(L.WIDTH * (1 - clamp01((t - C.bannerIn[0]) / (C.bannerIn[1] - C.bannerIn[0])))) : 0;
    const shown = C.bannerFade ? clamp01((t - C.bannerFade[0]) / (C.bannerFade[1] - C.bannerFade[0])) : 1;
    if (!fw && slide < L.WIDTH && shown > 0) {
      const from = b.items.length;
      b.push({ type: 'rect', x: slide, y: 286, w: L.WIDTH, h: 10, fill: 'rgba(140,140,140,0.8)' });
      b.push({ type: 'rect', x: slide, y: 484, w: L.WIDTH, h: 9, fill: 'rgba(140,140,140,0.8)' });
      b.push({
        type: 'rect', x: slide, y: 308, w: L.WIDTH, h: 164,
        fill: { kind: 'linear', x0: 0, y0: 308, x1: 0, y1: 472, stops: [[0, '#6f8a65'], [0.06, '#a4e17d'], [0.14, '#c8ebad'], [0.5, '#eef8e4'], [0.86, '#c8ebad'], [0.94, '#a4d585'], [1, '#676d5e']] },
        gt: { type: 'banner', label: big, area: 'win', seat: winner, index: 0 },
      });
      if (shown < 1) for (const it of b.items.slice(from)) it.alpha = Math.round(shown * 1000) / 1000;
    }
    // 橫幅中間的藍色光圈
    if (!fw && C.rings.some(([from, to]) => t >= from && t < to)) {
      b.push({ type: 'ellipse', cx: 690, cy: 412, rx: 305, ry: 54, fill: 'rgba(96,108,255,0.2)' });
      b.push({ type: 'ellipse', cx: 690, cy: 412, rx: 262, ry: 40, fill: 'rgba(130,145,255,0.22)', stroke: 'rgba(180,192,255,0.8)', lineWidth: 5 });
    }
    if (!fw) beast(b, beastKindOf(winner), t, winner);
    // 贏家的人物：自摸是白光一閃之後才出現，別家胡一開始就淡入；背後的光（第一局粉紅、第二局黃色）
    const p = profileOf(b, winner);
    if (t >= C.avatarAt) {
      const G = C.glow;
      const burst = G.burst && t >= G.burst[0] && t < G.burst[1] ? 1 - Math.abs((t - (G.burst[0] + G.burst[1]) / 2) / ((G.burst[1] - G.burst[0]) / 2)) : 0;
      const glow = Math.max(t >= G.from ? 0.55 : 0, burst * 0.85);
      if (glow > 0) b.push({ type: 'circle', cx: 215, cy: 195, r: 155, fill: { kind: 'radial', x0: 215, y0: 195, r0: 20, x1: 215, y1: 195, r1: 155, stops: [[0, `rgba(${G.color},${Math.round(glow * 100) / 100})`], [1, `rgba(${G.color},0)`]] } });
      const look = lookOf(b.ui, winner);
      const art = b.push({ type: 'avatar', kind: look.avatar, outfit: look.outfit, cx: 215, cy: 205, r: 105, mood: 'happy', active: false, facing: 0, gt: { type: 'winnerArt', label: p.name, area: 'win', seat: winner, index: 0 } });
      const fade = C.avatarFade > 0 ? clamp01((t - C.avatarAt) / C.avatarFade) : 1;
      if (fade < 1) art.alpha = Math.round(fade * 1000) / 1000;
    }
    // 名字緞帶（別家胡時跟人物一起淡入，自摸時跟橫幅一起淡入）
    const ribbon = C.bannerFade ? shown : C.ribbonFade > 0 ? clamp01((t - C.avatarAt + 0.02) / C.ribbonFade) : 1;
    if (ribbon > 0) {
      const from = b.items.length;
      b.push({ type: 'polygon', points: [[8, 350], [66, 350], [66, 420], [8, 420], [28, 385]], fill: '#7a0006', stroke: '#e8b84a', lineWidth: 2 });
      b.push({ type: 'polygon', points: [[397, 350], [339, 350], [339, 420], [397, 420], [377, 385]], fill: '#7a0006', stroke: '#e8b84a', lineWidth: 2 });
      b.push({
        type: 'roundRect', x: 38, y: 362, w: 325, h: 88, r: 8,
        fill: { kind: 'linear', x0: 0, y0: 362, x1: 0, y1: 450, stops: [[0, '#d0161c'], [1, '#7e000a']] }, stroke: '#ffd86a', lineWidth: 3,
        gt: { type: 'ribbon', label: p.name, area: 'win', seat: winner, index: 0 },
      });
      b.text(201, 397, p.name, { size: 22, weight: 'bold', align: 'center', color: '#ffffff' });
      if (p.title) b.text(201, 431, p.title, { size: 19, weight: 'bold', align: 'center', color: '#ffd84a' });
      if (ribbon < 1) for (const it of b.items.slice(from)) it.alpha = Math.round(ribbon * 1000) / 1000;
    }
    // 推倒後贏家的整排（影片第一局 100.6–102.75 秒整排不動），出現時往上移 3 px 定位
    cutInRow(b, result, winner, ron ? 0 : 3 * (1 - clamp01(t / 0.4)));
    disclaimer(b);
    // 金色大字疊在整排牌上面（影片巨大字經過的牌被染黃、筆畫壓過牌）
    if (fw) fireworksWord(b, big, t, winner);
    else cutInWord(b, C, big, t, winner, featured);
    // 載入中的小圈（第一局 100.95–101.45）
    if (C.spinner && t >= C.spinner[0] && t < C.spinner[1]) {
      for (let i = 0; i < 10; i++) {
        const a = Math.PI * 2 * (i / 12) + t * 6;
        b.push({ type: 'circle', cx: 204 + Math.cos(a) * 30, cy: 278 + Math.sin(a) * 30, r: 2.5 + i * 0.45, fill: '#ffffff' });
      }
    }
    // 白光一閃（第一局 101.25–101.35 一次；第二局 1.07、1.21 秒兩次，亮起又暗下）
    C.flashes.forEach(([from, to, peak, ramp], i) => {
      if (t < from || t >= to) return;
      const a = ramp ? peak * (1 - Math.abs((t - (from + to) / 2) / ((to - from) / 2))) : peak;
      b.push({ type: 'rect', x: 0, y: 0, w: L.WIDTH, h: L.HEIGHT, fill: `rgba(255,255,255,${Math.round(a * 1000) / 1000})`, gt: { type: 'flash', label: '白光', area: 'win', seat: null, index: i } });
    });
  }
}

// ── 結算面板 ──────────────────────────────────────────────────────────

/**
 * 結算台數的排列（參考影片歸納）：台數多的先列（第九局花牌 2 台、第十一局莊家連一 3 台都排第一），
 * 同台數照這個順序：白板 < 聽牌 < 自摸 < 花牌 < 莊家 < 門清，莊家 < 青發，紅中 < 門清（第十五局）；「東風牌」這類風牌跟白板同一級（第九局）；單吊 < 東風牌 < 莊家（第十九局）。
 * 沒看過的台（例如邊張）照計分程式的順序排在後面。
 */
/** 全開看牌時你的牌河一排幾張 */
export const REVEAL_BOTTOM_RIVER_COLS = 10;

export const SETTLEMENT_ORDER = Object.freeze(['槓上開花', '單吊', '白板', '聽牌', '自摸', '花牌', '莊家', '連莊', '紅中', '門清', '青發']);

/**
 * 結算面板的台數明細與總台數：計分項目照影片排列；莊家有付或有胡時列出莊家台（影片閒家自摸也列莊家 1 台）。
 * 連莊的「連 N 拉 N」不另列，跟莊家台合成一列（影片第四局你連 1 放槍：只有一列「莊家 3台」）。
 * @param {HandResult} result
 * @returns {{rows: Array<{name:string, tai:number}>, total:number}}
 */
export function settlementRows(result) {
  const rows = (result.items ?? []).map((i) => ({ name: i.name, tai: i.tai }));
  const dealerTai = result.dealerTai ?? 0;
  const involved = (result.payments ?? []).some((p) => p.tai > (result.tai ?? 0));
  if (dealerTai > 0 && involved) rows.push({ name: '莊家', tai: dealerTai });
  const rank = (/** @type {string} */ name) => {
    const i = SETTLEMENT_ORDER.indexOf(name.endsWith('風牌') ? '白板' : name);
    return i >= 0 ? i : SETTLEMENT_ORDER.length;
  };
  const ordered = rows.map((r, i) => ({ r, i }))
    .sort((a, b) => b.r.tai - a.r.tai || rank(a.r.name) - rank(b.r.name) || a.i - b.i).map((x) => x.r);
  return { rows: ordered, total: ordered.reduce((s, r) => s + r.tai, 0) };
}

/** 卡片上方的「上家／對家／下家」（相對於你） */
const SEAT_WORDS = Object.freeze(['自己', '下家', '對家', '上家']);

/**
 * 你放槍時結算面板上你的戰力往下數：面板出現那一格算第 0 格，「0」兩格之後在這些格各減 1，共 -9
 * （影片第四局第 23587–23617 格逐格讀：567 → 558，下面一行 0、-1 … -9）。
 */
const RATING_LOSS_STEPS = Object.freeze([2, 7, 10, 13, 17, 20, 24, 27, 30]);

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

/**
 * 「自摸／胡牌／放槍」圓章：細圓環（贏家金色、放槍綠色）裡兩個字，第一個字在左上、第二個字在右下，
 * 字比圓環大、超出去（量自影片：第一局結算 (52.5,132.5)、第二局結算與全開看牌，半徑約 25）。
 * @param {Builder} b @param {number} cx @param {number} cy @param {string} word @param {boolean} won @param {any} [gt]
 */
function ringBadge(b, cx, cy, word, won, gt) {
  const ring = won ? '#f0b42a' : '#6fd04e';
  b.push({
    type: 'circle', cx, cy, r: 25, fill: won ? 'rgba(90,50,0,0.25)' : 'rgba(10,60,20,0.25)', stroke: ring, lineWidth: 3,
    gt: gt ?? { type: 'badge', label: word, area: 'settlement', seat: null, index: 0 },
  });
  b.push({ type: 'circle', cx, cy, r: 20, stroke: won ? 'rgba(255,214,110,0.55)' : 'rgba(170,240,140,0.55)', lineWidth: 1.5 });
  const stops = won ? [[0, '#fff8d0'], [0.5, '#ffd84a'], [1, '#e48a00']] : [[0, '#f2ffd2'], [0.5, '#b8ef6c'], [1, '#4eae28']];
  const glyph = (/** @type {number} */ x, /** @type {number} */ y, /** @type {string} */ ch) => b.text(x, y, ch, {
    size: 27, weight: 900, align: 'center', family: 'tile',
    color: { kind: 'linear', x0: 0, y0: y - 13, x1: 0, y1: y + 13, stops }, stroke: won ? '#4a2400' : '#123a0a', strokeWidth: 4,
  });
  glyph(cx - 15, cy - 8, word[0] ?? '');
  glyph(cx + 14, cy + 11, word[1] ?? '');
}

/**
 * 小卡片的底：白底，上緣一層淡灰往下變白，中下方一條淡灰的地平線（量自影片第二局第 11330 格的下家卡片，兩局一樣）。
 * @param {{y:number,h:number}} r
 */
const cardFloor = (r) => ({
  kind: 'linear', x0: 0, y0: r.y, x1: 0, y1: r.y + r.h,
  stops: [[0, '#e6e6e6'], [0.06, '#ededed'], [0.11, '#f3f3f3'], [0.16, '#f8f8f8'], [0.21, '#fefefe'], [0.25, '#ffffff'], [0.54, '#fefefe'], [0.575, '#eeeeee'], [0.64, '#f0f0f0'], [0.69, '#f8f8f8'], [0.74, '#fefefe'], [0.98, '#fcfcfc'], [1, '#f8f8f8']],
});

/**
 * 輸家（放槍，或被自摸的三家）卡片頭頂的烏雲：深紫色的柔和橢圓加六條直線，畫在人物後面。
 * 兩局一樣（量自影片第 6150、11337 格起）：出現那一格最暗（八成），0.08 秒內退到兩成，再慢慢加深，1 秒後到底。
 * 位置以 185×248 的小卡片量，其他大小的卡片照比例。
 */
export const GLOOM = Object.freeze({
  /** 面板出現後幾秒冒出來（第一局面板第 6134 格、烏雲第 6150 格；第二局面板第 11323 格、烏雲第 11337 格） */
  at: Object.freeze({ tsumo: 0.268, ron: 0.2345 }),
  /** 出現後的深淺（0–1）：[秒, 深淺]。flash：上家（兩局一樣）、對家；ramp：下家（第一局第 6150–6166 格） */
  styles: Object.freeze({
    flash: Object.freeze([[0, 0.83], [0.084, 0.19], [0.27, 0.55], [1, 1]]),
    ramp: Object.freeze([[0, 0.03], [0.268, 1]]),
  }),
  cx: 88, cy: 65, r: 97, squash: 0.7, alpha: 0.78, ink: 0.7,
  /**
   * 直線：[x, y0, y1]（相對卡片左上角）。影片的人物頭小，線在頭兩側（y 55–95）；
   * 本沙盒的頭像頭大、會整個擋住，所以線往上移到頭頂上方，下端藏在頭後面
   */
  lines: Object.freeze([[44, 30, 64], [56, 22, 64], [68, 26, 64], [117, 24, 64], [129, 20, 64], [141, 30, 64]]),
});

/**
 * @param {readonly (readonly number[])[]} keys @param {number} t
 * @returns {number} 依 [t, 值] 折線插值；超過最後一點取最後的值
 */
function polyline(keys, t) {
  for (let i = 1; i < keys.length; i++) {
    if (t < keys[i][0]) {
      const [t0, v0] = keys[i - 1];
      const [t1, v1] = keys[i];
      return v0 + (v1 - v0) * (t - t0) / (t1 - t0);
    }
  }
  return keys[keys.length - 1][1];
}

/**
 * @param {Builder} b @param {{x:number,y:number,w:number,h:number}} r @param {number} t 烏雲出現後幾秒
 * @param {{style:string, dy:number, k:number, w:number}} [look] 這個座位的烏雲（SEAT_LOOKS 的 gloom）
 */
function gloom(b, r, t, look = { style: 'flash', dy: 0, k: 1, w: 1 }) {
  if (!(t >= 0)) return;
  const G = GLOOM;
  const s = polyline(G.styles[/** @type {'flash'|'ramp'} */ (look.style)] ?? G.styles.flash, t) * look.k;
  const sx = r.w / 185;
  const sy = r.h / 248;
  const cx = r.x + G.cx * sx;
  const cy = r.y + (G.cy + look.dy) * sy;
  const R = G.r * sx * look.w;
  const a = (/** @type {number} */ k) => `rgba(20,5,40,${Math.round(G.alpha * s * k * 1000) / 1000})`;
  b.push({
    type: 'circle', cx, cy, r: R, squashY: { cy, k: G.squash * sy / (sx * look.w) }, clip: { x: r.x, y: r.y, w: r.w, h: r.h },
    fill: { kind: 'radial', x0: cx, y0: cy, r0: 0, x1: cx, y1: cy, r1: R, stops: [[0, a(1)], [0.5, a(0.92)], [0.64, a(0.62)], [0.79, a(0.33)], [0.91, a(0.1)], [1, a(0)]] },
  });
  const ink = `rgba(15,8,25,${Math.round(G.ink * s * 1000) / 1000})`;
  for (const [x, y0, y1] of G.lines) b.push({ type: 'line', x1: r.x + x * sx, y1: r.y + y0 * sy, x2: r.x + x * sx, y2: r.y + y1 * sy, stroke: ink, lineWidth: 3, lineCap: 'round' });
}

/**
 * 別家胡時贏家卡片的光（第二局逐格量）：
 *   輸家烏雲冒出來那一格，整張卡片閃一下帶放射線的黃光，5 格（0.084 秒）內退掉；
 *   幣快飛到時（0.687–0.904 秒）人物周圍亮起一圈淡黃光暈，之後一直亮著。
 */
export const WINNER_GLOW = Object.freeze({ flashAt: 0.2345, flashDur: 0.084, from: 0.687, to: 0.904, halo: 0.45, rays: 16 });

/** @param {Builder} b @param {{x:number,y:number,w:number,h:number}} r @param {number} sa 結算面板出現後幾秒 */
function winnerGlow(b, r, sa) {
  const W = WINNER_GLOW;
  const clip = { x: r.x, y: r.y, w: r.w, h: r.h };
  const u = clamp01((sa - W.from) / (W.to - W.from));
  const g = u * u * (3 - 2 * u);
  if (g > 0) {
    // 光暈中心在人物腰部，上緣角落只剩一點（影片卡片兩側藍色掉約 50、上角約 8）
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h * 0.56;
    const R = r.w * 0.65;
    const a = (/** @type {number} */ k) => `rgba(255,250,100,${Math.round(W.halo * g * k * 1000) / 1000})`;
    b.push({
      type: 'circle', cx, cy, r: R, squashY: { cy, k: (r.h * 0.56) / R }, clip,
      fill: { kind: 'radial', x0: cx, y0: cy, r0: 0, x1: cx, y1: cy, r1: R, stops: [[0, a(1)], [0.55, a(0.93)], [0.8, a(0.45)], [1, a(0)]] },
    });
  }
  const f = sa >= W.flashAt ? 1 - (sa - W.flashAt) / W.flashDur : 0;
  if (f > 0) {
    const cx = r.x + r.w * 0.45;
    const cy = r.y + r.h * 0.5;
    const R = 118;
    const a = (/** @type {number} */ k) => `rgba(255,236,80,${Math.round(f * k * 1000) / 1000})`;
    b.push({ type: 'circle', cx, cy, r: R, clip, fill: { kind: 'radial', x0: cx, y0: cy, r0: 0, x1: cx, y1: cy, r1: R, stops: [[0, a(0.95)], [0.6, a(0.85)], [0.8, a(0.6)], [0.9, a(0.3)], [1, a(0)]] } });
    for (let i = 0; i < W.rays; i++) {
      const th = (i / W.rays) * Math.PI * 2 + 0.1;
      const p = (/** @type {number} */ d, /** @type {number} */ dt) => [cx + Math.cos(th + dt) * d, cy + Math.sin(th + dt) * d];
      b.push({ type: 'polygon', points: [p(20, 0), p(R, -0.06), p(R, 0.06)], fill: `rgba(255,255,225,${Math.round(0.6 * f * 1000) / 1000})`, clip });
    }
  }
}

/**
 * 輸家的幣（量自影片），每枚飛到贏家卡片中間就消失：
 *   自摸（第一局第 6138–6207 格）：面板出現 0.067 秒後三家胸前各冒出一枚，0.58 秒起各排成六枚一串
 *   加速飛向贏家（0.45 秒飛到，一枚晚 0.035 秒）；
 *   別家胡（第二局第 11327–11394 格）：0.067 秒後放槍家左手邊冒出一枚、稍微往左下移，0.343 秒起六枚一串
 *   加速飛向贏家卡片中間（0.704 秒飛到，一枚晚 0.03 秒）。
 *   from → to：冒出來的位置移到起飛的位置（卡片寬、高的比例；小卡片 185×248 上量的）。
 *   path：位置 = 起點 + (終點 − 起點) ×（linear·u + (1 − linear)·u²），u = 起飛後的時間 ÷ dur。
 */
export const COIN_FLY = Object.freeze({
  tsumo: Object.freeze({ appear: 0.067, grow: 0.15, from: Object.freeze([0.5, 0.4879]), to: Object.freeze([0.5, 0.4879]), settle: 1, fly: 0.58, dur: 0.45, gap: 0.035, count: 6, rise: 28, linear: 0 }),
  ron: Object.freeze({ appear: 0.067, grow: 0.075, from: Object.freeze([0.3027, 0.5363]), to: Object.freeze([0.227, 0.5645]), settle: 0.2, fly: 0.343, dur: 0.704, gap: 0.03, count: 6, rise: 12, linear: 0.4677 }),
});

/** 結算面板出現後幾秒，各家的輸贏數字開始淡入（第一局第 6150 格、第二局第 11338 格） */
export const DELTA_AT = Object.freeze({ tsumo: 0.267, ron: 0.252 });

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
 * @param {{dim?: boolean}} [options] dim：false = 不畫整片暗幕（重播淡進全開看牌時，暗幕全開看牌已經有了）
 */
export function redSettlement(b, result, countdown, options = {}) {
  const S = SETTLEMENT_LAYOUT;
  const viewer = b.viewer < 0 ? 0 : b.viewer;
  const net = result.netDeltas ?? result.deltas;
  const live = !b.ui.replay;
  // 重播：面板出現後 0.25 秒畫面由更暗轉回、輸贏淡入、0.58 秒內戰力數上去、輸家頭頂出現烏雲、輸家的幣飛向贏家（COIN_FLY）
  const w = b.ui.winSequence;
  const sa = w && w.stage === 'settlement' ? w.stageAge ?? 0 : Infinity;
  /** 自摸還是別家胡（重播帶進來的；一般牌局看結果） */
  const kind = w?.kind ?? (result.winType === 'tsumo' ? 'tsumo' : 'ron');
  if (options.dim !== false) dim(b, WIN_DIM.settlement + (WIN_DIM.winCutIn - WIN_DIM.settlement) * (1 - clamp01(sa / 0.25)));
  // 左上：清單看牌、牌桌看牌、全開看牌、相機
  // 一般牌局可以按：清單看牌（就是這個面板）、牌桌看牌（胡牌那一刻的牌桌）、全開看牌（四家的牌與剩下的牌牆）；後兩種按「返回」回來
  /** @type {Array<'list'|'table'|'reveal'>} */
  const views = ['list', 'table', 'reveal'];
  ['清單看牌', '牌桌看牌', '全開看牌'].forEach((label, i) => {
    const x = 14 + i * 106;
    const view = live ? views[i] : null;
    b.push({ type: 'roundRect', x, y: 12, w: 96, h: 38, r: 6, fill: goldButton(12, 50), stroke: '#fff3c4', lineWidth: 1.2, gt: { type: 'button', label, area: 'settlement', seat: null, index: i, enabled: view != null } });
    b.text(x + 48, 32, label, { size: 19, weight: 'bold', align: 'center', color: '#5a3200' });
    if (view) b.hit({ shape: 'rect', x, y: 12, w: 96, h: 38 }, { kind: 'settlementView', view });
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
    const lost = result.loser === seat || (result.winType === 'tsumo' && !winner);
    b.push({
      type: 'roundRect', ...r, r: 3,
      fill: big
        ? { kind: 'radial', x0: r.x + r.w / 2, y0: r.y + r.h * 0.45, r0: 10, x1: r.x + r.w / 2, y1: r.y + r.h * 0.45, r1: r.h * 0.75, stops: [[0, '#fffaf6'], [1, '#e8e1ec']] }
        : cardFloor(r),
      stroke: winner ? '#e0a020' : '#ffffff', lineWidth: winner ? 4 : 1.5,
      gt: { type: 'card', label: profileOf(b, seat).name, area: 'settlement', seat, index: big ? 0 : 1 },
    });
    // 輸家頭頂的烏雲、別家胡時贏家的黃光（都畫在人物後面）
    const look = lookOf(b.ui, seat);
    if (lost) gloom(b, r, sa - GLOOM.at[kind], look.gloom);
    if (winner && kind === 'ron') winnerGlow(b, r, sa);
    const mood = winner ? 'happy' : lost ? 'sad' : 'normal';
    b.push({ type: 'avatar', kind: look.avatar, outfit: look.outfit, cx: r.x + r.w / 2, cy: r.y + r.h * 0.46, r: big ? 70 : 56, mood, active: false, facing: 0 });
    // 圓章：大卡在左上角，小卡在卡片左上角上方、跟「上家」那排字同高（第二局逐格量）
    const at = big ? [52.5, 132.5] : [r.x - 4.5, r.y - 28.5];
    if (winner) ringBadge(b, at[0], at[1], winWord(result), true);
    else if (result.loser === seat) ringBadge(b, at[0], at[1], '放槍', false);
    if (lost) payers.push(seat);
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
    // 輸贏：面板出現後跟烏雲差不多同時，0.22 秒內從 0 淡入（第一局第 6150–6163 格、第二局第 11338–11351 格）
    const shown = clamp01((sa - DELTA_AT[kind]) / 0.22);
    if (d && shown > 0) {
      const delta = b.text(x, 484, signed(d), { size: 24, weight: 'bold', color: '#ffb7c8', alpha: Math.round(shown * 1000) / 1000 });
      delta.gt = { type: 'delta', label: signed(d), area: 'settlement', seat, index: 0 };
    }
    if (big) {
      // 你贏的時候戰力往上數：面板剛出現兩格寫「0」，之後「+0」起先慢後快數到 +30（第一局第 6134–6167 格，507 → 537）
      // 一般牌局也照這樣數（ui.ratings 是這一局之前的戰力，面板關掉才記進去）
      const won = result.winner === seat;
      const k = (sa - 0.0414) * 59.711;
      const gain = won ? Math.min(30, Math.max(0, Math.round(0.766 * k + 0.0065 * k * k))) : 0;
      // 你有付錢（放槍，或別家自摸）：面板出現後第 2、7、10…30 格各減 1（RATING_LOSS_STEPS；
      // 影片第八、九局別家自摸時也一樣 -9，第九局第 56377–56407 格逐格讀）
      const gave = result.winner !== seat && (result.loser === seat || (result.deltas?.[seat] ?? 0) < 0);
      const frame = Math.round(sa * 59.711 - 0.56);
      // 戰力最低 0（影片第二十九局上家 0 付錢後還是 0）
      const loss = gave ? Math.min(p.rating, RATING_LOSS_STEPS.filter((step) => frame >= step).length) : 0;
      ringIcon(b, x + 12, 513, '戰');
      b.text(x + 35, 513, fmt(p.rating + gain - loss), { size: 25, weight: 'bold', color: '#ffffff' });
      if (won) b.text(x, 542, sa < 0.033 ? '0' : `+${gain}`, { size: 24, weight: 'bold', color: '#ffb7c8' });
      else if (gave) b.text(x, 542, loss === 0 ? '0' : `-${loss}`, { size: 24, weight: 'bold', color: '#ffb7c8' });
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
  // 輸家的幣（COIN_FLY）：先冒出一枚，之後一串加速飛向贏家
  const goal = result.winner != null ? rects[result.winner] : undefined;
  const C = COIN_FLY[kind];
  if (goal && sa >= C.appear && sa < C.fly + C.gap * (C.count - 1) + C.dur) {
    const gx = goal.x + goal.w / 2;
    const radius = 10 + 8 * clamp01((sa - C.appear) / C.grow);
    const settle = clamp01((sa - C.appear) / C.settle);
    // 最前面那枚還在飛的幣（帶影像辨識標記）
    let lead = 0;
    while (lead < C.count - 1 && sa - C.fly - C.gap * lead >= C.dur) lead++;
    for (const seat of payers) {
      const r = rects[seat];
      const cx0 = r.x + r.w * (C.from[0] + (C.to[0] - C.from[0]) * settle);
      const cy0 = r.y + r.h * (C.from[1] + (C.to[1] - C.from[1]) * settle);
      for (let j = sa < C.fly ? 0 : C.count - 1; j >= 0; j--) {
        const u = clamp01((sa - C.fly - C.gap * j) / C.dur);
        // 飛到的幣就消失
        if (u >= 1) continue;
        const p = C.linear * u + (1 - C.linear) * u * u;
        coin(b, cx0 + (gx - cx0) * p, cy0 - C.rise * u, radius, 1, j === lead ? { type: 'coinFly', label: '幣', area: 'settlement', seat, index: 0 } : undefined);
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
  // 影片一欄、列距 31，看得到四列；第五列起是捲動清單，被清單下緣（y 637，總台數上方）切掉
  // （第十七局五項：莊家、槓上開花、聽牌、自摸四列，第五列花牌只露出字頂）
  const view = { x: 630, y: 503, w: 250, h: 134 };
  rows.forEach((row, i) => {
    const y = 518 + i * 31;
    if (y - 12 >= view.y + view.h) return;
    const name = b.text(641, y, row.name, { size: 21, weight: 'bold', color: '#ffffff' });
    name.gt = { type: 'taiItem', label: `${row.name} ${row.tai}`, area: 'settlement', seat: null, index: i };
    const tai = b.text(865, y, `${row.tai}台`, { size: 21, weight: 'bold', align: 'right', color: '#ffe14a' });
    if (y + 12 > view.y + view.h) {
      name.clip = view;
      tai.clip = view;
    }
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
  const reward = Number((b.ui.replay ?? b.ui.video)?.reward ?? 0);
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
  /**
   * 花牌：沒有牌背色的厚邊，間距都是 27；左右兩家的花轉向他們（上家的字頭朝右、下家的字頭朝左）。
   * 你的量自第一、三局（亮的牌面 202..228、229..255 × 606..640），對家量自第一、三局（796..821、823..848 × 73..106），
   * 下家量自第二、三局（第一張 635..660、第二張疊在上面 608..633），上家量自第一局（79..113 × 118..143、145..170）。
   */
  flowers: Object.freeze([
    Object.freeze({ x: 202, y: 606, dx: 27, dy: 0, w: 26.5, h: 34.5, rotation: 0 }),
    Object.freeze({ x: 1036, y: 634, dx: 0, dy: -27, w: 34, h: 26.5, rotation: -Math.PI / 2 }),
    Object.freeze({ x: 795.5, y: 72.5, dx: 27, dy: 0, w: 26.5, h: 34.5, rotation: 0 }),
    Object.freeze({ x: 79, y: 117.5, dx: 0, dy: 27, w: 35, h: 26.5, rotation: Math.PI / 2 }),
  ]),
  /**
   * 莊家標記（下家坐莊量自第一局、對家坐莊量自第二局，上家依對稱）。
   * 你坐莊時不在這裡：標在你那一排的自摸章右邊（見 revealOverlay）。
   */
  dealer: Object.freeze([
    Object.freeze({ x: 150, y: 672 }),
    Object.freeze({ x: 998, y: 399 }),
    Object.freeze({ x: 349, y: 25 }),
    Object.freeze({ x: 122, y: 290 }),
  ]),
});

/**
 * 全開看牌。b.ui.revealWall：依座位 0..3、每家 18 墩的 [上層, 下層] 牌 id（摸掉的是 null）。
 * 上下兩塊面板：每墩最上面那張（上層；只剩一張就是那一張）放在畫面靠下的那一排，被壓著的下層放在靠上的那一排
 * （影片第一局：你牌頭那墩只剩下層的發，在下方面板下排最左邊；第二局：對家牌尾那墩只剩的一張在上方面板靠桌心那一排最右邊；
 * 第三局：下方面板整墩的上層在下排、下層在上排，牌尾那墩只剩的一張在下排）。
 * 左右兩塊：上層在靠桌心那一欄、下層在外側（第二局上家牌頭那墩只剩下層，在左方面板外側一欄的最下面；
 * 開門骰子 4、5、4 合計 13 也只跟這個排法對得上；第五局下家牌尾那墩只剩的四條也在右方面板外側那一欄：兩頭只剩一張的都是下層）。
 * @param {Builder} b
 */
export function revealOverlay(b) {
  const result = b.obs.result;
  if (!result) return;
  const R = REVEAL_LAYOUT;
  dim(b, WIN_DIM.reveal);
  // 左上：返回、相機
  // 一般牌局在結算面板按了「全開看牌」時，「返回」回結算面板（ui.revealBack）
  const back = b.ui.revealBack === true && !b.ui.replay;
  b.push({ type: 'roundRect', x: 14, y: 12, w: 44, h: 40, r: 6, fill: goldButton(12, 52), stroke: '#fff3c4', lineWidth: 1.2, gt: { type: 'button', label: '返回', area: 'reveal', seat: null, index: 0, enabled: back } });
  if (back) b.hit({ shape: 'rect', x: 14, y: 12, w: 44, h: 40 }, { kind: 'settlementView', view: 'list' });
  b.push({ type: 'arc', cx: 37, cy: 34, r: 10, start: -Math.PI * 0.95, end: Math.PI * 0.55, stroke: '#7a4a00', lineWidth: 4 });
  b.push({ type: 'triangle', cx: 25, cy: 27, size: 10, dir: 'left', fill: '#7a4a00' });
  b.push({ type: 'roundRect', x: 62, y: 12, w: 44, h: 40, r: 6, fill: goldButton(12, 52), stroke: '#fff3c4', lineWidth: 1.2 });
  b.push({ type: 'roundRect', x: 71, y: 22, w: 26, h: 20, r: 3, fill: '#6a4200' });
  b.push({ type: 'circle', cx: 84, cy: 32, r: 6, fill: '#f8c42c' });

  // 你胡牌時，你聽的牌在你手牌以外的每一張都是金底
  const gold = revealGoldKinds(result, b.viewer);
  const golden = (/** @type {number} */ id) => gold.has(kindOf(id));

  // 剩下的牌牆
  const wall = /** @type {Array<Array<[number|null, number|null]>>|undefined} */ (b.ui.revealWall);
  for (let position = 0; position < 4; position++) {
    const P = R.panels[position];
    b.push({ type: 'rect', ...P, fill: 'rgba(119,176,22,0.62)', stroke: 'rgba(160,200,80,0.7)', lineWidth: 1, gt: { type: 'wallPanel', label: String(position), area: 'reveal', seat: null, index: position } });
    const seat = L.seatAtPosition(position, b.viewer);
    const stacks = wall?.[seat] ?? [];
    if (position === L.POSITION.TOP || position === L.POSITION.BOTTOM) {
      // 先畫靠上那一排（被壓著的下層），再畫靠下那一排（最上面那張），下排蓋住上排的牌底
      for (const front of [false, true]) {
        stacks.forEach(([upper, lower], k) => {
          const id = front ? upper ?? lower : upper != null ? lower : null;
          if (id == null) return;
          const layer = id === upper ? 0 : 1;
          const o = { edge: 4, area: 'revealWall', seat, index: k * 2 + layer, gold: golden(id) };
          if (position === L.POSITION.TOP) {
            b.tile(front ? { x: 302.5 + R.stackPitch * k, y: 138, w: 26, h: 34.5 } : { x: 307 + R.stackPitch * k, y: 107, w: 26, h: 34 }, id, 'flat', o);
          } else {
            const j = 17 - k;
            // 第三局量的：下排 363 + 26.25j、上排往左 3.5 px
            b.tile(front ? { x: 363 + R.stackPitch * j, y: 527, w: 26.5, h: 34.5 } : { x: 359.5 + R.stackPitch * j, y: 496, w: 26, h: 34 }, id, 'flat', o);
          }
        });
      }
      continue;
    }
    stacks.forEach((pair, k) => {
      pair.forEach((id, layer) => {
        if (id == null) return;
        const upper = layer === 0;
        const o = { edge: 4, area: 'revealWall', seat, index: k * 2 + layer, gold: golden(id) };
        if (position === L.POSITION.LEFT) {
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
    // 全開看牌時你的牌河一排 10 張（影片第十六局 13 張、第十七局 14 張都在第 10 張之後換排；打牌時一排 14 張）
    const spots = L.riverPositions(position, river.length, 0, position === L.POSITION.BOTTOM ? REVEAL_BOTTOM_RIVER_COLS : undefined);
    river.forEach((/** @type {any} */ d, /** @type {number} */ i) => {
      const p = spots[i];
      const col = (p.x - g.x) / g.dx;
      b.tile({ x: to.x + col * to.dx, y: to.y + p.row * g.dy, w: g.w, h: g.h }, d.tile, 'flat', { edge: g.edge, area: 'revealRiver', seat: seat.seat, index: i, gold: golden(d.tile) });
    });
  }

  // 四家亮牌
  /** @type {{x:number, y:number}|null} */
  let bottomDealer = null;
  for (let position = 0; position < 4; position++) {
    const seatView = b.seatAt(position);
    if (!seatView) continue;
    const seat = seatView.seat;
    const set = revealedSet(result, seat);
    if (!set) continue;
    // 你自己那一排不標
    const o = (/** @type {number} */ i, /** @type {number} */ id) => ({ edge: 5, area: 'revealHand', seat, index: i, gold: seat !== b.viewer && golden(id) });
    /** @type {{x:number, y:number}|null} */
    let end = null;
    if (position === L.POSITION.TOP || position === L.POSITION.BOTTOM) {
      const G = position === L.POSITION.TOP ? R.top : R.bottom;
      const slots = rowSlots(set, G);
      slots.forEach((s, i) => b.tile({ x: G.x + s.at, y: G.y - (s.raised ? 15 : 0), w: G.w, h: G.h }, s.id, 'flat', { ...o(i, s.id), edge: G.edge }));
      const last = slots.at(-1);
      end = last ? { x: G.x + last.at + G.w, y: G.y + G.h / 2 } : null;
    } else if (position === L.POSITION.LEFT) {
      const G = R.left;
      const slots = rowSlots(set, G);
      slots.forEach((s, i) => b.tile({ x: G.x + (s.raised ? 15 : 0), y: G.y + s.at, w: G.w, h: G.h }, s.id, 'flat', { ...o(i, s.id), rotation: Math.PI / 2 }));
      const last = slots.at(-1);
      end = last ? { x: G.x + G.w / 2, y: G.y + last.at + G.h } : null;
    } else {
      const G = R.right;
      const slots = rowSlots(set, G);
      slots.forEach((s, i) => b.tile({ x: G.x - (s.raised ? 15 : 0), y: G.bottom - G.h - s.at, w: G.w, h: G.h }, s.id, 'flat', { ...o(i, s.id), rotation: -Math.PI / 2 }));
      const last = slots.at(-1);
      end = last ? { x: G.x + G.w / 2, y: G.bottom - G.h - last.at } : null;
    }
    const F = R.flowers[position];
    // 圖案比桌上的花低一點（數字中心在牌高 28%、字在 69%）
    set.flowers.forEach((id, i) => b.tile({ x: F.x + F.dx * i, y: F.y + F.dy * i, w: F.w, h: F.h }, id, 'flat', { edge: 0, front: 0, faceTop: 4, rotation: F.rotation, area: 'revealFlower', seat, index: i }));
    // 贏家旁邊的「自摸／胡牌」圓章、放槍那家的「放槍」圓章（第一局你自摸在整排右邊；第二局對家胡在整排左邊、
    // 上家放槍在牌河左邊 (120,360)；下家還沒有影片可量，照上家對稱）
    const won = result.winner === seat;
    if ((won || result.loser === seat) && end) {
      const at = position === L.POSITION.BOTTOM ? { cx: end.x + 59, cy: 686 }
        : position === L.POSITION.TOP ? { cx: R.top.x - 108, cy: 30 }
          : position === L.POSITION.LEFT ? { cx: 120, cy: 360 } : { cx: L.WIDTH - 120, cy: 360 };
      const word = won ? winWord(result) : '放槍';
      ringBadge(b, at.cx, at.cy, word, won, { type: won ? 'winBadge' : 'loseBadge', label: word, area: 'reveal', seat, index: 0 });
    }
    // 你坐莊：莊家標記在自摸章右邊（第三局 854..883 × 688..716，整排右緣再右 100 px）；沒胡時還沒有影片可量，緊接在整排後面
    if (position === L.POSITION.BOTTOM && seatView.isDealer && end) bottomDealer = { x: end.x + (won ? 100 : 12), y: 688 };
  }
  // 莊家標記
  const dealer = b.obs.seats.find((/** @type {any} */ s) => s.isDealer);
  if (dealer) {
    const spot = b.positionOf(dealer.seat) === L.POSITION.BOTTOM && bottomDealer ? bottomDealer : R.dealer[b.positionOf(dealer.seat)];
    b.push({
      type: 'roundRect', x: spot.x, y: spot.y, w: 30, h: 31, r: 4,
      fill: { kind: 'linear', x0: 0, y0: spot.y, x1: 0, y1: spot.y + 31, stops: [[0, '#e0105a'], [1, '#a4053a']] },
      gt: { type: 'dealer', label: '莊', area: 'reveal', seat: dealer.seat, index: 0 },
    });
    // 粗黑體（第一、三局影片），不是牌面的楷書
    b.text(spot.x + 15, spot.y + 16, '莊', { size: 21, weight: 'bold', align: 'center', family: 'ui', color: '#ffe14a' });
  }
}

/**
 * 流局字樣的位置與時間（量自參考影片第十局 1149.78–1153.2 秒）：桌面 0.1 秒內變暗，
 * 正中偏左一團藍色浪花托著金色「流局」大字（字的中心約 (524, 362)、字高約 80），
 * 浪花 1 秒內往外捲開，3.4 秒後換成全開看牌。浪花的形狀是本沙盒自己畫的（幾道弧線與漩渦），只對齊位置與大小。
 */
export const DRAW_LAYOUT = Object.freeze({
  cx: 524, cy: 362, size: 78, dim: 0.72, dimIn: 0.4, textIn: 0.15, waveOpen: 1.0, seconds: 3.4,
  /** 浪花的範圍（左緣、右緣、上緣、下緣） */
  wave: Object.freeze({ left: 320, right: 760, top: 236, bottom: 452 }),
});

/**
 * 流局：桌面變暗、浪花與金色「流局」大字（b.ui.drawSequence.age：流局後幾秒）；左上三顆看牌鈕同結算畫面。
 * @param {Builder} b
 */
export function drawOverlay(b) {
  const seq = /** @type {{age:number}|null|undefined} */ (b.ui.drawSequence);
  if (!seq) return;
  const D = DRAW_LAYOUT;
  const age = Math.max(0, seq.age);
  dim(b, D.dim * clamp01(age / D.dimIn));
  ['清單看牌', '牌桌看牌', '全開看牌'].forEach((label, i) => {
    const x = 14 + i * 106;
    b.push({ type: 'roundRect', x, y: 12, w: 96, h: 38, r: 6, fill: goldButton(12, 50), stroke: '#fff3c4', lineWidth: 1.2, gt: { type: 'button', label, area: 'draw', seat: null, index: i, enabled: false } });
    b.text(x + 48, 32, label, { size: 19, weight: 'bold', align: 'center', color: '#5a3200' });
  });
  // 浪花：從字的中心往外捲開（幾道藍色弧線，外圈淡、內圈亮，右上一個漩渦）
  const open = 1 - (1 - clamp01(age / D.waveOpen)) ** 3;
  const W = D.wave;
  const rx = ((W.right - W.left) / 2) * (0.55 + 0.45 * open);
  const ry = ((W.bottom - W.top) / 2) * (0.55 + 0.45 * open);
  const wcx = (W.left + W.right) / 2;
  const wcy = (W.top + W.bottom) / 2;
  b.push({ type: 'ellipse', cx: wcx, cy: wcy + 18, rx: rx * 0.92, ry: ry * 0.42, fill: 'rgba(40,120,210,0.55)', gt: { type: 'draw', label: '流局', area: 'draw', seat: null, index: 0 } });
  b.push({ type: 'ellipse', cx: wcx - 10, cy: wcy + 10, rx: rx * 0.72, ry: ry * 0.34, fill: 'rgba(70,160,235,0.75)' });
  for (let k = 0; k < 4; k++) {
    const r = ry * (0.35 + 0.16 * k);
    b.push({ type: 'arc', cx: wcx + rx * 0.42, cy: wcy - ry * 0.18, r, start: Math.PI * (1.05 + 0.1 * k), end: Math.PI * (1.05 + 0.1 * k) + Math.PI * 1.2 * open, stroke: k % 2 ? 'rgba(235,248,255,0.9)' : 'rgba(30,110,200,0.95)', lineWidth: 9 - k });
  }
  // 漩渦
  const sx = wcx + rx * 0.62;
  const sy = wcy - ry * 0.55;
  for (let k = 0; k < 3; k++) {
    b.push({ type: 'arc', cx: sx, cy: sy, r: 10 + 9 * k, start: 0, end: Math.PI * (1.2 + 0.4 * k) * open, stroke: k === 1 ? 'rgba(240,250,255,0.95)' : 'rgba(40,130,215,0.95)', lineWidth: 6 });
  }
  // 金色大字：0.15 秒內從 1.3 倍縮到原大並淡入
  const u = clamp01(age / D.textIn);
  const size = D.size * (1.3 - 0.3 * u);
  const gold = { kind: 'linear', x0: 0, y0: D.cy - size / 2, x1: 0, y1: D.cy + size / 2, stops: [[0, '#fff6b0'], [0.5, '#ffd23a'], [1, '#e08a00']] };
  b.text(D.cx, D.cy, '流局', { size, weight: 900, align: 'center', family: 'tile', color: /** @type {any} */ (gold), stroke: '#1b4f9a', strokeWidth: 7, alpha: u });
}
