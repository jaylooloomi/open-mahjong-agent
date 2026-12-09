// @ts-check
/**
 * 一將結束（影片特效）：紅底總結算面板 → 等待配桌的讀取字 → 配桌畫面。
 * 位置與大小量自參考影片 197–199 秒（總結算）與 756–757 秒（等待配桌、配桌）；
 * 卡片、頭像、徽章、背景都是本沙盒自己畫的（頭像用牌桌上的動物），不照影片的人物與大廳。
 *
 * ui.matchEnd：{stage:'summary'|'loading'|'matching', age, countdown, players:[{name, coins, score}], winners:number[], waiting, table}
 */
import * as L from './layout.js';
import { lookOf } from './theme.js';

/** @typedef {import('./win-scenes.js').Builder} Builder */

const fmt = (/** @type {number} */ n) => Math.round(n).toLocaleString('en-US');
const signed = (/** @type {number} */ n) => (n > 0 ? '' : n < 0 ? '-' : '') + fmt(Math.abs(n));
const clamp01 = (/** @type {number} */ v) => Math.max(0, Math.min(1, v));

/**
 * 量到的版面（邏輯座標 1150×720）：面板外框、四張卡片（自己那張在最左、比較寬）、底下一排鈕與倒數。
 */
export const MATCH_END_LAYOUT = Object.freeze({
  panel: Object.freeze({ x: 16, y: 40, w: 1118, h: 580 }),
  self: Object.freeze({ x: 90, y: 72, w: 220, h: 300 }),
  others: Object.freeze([380, 636, 894].map((x) => Object.freeze({ x, y: 104, w: 190, h: 262 }))),
  bar: Object.freeze({ y: 652, h: 68 }),
  buttons: Object.freeze([
    Object.freeze({ id: 'lobby', label: '回大廳', x: 80, w: 130, enabled: false }),
    Object.freeze({ id: 'again', label: '再玩一局', x: 720, w: 156, enabled: true }),
    Object.freeze({ id: 'bigger', label: '玩大局', x: 896, w: 154, enabled: false }),
  ]),
  countdown: Object.freeze({ cx: 1096, cy: 686, r: 24 }),
  /** 等待配桌：桌面變暗，正中金幣堆與兩行字（影片 756 秒） */
  loading: Object.freeze({ dim: 0.6, coinY: 330, textY: 420, subY: 500 }),
  /**
   * 配桌（量自影片 756.963–760.0 秒，第 45199 格出現）：梯形的牌桌，上、左、右三個座位框（人坐下來從「等待玩家入桌」換成「已入桌」），
   * 正中桌況一行與「等待 N 人…」，人到齊換「開桌 N 秒…」，下面你的頭像、綠色「離開配桌」鈕與一行說明。
   *   - 座位框：上 430–720 × 200–298，左 17–306 × 335–433，右 843–1133 × 335–433；頭像半徑 43，中心在框上緣下 13（上框 (575, 213)）；
   *     「已入桌」在框上緣下 77。你的頭像 (575, 482)。
   *   - 桌況 y 351、等的人數 y 406（數字粉紅大字）；離開配桌 488–662 × 537–600；說明 y 624。
   *   - 時間（出現後幾秒）：上家框 0.536、左 0.569、右 1.139 坐下（之後「開桌 1 秒」）；說明 1.607 起 0.13 秒淡入；
   *     2.144 整個暗下來（剩約 1/4 亮度），換「開桌 0 秒」、正中「讀取中…」；2.98 全黑，3.04 換新對手出場字卡。
   * 背景、頭像與字都是自己畫的，只對齊位置、大小與時間；說明那一行用自己的話。
   */
  matching: Object.freeze({
    infoY: 351, waitY: 406,
    seats: Object.freeze([
      Object.freeze({ x: 430, y: 200, w: 290, h: 98, at: 0.536 }),
      Object.freeze({ x: 17, y: 335, w: 289, h: 98, at: 0.569 }),
      Object.freeze({ x: 843, y: 335, w: 290, h: 98, at: 1.139 }),
    ]),
    avatarR: 43, avatarDy: 13, labelDy: 77, me: Object.freeze([575, 482]),
    leave: Object.freeze({ x: 488, y: 537, w: 174, h: 63 }),
    hintY: 624, hintAt: 1.607, hintFade: 0.13,
    dimAt: 2.144, dim: 0.75, loadingY: 512, blackAt: 2.98,
    seconds: 3.04,
  }),
});

/** @param {Builder} b */
export function matchEndOverlay(b) {
  const me = /** @type {Record<string, any>|null|undefined} */ (b.ui.matchEnd);
  if (!me) return;
  if (me.stage === 'matching') {
    matching(b, me);
    return;
  }
  summary(b, me);
  if (me.stage === 'loading') loading(b, me);
}

/** 紅底總結算面板 @param {Builder} b @param {Record<string, any>} me */
function summary(b, me) {
  const M = MATCH_END_LAYOUT;
  b.push({ type: 'rect', x: 0, y: 0, w: L.WIDTH, h: L.HEIGHT, fill: '#2a0204' });
  const P = M.panel;
  b.push({
    type: 'roundRect', x: P.x, y: P.y, w: P.w, h: P.h, r: 14,
    fill: { kind: 'linear', x0: 0, y0: P.y, x1: 0, y1: P.y + P.h, stops: [[0, '#c4141a'], [0.55, '#9c0a10'], [1, '#6e0408']] },
    stroke: '#f2b13a', lineWidth: 4,
    gt: { type: 'matchEnd', label: '一將結束', area: 'matchEnd', seat: null, index: 0 },
  });
  const viewer = b.viewer < 0 ? 0 : b.viewer;
  const players = /** @type {Array<Record<string, any>>} */ (me.players ?? []);
  const winners = new Set(/** @type {number[]} */ (me.winners ?? []));
  const words = ['自己', '下家', '對家', '上家'];
  // 自己、上家、對家、下家（影片由左到右）
  [0, 3, 2, 1].forEach((rel, k) => {
    const seat = (viewer + rel) % 4;
    const p = players[seat] ?? {};
    const r = k === 0 ? M.self : M.others[k - 1];
    card(b, r, seat, p, k === 0 ? null : words[rel], winners.has(seat), k === 0);
  });
  // 底下一排
  b.push({ type: 'rect', x: 0, y: M.bar.y, w: L.WIDTH, h: M.bar.h, fill: 'rgba(0,0,0,0.85)' });
  const by = M.bar.y + 12;
  for (const btn of M.buttons) {
    b.push({
      type: 'roundRect', x: btn.x, y: by, w: btn.w, h: 46, r: 8,
      fill: { kind: 'linear', x0: 0, y0: by, x1: 0, y1: by + 46, stops: [[0, '#fff4b0'], [0.5, '#f6c840'], [1, '#d88a10']] },
      stroke: '#7a4500', lineWidth: 2, alpha: btn.enabled ? 1 : 0.55,
      gt: { type: 'button', label: btn.label, area: 'matchEnd', seat: null, index: 0, enabled: btn.enabled },
    });
    b.text(btn.x + btn.w / 2, by + 31, btn.label, { size: 24, weight: 'bold', align: 'center', color: '#4a2400', alpha: btn.enabled ? 1 : 0.55 });
    if (btn.enabled && me.stage === 'summary') b.hit({ shape: 'rect', x: btn.x, y: by, w: btn.w, h: 46 }, { kind: 'matchEndNext' });
  }
  b.text(560, by + 31, '手氣正好，再來一將！', { size: 22, align: 'center', color: '#ffffff' });
  if (me.countdown != null) {
    const C = M.countdown;
    b.push({ type: 'circle', cx: C.cx, cy: C.cy, r: C.r, fill: '#d0121a', stroke: '#ffffff', lineWidth: 3 });
    b.text(C.cx, C.cy + 8, String(Math.max(0, Math.ceil(me.countdown))), { size: 22, weight: 'bold', align: 'center', color: '#ffffff' });
  }
}

/**
 * 一家的卡片：頭像、最終贏家徽章、名字與這一將的得分、幣。
 * @param {Builder} b @param {{x:number,y:number,w:number,h:number}} r @param {number} seat @param {Record<string, any>} p
 * @param {string|null} word @param {boolean} winner @param {boolean} self
 */
function card(b, r, seat, p, word, winner, self) {
  if (word) {
    b.text(r.x + r.w / 2, r.y - 10, word, { size: 22, weight: 'bold', align: 'center', color: '#ffe27a', stroke: '#5a1a00', strokeWidth: 3 });
  }
  const ph = Math.round(r.h * 0.62);
  b.push({
    type: 'roundRect', x: r.x, y: r.y, w: r.w, h: ph, r: 6,
    fill: { kind: 'linear', x0: 0, y0: r.y, x1: 0, y1: r.y + ph, stops: winner ? [[0, '#fff7d6'], [1, '#f3d27a']] : [[0, '#f4f4f6'], [1, '#c9c9d2']] },
    stroke: winner ? '#ffd24a' : '#ffffff', lineWidth: winner ? 4 : 2,
    gt: { type: 'matchEndCard', label: String(p.name ?? ''), area: 'matchEnd', seat, index: self ? 0 : 1 },
  });
  const look = lookOf(b.ui, seat);
  b.push({ type: 'avatar', kind: look.avatar, outfit: look.outfit, cx: r.x + r.w / 2, cy: r.y + ph * 0.4, r: Math.min(r.w, ph) * 0.26, mood: winner ? 'happy' : 'normal', active: false, facing: 0 });
  // 頭像的身體超出照片框的部分用面板底色蓋掉（影片的卡片是照片在上、文字在下的紅底）
  b.push({ type: 'rect', x: r.x - 4, y: r.y + ph, w: r.w + 8, h: r.h - ph + 40, fill: '#a80c12' });
  b.push({ type: 'roundRect', x: r.x, y: r.y, w: r.w, h: ph, r: 6, fill: 'rgba(0,0,0,0)', stroke: winner ? '#ffd24a' : '#ffffff', lineWidth: winner ? 4 : 2 });
  if (winner) {
    // 最終贏家：左上角金色緞帶（自己畫的）
    const x = r.x - 14;
    const y = r.y - 18;
    b.push({ type: 'polygon', points: [[x, y + 8], [x + 96, y + 8], [x + 88, y + 24], [x + 96, y + 40], [x, y + 40], [x + 8, y + 24]], fill: '#f6b81c', stroke: '#7a3e00', lineWidth: 2 });
    b.text(x + 48, y + 32, '最終贏家', { size: 18, weight: 'bold', align: 'center', color: '#5a2400' });
  }
  const ty = r.y + ph + 30;
  b.text(r.x + 6, ty, String(p.name ?? ''), { size: 22, weight: 'bold', color: '#ffe27a' });
  const score = Number(p.score ?? 0);
  b.text(r.x + 6, ty + 32, `得分：${signed(score)}`, { size: 20, color: '#ffffff' });
  b.text(r.x + 6, ty + 62, `幣：${fmt(Number(p.coins ?? 0))}`, { size: 20, color: '#ffffff' });
  if (self) b.text(r.x + 6, ty + 92, `胡牌：${Number(p.wins ?? 0)} 次`, { size: 20, color: '#ffffff' });
  // 幣不夠下一將：卡片正下方一行暗金色「金額不足」（影片第九局之後 952–956 秒，字的中心 y 598）
  if (p.short) {
    const item = b.text(r.x + r.w / 2, 606, '金額不足', { size: 22, weight: 'bold', align: 'center', color: '#d9a441' });
    item.gt = { type: 'matchShort', label: '金額不足', area: 'matchEnd', seat, index: 0 };
  }
}

/** 等待配桌中：桌面變暗、金幣堆、讀取字 @param {Builder} b @param {Record<string, any>} me */
function loading(b, me) {
  const G = MATCH_END_LAYOUT.loading;
  b.push({ type: 'rect', x: 0, y: 0, w: L.WIDTH, h: L.HEIGHT, fill: `rgba(0,0,0,${G.dim})`, gt: { type: 'matchLoading', label: '等待配桌中', area: 'matchEnd', seat: null, index: 0 } });
  for (let i = 0; i < 4; i++) {
    b.push({ type: 'ellipse', cx: 575, cy: G.coinY - i * 10, rx: 30, ry: 10, fill: '#f6c33a', stroke: '#9a5a00', lineWidth: 2 });
  }
  const dots = '.'.repeat(1 + (Math.floor(Number(me.age ?? 0) * 3) % 3));
  b.text(575, G.textY, `讀取中${dots}`, { size: 44, weight: 'bold', align: 'center', color: '#ffd24a', stroke: '#5a2a00', strokeWidth: 4 });
  b.text(575, G.subY, '等待配桌中，請稍後…', { size: 30, align: 'center', color: '#ffffff' });
}

/** 配桌：桌況、還差幾人、三個座位框、你的頭像、離開配桌 @param {Builder} b @param {Record<string, any>} me */
function matching(b, me) {
  const M = MATCH_END_LAYOUT.matching;
  const age = Math.max(0, Number(me.age ?? 0));
  b.push({ type: 'background', gt: { type: 'matching', label: '配桌', area: 'matchEnd', seat: null, index: 0 } });
  // 梯形的牌桌：木框＋綠色桌布（影片外框上緣 y 182、左右兩邊斜到畫面下緣）
  b.push({ type: 'polygon', points: [[245, 182], [905, 182], [1150, 580], [1150, 720], [0, 720], [0, 565]], radius: 26, fill: '#5a2c12' });
  b.push({
    type: 'polygon', points: [[258, 199], [892, 199], [1150, 612], [1150, 720], [0, 720], [0, 597]], radius: 20,
    fill: { kind: 'radial', x0: 575, y0: 400, r0: 40, x1: 575, y1: 420, r1: 620, stops: [[0, '#2f5223'], [0.45, '#173a14'], [1, '#07200a']] },
  });
  M.seats.forEach((seat, i) => {
    const seated = age >= seat.at;
    b.push({
      type: 'roundRect', x: seat.x, y: seat.y, w: seat.w, h: seat.h, r: 7,
      fill: seated
        ? { kind: 'linear', x0: 0, y0: seat.y, x1: 0, y1: seat.y + seat.h, stops: [[0, '#14343a'], [1, '#050f12']] }
        : 'rgba(70,70,70,0.55)',
      stroke: seated ? 'rgba(150,200,200,0.55)' : 'rgba(170,170,170,0.45)', lineWidth: 1.5,
      gt: { type: 'matchSeat', label: seated ? '已入桌' : '等待玩家入桌', area: 'matchEnd', seat: null, index: i },
    });
    blankAvatar(b, seat.x + seat.w / 2, seat.y + M.avatarDy, M.avatarR, seated);
    b.text(seat.x + seat.w / 2, seat.y + M.labelDy, seated ? '已入桌' : '等待玩家入桌', { size: seated ? 20 : 18, weight: 'bold', align: 'center', color: seated ? '#5fe3c0' : '#a9a9a9' });
  });
  b.text(575, M.infoY, String(me.table ?? ''), { size: 21, align: 'center', color: '#ffd23a' });
  const dark = age >= M.dimAt;
  const waiting = M.seats.filter((s) => age < s.at).length;
  const [label, count, unit] = waiting > 0 ? ['等待', waiting, '人…'] : ['開桌', dark ? 0 : 1, '秒…'];
  b.text(560, M.waitY, label, { size: 19, align: 'right', color: '#ffffff' });
  b.text(577, M.waitY - 1, String(count), { size: 40, weight: 'bold', align: 'center', color: '#ff86e0' });
  b.text(596, M.waitY, unit, { size: 19, align: 'left', color: '#ffffff' });
  blankAvatar(b, M.me[0], M.me[1], M.avatarR, true);
  const lv = M.leave;
  b.push({
    type: 'roundRect', x: lv.x, y: lv.y, w: lv.w, h: lv.h, r: lv.h / 2,
    fill: { kind: 'linear', x0: 0, y0: lv.y, x1: 0, y1: lv.y + lv.h, stops: [[0, '#5ad82e'], [0.5, '#3cc22a'], [1, '#55d222']] },
    stroke: '#e6e02a', lineWidth: 3,
    gt: { type: 'button', label: '離開配桌', area: 'matchEnd', seat: null, index: 1, enabled: false },
  });
  b.text(575, lv.y + lv.h / 2 + 1, '離開配桌', { size: 25, weight: 'bold', align: 'center', color: '#ffffff' });
  const hint = clamp01((age - M.hintAt) / M.hintFade);
  if (hint > 0) b.text(575, M.hintY, '配桌有時要等比較久，也可以換其他底台試試', { size: 19, align: 'center', color: '#ffffff', alpha: Math.round(hint * 1000) / 1000 });
  // 一出現從上一個畫面淡進來；開桌前整個暗下來寫「讀取中…」，之後全黑
  const k = clamp01(age / 0.2);
  if (k < 1) b.push({ type: 'rect', x: 0, y: 0, w: L.WIDTH, h: L.HEIGHT, fill: `rgba(0,0,0,${Math.round((1 - k) * 1000) / 1000})` });
  if (dark) {
    b.push({ type: 'rect', x: 0, y: 0, w: L.WIDTH, h: L.HEIGHT, fill: `rgba(0,0,0,${age >= M.blackAt ? 1 : M.dim})` });
    if (age < M.blackAt) b.text(575, M.loadingY, '讀取中…', { size: 32, weight: 'bold', align: 'center', color: '#ffffff' });
  }
}

/** 沒有照片的頭像：藍色圓盤、白邊、淺色人形（空位是灰的） @param {Builder} b @param {number} cx @param {number} cy @param {number} r @param {boolean} seated */
function blankAvatar(b, cx, cy, r, seated) {
  b.push({
    type: 'circle', cx, cy, r,
    fill: seated ? { kind: 'linear', x0: 0, y0: cy - r, x1: 0, y1: cy + r, stops: [[0, '#3d78b8'], [1, '#1d4a86']] } : { kind: 'linear', x0: 0, y0: cy - r, x1: 0, y1: cy + r, stops: [[0, '#6a6a6a'], [1, '#3e3e3e']] },
    stroke: seated ? '#ffffff' : '#9a9a9a', lineWidth: 3,
  });
  const body = seated ? '#c8f4ff' : '#a8a8a8';
  b.push({ type: 'circle', cx, cy: cy - r * 0.22, r: r * 0.33, fill: body });
  b.push({ type: 'ellipse', cx, cy: cy + r * 0.55, rx: r * 0.58, ry: r * 0.42, fill: body });
}

/**
 * 新對手出場字卡（量自參考影片 760.1–762.35 秒）：桌面全黑，右上大字，左邊站著那家的人物，
 * 下面一條深色橫幅寫名字（紅色緞帶）、地區與稱號，右邊幾道閃電。大字與閃電、緞帶都是本沙盒自己畫的，
 * 大字用「新對手登場」，不用影片的字。0.05 秒淡入，最後 0.1 秒淡出。
 */
export const OPPONENT_CARD_LAYOUT = Object.freeze({
  band: Object.freeze({ x: 0, y: 400, w: 1020, h: 270 }),
  person: Object.freeze({ cx: 210, cy: 250, r: 70 }),
  ribbon: Object.freeze({ x: 0, y: 512, w: 300, h: 50 }),
  where: Object.freeze({ x: 530, y: 500 }),
  title: Object.freeze({ x: 530, y: 585 }),
  headline: Object.freeze({ x: 760, y: 200, size: 78 }),
  seconds: 2.25,
});

/** @param {Builder} b */
export function opponentCardOverlay(b) {
  const card = /** @type {Record<string, any>|null|undefined} */ (b.ui.opponentCard);
  if (!card) return;
  const C = OPPONENT_CARD_LAYOUT;
  const age = Number(card.age ?? 0);
  const alpha = Math.min(clamp01(age / 0.05), clamp01((C.seconds - age) / 0.1));
  const start = b.items.length;
  b.push({
    type: 'rect', x: 0, y: 0, w: L.WIDTH, h: L.HEIGHT,
    fill: { kind: 'linear', x0: 0, y0: 0, x1: L.WIDTH, y1: L.HEIGHT, stops: [[0, '#0b1a3a'], [0.6, '#12325a'], [1, '#081022']] },
    gt: { type: 'opponentCard', label: String(card.name ?? ''), area: 'matchEnd', seat: card.seat ?? null, index: 0 },
  });
  // 閃電：右邊幾道折線（自己畫的）
  const bolts = [[[1150, 120], [1040, 230], [1080, 250], [960, 400]], [[1150, 330], [1070, 390], [1100, 410], [1010, 500]], [[860, 40], [820, 130], [850, 140], [790, 240]]];
  const flicker = 0.6 + 0.4 * Math.abs(Math.sin(age * 23));
  for (const pts of bolts) {
    for (let i = 0; i < pts.length - 1; i++) {
      b.push({ type: 'line', x1: pts[i][0], y1: pts[i][1], x2: pts[i + 1][0], y2: pts[i + 1][1], stroke: `rgba(190,255,140,${Math.round(flicker * 1000) / 1000})`, lineWidth: 4 });
    }
  }
  // 大字
  const H = C.headline;
  b.push({ type: 'roundRect', x: H.x - 230, y: H.y - 62, w: 460, h: 110, r: 16, fill: 'rgba(255,255,255,0.92)', stroke: '#ffd24a', lineWidth: 4 });
  b.text(H.x, H.y + 24, '新對手登場', {
    size: H.size, weight: 900, align: 'center', family: 'tile',
    color: { kind: 'linear', x0: 0, y0: H.y - 40, x1: 0, y1: H.y + 30, stops: [[0, '#ff5a3a'], [1, '#b0060c']] }, stroke: '#5a0000', strokeWidth: 4,
  });
  // 下面的橫幅
  const B = C.band;
  b.push({ type: 'polygon', points: [[B.x, B.y], [B.x + B.w, B.y], [B.x + B.w - 40, B.y + B.h], [B.x, B.y + B.h]], fill: 'rgba(20,20,24,0.92)', stroke: '#c8c8d0', lineWidth: 3 });
  // 人物（站在橫幅前面）
  const look = lookOf(b.ui, Number(card.seat ?? 0));
  const P = C.person;
  b.push({ type: 'avatar', kind: look.avatar, outfit: look.outfit, cx: P.cx, cy: P.cy, r: P.r, mood: 'happy', active: false, facing: 0 });
  // 名字緞帶
  const R = C.ribbon;
  b.push({ type: 'polygon', points: [[R.x, R.y], [R.x + R.w, R.y + 6], [R.x + R.w - 18, R.y + R.h / 2], [R.x + R.w, R.y + R.h - 4], [R.x, R.y + R.h]], fill: '#b8101a', stroke: '#ffe0a0', lineWidth: 2 });
  b.text(R.x + R.w / 2, R.y + 35, String(card.name ?? ''), { size: 26, weight: 'bold', align: 'center', color: '#ffffff' });
  b.text(C.where.x, C.where.y, String(card.location ?? ''), { size: 40, weight: 'bold', align: 'center', color: '#ffffff' });
  b.text(C.title.x, C.title.y, String(card.title ?? ''), { size: 40, weight: 'bold', align: 'center', color: '#c8f03a' });
  if (alpha < 1) {
    for (let i = start; i < b.items.length; i++) {
      const it = b.items[i];
      it.alpha = Math.round((it.alpha ?? 1) * alpha * 1000) / 1000;
    }
  }
}
