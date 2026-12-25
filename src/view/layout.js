// @ts-check
/**
 * 1150×720 邏輯座標的版面幾何（純資料與純函式，Node 與瀏覽器共用）。
 *
 * 數值的來源（docs/reference-measurements.md 有逐項紀錄與重量方法）：
 *   - 量自使用者提供的 1150×720 參考截圖：逐像素比對顏色找出邊界，只量位置與大小，不取用任何圖案。
 *     手牌、下方花牌、對手牌架、上方花牌、四面牌牆、桌框、動作列五顆圓鈕與取消、
 *     可取牌的放大圈、倒數、頂列按鈕與剩餘牌數框、狀態列的門風。
 *   - 參考截圖是開局第一打，看不到牌河、左右兩家的花牌與右邊牌牆：這些由本沙盒自行設計，
 *     放在不與量到的元素重疊的位置（右牆依左牆對稱推得）。
 *
 * 畫面相對位置 position：0 下（觀看者）、1 右（下家）、2 上（對家）、3 左（上家）。
 */

export const WIDTH = 1150;
export const HEIGHT = 720;
export const ASPECT = WIDTH / HEIGHT;

export const POSITION = Object.freeze({ BOTTOM: 0, RIGHT: 1, TOP: 2, LEFT: 3 });
export const POSITION_NAMES = Object.freeze(['bottom', 'right', 'top', 'left']);

/** 座位 → 畫面位置。viewer < 0（旁觀）時座位 0 在下方。 */
export function relativePosition(/** @type {number} */ seat, /** @type {number} */ viewer) {
  return viewer < 0 ? seat : (seat - viewer + 4) % 4;
}

/** 畫面位置 → 座位。 */
export function seatAtPosition(/** @type {number} */ position, /** @type {number} */ viewer) {
  return viewer < 0 ? position : (viewer + position) % 4;
}

/** @typedef {{x:number, y:number, w:number, h:number}} Rect */

// ── 下方（觀看者）手牌 ──────────────────────────────────────────────
export const HAND = Object.freeze({
  slots: 16,
  tileW: 65,
  tileH: 113, // 556..669，上緣 10 px 為牌背色（站立牌的頂面）
  top: 556,
  edge: 10,
  raise: 18, // 選起的牌上浮
  hoverRaise: 6,
  extraX: 1076, // 剛摸到／吃碰後待打的第 17 張
});

export const handSlotX = (/** @type {number} */ i) => Math.round(7 + 65.625 * i);
export const HAND_SLOT_X = Object.freeze(Array.from({ length: 16 }, (_, i) => handSlotX(i)));

/**
 * 下方手牌的槽位：暗手從槽位 3×副露數 起排到 15（靠右對齊）。
 * @param {number} meldCount
 * @param {number} mainCount 不含另放那張的暗手張數
 * @returns {number[]} 每張牌的 x
 */
export function bottomHandXs(meldCount, mainCount) {
  const first = Math.max(0, 16 - mainCount);
  return Array.from({ length: mainCount }, (_, j) => handSlotX(Math.min(15, first + j)));
}

/** 下方暗手可用的槽位數。 */
export const bottomHandCapacity = (/** @type {number} */ meldCount) => Math.max(0, 16 - 3 * meldCount);

// ── 下方副露 ────────────────────────────────────────────────────────
export const MELD = Object.freeze({
  // 每組左緣與組內牌距量自影片第四局 389.5 秒最下面那條白色牌身：吃的那組 13..66、70..124、128..182，
  // 暗槓三張連成 206..376，所以牌距 57.5（之前用的 57 到第三張差 1–2 px）
  starts: Object.freeze([12.5, 205, 397.5, 590, 782.5]),
  tileW: 56,
  pitch: 57.5,
  top: 584,
  h: 82, // 584..666（量自參考影片 47 秒），下緣 10 px 牌背色、往上 12 px 淺灰前緣
  edge: 10,
  raisedTop: 556, // 槓的第四張疊在中間那張上
  raisedH: 86,
  raisedEdge: 11,
  /**
   * 疊上去那張的圖案是平放的圖案上下壓扁成 0.85、再往下 3 px（從牌頂算）：影片第四局 389.5 秒暗槓的七筒，
   * 圓點 15×12、紅點兩排在 587.7、602.6（平放的版型是 15×15、589.5、607）
   */
  raisedGlyph: Object.freeze({ squash: 0.85, dy: 3 }),
  /** 暗槓蓋著的牌（影片第四局 389 秒）：牌背 584..640，近端牌側上面 12 px 牌背色（比牌背亮）、下面 14 px 白色牌身到 666 */
  down: Object.freeze({ side: 12, face: 14 }),
});

/** 下方第 k 組副露的左緣（五組以後每組再往右 192.5）。 */
export const meldStartX = (/** @type {number} */ k) => MELD.starts[k] ?? MELD.starts[MELD.starts.length - 1] + (k - MELD.starts.length + 1) * 192.5;

// ── 下方花牌 ────────────────────────────────────────────────────────
/** 參考影片你的花在 232..267 × 481..533（牌面 481..525、牌邊 526..532）。超過 span 張時壓縮間距，佔的寬度不變。 */
export const FLOWER = Object.freeze({ x: 232, dx: 36, y: 481, w: 35, h: 52, edge: 7, span: 5 });

/**
 * 下方第 i 張花。
 * @param {number} i
 * @param {number} [count] 花的總張數（超過 FLOWER.span 張時壓縮）
 * @returns {Rect}
 */
export function bottomFlowerRect(i, count = 1) {
  const pitch = count > FLOWER.span ? ((FLOWER.span - 1) * FLOWER.dx) / (count - 1) : FLOWER.dx;
  return { x: FLOWER.x + pitch * i, y: FLOWER.y, w: FLOWER.w, h: FLOWER.h };
}

// ── 對手花牌 ────────────────────────────────────────────────────────
/**
 * 上方：參考畫面對家的花在牌牆那一排、牌牆右端之外（742..762 × 217..246），往左排向牌牆。
 * 左右兩家（本沙盒設計）：沿著牌牆內側斜排，夾在牌牆與牌河之間。
 */
export const OPPONENT_FLOWER = Object.freeze({
  // 影片兩張緊靠著：牌面 723..762（每張 19.5）、217..245
  top: Object.freeze({ x: 742.5, dx: -19.5, y: 217, w: 19.5, h: 29 }),
  // 上家：平躺在他面前、左邊牌牆上端旁，從他的左手端（遠端）排起，下一張往近端疊（近的蓋住遠的）。
  // 牌面是平行四邊形（farOuter、farInner、nearInner 三個角），牌身往下擠出 side px，近緣與朝桌心那一側都看得到牌側。
  // 量自影片第四局第 21490 格（一張）：牌面 316..334.3 × 247.6..257.6、近緣 313..331 再往下 4.2 px 到 261.8；
  // 第一局第 5553 格（兩張）：第二張往左 4.8、往下 6.6（兩張連成 307.5..334.3 × 247.6..268.5）。
  left: Object.freeze({ farOuter: Object.freeze([316, 247.6]), farInner: Object.freeze([334.3, 247.6]), nearInner: Object.freeze([331.2, 257.6]), dx: -4.8, dy: 6.6, side: 4.2, span: 6 }),
  // 下家在右邊牌牆的下端（第二局 117 秒一張：牌面 966..987 × 465..476、下緣到 479；141 秒疊第二張，往左上錯開）。
  right: Object.freeze({ x: 965.5, dx: -4, y: 464.5, dy: -6.5, w: 22, h: 15 }),
});

/**
 * 上家第 i 張花的牌面四邊形；超過 span 張時壓縮間距（佔的範圍不變），才不會碰到左邊牌牆。
 * @param {number} i
 * @param {number} [count] 花的總張數
 * @returns {{farOuter:number[], farInner:number[], nearOuter:number[], nearInner:number[]}}
 */
export function leftFlowerQuad(i, count = 1) {
  const g = OPPONENT_FLOWER.left;
  const k = count > g.span ? (i * (g.span - 1)) / (count - 1) : i;
  const at = (/** @type {readonly number[]} */ p) => [p[0] + g.dx * k, p[1] + g.dy * k];
  const farOuter = at(g.farOuter);
  const farInner = at(g.farInner);
  const nearInner = at(g.nearInner);
  return { farOuter, farInner, nearInner, nearOuter: [nearInner[0] + farOuter[0] - farInner[0], nearInner[1] + farOuter[1] - farInner[1]] };
}

/**
 * 對手第 i 張花佔的範圍（上家連牌側）。
 * @param {number} position
 * @param {number} i
 * @param {number} [count] 花的總張數（上家超過 OPPONENT_FLOWER.left.span 張時壓縮）
 * @returns {Rect}
 */
export function opponentFlowerRect(position, i, count = 1) {
  if (position === POSITION.TOP) {
    const g = OPPONENT_FLOWER.top;
    return { x: g.x + g.dx * i, y: g.y, w: g.w, h: g.h };
  }
  if (position === POSITION.LEFT) {
    const q = leftFlowerQuad(i, count);
    const xs = [q.farOuter[0], q.farInner[0], q.nearOuter[0], q.nearInner[0]];
    const x = Math.min(...xs);
    const y = q.farOuter[1];
    return { x, y, w: Math.max(...xs) - x, h: q.nearOuter[1] + OPPONENT_FLOWER.left.side - y };
  }
  const g = OPPONENT_FLOWER.right;
  // 每一張都往左上疊（影片第二十七局第 217340 格三張：牌面連成 957.5..987.5 × 452..479，每張往左 4、往上 6.5）
  return { x: g.x + g.dx * i, y: g.y + g.dy * i, w: g.w, h: g.h };
}

// ── 牌河 ────────────────────────────────────────────────────────────
/** 四家牌河的牌（參考影片：35×51，牌底 10）。 */
export const RIVER = Object.freeze({ tileW: 35, tileH: 51, edge: 8 });

/**
 * 牌河最新那張上方的指標（量自參考影片）：上寬下尖，寬 24、高 24（第二局 127 秒逐列量橘紅本體，連邊上那條亮橘線：
 * 上緣下 3 列寬 21、往下每列窄 1 px）；尖端在牌上緣上方 1.5 px、中心比牌中心偏右 1 px；
 * 落進牌河後先停 0.2 秒，之後每 1.02 秒一輪：0.34 秒等速往下 15 px、在下面停 0.08 秒、0.32 秒等速回來、在上面停 0.28 秒
 * （逐格追指標的紅色：第一局你打南第 3613 格落下、3625 起往下、3646–3650 在最下面、3671 回到上面；
 * 第二局對家打四筒第 7556 格落下、7568 與 7629 兩次起往下，一輪 61 格）。
 */
export const RIVER_POINTER = Object.freeze({ w: 24, h: 24, dx: 1, lift: 1.5, rest: 0.2, down: 0.34, hold: 0.08, up: 0.32, idle: 0.28, depth: 15 });

/**
 * 指標落下多少 px：age = 落進牌河後幾秒（不知道就停在最上面）。
 * @param {number|undefined} age
 */
export function pointerDrop(age) {
  const P = RIVER_POINTER;
  if (age === undefined || !(age >= P.rest)) return 0;
  const phase = (age - P.rest) % (P.down + P.hold + P.up + P.idle);
  if (phase < P.down) return (P.depth * phase) / P.down;
  if (phase < P.down + P.hold) return P.depth;
  if (phase < P.down + P.hold + P.up) return P.depth * (1 - (phase - P.down - P.hold) / P.up);
  return 0;
}

/**
 * 重播：你拖著要打的牌（量自參考影片兩局共十二次出牌）。拿起的牌比手牌大一點：寬 67.5、高 120（上緣牌背色 12.4 px；
 * 手牌是 65×113、10 px）。第五局逐列量左右緣（亮度過半的位置）：第一局 29.1、81.3 秒，第五局 413.5、421.2、467.0 秒
 * 都是 67.0–67.6（原本畫成跟手牌一樣寬，量到 64–65），高度約 120（413.5 秒 306.3–426.0），中心不變。
 * 拿起時牌中心在原位上方，高度跟著手指每次不同（第一局 468–490.5、第二局 470–488，劇本每一步用 lift 寫，沒寫就用 liftY）；
 * 放開的地方 from 是牌的中心。手牌留下空位，左邊的牌往左讓 8 px、右邊的往右讓 9 px（另放的第 17 張不動）。
 */
export const HAND_DRAG = Object.freeze({ liftY: 476, tileW: 67.5, tileH: 120, edge: 12.4, spreadLeft: 8, spreadRight: 9 });

/**
 * 重播：聽牌之後你摸牌，一隻手捏著摸到的那張停在右下角（手是本沙盒自己畫的卡通手指）。逐格量自影片第三局
 * 摸七條 284.102、摸八筒 292.090 兩次：每 1–3 格量牌底那條邊的斜率與位置，再沿牌的中軸往上找手指從牌面下緣上方多高開始
 * （量法先拿我們自己畫的牌與手指校正過）。
 *   - 大小：牌面下緣往上 12–24 px 那幾條線上，牌兩側白色的最外緣量寬（我們 61.5 寬的牌量到 59）。沒胡那張從頭到尾
 *     量到 50.5，也就是 0.862 倍（53×78.4、牌底 9.3）；胡牌那張一開始一樣 51，0.1 到 1.0 秒等速放大到 59–60（61.5×91、
 *     牌底 10.8），之後不再變（手指抬開、整張露出來也一樣大）。縮放時牌面下緣的中點不動（位置量的就是這個點）。
 *   - 一出現直立、中心 (1103.5,591)；0 到 1.0 秒等速往右轉到 24.05°（胡牌那次 24.2°）。影片量到 24.0°、23.65°；
 *     同一套量法量我們的牌，小的那張少 0.05°、放大完的少 0.55°（牌角的圓弧），下面的角度都已補回。
 *   - 沒胡（摸七條）：中心等速移到 (1093.3,553.5)；1.83–2.11 秒手指抬開、牌往右下掉 15 px 到 (1098.6,568.1)、轉回 21.8°（drop）。
 *   - 胡牌（摸八筒）：中心先慢後快（照進度平方）移到 (1098.5,579)；1.3–2.5 秒慢慢往右下挪到 (1104,585)、少轉 1.2°（settle）；
 *     2.588 秒起手指抬到牌的上緣、牌往下滑到 (1104,596)、轉回 20.9°，先快後慢（reveal）。
 * 手指（tip、winTip）：指尖在牌面下緣上方幾 px，照時間內插。影片的指尖是圓的（左右 16 px 處比正中高約 8 px），
 * 最低點在牌的中軸往右 4 px（fingerDx）；後面兩根彎起來的手指不比指尖低。
 * 倒數走完前一格放回右邊另放的位置。
 */
export const AUTO_DRAW = Object.freeze({
  /** 胡牌那張放大完的大小；沒胡那張、胡牌一開始是 small 倍，胡牌在 grow 這段時間等速放大 */
  tileW: 61.5,
  tileH: 91,
  edge: 10.8,
  small: 0.862,
  grow: Object.freeze({ from: 0.1, to: 1.0 }),
  start: Object.freeze({ cx: 1103.5, cy: 591 }),
  end: Object.freeze({ cx: 1093.3, cy: 553.5 }),
  winEnd: Object.freeze({ cx: 1098.5, cy: 579 }),
  angle: 0.4198,
  winAngle: 0.423,
  tiltFrom: 0,
  tiltTo: 1,
  /** 沒胡：手指抬開、牌往右下掉（影片第 17073–17090 格，牌面下緣 584.7 → 600.1、24.0° → 21.7°，等速） */
  drop: Object.freeze({ from: 1.83, to: 2.11, cx: 1098.6, cy: 568.1, angle: -0.0398 }),
  /** 胡：牌慢慢往右下挪（影片 1.3–2.5 秒，牌面下緣 610.7 → 616.7，約等速；1.66–1.99 秒的金光蓋到牌底，那幾格量不準） */
  settle: Object.freeze({ from: 1.3, to: 2.5, cx: 1104, cy: 585, angle: -0.021 }),
  /**
   * 胡：手指抬到牌的上緣、牌往下滑（影片第 17596–17612 格，牌面下緣 616.8 → 628.4）：先快後慢，
   * 進度照 1 − e^(−t/0.06) 走、0.3 秒時補滿（影片 0.025 秒走了 37%、0.04 秒一半、0.14 秒 85%）
   */
  reveal: Object.freeze({ from: 2.588, seconds: 0.3, ease: 0.06, cx: 1104, cy: 596, angle: -0.038 }),
  /**
   * [秒, 指尖在牌面下緣上方幾 px]：沒胡（影片 1.86 秒前停在 32，0.25 秒內抬到 69）。數字是影片量到的減 2.5：
   * 同一套量法量我們畫的手指會多 2.5 px（指尖外框那條線不算膚色）。
   */
  tip: Object.freeze([[0, 4.5], [0.1, 4.5], [0.5, 16.5], [1, 29.5], [1.86, 29.5], [2.04, 60.5], [2.11, 66.5]]),
  /** 胡：影片 1.0 秒停在 36，1.3–2.5 秒慢慢抬到 54，2.6 秒起 0.23 秒內抬到牌的上緣（80）；一樣減 2.5 */
  winTip: Object.freeze([[0, 4.5], [0.1, 5.5], [0.5, 17.5], [1, 33.5], [1.3, 33.5], [1.6, 37.5], [2.5, 51.5], [2.6, 53.5], [2.63, 65.5], [2.7, 72.5], [2.83, 77.5]]),
  fingerW: 60,
  fingerDx: 4,
  /** 牌放回另放的位置：倒數走完前一格 */
  release: 1 / 59.711,
  /**
   * 摸到的是胡牌（接著出自摸的提示）：1.66–1.99 秒牌的左下方一團金光（中心約 (1079,563)：影片金光左緣在第 15 張手牌上緣
   * x≈1022，往右 30 px 內由淡變濃），2.63 秒起一團粉紅爆光（中心約 (1104,591)，0.07 秒內放大到半徑 110）一直到放回去（影片第三局第 17540–17560、17598–17619 格）。
   */
  gold: Object.freeze({ from: 1.66, to: 1.99, fade: 0.08, cx: 1079, cy: 563, r: 62 }),
  burst: Object.freeze({ from: 2.63, grow: 0.07, cx: 1104, cy: 591, r: 110, rays: 14 }),
});

/**
 * 聽牌後自動摸到的那張這一刻的中心、角度與大小（scale 倍的 tileW×tileH，見 AUTO_DRAW）。
 * 下面的中心都是照放大完的牌寫的；縮小的牌照牌面下緣的中點不動換算。
 * @param {number} age 摸牌後幾秒 @param {boolean} win 摸到的是胡牌
 * @returns {{cx:number, cy:number, angle:number, scale:number}}
 */
export function autoDrawPose(age, win) {
  const P = AUTO_DRAW;
  const lin = (/** @type {number} */ v) => Math.max(0, Math.min(1, v));
  const k = lin((age - P.tiltFrom) / (P.tiltTo - P.tiltFrom));
  const end = win ? P.winEnd : P.end;
  const m = win ? k * k : k;
  let cx = P.start.cx + (end.cx - P.start.cx) * m;
  let cy = P.start.cy + (end.cy - P.start.cy) * m;
  let angle = (win ? P.winAngle : P.angle) * k;
  /** @param {{cx:number, cy:number, angle:number}} to @param {number} p @param {{cx:number, cy:number}} from */
  const move = (to, p, from) => {
    cx += (to.cx - from.cx) * p;
    cy += (to.cy - from.cy) * p;
    angle += to.angle * p;
  };
  if (!win) {
    move(P.drop, lin((age - P.drop.from) / (P.drop.to - P.drop.from)), P.end);
  } else {
    move(P.settle, lin((age - P.settle.from) / (P.settle.to - P.settle.from)), P.winEnd);
    const R = P.reveal;
    const u = Math.max(0, Math.min(R.seconds, age - R.from));
    move(R, (1 - Math.exp(-u / R.ease)) / (1 - Math.exp(-R.seconds / R.ease)), P.settle);
  }
  const scale = win ? P.small + (1 - P.small) * lin((age - P.grow.from) / (P.grow.to - P.grow.from)) : P.small;
  const shrink = (1 - scale) * (P.tileH / 2 - P.edge);
  return { cx: cx - shrink * Math.sin(angle), cy: cy + shrink * Math.cos(angle), angle, scale };
}

/**
 * 依畫面位置排列：下、右、上、左。位置量自參考影片（每張 35×51、間距 36）：
 *   下 y440 從 x252 往右、右 y318 從 x805 往左、上 y237 從 x721 往左、左 y318 從 x313 往右。
 * 影片第一局最多到對家 7 張、左右 6 張，都還在同一排；第二局下家第 7 張（南）也還在同一排（x 589）。
 * 左右兩家同一排 y318、相向排，第 8 張就會跟對面那家的第 7 張疊在一起，所以左右一排 7 張。
 * 對家：第六局第 8 張（八萬，588.752）還在同一排（x 469）；第七局第 10 張（西風）在同一排最左（x 397），
 *   第 11 張（北風，724.6 秒）換到第二排最右（x 721、y 277），所以一排 10 張。
 * 換排後的位置是本沙盒的設計。
 * 下方第一排 14 張：影片第三局你打到第 10 張還在同一排（第 9、10 張在你出牌時被正中的鬧鐘蓋住；
 * 第 10 張起牌底蓋到下方牌牆左段牌墩的頂面 13 px）；第十六局第 13 張（南，x 684）、第十七局第 14 張（三萬，x 720）
 * 都還在同一排（那時下方牌牆右段已經摸完），所以換排點定在 14 張。
 * 下方第二排（y480）只到 8 張寬（x 539），再往右就疊進下方牌牆（x 570 起，本沙盒的設計）。
 * w、h、edge：牌的大小與牌底厚度。
 */
export const RIVER_GRIDS = Object.freeze([
  Object.freeze({ x: 252, y: 440, dx: 36, dy: 40, cols: 14, cols2: 8, w: RIVER.tileW, h: RIVER.tileH, edge: RIVER.edge }),
  Object.freeze({ x: 805, y: 318, dx: -36, dy: 40, cols: 7, cols2: 7, w: RIVER.tileW, h: RIVER.tileH, edge: RIVER.edge }),
  Object.freeze({ x: 721, y: 237, dx: -36, dy: 40, cols: 10, cols2: 7, w: RIVER.tileW, h: RIVER.tileH, edge: RIVER.edge }),
  Object.freeze({ x: 313, y: 318, dx: 36, dy: 40, cols: 7, cols2: 7, w: RIVER.tileW, h: RIVER.tileH, edge: RIVER.edge }),
]);

/**
 * 牌河每張牌的左上角。兩排放得下時完全照格線；超過兩排時，左右兩家接第三排，你和對家壓縮間距、維持在原區域內。
 * 下方第二排從花牌之後開始，兩者不重疊。
 * @param {number} position
 * @param {number} count
 * @param {number} [bottomFlowerCount]
 * @param {number} [cols] 第一排張數（不給就照格線；全開看牌時你的牌河一排 10 張）
 * @returns {Array<{x:number, y:number, row:number}>}
 */
export function riverPositions(position, count, bottomFlowerCount = 0, cols = undefined) {
  const g = cols != null ? { ...RIVER_GRIDS[position], cols } : RIVER_GRIDS[position];
  const row1Start = position === POSITION.BOTTOM ? Math.min(Math.max(0, bottomFlowerCount), FLOWER.span) : 0;
  const cap0 = g.cols;
  const cap1 = g.cols2 - row1Start;
  /** @type {Array<{x:number, y:number, row:number}>} */
  const out = [];
  if (count <= cap0 + cap1) {
    for (let i = 0; i < count; i++) {
      if (i < cap0) out.push({ x: g.x + i * g.dx, y: g.y, row: 0 });
      else out.push({ x: g.x + (i - cap0 + row1Start) * g.dx, y: g.y + g.dy, row: 1 });
    }
    return out;
  }
  // 左右兩家：兩排放滿（7 + 7）之後接第三排，從第一格起（影片第十局上家、下家第 15 張都在第三排最前面）
  if (position === POSITION.LEFT || position === POSITION.RIGHT) {
    for (let i = 0; i < count; i++) {
      const row = i < cap0 ? 0 : 1 + Math.floor((i - cap0) / cap1);
      const col = row === 0 ? i : (i - cap0) % cap1;
      out.push({ x: g.x + col * g.dx, y: g.y + row * g.dy, row });
    }
    return out;
  }
  const n0 = Math.ceil((count * cap0) / (cap0 + cap1));
  const n1 = count - n0;
  const pitch0 = n0 > 1 ? ((cap0 - 1) * g.dx) / (n0 - 1) : 0;
  const start1 = g.x + row1Start * g.dx;
  const pitch1 = n1 > 1 ? ((g.cols2 - 1 - row1Start) * g.dx) / (n1 - 1) : 0;
  for (let i = 0; i < n0; i++) out.push({ x: g.x + i * pitch0, y: g.y, row: 0 });
  for (let i = 0; i < n1; i++) out.push({ x: start1 + i * pitch1, y: g.y + g.dy, row: 1 });
  return out;
}

// ── 動作列 ──────────────────────────────────────────────────────────
/**
 * 出牌放大圈：打出的牌放大在出牌那家旁邊（黑底、金色外光）；輪到你決定吃碰時一直留著。
 * 參考截圖（對家打出）：外圈半徑 77.5（圈線 3 px 畫在 r = 76）。
 * 牌 80×104（量自影片三家放大圈的牌面框）：只有牌面、沒有厚度、沒有深色描邊，圓角約 5 px，圖案置中。
 * 位置量自參考影片 25 次出牌停住時的黑色圓盤中心（四家各自每次都一樣）：
 *   下 (574.5,521.5)、右 (871,323.5)、上 (574.5,206.5)、左 (298,323.5)。
 * 黑色圓盤約 82% 不透明，看得到底下的牌河。
 */
export const DISCARD_POP = Object.freeze({
  r: 76,
  tileW: 80,
  tileH: 104,
  diskAlpha: 0.82,
  /**
   * 重播：在出牌處出現時縮成 0.6（黑圈外徑 85 / 141）；飛回牌河時每格縮 17 px、0.1 秒縮到 0.30（外徑 42 / 141），
   * 直線落在那一格牌的中間、牌高 0.33 處（影片左家 67.95–68.06 落在 (437,335)、對家 65.60–65.71 落在 (595,254)）。
   */
  startScale: 0.6,
  endScale: 0.3,
  landingY: 0.33,
  /**
   * 你打的牌：放大圈在出牌處出現那一格，圓盤中心比拖著的牌（最後一格）的中心高 0.7 px。量自影片前五局 27 次出牌：
   * 兩格各自跟重播比位移（亮度的互相關），放大圈比拖著的牌多往上 0.71 px（標準差 0.48）。別家的放大圈直接寫出現的位置，不加。
   */
  dropDy: -0.7,
  /**
   * 牌在黑色圓盤裡不是正中間：量自影片 19 次出牌停住時牌面四邊（亮度 50% 的位置），
   * 三家的牌面中心都比圓盤中心偏右下約 (0.6, 0.55)（上 (575.0,207.1)、左 (298.7,324.0)、右 (871.5,324.0)）。
   */
  tileDx: 0.6,
  tileDy: 0.55,
  spots: Object.freeze([
    Object.freeze({ cx: 574.5, cy: 521.5 }),
    Object.freeze({ cx: 871, cy: 323.5 }),
    Object.freeze({ cx: 574.5, cy: 206.5 }),
    Object.freeze({ cx: 298, cy: 323.5 }),
  ]),
});
/**
 * 補花（打牌中摸到花才有，開場配牌的補花沒有）：量自影片 91.39 上家補花（第 5457 格摸牌）。
 *   - 摸牌後第 2 格起字的下方一道粉紅筆刷從左往右刷出來，第 12 格（0.2 秒）刷完；
 *   - 0.217 秒起「補花」兩個字從中間往左右等速展開（每格約 6.4 px，0.42 秒字全露出來；三次補花逐格量露出的左右緣：
 *     第一局上家 91.39、第三局對家 235.501、下家 255.213）；第 56 格（0.938 秒）全部消失。
 * 位置跟吃碰槓大字一樣（上家 (306,336.5)）。兩個字一高一低：補 (266.5,328)、花 (341.5,343.5)，
 * 字含外框約 74×79；白到粉紅的漸層字身 (250,228,240) → (229,162,201)、深紫紅外框、粉紅外光。
 */
export const FLOWER_CALLOUT = Object.freeze({
  size: 71,
  chars: Object.freeze([
    Object.freeze({ text: '補', dx: -39.5, dy: -7.5 }),
    Object.freeze({ text: '花', dx: 36, dy: 10 }),
  ]),
  /**
   * 你自己的補花（量自影片第四局 333.356、338.279 秒摸到竹、菊：字身逐格對齊）：比上家的擺法補往右 3、往上 2，花往右 2、往下 1；
   * 粉紅筆刷的下段被你的手牌蓋住（手牌上緣 HAND.top 以下看不到）。
   */
  mineChars: Object.freeze([
    Object.freeze({ text: '補', dx: -36.5, dy: -9.5 }),
    Object.freeze({ text: '花', dx: 38, dy: 11 }),
  ]),
  /**
   * 字的層次（由外到內）：往右下偏 (1,3) 的深紫紅陰影、深紫紅外框（字身外 6.5 px，帶粉紅外光）、
   * 亮桃紅內框（字身外 3 px）、白裡透粉的字身（最下面才轉粉紅）。
   */
  shadow: Object.freeze([1, 3]),
  outline: 6.5,
  rim: 3,
  outlineColor: '#5c0f3d',
  rimColor: '#e0468f',
  glow: 'rgba(255,105,195,0.9)',
  fill: Object.freeze([[0, '#fff4fa'], [0.6, '#fde3f0'], [1, '#f4b8d8']]),
  /** 字從中間往兩邊展開的半寬（展完時） */
  halfWidth: 92,
  textFrom: 0.217,
  textTo: 0.457,
  /**
   * 粉紅筆刷：字下方一道月牙，左下一大團往右收細、在花字右邊往上翹到花字上緣（相對字中心；三次補花逐列量粉紅範圍都一樣：
   * 第一局上家 91.60、第三局對家 235.70、下家 255.40 秒）。不透明的 (222,144,188)，蓋在倒數上面、字的下面。
   */
  stroke: Object.freeze(/** @type {Array<[number, number]>} */ ([
    [47, -24], [50, -16], [51, -8], [51, 8], [51, 16], [50, 24], [46, 28], [45, 32], [41, 36], [38, 40], [34, 44], [30, 48],
    [26, 52], [22, 56], [13, 60], [0, 64], [-16, 68], [-31, 69], [-35, 64], [-38, 60], [-52, 57], [-56, 53], [-58, 48],
    [-57, 44], [-56, 40], [-54, 36], [-52, 31], [-51, 27], [-37, 26], [-29, 30], [-20, 33], [-14, 31], [0, 29], [8, 27],
    [16, 23], [20, 19], [24, 15], [30, 11], [33, 4], [35, 0], [38, -4], [40, -8], [41, -12], [42, -16], [46, -21],
  ])),
  strokeColor: '#de90bc',
  /** 從左往右刷：age strokeFrom 起左緣 strokeLeft，strokeTo 刷到右緣 strokeRight（第三局下家 255.213 摸到梅之後第 2、4、7、9、12 格刷到 -51、-32、-11、19、51） */
  strokeFrom: 0.022,
  strokeTo: 0.201,
  strokeLeft: -58,
  strokeRight: 51,
});
/** 對家打出時的放大圈（= DISCARD_POP 上方那個） */
export const CLAIM_SPOTLIGHT = Object.freeze({ cx: 574.5, cy: 206.5, r: 76, tileW: 80, tileH: 104 });

/**
 * 吃碰槓聽的喊聲大字（吃碰槓出現約 1 秒、之後約 10 格整個淡掉，見 fadeOut），量自參考影片：對家 (574,224)、下家 (840,340)、你在提示列中間 (580,490)；
 * 上家沒出現過，跟下家左右對稱。聽是藍字，在下家人物旁 (936,308)。
 * 吃碰槓的字（影片四次停住時）：奶油色字身約 98×94，外面一圈約 3.5 px 橘邊、再一圈約 7 px 深褐外框（往外淡出），
 * 背後的金黃筆刷是字左下一團、右側一條（見 brush）。
 */
export const CALLOUT = Object.freeze({
  size: 112,
  /**
   * 從別處飛進來的喊聲（劇本 calloutFrom；影片只有第三局碰西 226.993 這樣，其他五次都在定位放大）：喊之後第 1 格在 calloutFrom、
   * 等速飛到第 7 格到定位，背後的筆刷跟著字走（第 13555–13561 格）。age 從喊之後 0.03 秒起算，所以是第 1、7 格減 0.03。
   * 第 1 格的字很小（約 12 px），我們跟其他喊聲一樣第 2 格才出現。
   */
  fly: Object.freeze({ from: 1 / 59.711 - 0.03, to: 7 / 59.711 - 0.03 }),
  /** 橘邊、深褐外框、淡出的外緣：各往字外多少 px（字級 112 時） */
  rim: 3.5,
  outline: 10,
  fade: 13,
  /** 橘紅邊 (241,97,30)、深褐外框 (87,20,5)：量自影片 45.3、62.3 秒字停住時 */
  rimColor: '#f1611e',
  outlineColor: '#571405',
  fadeColor: 'rgba(87,20,5,0.45)',
  /**
   * 背後的金黃筆刷（相對字中心；大小固定，不跟著字縮放）。逐格量自影片六次吃碰槓：你碰 44.78、120.296、226.993，
   * 對家碰 262.799、上家吃 267.522、下家碰 61.69（扣掉筆刷消失後那一格，留下變成金黃的像素）：
   *   - 喊之後第 5 格，字的左下一團整塊出現（字還小的第 5–6 格看得到它伸到字底下的部分）；
   *   - 第 12–19 格，字的右側一條從下往上長出來（頂端每格約 12 px），最上面一小撮往上翹的火焰；
   *   - 字底下、左上、右上都沒有筆刷；第 51 格兩塊一起消失（字還留到第 60 格，之後才淡掉，見 fadeOut）。
   * 顏色是筆刷裡面的中位數 (222,175,25)。座標是字級 112 時、相對字中心。
   */
  brush: Object.freeze({
    color: '#deaf19',
    blob: Object.freeze(/** @type {Array<[number, number]>} */ ([
      [-66, 9], [-60, 11], [-54, 15], [-49, 20], [-43, 25], [-35, 29], [-19, 33], [-15, 38], [-13, 43], [-9, 48], [-7, 54],
      [-8, 61], [-14, 70], [-22, 76], [-32, 78], [-42, 79], [-52, 76], [-62, 71], [-70, 65], [-77, 59], [-82, 53], [-84, 47],
      [-84, 36], [-82, 30], [-80, 26], [-78, 22], [-75, 18], [-72, 14],
    ])),
    strip: Object.freeze(/** @type {Array<[number, number]>} */ ([
      [56, -37], [62, -37], [67, -39], [70, -44], [71, -51], [73, -52], [75, -47], [77, -41], [76, -37], [70, -35], [70, -31],
      [72, -28], [70, -24], [68, -21], [68, -18], [70, -15], [68, -11], [70, -8], [68, -5], [66, -3], [66, 2], [68, 5], [68, 9],
      [65, 12], [63, 15], [62, 18], [62, 26], [60, 30], [58, 33], [55, 36], [50, 35], [48, 28], [48, 20], [50, 0], [50, -20], [52, -34],
    ])),
    /**
     * 時間是大字出現後幾秒（大字在喊之後 0.03 秒出現，見 REPLAY_TIMING.calloutDelay）：
     * 喊之後第 4.5 格起左下團；第 11.8–18.8 格右條露出的上緣從 y +36 等速升到 -53；第 50.5 格收起。
     */
    blobFrom: 4.5 / 59.711 - 0.03,
    stripFrom: 11.8 / 59.711 - 0.03,
    stripTo: 18.8 / 59.711 - 0.03,
    stripBottom: 36,
    stripTop: -53,
    until: 50.5 / 59.711 - 0.03,
  }),
  /** 字的中心：照影片字身（奶油色）的框對齊——你 (573.5,492.5)、下家 (842.5–845,335.5)、對家 (574.5,224) */
  spots: Object.freeze([
    Object.freeze({ cx: 574.5, cy: 494 }),
    Object.freeze({ cx: 844, cy: 336.5 }),
    Object.freeze({ cx: 574.5, cy: 223 }),
    Object.freeze({ cx: 306, cy: 336.5 }),
  ]),
  /**
   * 收掉：整個字（外框、橘邊、字身一起）等速淡掉，看得到底下的桌布、倒數圓盤（時間是大字出現後幾秒，同 brush）。
   * 量自影片前五局 28 次吃碰槓：逐格拿字的每一點跟喊之前那一格的背景比不透明度（扣掉倒數圓盤的位置），
   * 沒被放大圈或提示列蓋到的 16 次擬合直線：開始淡的時間中位數 0.977 秒、淡完 1.142 秒（約 10 格；各次的起點差 ±1 格）。
   * 補花、聽的大字是當格整個收掉，不淡（第一局第 5513、4443 格）。
   */
  fadeOut: Object.freeze({ from: 0.977, to: 1.142 }),
});

/**
 * 吃碰槓大字這一刻的不透明度（見 CALLOUT.fadeOut）：1 → 0。
 * @param {number|undefined} age 出現後幾秒（不知道就是 1）
 */
export function calloutOpacity(age) {
  const F = CALLOUT.fadeOut;
  if (age === undefined || !(age > F.from)) return 1;
  return Math.max(0, Math.round((1 - (age - F.from) / (F.to - F.from)) * 1000) / 1000);
}

/**
 * 聽的大字（影片逐格量：第二局對家 174.340 秒打出二萬聽牌、第一局下家 73.469 秒打出五筒）。
 * 字是白到淺藍的漸層字身，外面一圈約 5 px 中藍（字裡的空隙也填成中藍）、再一圈約 5 px 深藍外框，含外框約 115×114；
 * 背後一圈青綠色筆刷，從字的右邊（0°＝3 點鐘方向）順時針繞到左上（265°），右上缺一段。
 * 時間是打出那一格起算的格數（60 fps；原動畫約每兩格一步）：
 * - 第 4–9 格：筆刷從 0° 順時針刷到左下 130°；
 * - 第 13–25 格：字從正上方順時針像時鐘指針掃過一圈露出來（打出的那張放大圈蓋在字上面；影片第 14 格只露出一條線，之後每兩格轉約 60°）；
 * - 第 20–27 格：筆刷從左上 265° 逆時針刷下來，在 130° 跟前一段接上；
 * - 第 55 格整個收起。第一局下家每一步都晚一格，取第二局的。
 * 字的中心（含外框的框中心）：對家 (664.25,225.25)（框 606.5–722 × 166.5–284）、下家 (935,337.5)（框 878–992 × 280–395），
 * 都在碰的大字往右約 90 的地方；你和上家還沒在影片看到，照同樣的相對位置推：你 (665,496)、上家 (396.5,338.5)。
 * 影片的字比我們的字型粗：字身往外加粗 bold，中藍到字外 rim、深藍外框到字外 outline（px，從字型的筆畫邊算）。
 * 筆刷圈的中心在字中心往左 7.5、往下 9；ring 是 0°、10°…270° 每個方向筆刷的 [內緣, 外緣] 半徑：
 * 第一段量自第 10421 格對第 10412 格的差（筆刷蓋上去的不透明度），第二段的外緣量自第 10450 格字外面的部分；
 * 字蓋住的內緣用字出現前的量法補。第一段開頭（0°–35°）是半透明的（約 0.8），看得到底下的牌。
 */
export const READY_CALLOUT = Object.freeze({
  frame: 1 / 59.711,
  size: 109,
  scaleX: 1,
  /** 字的框中心比 baseline middle 的錨點偏多少（這個字型的「聽」） */
  dx: 0,
  dy: 1,
  bold: 2,
  rim: 6.5,
  outline: 11.5,
  outlineColor: '#141c58',
  rimColor: '#3a78d0',
  fill: Object.freeze(/** @type {Array<[number, string]>} */ ([[0, '#f6fdff'], [0.55, '#e6fbff'], [1, '#9eeafd']])),
  ringColor: '#23cbd5',
  spots: Object.freeze([
    Object.freeze({ cx: 665, cy: 496 }),
    Object.freeze({ cx: 935, cy: 337.5 }),
    Object.freeze({ cx: 664.25, cy: 225.25 }),
    Object.freeze({ cx: 396.5, cy: 338.5 }),
  ]),
  ringOffset: Object.freeze(/** @type {[number, number]} */ ([-7.5, 9])),
  ringStep: 10,
  ring: Object.freeze(/** @type {Array<[number, number]>} */ ([
    [91, 94], [84, 98], [84, 96], [81, 95], [74, 95], [67, 91], [60, 84], [53, 82], [48, 80], [46, 75],
    [42, 74], [42, 73], [41, 73], [41, 74], [45, 76], [46, 80], [47, 85], [48, 81], [48, 79], [48, 80],
    [48, 84], [47, 85], [47, 85], [49, 83], [48, 82], [49, 81], [55, 78], [66, 70],
  ])),
  /** 第一段刷到、第二段從哪裡開始（度） */
  ringJoin: 130,
  ringEnd: 265,
  /** 第一段開頭半透明的那一截（度）與不透明度 */
  ringTail: 35,
  ringTailAlpha: 0.8,
  frames: Object.freeze({
    ringA: Object.freeze(/** @type {[number, number]} */ ([4, 9])),
    glyph: Object.freeze(/** @type {[number, number]} */ ([13, 25])),
    ringB: Object.freeze(/** @type {[number, number]} */ ([20, 27])),
    end: 55,
  }),
});

/**
 * 筆刷圈從 a0° 到 a1°（0° 朝右、順時針）那一段的多邊形：外緣順著走、內緣倒回來。
 * @param {number} cx @param {number} cy @param {number} a0 @param {number} a1
 * @returns {Array<[number, number]>}
 */
export function readyRingBand(cx, cy, a0, a1) {
  const R = READY_CALLOUT;
  const radiiAt = (/** @type {number} */ a) => {
    const u = Math.max(0, Math.min(R.ring.length - 1, a / R.ringStep));
    const i = Math.min(R.ring.length - 2, Math.floor(u));
    const k = u - i;
    return [0, 1].map((j) => R.ring[i][j] + (R.ring[i + 1][j] - R.ring[i][j]) * k);
  };
  /** @type {number[]} */
  const angles = [a0];
  for (let a = Math.ceil(a0 / 5) * 5; a < a1; a += 5) if (a > a0) angles.push(a);
  angles.push(a1);
  const at = (/** @type {number} */ a, /** @type {number} */ r) => /** @type {[number, number]} */ ([cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)]);
  const outer = angles.map((a) => at(a, radiiAt(a)[1]));
  const inner = angles.slice().reverse().map((a) => at(a, radiiAt(a)[0]));
  return [...outer, ...inner];
}

/**
 * 你的鬧鐘在倒數翻成 2 之後左右搖（別家的圓盤不搖）。影片第三局四次逐格量鬧鐘的旋轉
 * （260.371 聽、275.845 補聽、284.102 與 292.090 聽牌後自動摸牌，四次都一樣）：繞鐘心上方 15 px 的點擺，最大 ±14°；
 * 翻成 2 的那一刻（照倒數的模型，在第一個顯示 2 的格前半格）之後 1.9 格起先往左轉（逆時針、鐘身往右），
 * 7.5 格時轉到最大，之後照三角波每 12 格（0.201 秒）來回一次。
 */
export const ALARM_SHAKE = Object.freeze({
  pivotDy: -15,
  amplitude: (14 * Math.PI) / 180,
  start: 1.9 / 59.711,
  peak: 7.5 / 59.711,
  period: 12 / 59.711,
});

/**
 * 鬧鐘搖的角度（弧度，正的是順時針）。
 * @param {number|null|undefined} age 倒數翻成 2 之後幾秒（null：還沒到 2）
 */
export function alarmShakeAngle(age) {
  const S = ALARM_SHAKE;
  if (age == null || !(age >= S.start)) return 0;
  if (age < S.peak) return (-S.amplitude * (age - S.start)) / (S.peak - S.start);
  const phase = ((age - S.peak) / S.period) % 1;
  return phase < 0.5 ? -S.amplitude + 4 * S.amplitude * phase : 3 * S.amplitude - 4 * S.amplitude * phase;
}

/**
 * 吃碰槓大字背後的筆刷這一刻要畫的多邊形（相對字中心、大小固定）：左下團整塊出現，右條從下往上露出來（見 CALLOUT.brush）。
 * @param {number|undefined} age 大字出現後幾秒（不知道就整個畫出來）
 * @returns {Array<Array<[number, number]>>}
 */
export function calloutBrush(age) {
  const B = CALLOUT.brush;
  if (age === undefined) return [B.blob.slice(), B.strip.slice()];
  if (!(age >= B.blobFrom) || age >= B.until) return [];
  /** @type {Array<Array<[number, number]>>} */
  const out = [B.blob.slice()];
  if (age >= B.stripFrom) {
    const p = Math.min(1, (age - B.stripFrom) / (B.stripTo - B.stripFrom));
    const shown = clipBelow(B.strip.map(([x, y]) => [x, y]), B.stripBottom + (B.stripTop - B.stripBottom) * p);
    if (shown.length >= 3) out.push(/** @type {Array<[number, number]>} */ (shown));
  }
  return out;
}

/**
 * 喊聲大字出現後的大小（量自影片三次喊聲的字身面積）：從 0.3 倍放大，0.135 秒時衝到 1.17 倍，0.22 秒回到 1 倍。
 * @param {number|undefined} age 出現後幾秒（不知道就是 1 倍）
 */
export function calloutScale(age) {
  if (age === undefined || !(age >= 0)) return 1;
  if (age < 0.135) return 0.3 + (1.17 - 0.3) * (age / 0.135);
  if (age < 0.22) return 1.17 - 0.17 * ((age - 0.135) / 0.085);
  return 1;
}

/**
 * 聽牌後人物旁的青綠色「聽」圓章。下家量自參考影片（74–97 秒）：圓心 (889,143.5)，
 * 白環外緣半徑 28、環寬約 3.5，字 28×28；對家量自第二局（181.6 秒）：圓心 (673.5,103)，在人物肩膀右邊；上家量自第四局（337.8 秒宣告）：圓心 (257,143.5)，比下家的鏡像再往左 4 px；
 * 你自己的量自第三局（278.2 秒起）：圓心 (889.5,499.5)，在下方牌牆右端，跟下家的同一條直線（打出補聽那張後第 3 格出現，先被提示列蓋暗）。
 * 打出聽牌那張後第 3 格（0.05 秒）才出現，先彈出（0.27 秒內從 42% 放大到 112% 再回 100%，原動畫約每兩格一步），
 * 出現後 2.470 秒第一次連跳兩下（先高 9、再高 4），之後每 2.7807 秒一次
 * （影片逐格量：下家 73.469 打出、第 4390 格出現；八次跳在第 4538、4705、4871、5037、5202、5368、5535、5701 格看得到抬起，
 * 原動畫約 30 fps，起跳有 ±1 格的抖動，取最小平方：每 166.04 格）。
 */
export const READY_BADGE = Object.freeze({
  r: 26.5,
  ring: 3.5,
  glyph: 32.5,
  spots: Object.freeze([
    Object.freeze({ cx: 889.5, cy: 499.5 }),
    Object.freeze({ cx: 889, cy: 143.5 }),
    Object.freeze({ cx: 673.5, cy: 103 }),
    Object.freeze({ cx: 257, cy: 143.5 }),
  ]),
  /** 宣告聽牌後幾秒才出現 */
  delay: 0.05,
  /** [出現後第幾格（59.711 fps）, 倍率]：彈出（逐格量青綠圓面的高度） */
  popIn: Object.freeze([[0, 0.42], [1, 0.5], [2, 0.75], [3, 0.75], [4, 0.98], [5, 1], [6, 1.08], [7, 1.08], [8, 1.125], [10, 1.125], [11, 1.08], [13, 1.08], [14, 1.06], [15, 1.04], [16, 1]]
    .map(([k, v]) => Object.freeze([k / 59.711, v]))),
  /** 出現後第一次跳的時間、之後每次的間隔（秒） */
  hopFirst: 2.47,
  hopPeriod: 2.7807,
  /** [秒, 往上 px]：一次連跳 */
  hop: Object.freeze([[0, 0], [0.017, 2], [0.033, 4], [0.05, 9], [0.083, 9], [0.1, 6], [0.117, 3], [0.133, 0], [0.167, 0], [0.183, 1], [0.2, 3], [0.217, 4], [0.25, 4], [0.267, 2], [0.283, 1], [0.3, 0]]),
});

/**
 * 分段線性內插（keys 依 x 排好；超出範圍取兩端的值）。
 * @param {ReadonlyArray<readonly [number, number]>} keys @param {number} x
 */
export function interpolate(keys, x) {
  if (x <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [x1, y1] = keys[i];
    if (x <= x1) {
      const [x0, y0] = keys[i - 1];
      return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return keys[keys.length - 1][1];
}

/**
 * 聽牌圓章在宣告後第 age 秒的大小與上移（不知道時間時靜止；還沒出現時 scale 0）。
 * @param {number|null|undefined} age
 * @returns {{scale: number, lift: number}}
 */
export function readyBadgeMotion(age) {
  if (age == null || !(age >= 0)) return { scale: 1, lift: 0 };
  const B = READY_BADGE;
  const shown = age - B.delay;
  if (shown < 0) return { scale: 0, lift: 0 };
  const scale = interpolate(/** @type {any} */ (B.popIn), shown);
  const since = shown - B.hopFirst;
  const lift = since >= 0 ? interpolate(/** @type {any} */ (B.hop), since % B.hopPeriod) : 0;
  return { scale, lift };
}

/** 參考畫面：圓鈕直徑 102、中心 y 489.5，間距 180；取消 986..1085 × 468..511。 */
export const ACTION_BAR = Object.freeze({
  // 暗下來的帶子：影片上緣紅褐線 y 426、到手牌上緣 553
  top: 426,
  bottom: 553,
  centerY: 490,
  radius: 51,
  order: Object.freeze(['chow', 'pong', 'kong', 'ready', 'win']),
  x: Object.freeze({ chow: 137, pong: 317, kong: 497, ready: 676, win: 856 }),
  labels: Object.freeze({ chow: '吃', pong: '碰', kong: '槓', ready: '聽' }),
  cancel: Object.freeze({ cx: 1035.5, cy: 489.5, w: 100, h: 44 }),
  /**
   * 參考影片：輪到你出牌、第一次可以聽時，聽的右邊多一段說明，五顆鈕往左擠、胡移到右邊。
   * 之後（補聽列）只剩補聽、補槓、取消。
   */
  hintLayout: Object.freeze({
    x: Object.freeze({ chow: 135, pong: 282, kong: 428, ready: 575, win: 888 }),
    // 說明兩行字：影片第一行 650..833 × 466..481，第二行「不可」674..713 × 494..509
    hint: Object.freeze({ x: 648, y1: 475, y2: 503, size: 23.5 }),
  }),
  late: Object.freeze({
    x: Object.freeze({ ready: 707, kong: 887 }),
    labels: Object.freeze({ ready: '補聽', kong: '補槓' }),
  }),
  /**
   * 選吃／槓組合時取代五顆按鈕（取消留著）。量自影片第七局第 39430 格（吃三萬的三種吃法）：
   * 每框 181×76（y 452–528），框與框隔 69、整排以 x 575 置中；框裡的牌 47×63、間距 56、左右留 11、上緣 458。
   * 太寬（槓的四張）就往左移，不蓋到取消。
   */
  variants: Object.freeze({ top: 452, h: 76, gap: 69, cx: 575, tileW: 47, tileH: 63, step: 56, pad: 11, tileTop: 458, right: 975 }),
  hintY: 447,
  /** 聽牌預覽：沒有按鈕時放在動作列；有按鈕時放在動作列上方、倒數右側。 */
  preview: Object.freeze({ top: 463, h: 54 }),
  previewAbove: Object.freeze({ top: 370, h: 54 }),
});

// ── 倒數 ────────────────────────────────────────────────────────────
/** 倒數圓盤固定在桌面中央（參考畫面的位置）；輪到別家時在圓盤邊緣加一個指向那家的箭頭。 */
export const TIMER = Object.freeze({
  size: 70,
  center: Object.freeze([575, 376]),
});

/**
 * 出牌倒數（參考影片）：四家都有，從 5 數到 0 就消失。
 * 別家：紅底金框圓盤，在各家牌河前；你：鬧鐘，在手牌上方，有提示列時移到桌面正中（raised）。
 * 中心：下 (576,472)、正中 (575,377)；別家的圓盤用金框外緣（亮度掉到 130 的地方）擬合圓
 * （影片第六局第 31552 格下家、第 31008、31661、32086 格對家、第 31128、31726 格上家，每次差不到 0.02 px）：
 * 右 (857.8,324)、上 (575,258.8)、左 (298.75,328.5)，擬合的半徑 39.2–39.3。
 * 別家的圓盤（同一格逐半徑取各角度中位數）：平塗金 (248,199,40)，外緣一圈約 1.3 px 的深色細邊（半徑 39–40.3）；
 * 紅面半徑 32.4（紅轉金的亮度中點），22 px 以內 (226,0,2)，往外漸暗（faceShade：[半徑, R]，24、26、28、30、31 px 是
 * 217、207、192、171、161）；白色粗體數字「3」20×30、字框中心就在圓心。
 * 箭頭（arrow，沿那家方向量的距離）：圓角三角形平塗同一種金，深橘細邊 1.5 px；推到最外時填色從 53.5 到 81、
 * 底寬約 40，兩邊斜率 0.73（逐欄用亮度量上下緣，跟影片差不到 0.3 px）。畫的路徑（描邊中線）：底邊 52.9、尖角 85.7、
 * 底邊半寬 23.6，底邊兩角圓角 2.5、尖端 4.6；
 * 每秒往內收 bob（4.3 px）再推出去（節奏見 runtime/taiwan/replay.js 的 REPLAY_TIMING.arrowBob）。
 */
export const TURN_TIMER = Object.freeze({
  r: 39.7,
  rim: Object.freeze({ width: 1.3, color: 'rgb(122,86,8)' }),
  gold: '#f8c728',
  face: 32.4,
  faceShade: Object.freeze([[0, 226], [22, 226], [24, 217], [26, 207], [28, 192], [29, 183], [30, 171], [31, 161], [32.4, 147]]
    .map((s) => Object.freeze(s))),
  digit: Object.freeze({ size: 41, dy: 3.2 }),
  arrow: Object.freeze({ base: 52.9, tip: 85.7, half: 23.6, radii: Object.freeze([2.5, 4.6, 2.5]), line: 1.5, stroke: 'rgb(112,58,0)', bob: 4.3 }),
  spots: Object.freeze([
    Object.freeze({ cx: 576, cy: 472 }),
    Object.freeze({ cx: 857.8, cy: 324 }),
    Object.freeze({ cx: 575, cy: 258.8 }),
    Object.freeze({ cx: 298.75, cy: 328.5 }),
  ]),
  raised: Object.freeze({ cx: 575, cy: 377 }),
});

/**
 * 你的鬧鐘（量自參考影片第二局 120.01 秒，桌面正中那個；座標相對鐘面中心）：
 * 平塗金框外徑 37.6、紅面半徑 30.5，整個輪廓外圍一圈約 2.3 px 的深色描邊；
 * 兩個鈴是比半圓飽滿的圓頂（超橢圓 n 2.8、中心 (±32, −31)、半徑 10，跟影片的鈴逐點比只差 6 px），
 * 朝鐘心那側被斜邊切掉（左鈴 x + y ≤ −59、右鈴 −x + y ≤ −59，斜邊離金框約 4.1，中間是深色描邊）；
 * 頂上 T 形鈕（橫桿 14×6.5、直桿寬 4，下端藏在金框的描邊下）；兩隻短腳不接金框（圓頭粗線寬 6.3）；
 * 右上一道黃閃電；白色粗體數字 20×28（Arial 粗體 39，字框中心比鐘面低 0.5，middle 基線要再往下 4）。
 */
export const ALARM_CLOCK = Object.freeze({
  ring: 37.6,
  face: 30.5,
  outline: 2.3,
  bell: Object.freeze({ dx: 32, dy: -31, a: 10, n: 2.8, cut: -59 }),
  knob: Object.freeze({ x: -7, y: -51, w: 14, h: 6.5, stemW: 4, stemBottom: -36 }),
  legs: Object.freeze({ from: Object.freeze([29.25, 33.5]), to: Object.freeze([32.25, 39.5]), width: 6.3 }),
  bolt: Object.freeze([[24, -75], [24.5, -62], [35.5, -61.5], [21.5, -45], [23, -57.5], [13.5, -57.5]].map((p) => Object.freeze(p))),
  digit: Object.freeze({ size: 39, dy: 4.5 }),
});

// ── 頂列 ────────────────────────────────────────────────────────────
export const TOP_BAR = Object.freeze({
  height: 62,
  pause: Object.freeze({ x: 10, y: 12, w: 42, h: 40 }),
  autoPlay: Object.freeze({ x: 62, y: 12, w: 88, h: 40 }),
  scoreboard: Object.freeze({ x: 160, y: 12, w: 88, h: 40 }),
  counter: Object.freeze({ x: 757, y: 10, w: 85, h: 40 }),
  // 白色實心齒輪（齒尖半徑 22.75）與笑臉（半徑 21.75），量自參考畫面
  settings: Object.freeze({ cx: 1056, cy: 33, r: 23 }),
  mode: Object.freeze({ cx: 1116, cy: 33.5, r: 21.75 }),
  titleY: 14,
});

// ── 狀態列 ──────────────────────────────────────────────────────────
/**
 * 量自參考影片：黑底從手牌下緣 y 670 起；字、圖示與門風鈕的中線 y 690（字 676..704）。
 * dealer：你坐莊時門風鈕左邊的紅色方塊（影片第三局 989..1019 × 676..705，上 (215,0,78) 下 (172,2,72)，黃字 17×18）。
 */
export const STATUS_BAR = Object.freeze({
  y: 670,
  h: 50,
  cy: 690,
  windBadge: Object.freeze({ x: 1057, y: 676, w: 83, h: 29 }),
  dealer: Object.freeze({ x: 989, y: 676, w: 31, h: 30 }),
});

// ── 三家人物、名牌、所在地 ──────────────────────────────────────────
/**
 * 依畫面位置（1 右、2 上、3 左）。
 *   - avatar：頭像頭部的圓心與半徑，對齊參考畫面三個人物的頭部（左 60..160 × 130..260、
 *     上 515..640 × 10..130、右 990..1120 × 110..250），身體往下延伸、被桌框蓋住。
 *   - location：所在地標籤。右邊那家量自參考畫面（978..1073 × 330..355），左邊左右對稱；
 *     上方那家量自影片第三到六局（例如第 33438 格，外框 745..840 × 56..81）：在右上剩餘張數的正下方，不在頭像旁。
 *   - plate：名牌（風位、名字、分數），本沙盒設計；上方那家的名牌放在所在地標籤的左下，不跟它疊在一起。
 */
export const SEAT_SPOTS = Object.freeze([
  null,
  Object.freeze({
    avatar: Object.freeze({ cx: 1058, cy: 184, r: 54 }),
    location: Object.freeze({ x: 978, y: 330, w: 95, h: 25 }),
    plate: Object.freeze({ x: 990, y: 362, w: 150, h: 52 }),
  }),
  Object.freeze({
    avatar: Object.freeze({ cx: 575, cy: 84, r: 46 }),
    location: Object.freeze({ x: 745, y: 56, w: 95, h: 25 }),
    plate: Object.freeze({ x: 640, y: 88, w: 150, h: 52 }),
  }),
  Object.freeze({
    avatar: Object.freeze({ cx: 106, cy: 198, r: 52 }),
    location: Object.freeze({ x: 77, y: 330, w: 95, h: 25 }),
    plate: Object.freeze({ x: 10, y: 362, w: 150, h: 52 }),
  }),
]);

// ── 桌上的莊家標記 ──────────────────────────────────────────────────
/**
 * 莊家標記是斜放的桃紅色小方塊（參考畫面對家坐莊時：頂面菱形中心 (786,274)、左右頂點 765..807、
 * 上下頂點 260..288，側面厚 10.5，最下尖端 y ≈ 298.5）；指向莊家的白色 ▲ 底邊離方塊 4 px、高 9.5、半寬 7.75。
 * spots 是頂面中心。你坐莊時在你牌河左邊、手牌上方，▼ 朝下（影片第三、四局：頂面中心 (184, 507.5)）；
 * 連莊時方塊右下多一個黃色「X 連莊數」（見 DEALER_STREAK）。左右兩家放在各自左手邊、桌面上不與牌河牌牆重疊的位置。
 * @type {ReadonlyArray<{cx:number, cy:number, arrow:'up'|'down'|'left'|'right'|null}>}
 */
const DEALER_SPOTS = [
  { cx: 184, cy: 507.5, arrow: 'down' },
  { cx: 872, cy: 400, arrow: 'right' },
  { cx: 786, cy: 274, arrow: 'up' },
  { cx: 360, cy: 280, arrow: 'left' },
];
export const DEALER_MARKER = Object.freeze({
  w: 42,
  h: 28,
  depth: 10.5,
  arrow: Object.freeze({ gap: 4, length: 9.5, half: 7.75 }),
  spots: Object.freeze(DEALER_SPOTS.map((s) => Object.freeze(s))),
  /** 連莊數：頂面中心往右 25、往下 17 起的黃色「X1」（影片第四局：字高 12、左緣 x 209） */
  streak: Object.freeze({ dx: 25, dy: 17, size: 17, color: '#f2f25a' }),
});

// ── 快速聊天 ────────────────────────────────────────────────────────
/**
 * 聊天鈕：參考畫面左上（中心 (42.5, 158)、半徑 42，半透明，疊在左邊人物上面）。點開後在右側列出短句，
 * 選一句就在說話那家旁邊冒出對話框。對話框位置是本沙盒設計：三家在頭像旁、不蓋到牌；
 * 觀看者自己說的話在聊天鈕正上方（頂列與聊天鈕之間的空位）。
 */
export const CHAT = Object.freeze({
  button: Object.freeze({ cx: 42.5, cy: 158, r: 42 }),
  menu: Object.freeze({ x: 92, y: 100, w: 168, rowH: 34, pad: 8 }),
  bubbleH: 34,
  /** 對話框尾巴尖端（依畫面位置）與框身在尖端的哪一側 */
  bubbles: Object.freeze([
    Object.freeze({ x: 42, y: 112, side: 'above' }),
    Object.freeze({ x: 1002, y: 150, side: 'left' }),
    Object.freeze({ x: 527, y: 70, side: 'left' }),
    Object.freeze({ x: 160, y: 176, side: 'right' }),
  ]),
});

/**
 * 對話框框身（尾巴尖端在 CHAT.bubbles[position]，框身不超出畫面）。
 * @param {number} position 畫面位置
 * @param {number} w 框身寬度
 * @returns {Rect & {tail:{x:number, y:number}}}
 */
export function chatBubbleRect(position, w) {
  const a = CHAT.bubbles[position] ?? CHAT.bubbles[0];
  const h = CHAT.bubbleH;
  const gap = 10;
  let x = a.x + gap;
  let y = a.y - h / 2;
  if (a.side === 'above') {
    x = a.x - 22;
    y = a.y - gap - h;
  } else if (a.side === 'left') {
    x = a.x - gap - w;
  }
  x = Math.max(6, Math.min(WIDTH - 6 - w, x));
  return { x, y, w, h, tail: { x: a.x, y: a.y } };
}

// ── 對手牌架 ────────────────────────────────────────────────────────
/** 上方牌架：牌背 x = 396 + 24.75 × 槽位，另放那張在 x = 352。 */
export const TOP_RACK = Object.freeze({ x0: 396, dx: 24.75, y: 170, w: 24, h: 42, extraX: 352, slots: 17 });

/**
 * 左右牌架（量自參考畫面）：一條連續的斜帶，外側是一排米色牌頂、內側是朝桌心的牌背，牌與牌之間的接縫是垂直線。
 *   - 三條邊線寫成 x = a + b (y − y0)：outer 外緣、mid 牌頂與牌背的交界、inner 內緣。
 *   - 接縫 x(u) = (p + q u)/(1 + c u)：u = 0 是遠端（上方）那條，每張牌佔 1，越近越寬（透視）。
 *     左家量得 311.5、304.5、296.5、288.5 … 183.5、170.5、157、143（u = 0..16）；右家 847.5、855、862、870 … 972、986、1017。
 *   - 遠端切掉的高度 clipY：左家切在桌面上緣 203；右家切在 216.5，另放那張（右家放在遠端）才畫到 203。
 */
export const SIDE_RACK = Object.freeze({
  gap: 0.6,
  left: Object.freeze({
    y0: 230,
    outer: Object.freeze([278.5, -0.721]),
    mid: Object.freeze([287.5, -0.707]),
    inner: Object.freeze([311.5, -0.662]),
    seam: Object.freeze([311.5, -12.979, -0.017066]),
    clipY: 203,
    extraClipY: 203,
  }),
  right: Object.freeze({
    y0: 240,
    outer: Object.freeze([876.5, 0.715]),
    mid: Object.freeze([868.5, 0.705]),
    inner: Object.freeze([847.5, 0.64]),
    seam: Object.freeze([847.5, -9.803, -0.020009]),
    clipY: 216.5,
    extraClipY: 203,
  }),
});

const sideModel = (/** @type {number} */ position) => (position === POSITION.LEFT ? SIDE_RACK.left : SIDE_RACK.right);

/** 側邊牌架第 u 條接縫的 x（u 可為小數）。 */
export function sideSeamX(/** @type {number} */ position, /** @type {number} */ u) {
  const [p, q, c] = sideModel(position).seam;
  return (p + q * u) / (1 + c * u);
}

/**
 * 邊線在 x 處的 y。
 * @param {typeof SIDE_RACK.left} g
 * @param {'outer'|'mid'|'inner'} line
 * @param {number} x
 */
function sideLineY(g, line, x) {
  const [a, b] = g[line];
  return g.y0 + (x - a) / b;
}

/**
 * 多邊形只留 y ≥ clipY 的部分（單一水平邊界的 Sutherland–Hodgman）。
 * @param {number[][]} points
 * @param {number} clipY
 */
function clipBelow(points, clipY) {
  /** @type {number[][]} */
  const out = [];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    const pIn = p[1] >= clipY;
    if (pIn) out.push(p);
    if (pIn !== q[1] >= clipY) {
      const t = (clipY - p[1]) / (q[1] - p[1]);
      out.push([p[0] + (q[0] - p[0]) * t, clipY]);
    }
  });
  return out;
}

/**
 * @typedef {{top: number[][], back: number[][], end: number[][], seams: [number, number], cx: number, cy: number,
 *   pitch: {x: number, y: number}, scale: number, bounds: Rect, topAlong: number[][], backAlong: number[][],
 *   topAxis: number[][], backAxis: number[][], farSeam: {top: number[][]|null, back: number[][]|null}, innerEdge: number[][]|null}} SideSlat
 *   top：米色牌頂（遠、近兩邊是水平線：牌頂的邊沿著桌面橫向）；back：朝桌心的牌背（左右兩邊是垂直的接縫）；
 *   end：近端那一面（一排最靠近畫面的那張才看得到，要的時候才算）；三塊都切掉 clipY 以上的部分。
 *   seams：[遠端接縫 x, 近端接縫 x]；cx, cy：整張牌（外緣到內緣）的中心；pitch：沿牌架往近端一張牌的位移；
 *   topAlong / backAlong：沿牌架由遠到近、topAxis / backAxis：垂直於牌架由外往內的線段（上漸層用）；
 *   farSeam：遠端那條接縫在牌頂、牌背上的線段（被切掉就是 null）；innerEdge：牌背靠桌面那條邊。
 */

/**
 * 側邊牌架上佔 [u, u + 1] 的那張牌。
 * @param {number} position 1 右、3 左
 * @param {number} u 遠端為 0
 * @param {{clipY?: number, end?: boolean}} [o] end：連近端那一面一起算
 * @returns {SideSlat}
 */
export function sideSlat(position, u, o = {}) {
  const g = sideModel(position);
  const clipY = o.clipY ?? g.clipY;
  const xa = sideSeamX(position, u);
  const xb = sideSeamX(position, u + 1);
  const yAt = (/** @type {'outer'|'mid'|'inner'} */ line, /** @type {number} */ x) => sideLineY(g, line, x);
  const xOuterAt = (/** @type {number} */ y) => g.outer[0] + g.outer[1] * (y - g.y0);
  const ymA = yAt('mid', xa);
  const ymB = yAt('mid', xb);
  const yiA = yAt('inner', xa);
  const yiB = yAt('inner', xb);
  const top = clipBelow([[xa, ymA], [xOuterAt(ymA), ymA], [xOuterAt(ymB), ymB], [xb, ymB]], clipY);
  const back = clipBelow([[xa, ymA], [xb, ymB], [xb, yiB], [xa, yiA]], clipY);
  const end = o.end ? clipBelow([[xb, ymB], [xOuterAt(ymB), ymB], [xOuterAt(ymB), yiB], [xb, yiB]], clipY) : [];
  const pts = [...top, ...back, ...end];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  const bx = xs.length ? Math.min(...xs) : Math.min(xa, xb);
  const by = ys.length ? Math.min(...ys) : clipY;
  const bounds = { x: bx, y: by, w: (xs.length ? Math.max(...xs) : Math.max(xa, xb)) - bx, h: (ys.length ? Math.max(...ys) : clipY) - by };
  const xm = sideSeamX(position, u + 0.5);
  const cy = (yAt('outer', xm) + yAt('inner', xm)) / 2;
  const pitch = { x: xb - xa, y: ymB - ymA };
  // 垂直於牌架、指向桌心的單位向量（牌架方向是 (b, 1)）
  const s = position === POSITION.LEFT ? 1 : -1;
  const nl = Math.hypot(1, g.mid[1]);
  const n = [s / nl, (-s * g.mid[1]) / nl];
  /** 從 p 沿 n 走到另一條邊線 */
  const across = (/** @type {number[]} */ p, /** @type {'mid'|'inner'} */ line) => {
    const [a, b] = g[line];
    const t = (a + b * (p[1] - g.y0) - p[0]) / (n[0] - b * n[1]);
    return [p, [p[0] + t * n[0], p[1] + t * n[1]]];
  };
  return {
    top, back, end, seams: [xa, xb], cx: xm, cy, pitch, scale: Math.hypot(pitch.x, pitch.y) / 17, bounds,
    topAlong: [[xm, ymA], [xm, ymB]],
    backAlong: [[xa, ymA], [xb, ymA]],
    topAxis: across([xm, yAt('outer', xm)], 'mid'),
    backAxis: across([xm, yAt('mid', xm)], 'inner'),
    farSeam: {
      top: ymA > clipY ? [[xOuterAt(ymA), ymA], [xa, ymA]] : null,
      back: yiA > clipY ? [[xa, Math.max(ymA, clipY)], [xa, yiA]] : null,
    },
    innerEdge: yiA > clipY && yiB > clipY ? [[xa, yiA], [xb, yiB]] : null,
  };
}

/**
 * 側邊牌架上側躺（牌面朝上）的牌：看得到的暗手、副露。中心在那片牌的中心，高度約一張牌沿牌架的落差，
 * 回傳的是畫面上的外框（畫的時候把直立的牌轉 ±90°，長邊朝桌心）。
 * @param {number} position
 * @param {number} u
 * @returns {Rect & {cx:number, cy:number, scale:number}}
 */
export function sideLyingRect(position, u) {
  const s = sideSlat(position, u, { clipY: -Infinity });
  const h = Math.abs(s.pitch.y) + 1.5;
  const w = h * 1.42;
  return { x: s.cx - w / 2, y: s.cy - h / 2, w, h, cx: s.cx, cy: s.cy, scale: s.scale };
}

/**
 * 左右牌架上每張牌佔的 u（遠端 0）。依該家自己的左→右排：副露在左手端（左家＝遠端、右家＝近端），
 * 剛摸的那張在右手端並隔 gap；暗手與副露之間也隔 gap。參考畫面的 16 張暗手正好佔 u = 0..16。
 * @param {number} position 1 右、3 左
 * @param {number} meldCount
 * @param {number} mainCount
 * @param {boolean} hasExtra
 * @returns {{main:number[], melds:number[], extra:number|null}} melds[k]：第 k 組（該家左→右）最靠遠端那張的 u
 */
export function sideRackPlan(position, meldCount, mainCount, hasExtra) {
  const gap = SIDE_RACK.gap;
  const meldGap = meldCount > 0 ? gap : 0;
  if (position === POSITION.LEFT) {
    const start = 3 * meldCount + meldGap;
    return {
      melds: Array.from({ length: meldCount }, (_, k) => 3 * k),
      main: Array.from({ length: mainCount }, (_, j) => start + j),
      extra: hasExtra ? start + mainCount + gap : null,
    };
  }
  // 右家面朝左：自己的左手在近端，暗手從遠端（u = 0）往近端排，副露接在近端
  return {
    main: Array.from({ length: mainCount }, (_, j) => mainCount - 1 - j),
    melds: Array.from({ length: meldCount }, (_, k) => mainCount + meldGap + 3 * (meldCount - 1 - k)),
    extra: hasExtra ? -1 - gap : null,
  };
}

/**
 * 攤牌（牌局結束、看得到別家的牌）時別家平躺在桌上的牌，量自影片第二局第 11080 格：
 *   對家：一排靠右對齊到 x 794，每張 22.44 寬、牌面 193–221（圖案倒過來朝向對家）、下緣 5 px 牌側；
 *         胡的那張另放在左邊 x 391（一排 16 張時中間隔 20 px）。
 *   左右兩家：連成一條斜帶（每張牌的圖案轉 90°、朝向桌心）；牌面外緣、內緣兩條直線 x = a + b (y − y0)，
 *         接縫是水平線 y(u) = (p + q u)/(1 + c u)，u 的排法同牌架（sideRackPlan：遠端 0、每張佔 1）；
 *         左家 16 張從 200 排到 428、右家 13 張暗手從 263 排到 437（副露接在近端）；內緣外側與最近那張下緣看得到 5 px 牌側。
 */
export const LAID = Object.freeze({
  top: Object.freeze({ right: 794, dx: 22.44, y: 193, w: 22, h: 28, edge: 5, extraX: 391 }),
  left: Object.freeze({ y0: 200, outer: Object.freeze([285.7, -0.695]), inner: Object.freeze([320, -0.661]), seam: Object.freeze([200, 7.414, -0.015972]), edge: 5 }),
  right: Object.freeze({ y0: 263.3, outer: Object.freeze([888.3, 0.752]), inner: Object.freeze([856.7, 0.625]), seam: Object.freeze([263.3, 8.38, -0.011353]), edge: 5 }),
});

/**
 * 左右兩家攤牌時佔 [u, u + 1] 那張平躺的牌：四個角（遠外、遠內、近外、近內）。
 * @param {number} position 1 右、3 左
 * @param {number} u 遠端為 0
 * @returns {{farOuter:number[], farInner:number[], nearOuter:number[], nearInner:number[]}}
 */
export function laidQuad(position, u) {
  const g = position === POSITION.LEFT ? LAID.left : LAID.right;
  const [p, q, c] = g.seam;
  const yAt = (/** @type {number} */ v) => (p + q * v) / (1 + c * v);
  const x = (/** @type {readonly number[]} */ line, /** @type {number} */ y) => line[0] + line[1] * (y - g.y0);
  const y0 = yAt(u);
  // 接縫留 1 px 的縫
  const y1 = yAt(u + 1) - 1;
  return {
    farOuter: [x(g.outer, y0), y0], farInner: [x(g.inner, y0), y0],
    nearOuter: [x(g.outer, y1), y1], nearInner: [x(g.inner, y1), y1],
  };
}

/**
 * 牌局中別家的副露，量自影片第五局第 29250 格（上家三組、下家三組、對家一組），第一、三、四局對照是同一個位置：
 *   對家：一排平躺、圖案朝對家（倒過來）。第一組靠右到 x 794.5，每張 22.33 寬、牌面 192.5–222.5、下緣 4 px 牌側；
 *         之後每組往左 74（組與組之間隔 7，第三局兩組 653.5–720.5、727.5–794.5）；槓的第四張疊在中間那張上面、往上 12.5
 *         （第一局 2400 格）。暗手照舊從左邊排起（TOP_RACK），跟副露之間空著。
 *   左右兩家：一組組平躺在牌架那條斜帶上，每張的圖案轉 90°、上方朝桌心（同攤牌）。牌面外緣、內緣兩條直線 x = a + b (y − y0)，
 *         接縫 y(s) = (p + q s)/(1 + c s)，組與組之間多隔 gap（s 的單位）：
 *         上家從遠端排起，第 k 組佔 s ∈ [k (3 + gap), k (3 + gap) + 3]（量得接縫 199.5、209.5、220.5 | 235.5、247.75、260.5 | 277.5、291.5、305.5，到 319）；
 *         下家從近端排起（下家的左手在近端），s 從第三組的遠端算：第 k 組佔 s ∈ [(2 − k)(3 + gap), (2 − k)(3 + gap) + 3]
 *         （量得 341 | 384、398、414 | 440、456、474.5，到 494.5；第一組在一、二、三組時都是同一個位置）。
 *         down：牌面往下到桌面的位移（牌身的厚度）。朝桌心那一面在內緣外（上家右邊約 5 px、下家左邊約 8.7 px），
 *         近端那一面在下一張蓋不住的地方看得到（組與組之間、最後一張；下家最近那張 494.5–510.5）。上面 45% 是白色牌身、下面是牌背色。
 */
export const MELD_STRIP = Object.freeze({
  top: Object.freeze({ right: 794.5, dx: 22.33, w: 22, y: 192.5, h: 30, edge: 4, groupDx: 74, kongRaise: 12.5 }),
  left: Object.freeze({
    y0: 208, outer: Object.freeze([285.5, -0.713]), inner: Object.freeze([319.5, -0.667]),
    seam: Object.freeze([199.1, 7.159, -0.016542]), gap: 0.339, down: Object.freeze([-1, 9]),
  }),
  right: Object.freeze({
    y0: 376, outer: Object.freeze([972, 0.754]), inner: Object.freeze([932, 0.7]),
    seam: Object.freeze([340.46, 3.556, -0.02451]), gap: 0.422, down: Object.freeze([2.5, 16]),
  }),
  /** 牌側上面白色牌身佔的比例 */
  bodyShare: 0.45,
});

/**
 * 牌局中左右兩家第 k 組副露（該家自己的左→右數）第 j 張平躺的牌：四個角（遠外、遠內、近外、近內）。
 * 接縫留 1 px（看得到前一張近端那一面的白色牌身，同影片接縫是一條淺灰線）。
 * @param {number} position 1 右、3 左
 * @param {number} k 第幾組（0 起）
 * @param {number} j 那一組的第幾張（0..2，該家自己的左→右）
 * @returns {{farOuter:number[], farInner:number[], nearOuter:number[], nearInner:number[]}}
 */
export function meldQuad(position, k, j) {
  const left = position === POSITION.LEFT;
  const g = left ? MELD_STRIP.left : MELD_STRIP.right;
  const [p, q, c] = g.seam;
  const yAt = (/** @type {number} */ s) => (p + q * s) / (1 + c * s);
  const x = (/** @type {readonly number[]} */ line, /** @type {number} */ y) => line[0] + line[1] * (y - g.y0);
  // 上家：自己的左手在遠端，第 j 張往近端數；下家：自己的左手在近端，第 j 張往遠端數
  const s = left ? k * (3 + g.gap) + j : (2 - k) * (3 + g.gap) + 2 - j;
  const y0 = yAt(s);
  const y1 = yAt(s + 1) - 1;
  return {
    farOuter: [x(g.outer, y0), y0], farInner: [x(g.inner, y0), y0],
    nearOuter: [x(g.outer, y1), y1], nearInner: [x(g.inner, y1), y1],
  };
}

/**
 * 牌局中對家第 k 組副露第 j 張（對家自己的左→右，在畫面上是右→左）的框（含下緣牌側）；j = 3 是槓疊上去的那張。
 * @param {number} k
 * @param {number} j
 * @returns {Rect}
 */
export function topMeldRect(k, j) {
  const G = MELD_STRIP.top;
  const right = G.right - G.groupDx * k;
  const x = right - G.dx * ((j === 3 ? 1 : j) + 1);
  return { x, y: G.y - (j === 3 ? G.kongRaise : 0), w: G.w, h: G.h + G.edge };
}

/**
 * 對手牌架槽位，依「該玩家自己的左→右」排列，t = 1..16 是沒有副露時的 16 張暗手、t = 17.6 是剛摸的那張。
 * 上方回傳牌背的框；左右回傳那個位置側躺時的框（中心就是那片牌的中心）。
 * @param {number} position 1 右、2 上、3 左
 * @param {number} t
 * @returns {Rect & {cx:number, cy:number, scale:number}}
 */
export function rackSlot(position, t) {
  if (position === POSITION.TOP) {
    const x = t >= TOP_RACK.slots ? TOP_RACK.extraX : TOP_RACK.x0 + TOP_RACK.dx * (16 - t);
    return { x, y: TOP_RACK.y, w: TOP_RACK.w, h: TOP_RACK.h, cx: x + TOP_RACK.w / 2, cy: TOP_RACK.y + TOP_RACK.h / 2, scale: 1 };
  }
  return sideLyingRect(position, position === POSITION.LEFT ? t - 1 : 16 - t);
}

// ── 牌桌 ────────────────────────────────────────────────────────────
/**
 * 桌面（參考畫面量得）：桌框頂邊 182..201、桌面從 202 開始；左右內緣 x = 255 ∓ 0.73 (y − 230) 往畫面下方延伸，
 * 桌框寬約 35（外緣斜率 0.768）。四角都延伸到畫面外（下緣 720）。
 */
export const TABLE = Object.freeze({
  felt: Object.freeze([[275.4, 202], [873.6, 202], [1251.7, 720], [-102.7, 720]].map((p) => Object.freeze(p))),
  rim: Object.freeze([[263.4, 182], [886.6, 182], [1296.5, 720], [-146.5, 720]].map((p) => Object.freeze(p))),
  cornerRadius: 22,
});

// ── 牌牆 ────────────────────────────────────────────────────────────
/**
 * 四面牌牆，每面 18 墩、每墩上下兩張（參考畫面量得）。墩序 j 從牆主人的右手端數起（從上往下看順時針）：
 *   - 上方：j = 0 在左端，x = 326 + 14.9 j，寬 13.6；最上層牌背 16 px，每張牌的側邊 7 px，墩底 y = 246。
 *   - 下方：j = 0 在右端，x = 910 − 20 j（左端 570），寬 18.4；牌背 20 px，側邊 8 px，墩底 y = 514。
 *   - 左方：沿斜線的長條，牌背左緣 x = 254 − 0.657 (y − 330)、寬 18；每墩沿 y 佔 7.67 px，
 *     j = 0 在近端（下方，牌背下緣 y = 441.5），看得到朝桌心那一側（牌背往下平移 6 px／張）。
 *   - 右方：參考畫面上已摸完，依左牆對稱：牌背右緣 x = 896 + 0.657 (y − 330)，
 *     排法與上下兩面一樣是風車式（上牆偏左、下牆偏右、左牆偏下 → 右牆偏上），j = 0 在遠端（上方，y = 249）。
 * 每張牌的側邊上段是牌背色（40%）、下段是牌面色；只剩一張的墩畫成下層那張。
 */
export const WALL = Object.freeze({
  stacks: 18,
  backShare: 0.4,
  top: Object.freeze({ x0: 326, dx: 14.9, w: 13.6, base: 246, face: 16, tile: 7 }),
  bottom: Object.freeze({ x0: 910, dx: -20, w: 18.4, base: 514, face: 20, tile: 8 }),
  side: Object.freeze({ slope: 0.657, face: 18, tile: 6, pitch: 7.67 }),
  left: Object.freeze({ edgeAt330: 254, nearY: 441.5 }),
  right: Object.freeze({ edgeAt330: 896, farY: 249 }),
});

/**
 * @typedef {{points: number[][], tone: 'face'|'back'|'cream', layer: number}} WallPart
 *   tone：face = 最上層牌背、back = 側邊的牌背段、cream = 側邊的牌面段；layer：屬於這墩還在的第幾張（0 = 上層）
 */

/**
 * 一墩牌的多邊形（純幾何，畫面照畫）。
 * @param {number} position 畫面位置 0 下、1 右、2 上、3 左
 * @param {number} j 墩序 0..17
 * @param {number} count 這墩還有幾張（1 或 2）
 * @returns {{parts: WallPart[], bounds: Rect}}
 */
export function wallStackShape(position, j, count) {
  const n = count >= 2 ? 2 : 1;
  /** @type {WallPart[]} */
  const parts = [];
  /** 側邊（每張 tile px）由上往下，每張都是牌背段＋牌面段。 */
  const edgeBands = (/** @type {number} */ tile) => {
    const back = tile * WALL.backShare;
    /** @type {Array<{a:number, b:number, tone:'back'|'cream', layer:number}>} */
    const bands = [];
    for (let k = 0; k < n; k++) {
      const top = k * tile;
      bands.push({ a: top, b: top + back, tone: 'back', layer: k });
      bands.push({ a: top + back, b: top + tile, tone: 'cream', layer: k });
    }
    return bands;
  };
  if (position === POSITION.TOP || position === POSITION.BOTTOM) {
    const g = position === POSITION.TOP ? WALL.top : WALL.bottom;
    const x = g.x0 + g.dx * j;
    const y = g.base - g.face - n * g.tile;
    const rect = (/** @type {number} */ y0, /** @type {number} */ y1) => [[x, y0], [x + g.w, y0], [x + g.w, y1], [x, y1]];
    parts.push({ points: rect(y, y + g.face), tone: 'face', layer: 0 });
    for (const band of edgeBands(g.tile)) {
      parts.push({ points: rect(y + g.face + band.a, y + g.face + band.b), tone: band.tone, layer: band.layer });
    }
    return { parts, bounds: { x, y, w: g.w, h: g.base - y } };
  }
  const S = WALL.side;
  const left = position === POSITION.LEFT;
  // 牌背沿 y 的範圍（兩張高的墩）
  const y0 = left ? WALL.left.nearY - (j + 1) * S.pitch : WALL.right.farY + j * S.pitch;
  const y1 = y0 + S.pitch;
  const dy = (2 - n) * S.tile; // 只剩一張：整墩往下沉一張的厚度
  /** 牌背靠桌框那一側的邊線 x（左牆是左緣，右牆是右緣） */
  const outer = (/** @type {number} */ y) => (left ? WALL.left.edgeAt330 - S.slope * (y - 330) : WALL.right.edgeAt330 + S.slope * (y - 330));
  const inner = (/** @type {number} */ y) => outer(y) + (left ? S.face : -S.face);
  parts.push({ points: [[outer(y0), y0 + dy], [inner(y0), y0 + dy], [inner(y1), y1 + dy], [outer(y1), y1 + dy]], tone: 'face', layer: 0 });
  for (const band of edgeBands(S.tile)) {
    const a = dy + band.a;
    const b = dy + band.b;
    // 朝桌心的側面：牌背內緣往下平移
    parts.push({ points: [[inner(y0), y0 + a], [inner(y1), y1 + a], [inner(y1), y1 + b], [inner(y0), y0 + b]], tone: band.tone, layer: band.layer });
    // 朝畫面的端面（被較近的墩蓋住，只有最近那墩看得到）
    parts.push({ points: [[outer(y1), y1 + a], [inner(y1), y1 + a], [inner(y1), y1 + b], [outer(y1), y1 + b]], tone: band.tone, layer: band.layer });
  }
  const xs = parts.flatMap((p) => p.points.map((q) => q[0]));
  const ys = parts.flatMap((p) => p.points.map((q) => q[1]));
  const bx = Math.min(...xs);
  const by = Math.min(...ys);
  return { parts, bounds: { x: bx, y: by, w: Math.max(...xs) - bx, h: Math.max(...ys) - by } };
}

// ── 面板 ────────────────────────────────────────────────────────────
export const PANELS = Object.freeze({
  settlement: Object.freeze({ x: 150, y: 76, w: 850, h: 568 }),
  scoreboard: Object.freeze({ x: 170, y: 86, w: 810, h: 548 }),
  settings: Object.freeze({ x: 330, y: 150, w: 490, h: 400 }),
});

// ── 縮放與座標換算 ──────────────────────────────────────────────────
/** 等比縮放到 viewW×viewH 內的倍率。 */
export function fitScale(/** @type {number} */ viewW, /** @type {number} */ viewH) {
  if (!(viewW > 0) || !(viewH > 0)) return 0;
  return Math.min(viewW / WIDTH, viewH / HEIGHT);
}

/**
 * 等比置中（上下或左右留黑邊）。
 * @param {number} viewW
 * @param {number} viewH
 * @param {number|null} [fixedScale] 指定倍率時不自動縮放（例如 1 = 原尺寸 1150×720）
 */
export function letterbox(viewW, viewH, fixedScale = null) {
  const scale = fixedScale && fixedScale > 0 ? fixedScale : fitScale(viewW, viewH);
  const width = WIDTH * scale;
  const height = HEIGHT * scale;
  return {
    scale,
    width,
    height,
    offsetX: width <= viewW ? (viewW - width) / 2 : 0,
    offsetY: height <= viewH ? (viewH - height) / 2 : 0,
  };
}

/** 視窗座標（相對畫布左上角的 CSS px）→ 邏輯座標。 */
export function toLogical(/** @type {number} */ px, /** @type {number} */ py, /** @type {number} */ cssWidth, /** @type {number} */ cssHeight) {
  return { x: (px / cssWidth) * WIDTH, y: (py / cssHeight) * HEIGHT };
}
