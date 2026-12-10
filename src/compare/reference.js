// @ts-check
/**
 * 參考影片（1150×720）上每個要比對的元素在哪裡、怎麼判斷有沒有出現。
 * 位置全部量自參考影片（跟 view/layout.js 的數字同源，但這裡獨立寫一份：比對的基準不能跟著被測的程式變）。
 * 人物、背景、名字、頭像這些原創美術不比。
 */

/** @typedef {import('./compare.js').ElementSpec} ElementSpec */
/** @typedef {import('./compare.js').BoxTuple} BoxTuple */

/** @param {number} x0 @param {number} y0 @param {number} x1 @param {number} y1 @returns {BoxTuple} */
const box = (x0, y0, x1, y1) => [Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1)];

/** 參考影片的格率（ffprobe：time_base 1/59711、每格 0.016747 秒，第 k 格從 k / 59.711 秒開始） */
export const VIDEO_FPS = 59.711;

/** 下方手牌第 i 格的左緣（16 格，間距 65.625，牌寬 65；第 17 張另放在 1076） */
export const handSlotX = (/** @type {number} */ i) => (i < 16 ? Math.round(7 + 65.625 * i) : 1076);

/** 手牌：16 格加另放的第 17 張。牌面 566..669；選起的牌往上浮 18。 */
function handElements() {
  /** @type {ElementSpec[]} */
  const out = [];
  for (let i = 0; i < 17; i++) {
    const x = handSlotX(i);
    out.push({
      id: `hand.${String(i).padStart(2, '0')}`,
      kind: 'hand',
      box: box(x + 4, 571, x + 61, 664),
      // 牌面占滿中間；上緣下方那條（副露比較矮，那裡是背景）也要是牌面。
      // 中間的門檻 0.25：圖案最密的牌變暗時很低（影片第四局 316、343、353 秒變暗的七筒只有 0.33–0.35），空格是 0
      present: [
        { color: 'face', box: box(x + 10, 580, x + 55, 655), min: 0.25 },
        { color: 'face', box: box(x + 18, 568, x + 47, 578), min: 0.3 },
      ],
      search: { sx: 5, dyMin: -22, dyMax: 5 },
      maxShift: TILE_SHIFT,
      level: true,
    });
  }
  return out;
}

/**
 * 牌容許的偏移：字型不同（例如北、南用系統楷書），字在牌面上的位置會差 2–3 px，
 * 對齊是照圖案找的，所以牌的位置要差到 4 px 以上才算錯。
 */
const TILE_SHIFT = 3;

/** 下方副露：每組三張，第 g 組從 12 + 192g 起，間距 57、牌寬 56，牌面 584..656。 */
function meldElements() {
  /** @type {ElementSpec[]} */
  const out = [];
  for (let g = 0; g < 5; g++) {
    for (let j = 0; j < 3; j++) {
      const x = 12 + 192 * g + 57 * j;
      out.push({
        id: `meld.${g}.${j}`,
        kind: 'meld',
        box: box(x + 3, 587, x + 53, 653),
        present: [
          { color: 'face', box: box(x + 8, 596, x + 48, 650), min: 0.35 },
          { color: 'face', box: box(x + 12, 566, x + 44, 578), max: 0.15 },
        ],
        search: { sx: 5, dyMin: -5, dyMax: 5 },
        maxShift: TILE_SHIFT,
        level: true,
      });
    }
  }
  return out;
}

/**
 * 四家牌河：每張 35×51（牌面上 43 px），間距 36，第二排往下 40。
 * 下 y440 從 x252 往右 12 張（第三局你第 10 張還在同一排）、右 y318 從 x805 往左 7 張、上 y237 從 x721 往左 8 張（第六局對家第 8 張還在同一排）、
 * 左 y318 從 x313 往右 7 張（第二局下家第 7 張還在同一排）。
 * 下方第二排跟花牌同一排，位置依花的張數而定，不列入（參考影片第一局沒有用到）。
 */
export const RIVERS = Object.freeze([
  { seat: 'bottom', x: 252, y: 440, dx: 36, cols: 12, rows: 1 },
  { seat: 'right', x: 805, y: 318, dx: -36, cols: 7, rows: 2 },
  { seat: 'top', x: 721, y: 237, dx: -36, cols: 8, rows: 2 },
  { seat: 'left', x: 313, y: 318, dx: 36, cols: 7, rows: 2 },
]);

function riverElements() {
  /** @type {ElementSpec[]} */
  const out = [];
  for (const g of RIVERS) {
    for (let row = 0; row < g.rows; row++) {
      for (let i = 0; i < g.cols; i++) {
        const x = g.x + g.dx * i;
        const y = g.y + 40 * row;
        out.push({
          id: `river.${g.seat}.${row}.${i}`,
          kind: 'river',
          box: box(x + 3, y + 3, x + 32, y + 40),
          present: [{ color: 'face', box: box(x + 8, y + 8, x + 27, y + 36), min: 0.3 }],
          search: { sx: 5, dyMin: -5, dyMax: 5 },
          maxShift: TILE_SHIFT,
        });
      }
    }
  }
  return out;
}

/** 花牌：你的在 232 + 36k、y484（35×49）；對家的在 742 − 21k、y217（20×29）；左右兩家疊成一小堆。 */
function flowerElements() {
  /** @type {ElementSpec[]} */
  const out = [];
  const search = { sx: 5, dyMin: -5, dyMax: 5 };
  for (let k = 0; k < 5; k++) {
    const x = 232 + 36 * k;
    out.push({
      id: `flower.bottom.${k}`,
      kind: 'flower',
      box: box(x + 3, 487, x + 32, 522),
      present: [{ color: 'face', box: box(x + 8, 492, x + 27, 518), min: 0.3 }],
      search,
      maxShift: TILE_SHIFT,
    });
  }
  for (let k = 0; k < 6; k++) {
    const x = 742 - 21 * k;
    out.push({
      id: `flower.top.${k}`,
      kind: 'flower',
      box: box(x + 2, 219, x + 18, 241),
      present: [{ color: 'face', box: box(x + 4, 222, x + 16, 238), min: 0.3 }],
      search,
      maxShift: TILE_SHIFT,
    });
  }
  // 左右兩家只有一張花時牌面只佔框的兩成多（字的筆畫不算牌面）：第二十一局上家一張夏，影片 0.268、重播 0.239，門檻放到 0.2
  out.push(
    { id: 'flower.left', kind: 'flower', box: box(303, 240, 345, 272), present: [{ color: 'face', box: box(308, 246, 338, 268), min: 0.2 }], search, maxShift: TILE_SHIFT },
    // 下家量自第二局（117、141 秒）：右邊牌牆下端旁
    { id: 'flower.right', kind: 'flower', box: box(957, 452, 993, 482), present: [{ color: 'face', box: box(963, 461, 988, 477), min: 0.2 }], search, maxShift: TILE_SHIFT },
  );
  return out;
}

/** 出牌倒數：你 (576,472)、右 (859,325)、上 (576,259)、左 (300,329)、有提示列時在正中 (575,378)。 */
export const TIMER_SPOTS = Object.freeze([
  { seat: 'bottom', cx: 576, cy: 472 },
  { seat: 'right', cx: 859, cy: 325 },
  { seat: 'top', cx: 576, cy: 259 },
  { seat: 'left', cx: 300, cy: 329 },
  { seat: 'center', cx: 575, cy: 378 },
]);

function timerElements() {
  return TIMER_SPOTS.map((s) => /** @type {ElementSpec} */ ({
    id: `timer.${s.seat}`,
    kind: 'timer',
    box: box(s.cx - 13, s.cy - 15, s.cx + 13, s.cy + 15),
    present: [{ color: 'timer', box: box(s.cx - 15, s.cy - 15, s.cx + 15, s.cy + 15), min: 0.15 }],
    search: { sx: 5, dyMin: -5, dyMax: 5 },
    maxShift: 4,
  }));
}

/**
 * 出牌放大圈（黑底、金框）停住時的中心，量自影片 25 次出牌（黑色圓盤的外框，四家各自每次都一樣）：
 * 你 (574.5,521.5)、右 (871,323.5)、上 (574.5,206.5)、左 (298,323.5)，牌面 78×103。
 */
export const POP_SPOTS = Object.freeze([
  { seat: 'bottom', cx: 574.5, cy: 521.5 },
  { seat: 'right', cx: 871, cy: 323.5 },
  { seat: 'top', cx: 574.5, cy: 206.5 },
  { seat: 'left', cx: 298, cy: 323.5 },
]);

function popElements() {
  return POP_SPOTS.map((s) => /** @type {ElementSpec} */ ({
    id: `pop.${s.seat}`,
    kind: 'pop',
    box: box(s.cx - 34, s.cy - 46, s.cx + 34, s.cy + 46),
    present: [
      { color: 'dark', box: box(s.cx - 66, s.cy - 8, s.cx - 48, s.cy + 8), min: 0.5 },
      { color: 'dark', box: box(s.cx + 48, s.cy - 8, s.cx + 66, s.cy + 8), min: 0.5 },
      // 牌面：一筒的大綠圓蓋住這個窗的大半，影片裡只量到 0.29–0.30（第四局上家打的一筒），所以門檻放在 0.2
      { color: 'face', box: box(s.cx - 25, s.cy - 35, s.cx + 25, s.cy + 35), min: 0.2 },
    ],
    search: { sx: 5, dyMin: -5, dyMax: 5 },
  }));
}

/**
 * 提示列的圓鈕（中心 y 490）。三種排法量自參考影片：
 *   一般：吃 137、碰 317、槓 497、聽 676、胡 856；
 *   第一次可以聽：吃 135、碰 282、槓 428、聽 575、胡（自摸）888，聽的右邊有一段說明；
 *   之後的補聽列：補聽 707、補槓 887。取消鈕 986..1085 × 468..511。
 */
export const BUTTON_XS = Object.freeze([135, 137, 282, 317, 428, 497, 575, 676, 707, 856, 887, 888]);

function buttonElements() {
  /** @type {ElementSpec[]} */
  const out = [];
  // 一個字的鈕（位置很近的 135/137 合成一個）。字的上下左右四邊都要是圓鈕的底（深色、亮起來的橘紅或亮藍；
  // 只看左右兩邊會被影片牌牆末端的白色側面加上桌邊的暗角誤認）；
  // 鈕的左右外側不能有白字（不然是旁邊 31 px 那顆：856 對 887、676 對 707，或 856 對 888）。
  for (const cx of [137, 282, 317, 428, 497, 575, 676, 856, 888]) {
    out.push({
      id: `button.${cx}`,
      kind: 'button',
      box: box(cx - 30, 460, cx + 30, 520),
      present: [
        { color: 'white', box: box(cx - 22, 468, cx + 22, 512), min: 0.06 },
        { color: 'disc', box: box(cx - 40, 482, cx - 30, 498), min: 0.5 },
        { color: 'disc', box: box(cx + 30, 482, cx + 40, 498), min: 0.5 },
        { color: 'discTop', box: box(cx - 8, 447, cx + 8, 457), min: 0.5 },
        { color: 'disc', box: box(cx - 8, 523, cx + 8, 533), min: 0.5 },
        { color: 'white', box: box(cx - 64, 472, cx - 52, 508), max: 0.02 },
        { color: 'white', box: box(cx + 52, 472, cx + 64, 508), max: 0.02 },
      ],
      search: { sx: 5, dyMin: -4, dyMax: 4 },
      maxShift: 3,
    });
  }
  // 兩個字的鈕（補聽、補槓）：字寬約 80，左右兩半都要有字（一個字的胡 888 不算），左右兩邊看字外面那一圈
  for (const cx of [707, 887]) {
    out.push({
      id: `button.${cx}`,
      kind: 'button',
      box: box(cx - 42, 462, cx + 42, 518),
      present: [
        { color: 'white', box: box(cx - 40, 470, cx - 22, 510), min: 0.05 },
        { color: 'white', box: box(cx + 22, 470, cx + 40, 510), min: 0.05 },
        { color: 'disc', box: box(cx - 50, 484, cx - 44, 496), min: 0.5 },
        { color: 'disc', box: box(cx + 44, 484, cx + 50, 496), min: 0.5 },
        { color: 'discTop', box: box(cx - 8, 447, cx + 8, 457), min: 0.5 },
        { color: 'disc', box: box(cx - 8, 523, cx + 8, 533), min: 0.5 },
      ],
      search: { sx: 5, dyMin: -5, dyMax: 5 },
      maxShift: 3,
    });
  }
  out.push({
    id: 'button.cancel',
    kind: 'button',
    box: box(990, 471, 1081, 508),
    present: [{ color: 'red', box: box(992, 472, 1080, 507), min: 0.3 }],
    search: { sx: 5, dyMin: -4, dyMax: 4 },
    maxShift: 3,
  });
  return out;
}

/**
 * 吃碰槓的大字（出現約 1 秒，之後約 10 格淡掉）：字身（奶油色）停住時的框中心，量自影片四次喊聲——
 * 你 (573.5,492.5)、右 (843.5,335.5)、上 (574.5,224)；左沒出現過，跟右邊左右對稱。字身約 98×94。
 */
function calloutElements() {
  const spots = [
    { seat: 'bottom', cx: 573.5, cy: 492.5 },
    { seat: 'right', cx: 843.5, cy: 335.5 },
    { seat: 'top', cx: 574.5, cy: 224 },
    { seat: 'left', cx: 306.5, cy: 335.5 },
  ];
  return spots.map((s) => /** @type {ElementSpec} */ ({
    id: `callout.${s.seat}`,
    kind: 'callout',
    box: box(s.cx - 50, s.cy - 50, s.cx + 50, s.cy + 50),
    present: [{ color: 'gold', box: box(s.cx - 50, s.cy - 50, s.cx + 50, s.cy + 50), min: 0.12 }],
    search: { sx: 8, dyMin: -8, dyMax: 8 },
    nccMin: 0.5,
    maxShift: 4,
  }));
}

/** 聽牌圓章（青綠）：右 (885,140)、上 (673.5,103)、左 (253,140)（左右都是圓心往左上 4.5、3.5 的 30×30 窗）。 */
function badgeElements() {
  const spots = [
    { seat: 'right', cx: 885, cy: 140 },
    { seat: 'top', cx: 673.5, cy: 103 }, // 量自第二局 181.6 秒（對家聽牌）
    { seat: 'left', cx: 253, cy: 140 }, // 量自第四局（上家 337.8 秒聽牌）：圓心 (257.5,143.5)
  ];
  return spots.map((s) => /** @type {ElementSpec} */ ({
    id: `badge.${s.seat}`,
    kind: 'badge',
    // 只比圓章裡面（外面是人物、背景，原創美術不比）
    box: box(s.cx - 15, s.cy - 15, s.cx + 15, s.cy + 15),
    present: [{ color: 'teal', box: box(s.cx - 18, s.cy - 18, s.cx + 18, s.cy + 18), min: 0.2 }],
    search: { sx: 4, dyMin: -4, dyMax: 4 },
  }));
}

/** 剩餘張數（右上，白字）與狀態列的數字（幣、分、戰）。 */
function textElements() {
  /** @type {Array<[string, BoxTuple]>} */
  const boxes = [
    ['counter', box(792, 16, 846, 48)],
    ['status.coins', box(368, 681, 452, 703)],
    ['status.points', box(556, 681, 590, 703)],
    ['status.battle', box(752, 681, 800, 703)],
  ];
  return boxes.map(([id, b]) => /** @type {ElementSpec} */ ({
    id,
    kind: 'text',
    box: b,
    present: [{ color: 'bright', box: b, min: 0.05 }],
    search: { sx: 4, dyMin: -3, dyMax: 3 },
  }));
}

/** 參考影片第一局要比的全部元素 */
export const REFERENCE_ELEMENTS = Object.freeze([
  ...handElements(),
  ...meldElements(),
  ...riverElements(),
  ...flowerElements(),
  ...timerElements(),
  ...popElements(),
  ...buttonElements(),
  ...calloutElements(),
  ...badgeElements(),
  ...textElements(),
]);
