// @ts-check
/**
 * 開場畫面。位置、大小、顏色與時間量自參考影片第一局（15.5–20.6 秒）；時間 rel 從配牌完成（劇本的 dealAt）起算，
 * 由 ui.intro 帶進來：
 *   抓位      −4.4 骰盤出現；−4.35〜−4.0 三顆骰子從上方落進骰盤，−3.45 停住；−4.15 三家人物出現
 *             −3.45 東、−3.35 南、−3.05 西、−2.85 北依序擺在骰盤四周，−2.55 起依序飛向各家
 *             −1.933 骰子落進骰盤、人物換到牌局的座位；−1.917 起四邊牌牆從骰盤旁長出來
 *   玩家資訊  −1.9〜−1.7 淡入，−0.95 出現門風標籤，−0.45〜−0.25 淡出；面板後面四輪配牌（牌局資料由 runtime 給）
 * 第二局起是擲骰開場（劇本 intro 寫 kind: 'dice' 與自己的時間，覆寫這裡的預設，見 video-hand2.js）：
 *   空桌 → 玩家資訊（沒有門風標籤）→ 面板後面擺好骰盤、牌牆長出來 → 骰子落下彈跳停住 → 配牌時骰盤淡掉。
 * 骰盤、骰子、人物是本沙盒自己畫的，只對齊位置、大小與時間。
 */
import { WIND_NAMES } from '../core/tiles.js';
import * as L from './layout.js';
import { lookOf } from './theme.js';

/** @typedef {import('./win-scenes.js').Builder} Builder */

const clamp01 = (/** @type {number} */ v) => Math.max(0, Math.min(1, v));
const fmt = (/** @type {number} */ n) => Math.round(n).toLocaleString('en-US');

/** 風牌的牌 id（東南西北各取第一張） */
const WIND_TILE = Object.freeze({ 東: 108, 南: 112, 西: 116, 北: 120 });

export const INTRO = Object.freeze({
  trayAt: -4.4,
  playersAt: -4.15,
  diceFall: -4.35,
  diceLand: -4.0,
  diceSettle: -3.45,
  /** 18.067 秒：骰子落進骰盤、人物換到牌局的座位（所在地標籤也跟著換） */
  diceGone: -1.933,
  swapAt: -1.933,
  /** 18.083 秒起四邊牌牆從靠骰盤的那一端（每邊第 17 墩）長出來，每 0.1 秒多 2 墩，19.0 秒前長滿 18 墩 */
  wallAt: -1.92,
  wallStep: 0.1,
  /**
   * 擺風牌：位置、出現（0.1 秒淡入）、飛向那一家（逐格量的軌跡）：
   *   東 17.45 起往下、先慢後快，0.18 秒後消失；南 17.65 起等速往右（每秒約 2900 px），0.14 秒後消失；
   *   西 17.85 起往上（同東）；北 18.05 起往左、先快後慢並淡出，0.15 秒後消失。
   */
  winds: Object.freeze([
    Object.freeze({ position: L.POSITION.BOTTOM, key: 'bottom', at: -3.45, fly: -2.55, seconds: 0.18, rect: Object.freeze({ x: 548, y: 402, w: 55, h: 98 }), dx: 0, dy: 303, ease: 'in', fade: 0.3 }),
    Object.freeze({ position: L.POSITION.RIGHT, key: 'right', at: -3.35, fly: -2.35, seconds: 0.14, rect: Object.freeze({ x: 705, y: 312, w: 55, h: 98 }), dx: 400, dy: 0, ease: 'linear', fade: 0 }),
    Object.freeze({ position: L.POSITION.TOP, key: 'top', at: -3.05, fly: -2.15, seconds: 0.18, rect: Object.freeze({ x: 548, y: 222, w: 55, h: 98 }), dx: 0, dy: -300, ease: 'in', fade: 0.3 }),
    Object.freeze({ position: L.POSITION.LEFT, key: 'left', at: -2.85, fly: -1.95, seconds: 0.15, rect: Object.freeze({ x: 390, y: 312, w: 55, h: 98 }), dx: -300, dy: 0, ease: 'out', fade: 0.7 }),
  ]),
  /** 骰子停住的位置（中心）與一開始落下的位置 */
  dice: Object.freeze([
    Object.freeze({ x: 476, y: 343, fromX: 520, landX: 535, landY: 318 }),
    Object.freeze({ x: 632, y: 296, fromX: 575, landX: 578, landY: 300 }),
    Object.freeze({ x: 588, y: 369, fromX: 630, landX: 620, landY: 322 }),
  ]),
  /** 骰盤（外緣、盤底） */
  tray: Object.freeze({ cx: 575.5, cy: 366, rx: 152.5, ry: 79, innerCy: 357, innerRx: 141, innerRy: 61 }),
  /** 抓位時的所在地標籤 */
  pinSpots: Object.freeze({
    /** 跟牌局中上方那家的所在地同一個位置（影片外框 745..840 × 56..81，抓位與打牌時都一樣） */
    top: Object.freeze({ x: 745, y: 56, w: 95, h: 25 }),
    right: Object.freeze({ x: 978, y: 330, w: 95, h: 25 }),
    /** 第三局抓位時左邊那家旁邊（影片 95..190 × 329..355） */
    left: Object.freeze({ x: 95, y: 330, w: 95, h: 25 }),
  }),
  infoIn: -1.9,
  infoFull: -1.7,
  tagsAt: -0.95,
  infoOut: -0.45,
  infoGone: -0.25,
  /** 玩家資訊面板：四列（對家、上家、下家、自己）；量自影片 19.5 秒 */
  info: Object.freeze({ x: 99, w: 952, rows: Object.freeze([38, 189, 340, 490]), h: 143, dim: 0.675 }),
});

/**
 * 這一刻在開場的哪一段（runtime 給的 ui.intro）。kind：seatDraw 是第一局的抓位開場，dice 是第二局起的擲骰開場；
 * status：狀態列是上一局的讀數還是這一局。
 * @param {Record<string, any>} ui
 */
export function introOf(ui) {
  return /** @type {{kind?:'seatDraw'|'dice', stage:'seatDraw'|'info'|'deal'|'empty'|'dice', rel:number, dealt:number, counter:number|null, status?:'previous'|'current'}|null} */ (ui.intro ?? null);
}

/**
 * 這個劇本開場的畫面時間與位置：預設是第一局量的 INTRO，劇本 intro 有寫的覆寫（第二局起的擲骰開場）。
 * @param {Record<string, any>} ui
 * @returns {typeof INTRO & Record<string, any>}
 */
export function introSpec(ui) {
  // 一般牌局（影片特效）用 ui.introSpec（session 給的擲骰開場時間）
  const own = /** @type {Record<string, any>|null|undefined} */ (ui.replay?.intro ?? ui.introSpec);
  return own ? { ...INTRO, ...own } : INTRO;
}

/** 擲骰開場（第二局起）：沒有抓位，人物一直坐在牌局的座位 @param {Record<string, any>} ui */
function diceIntro(ui) {
  return introOf(ui)?.kind === 'dice';
}

/** 抓位時誰坐在哪個位置（之後換到牌局的座位）；不是抓位就回傳 null @param {Record<string, any>} ui */
export function seatDrawSeats(ui) {
  const intro = introOf(ui);
  if (!intro || diceIntro(ui) || intro.rel >= INTRO.swapAt) return null;
  const seats = /** @type {Record<string, number>|undefined} */ ((ui.replay?.seatDraw ?? ui.seatDrawSpec)?.seats);
  if (!seats) return null;
  return { [L.POSITION.TOP]: seats.top, [L.POSITION.LEFT]: seats.left, [L.POSITION.RIGHT]: seats.right };
}

/** 三家人物出來了沒（抓位一開始桌邊沒人） @param {Record<string, any>} ui */
export function playersVisible(ui) {
  const intro = introOf(ui);
  return !intro || diceIntro(ui) || intro.rel >= INTRO.playersAt;
}

/**
 * 抓位時的所在地標籤（抓位之後回傳 null，照牌局的座位畫）。
 * @param {Record<string, any>} ui
 * @returns {Array<{x:number, y:number, w:number, h:number, text:string, icon:boolean}>|null}
 */
export function seatDrawPins(ui) {
  const intro = introOf(ui);
  if (!intro || diceIntro(ui) || intro.rel >= INTRO.swapAt) return null;
  if (intro.rel < INTRO.trayAt) return [];
  const pins = /** @type {Record<string, {text:string, icon:boolean}>|undefined} */ ((ui.replay?.seatDraw ?? ui.seatDrawSpec)?.pins) ?? {};
  return Object.entries(pins).flatMap(([key, p]) => {
    const spot = INTRO.pinSpots[/** @type {'top'|'right'|'left'} */ (key)];
    return spot && p?.text ? [{ ...spot, text: p.text, icon: p.icon !== false }] : [];
  });
}

/**
 * 開場牌牆長到幾墩（每邊從第 17 墩往第 0 墩長；不在開場就是 18 墩全部）。
 * @param {Record<string, any>} ui
 */
export function wallStacksShown(ui) {
  const intro = introOf(ui);
  // 影片第四局牌牆比第一輪配牌晚開始長（配牌在玩家資訊面板後面），第四輪配牌那一格才長滿：配牌時照樣照時間長
  if (!intro) return 18;
  const I = introSpec(ui);
  // 劇本 wallFirst：最先那 2 墩比之後每一步早出來（影片第六局第 30833 格就露出 2 墩，第 30839 格起才每 3 格多 2 墩）
  if (intro.rel < I.wallAt) return I.wallFirst != null && intro.rel >= I.wallFirst ? 2 : 0;
  return Math.min(18, 2 + 2 * Math.floor((intro.rel - I.wallAt) / I.wallStep + 1e-9));
}

/** 骰子一面（白底、黑點；一點與四點是紅點） @param {Builder} b @param {number} cx @param {number} cy @param {number} value @param {number} index */
function die(b, cx, cy, value, index) {
  const s = 46;
  const x = cx - s / 2;
  const y = cy - s / 2;
  // 側面（往右下的厚度）
  b.push({ type: 'roundRect', x: x + 5, y: y + 6, w: s, h: s, r: 9, fill: '#9a9aa4' });
  b.push({
    type: 'roundRect', x, y, w: s, h: s, r: 9,
    fill: { kind: 'linear', x0: x, y0: y, x1: x + s, y1: y + s, stops: [[0, '#ffffff'], [0.7, '#f1f1f4'], [1, '#d6d6de']] },
    stroke: '#b8b8c2', lineWidth: 1.2,
    gt: { type: 'die', label: String(value), area: 'seatDraw', seat: null, index },
  });
  const red = value === 1 || value === 4;
  const at = /** @type {Record<number, Array<[number, number]>>} */ ({
    1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
    5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
  })[value] ?? [];
  for (const [i, j] of at) {
    b.push({ type: 'circle', cx: cx + i * 12, cy: cy + j * 12, r: value === 1 ? 7 : 4.6, fill: red ? '#d0162a' : '#1a1a1a' });
  }
}

/** 骰盤 @param {Builder} b */
function tray(b) {
  const T = INTRO.tray;
  b.push({ type: 'ellipse', cx: T.cx, cy: T.cy + 8, rx: T.rx + 4, ry: T.ry + 3, fill: 'rgba(0,0,0,0.3)' });
  b.push({
    type: 'ellipse', cx: T.cx, cy: T.cy, rx: T.rx, ry: T.ry,
    fill: { kind: 'linear', x0: 0, y0: T.cy - T.ry, x1: 0, y1: T.cy + T.ry, stops: [[0, '#c4242a'], [0.55, '#9a0c18'], [1, '#5c0008']] },
    stroke: '#e0484a', lineWidth: 1.5,
    gt: { type: 'diceTray', label: '骰盤', area: 'seatDraw', seat: null, index: 0 },
  });
  b.push({
    type: 'ellipse', cx: T.cx, cy: T.innerCy, rx: T.innerRx, ry: T.innerRy,
    fill: { kind: 'radial', x0: T.cx, y0: T.innerCy - 10, r0: 10, x1: T.cx, y1: T.innerCy, r1: T.innerRx, stops: [[0, '#2a0010'], [0.7, '#3c0016'], [1, '#62001c']] },
  });
}

/** 風牌飛走的位移比例：in 先慢後快、out 先快後慢、linear 等速 @param {string} ease @param {number} k */
function flyEase(ease, k) {
  if (ease === 'in') return 0.766 * k + 0.234 * k * k;
  if (ease === 'out') return 1 - (1 - k) * (1 - k);
  return k;
}

/** 抓位：骰盤、骰子、東南西北 @param {Builder} b @param {number} rel */
function seatDraw(b, rel) {
  if (rel < INTRO.trayAt || rel >= INTRO.infoFull) return;
  // 骰盤一直留到玩家資訊蓋滿（風牌與骰子各自有消失的時間）
  tray(b);
  // 一般牌局（影片特效）沒有劇本：ui.seatDrawSpec 是這一局真的開門骰子與四家門風
  const draw = /** @type {{dice?:number[], winds?:Record<string, string>}} */ (b.ui.replay?.seatDraw ?? b.ui.seatDrawSpec ?? {});
  // 風牌（在骰子後面先畫上面的，下面的東蓋在骰子前面）
  const windAt = (/** @type {typeof INTRO.winds[number]} */ w, /** @type {number} */ index) => {
    const name = draw.winds?.[w.key];
    const id = name ? WIND_TILE[/** @type {keyof typeof WIND_TILE} */ (name)] : undefined;
    if (id == null || rel < w.at) return;
    const k = clamp01((rel - w.fly) / w.seconds);
    if (k >= 1) return;
    const e = flyEase(w.ease, k);
    const alpha = Math.min(clamp01((rel - w.at) / 0.1), 1 - w.fade * k);
    const r = { x: Math.round((w.rect.x + w.dx * e) * 10) / 10, y: Math.round((w.rect.y + w.dy * e) * 10) / 10, w: w.rect.w, h: w.rect.h };
    const item = b.tile(r, id, 'stand', { edge: 12, area: 'seatDraw', seat: null, index });
    if (alpha < 1) item.alpha = Math.round(alpha * 1000) / 1000;
  };
  INTRO.winds.forEach((w, i) => { if (w.position !== L.POSITION.BOTTOM) windAt(w, i); });
  // 骰子
  if (rel >= INTRO.diceFall && rel < INTRO.diceGone) {
    const values = draw.dice ?? [1, 2, 3];
    INTRO.dice.forEach((d, i) => {
      let x = d.x;
      let y = d.y;
      let value = values[i] ?? 1;
      if (rel < INTRO.diceLand) {
        const u = clamp01((rel - INTRO.diceFall) / (INTRO.diceLand - INTRO.diceFall));
        x = d.fromX + (d.landX - d.fromX) * u;
        // 影片：15.7 秒剛在畫面上緣、15.8 秒 y≈40、15.9 秒 y≈230、16.0 秒落進骰盤
        y = u < 3 / 7 ? -10 + 50 * (u * 7 / 3) : u < 5 / 7 ? 40 + 190 * ((u - 3 / 7) * 3.5) : 230 + (d.landY - 230) * ((u - 5 / 7) * 3.5);
        value = 1 + Math.floor((rel * 20 + i * 2) % 6);
      } else if (rel < INTRO.diceSettle) {
        const u = clamp01((rel - INTRO.diceLand) / (INTRO.diceSettle - INTRO.diceLand));
        const e = 1 - (1 - u) * (1 - u);
        x = d.landX + (d.x - d.landX) * e;
        y = d.landY + (d.y - d.landY) * e - 22 * Math.abs(Math.sin(Math.PI * 3 * u)) * (1 - u);
        value = 1 + Math.floor((rel * 16 + i * 3) % 6);
      }
      die(b, x, y, value, i);
    });
  }
  INTRO.winds.forEach((w, i) => { if (w.position === L.POSITION.BOTTOM) windAt(w, i); });
}

/** 卡片上方的「對家／上家／下家／自己」（相對於你） */
const SEAT_WORDS = Object.freeze(['自己', '下家', '對家', '上家']);

/** 等級盾牌（小） @param {Builder} b @param {number} cx @param {number} cy @param {number} level */
function levelShield(b, cx, cy, level) {
  b.push({
    type: 'polygon', points: [[cx - 12, cy - 11], [cx, cy - 15], [cx + 12, cy - 11], [cx + 11, cy + 5], [cx, cy + 14], [cx - 11, cy + 5]],
    fill: { kind: 'linear', x0: 0, y0: cy - 15, x1: 0, y1: cy + 14, stops: [[0, '#5a5a6a'], [1, '#22222e']] }, stroke: '#e0e0ea', lineWidth: 2,
  });
  b.text(cx, cy, String(level), { size: 15, weight: 'bold', align: 'center', color: '#ffffff' });
}

/** 圓圈裡一個字（幣、分、戰） @param {Builder} b @param {number} cx @param {number} cy @param {string} ch */
function ringIcon(b, cx, cy, ch) {
  b.push({ type: 'circle', cx, cy, r: 12.5, fill: 'rgba(0,0,0,0)', stroke: '#ffffff', lineWidth: 2 });
  b.text(cx, cy + 1, ch, { size: 15, weight: 'bold', align: 'center', color: '#ffffff' });
}

/** 綠色門風標籤、紅色莊 @param {Builder} b @param {number} x @param {number} y @param {string} label @param {number} seat */
function windTag(b, x, y, label, seat) {
  b.push({
    type: 'roundRect', x, y, w: 83, h: 28, r: 4,
    fill: { kind: 'linear', x0: 0, y0: y, x1: 0, y1: y + 28, stops: [[0, '#8be05a'], [0.5, '#3fae2a'], [1, '#2a8a1c']] }, stroke: '#d8ffc0', lineWidth: 1.2,
    gt: { type: 'windTag', label, area: 'info', seat, index: 0 },
  });
  b.text(x + 41.5, y + 15, label, { size: 21, weight: 'bold', align: 'center', color: '#ffffff', stroke: 'rgba(20,70,10,0.6)', strokeWidth: 2 });
}

/**
 * 紅色「莊」標籤（玩家資訊面板那一列的右上）；連莊時右邊接著「x 連莊數」（影片第四局第 18683 格起「莊 x1」）
 * @param {Builder} b @param {number} y @param {number} seat @param {number} [streak]
 */
function dealerTag(b, y, seat, streak = 0) {
  b.push({ type: 'roundRect', x: 965, y: y + 9, w: 28, h: 28, r: 3, fill: '#e01050', gt: { type: 'dealerTag', label: '莊', area: 'info', seat, index: 0 } });
  b.text(979, y + 24, '莊', { size: 20, weight: 'bold', align: 'center', family: 'tile', color: '#ffe14a' });
  if (streak > 0) b.text(997, y + 25, `x${streak}`, { size: 19, align: 'left', family: 'ui', color: '#ffe14a' });
}

/**
 * 玩家資訊面板的透明度：第一局淡入淡出是等速；劇本 infoEase（第二局）淡入先快後慢、淡出先慢後快（逐格量面板亮度）。
 * win 是 [開始淡入, 全亮, 開始淡出, 消失]（預設 infoIn、infoFull、infoOut、infoGone）。
 * @param {number} rel @param {Record<string, any>} I @param {number[]} [win]
 */
function infoAlpha(rel, I, win = [I.infoIn, I.infoFull, I.infoOut, I.infoGone]) {
  const [inAt, fullAt, outAt, goneAt] = win;
  if (rel < fullAt) {
    const u = clamp01((rel - inAt) / (fullAt - inAt));
    return I.infoEase ? 1 - (1 - u) * (1 - u) : u;
  }
  if (rel >= outAt) {
    const u = clamp01((rel - outAt) / (goneAt - outAt));
    return I.infoEase ? 1 - u * u : 1 - u;
  }
  return 1;
}

/**
 * 玩家資訊面板（對家、上家、下家、自己）。I 是這個劇本的開場時間（introSpec）：
 * 第一局 tagsAt 起出現門風標籤與莊；第二局沒有門風標籤，「莊」標在 panelDealer（還是上一局的莊家），
 * 劇本有 panelDealerAt 的（第四局）到那時才標。
 * @param {Builder} b @param {number} rel @param {Record<string, any>} [I]
 */
function infoPanel(b, rel, I = INTRO) {
  // 第十五局：面板先閃一下上一局開局的數字（infoFlash：[開始淡入, 全亮, 開始淡出, 消失]），空桌一會兒才再出來
  const flash = /** @type {number[]|undefined} */ (I.infoFlash);
  const previous = /** @type {Array<Record<string, any>>|undefined} */ (b.ui.replay?.previous?.players);
  const base = /** @type {Array<Record<string, any>>} */ (b.ui.replay?.players ?? b.ui.statusPlayers ?? []);
  if (flash && rel >= flash[0] && rel < flash[3]) {
    const players = base.map((p, seat) => (previous?.[seat] ? { ...p, ...previous[seat] } : p));
    playerPanel(b, infoAlpha(rel, I, flash), players, { type: 'infoPanel', label: '玩家資訊', area: 'info' }, () => {});
    return;
  }
  if (rel < I.infoIn || rel >= I.infoGone) return;
  // 第二局：面板淡入時還是上一局開局的幣、分、戰，infoSwitch 那一格才換成這一局的
  const before = I.infoSwitch != null && rel < I.infoSwitch ? previous : undefined;
  // 一般牌局（影片特效）沒有劇本的四家資料，用牌局的名字與幣數（ui.statusPlayers）
  const players = base.map((p, seat) => (before?.[seat] ? { ...p, ...before[seat] } : p));
  playerPanel(b, infoAlpha(rel, I), players, { type: 'infoPanel', label: '玩家資訊', area: 'info' }, (seat, y) => {
    const sv = b.obs.seats[seat];
    if (I.tagsAt != null && rel >= I.tagsAt && sv) {
      windTag(b, 870, y + 9, `門風${WIND_NAMES[sv.wind]}`, seat);
      if (sv.isDealer) dealerTag(b, y, seat, Number(b.obs.match?.dealerStreak ?? 0));
      // 第十五局：面板蓋著配牌，理牌補花之後亮出來的花牌排在門風標籤下面（同戰況面板）
      sv.flowers.forEach((id, i) => b.tile({ x: 868.5 + 40 * i, y: y + 42.5, w: 37, h: 48 }, id, 'flat', { edge: 0, front: 0, area: 'infoFlower', seat, index: i }));
    } else if (I.panelDealer === seat && (I.panelDealerAt == null || rel >= I.panelDealerAt)) {
      // 第四局：面板換成這一局的讀數那一格（panelDealerAt）才標上「莊」；第十五局換值時是上一局的「莊 x1」（panelDealerStreak）
      dealerTag(b, y, seat, Number(I.panelDealerStreak ?? 0));
    }
  });
}

/**
 * 牌局中途按「戰況」打開的四家資料面板（影片第五局 416.3–419.7 秒；不透明度 b.ui.statusPanel.alpha 由重播給）：
 * 跟開場的玩家資訊同一塊，讀數是這一局的，門風標籤與莊一直都在，亮出來的花牌照亮出的順序排在門風標籤下面
 * （37×48、間距 40，量自影片第 24950 格）。
 * @param {Builder} b
 */
export function statusPanel(b) {
  const panel = /** @type {{alpha:number}|null|undefined} */ (b.ui.statusPanel);
  if (!panel || !(panel.alpha > 0)) return;
  // 一般牌局（影片特效）沒有劇本的四家資料，用牌局的名字與幣數（ui.statusPlayers）
  const players = /** @type {Array<Record<string, any>>} */ (b.ui.replay?.players ?? b.ui.statusPlayers ?? []);
  playerPanel(b, panel.alpha, players, { type: 'statusPanel', label: '戰況', area: 'status' }, (seat, y) => {
    const sv = b.obs.seats[seat];
    if (!sv) return;
    windTag(b, 870, y + 9, `門風${WIND_NAMES[sv.wind]}`, seat);
    if (sv.isDealer) dealerTag(b, y, seat);
    sv.flowers.forEach((id, i) => b.tile({ x: 868.5 + 40 * i, y: y + 42.5, w: 37, h: 48 }, id, 'flat', { edge: 0, front: 0, area: 'statusFlower', seat, index: i }));
  });
  // 一般牌局：點一下面板就收起
  if (!b.ui.replay) b.hit({ shape: 'rect', x: 0, y: 0, w: L.WIDTH, h: L.HEIGHT }, { kind: 'closePanel' });
}

/**
 * 四家資料面板本體（開場的玩家資訊、牌局中途的戰況面板共用）：整片暗幕、四列（對家、上家、下家、自己；自己那列紅底）、
 * 左右箭頭、底下的牌局設定，整塊照 alpha 淡入淡出。每一列右上的門風、莊與花牌由 rowTags 畫。
 * @param {Builder} b @param {number} alpha @param {Array<Record<string, any>>} players
 * @param {{type: string, label: string, area: string}} gt
 * @param {(seat: number, y: number) => void} rowTags
 */
function playerPanel(b, alpha, players, gt, rowTags) {
  const P = INTRO.info;
  const a = (/** @type {number} */ v) => Math.round(v * alpha * 1000) / 1000;
  b.push({ type: 'rect', x: 0, y: 0, w: L.WIDTH, h: L.HEIGHT, fill: `rgba(0,0,0,${a(P.dim)})`, gt: { ...gt, seat: null, index: 0 } });
  const viewer = b.viewer < 0 ? 0 : b.viewer;
  const start = b.items.length;
  // 底下牌局設定那一條是黑底（影片兩局面板後面的狀態列位置都是全黑）
  b.push({ type: 'rect', x: 0, y: L.STATUS_BAR.y, w: L.WIDTH, h: L.HEIGHT - L.STATUS_BAR.y, fill: '#000000' });
  [2, 3, 1, 0].forEach((rel4, row) => {
    const seat = (viewer + rel4) % 4;
    const p = players[seat] ?? {};
    const y = P.rows[row];
    const self = rel4 === 0;
    b.push({
      type: 'rect', x: P.x, y, w: P.w, h: P.h,
      fill: self
        ? { kind: 'linear', x0: 0, y0: y, x1: 0, y1: y + P.h, stops: [[0, '#b40004'], [0.2, '#5c0507'], [0.5, '#620102'], [0.78, '#780208'], [1, '#8c0003']] }
        : { kind: 'linear', x0: 0, y0: y, x1: 0, y1: y + P.h, stops: [[0, '#050505'], [0.75, '#121212'], [1, '#262626']] },
      stroke: '#f4f4f4', lineWidth: 2.5,
      gt: { type: 'infoRow', label: String(p.name ?? ''), area: gt.area, seat, index: row },
    });
    // 頭像（粉紅框）、等級、相對位置
    const look = lookOf(b.ui, seat);
    b.push({ type: 'roundRect', x: 155, y: y + 14, w: 88, h: 88, r: 9, fill: '#fff3f8' });
    // 頭像只畫在粉紅框裡：身體不能伸出框外蓋到下面的「對家／上家／下家／自己」
    b.push({ type: 'avatar', kind: look.avatar, outfit: look.outfit, cx: 199, cy: y + 56, r: 36, mood: 'normal', active: false, facing: 0, clip: { x: 155, y: y + 14, w: 88, h: 88 } });
    b.push({ type: 'roundRect', x: 155, y: y + 14, w: 88, h: 88, r: 9, fill: 'rgba(0,0,0,0)', stroke: '#ff8cc0', lineWidth: 4 });
    levelShield(b, 157, y + 81, Number(p.level ?? 1));
    b.push({ type: 'line', x1: 150, y1: y + 136, x2: 248, y2: y + 136, stroke: 'rgba(255,214,90,0.8)', lineWidth: 2 });
    b.text(199, y + 123, SEAT_WORDS[rel4], {
      size: 25, weight: 900, align: 'center', family: 'tile',
      color: { kind: 'linear', x0: 0, y0: y + 110, x1: 0, y1: y + 136, stops: [[0, '#fff6c8'], [0.5, '#ffd24a'], [1, '#e08a00']] }, stroke: '#5a2a00', strokeWidth: 3,
    });
    // 名字與三行資料
    const name = `${p.name ?? ''}${p.tag ? ` (${p.tag})` : ''}`;
    b.text(300, y + 22, name, { size: 24, color: '#ffffff' });
    const line = (/** @type {number} */ dy, /** @type {string} */ label, /** @type {string} */ value, /** @type {string} [extra] */ extra) => {
      b.text(300, y + dy, `${label}：`, { size: 24, weight: 'bold', color: '#ffd84a' });
      const v = b.text(369, y + dy, value, { size: 24, color: '#ffffff' });
      if (extra) b.text(369 + [...value].reduce((w, ch) => w + (ch.codePointAt(0) > 0x2e80 ? 24 : 13.6), 0), y + dy, extra, { size: 24, color: '#c890ff' });
      return v;
    };
    line(57, '稱號', String(p.title ?? ''));
    line(91, '勝場', String(p.wins ?? 0), p.winRate != null ? ` (${p.winRate}%)` : '');
    line(125, '公會', String(p.guild ?? ''));
    [['幣', fmt(Number(p.coins ?? 0))], ['分', fmt(Number(p.score ?? 0))], ['戰', fmt(Number(p.rating ?? 0))]].forEach(([ch, value], k) => {
      ringIcon(b, 642, y + 57 + 34 * k, ch);
      b.text(669, y + 57 + 34 * k, value, { size: 24, color: '#ffffff' });
    });
    rowTags(seat, y);
  });
  // 左右箭頭、底下的牌局設定
  b.push({ type: 'polygon', points: [[46, 261], [84, 232], [84, 290]], fill: '#ffffff', stroke: '#202020', lineWidth: 2 });
  b.push({ type: 'polygon', points: [[1104, 411], [1066, 382], [1066, 440]], fill: '#ffffff', stroke: '#202020', lineWidth: 2 });
  const m = b.obs.match;
  // 每手幾秒照劇本（第三局起 3 秒）；不是重播就是 5 秒
  const turnSeconds = Number(b.ui.replay?.turnSeconds ?? 5);
  b.text(575, 689, `16張麻將/${m?.roundsTotal ?? 1}圈/${turnSeconds}秒/一般局`, { size: 21, align: 'center', color: '#ffffff' });
  if (alpha < 1) {
    for (let i = start; i < b.items.length; i++) {
      const it = b.items[i];
      it.alpha = Math.round((it.alpha ?? 1) * alpha * 1000) / 1000;
    }
  }
}

/**
 * 第二局起的擲骰：骰盤（面板後面就擺好）、三顆骰子照劇本 roll 逐格追到的中心落下、彈兩下停住，
 * 配牌時連骰盤一起淡掉（先慢後快，透明度 1 − u^1.5，量自骰盤區的顏色）。滾動中點數一直換，停住後是劇本的開門骰子。
 * @param {Builder} b @param {number} rel @param {Record<string, any>} I
 */
function diceRoll(b, rel, I) {
  if (rel < I.trayAt || rel >= I.trayGone) return;
  const fade = rel >= I.trayOut ? 1 - Math.pow(clamp01((rel - I.trayOut) / (I.trayGone - I.trayOut)), 1.5) : 1;
  const start = b.items.length;
  tray(b);
  const roll = /** @type {{at:number[], dice:Array<Array<[number, number]>>}|undefined} */ (I.roll);
  if (roll && rel >= roll.at[0]) {
    const values = /** @type {number[]} */ (b.ui.replay?.dice ?? b.obs.wall?.dice ?? [1, 2, 3]);
    const last = roll.at.length - 1;
    const settled = rel >= roll.at[last];
    let j = 0;
    while (j < last - 1 && rel >= roll.at[j + 1]) j++;
    const u = settled ? 1 : clamp01((rel - roll.at[j]) / (roll.at[j + 1] - roll.at[j]));
    roll.dice.forEach((path, i) => {
      const [x0, y0] = settled ? path[last] : path[j];
      const [x1, y1] = settled ? path[last] : path[j + 1];
      const value = settled ? values[i] ?? 1 : 1 + Math.floor((rel * 18 + i * 2 + 60) % 6);
      die(b, Math.round((x0 + (x1 - x0) * u) * 10) / 10, Math.round((y0 + (y1 - y0) * u) * 10) / 10, value, i);
    });
  }
  if (fade < 1) {
    for (let i = start; i < b.items.length; i++) {
      const it = b.items[i];
      it.alpha = Math.round((it.alpha ?? 1) * fade * 1000) / 1000;
    }
  }
}

/** 開場蓋在牌桌上的東西（第一局：抓位、玩家資訊；第二局起：骰盤與骰子、玩家資訊） @param {Builder} b */
export function introOverlay(b) {
  const intro = introOf(b.ui);
  if (!intro) {
    // 開始打牌之後面板還沒淡完（第十五局）
    const tail = /** @type {{rel:number}|undefined} */ (b.ui.introPanel);
    if (tail) infoPanel(b, tail.rel, introSpec(b.ui));
    return;
  }
  const I = introSpec(b.ui);
  if (intro.kind === 'dice') {
    diceRoll(b, intro.rel, I);
  } else {
    seatDraw(b, intro.rel);
  }
  infoPanel(b, intro.rel, I);
}
