// @ts-check
/**
 * 以程式繪製牌面：牌身、立體邊、牌背與各牌種圖案。只在瀏覽器（canvas）使用。
 *
 * 牌面照傳統台灣麻將的樣式自己畫，配色與位置量自參考影片：
 *   - 白色牌面，立牌上緣有一條淺灰斜面；平放的牌下緣先是淺灰的前緣、再來才是牌背色。
 *   - 萬子：黑色數目字加紅色萬。字牌與花牌用粗毛筆字（楷書再描粗）。
 *   - 筒子：實心圓，四個象限各一片圓角白花瓣（綠、紅、黑）；一筒是綠色大圓、十二片尖拱形花瓣、紅色花心。
 *   - 條子：一串白心粗圈的竹節，每串約三節（綠、黑；五條、七條、九條有紅）；一條是停在綠枝上的紅鳥。
 *   - 白板：黑色粗框上有白色膠囊花紋，中間白色。
 * 牌背維持本沙盒的藍色。牌面圖案依實際像素大小快取成小點陣圖，縮放或 DPR 改變時清空。
 */
import { NAMES } from '../core/tiles.js';
import { THEME, font } from './theme.js';

const NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
/** 牌面圖案點陣圖四周留白的比例 */
const FACE_PAD = 0.06;
const INK = THEME.ink;
/** 牌面圖案的白（筒子的花瓣、條子的圈心） */
const PAPER = '#ffffff';
/** K 黑、R 紅、G 綠 */
const COLORS = Object.freeze({ K: INK.black, R: INK.red, G: INK.green });

/**
 * 筒子：[u, v, 顏色, 半徑]。u、v 是圖案框內的相對位置，半徑相對於圖案的基準寬度
 * （baseSize：寬與 0.8 倍高的幾何平均）。量自參考影片的手牌（65×113 的立牌）：每一顆抓成連通區塊再換算。
 * 影片裡的筒子很大，八筒、七筒的綠色那排幾乎相接。
 * @type {Readonly<Record<number, ReadonlyArray<[number, number, 'K'|'R'|'G', number]>>>}
 */
const DOTS = Object.freeze({
  2: [[0.5, 0.25, 'G', 0.29], [0.5, 0.757, 'K', 0.29]],
  3: [[0.255, 0.187, 'G', 0.205], [0.5, 0.507, 'R', 0.205], [0.745, 0.83, 'K', 0.205]],
  4: [[0.27, 0.24, 'K', 0.215], [0.73, 0.24, 'G', 0.215], [0.27, 0.76, 'G', 0.215], [0.73, 0.76, 'K', 0.215]],
  5: [[0.245, 0.19, 'K', 0.185], [0.755, 0.19, 'G', 0.185], [0.5, 0.5, 'R', 0.185], [0.245, 0.81, 'G', 0.185], [0.755, 0.81, 'K', 0.185]],
  6: [[0.27, 0.17, 'G', 0.193], [0.73, 0.17, 'G', 0.193], [0.27, 0.51, 'R', 0.193], [0.73, 0.51, 'R', 0.193], [0.27, 0.848, 'R', 0.193], [0.73, 0.848, 'R', 0.193]],
  7: [[0.21, 0.153, 'G', 0.16], [0.5, 0.235, 'G', 0.16], [0.79, 0.317, 'G', 0.16], [0.308, 0.576, 'R', 0.16], [0.692, 0.576, 'R', 0.16], [0.308, 0.878, 'R', 0.16], [0.692, 0.878, 'R', 0.16]],
  8: [0.117, 0.372, 0.627, 0.882].flatMap((v) => /** @type {Array<[number, number, 'K', number]>} */ ([[0.316, v, 'K', 0.158], [0.684, v, 'K', 0.158]])),
  // 九筒（第五局手牌第 24690、24720、25100 格）：三排分得比牌河開（圓心 y 599.5、626.5、652.5，手牌 556..669），
  // 每顆小一點（直徑 17.5–18）；三列的間距 20.5 同牌河
  9: [[0.156, 'G'], [0.513, 'R'], [0.85, 'K']].flatMap(([v, k]) => [0.161, 0.5, 0.839].map((u) => /** @type {[number, number, 'K'|'R'|'G', number]} */ ([u, /** @type {number} */ (v), /** @type {'K'|'R'|'G'} */ (k), 0.148]))),
});

/**
 * 放大圈裡的筒子：放大圈的牌不是手牌等比例放大，量自參考影片放大圈裡的三筒、四筒（第三局 262.0 秒）、五筒、九筒（80×104 的牌面）。
 * 每一顆都比手牌的稍微扁一點（高是寬的 0.95，一筒的大圓也是），整組的中心在 v 0.507。
 * 沒在影片放大圈出現過的點數沿用手牌的排法。
 * @type {Readonly<Record<number, ReadonlyArray<[number, number, 'K'|'R'|'G', number]>>>}
 */
const POP_DOTS = Object.freeze({
  3: [[0.248, 0.2104, 'G', 0.196], [0.5, 0.507, 'R', 0.196], [0.752, 0.8036, 'K', 0.196]],
  4: [[0.244, 0.269, 'K', 0.205], [0.756, 0.269, 'G', 0.205], [0.244, 0.717, 'G', 0.205], [0.756, 0.717, 'K', 0.205]],
  5: [[0.2486, 0.2063, 'K', 0.209], [0.7514, 0.2063, 'G', 0.209], [0.5, 0.507, 'R', 0.209], [0.2486, 0.8077, 'G', 0.209], [0.7514, 0.8077, 'K', 0.209]],
  9: [[0.1903, 'G'], [0.507, 'R'], [0.8237, 'K']].flatMap(([v, k]) => [0.1532, 0.5, 0.8468].map((u) => /** @type {[number, number, 'K'|'R'|'G', number]} */ ([u, /** @type {number} */ (v), /** @type {'K'|'R'|'G'} */ (k), 0.1576]))),
});
/** 放大圈裡筒子的高寬比 */
const POP_DOT_SQUASH = 0.95;
/**
 * 平放的牌（牌河、副露）上的筒子，跟手牌排法不同的點數。七筒量自影片第四局 389.5 秒暗槓疊上去的那張
 * （還原上下壓扁之前的位置）：紅的四顆同手牌，綠的那排比手牌分得開（u 0.151、0.494、0.83）。九筒量自牌河。
 * @type {Readonly<Record<number, ReadonlyArray<[number, number, 'K'|'R'|'G', number]>>>}
 */
const FLAT_DOTS = Object.freeze({
  7: [[0.151, 0.138, 'G', 0.16], [0.494, 0.222, 'G', 0.16], [0.83, 0.308, 'G', 0.16], [0.308, 0.576, 'R', 0.16], [0.692, 0.576, 'R', 0.16], [0.308, 0.878, 'R', 0.16], [0.692, 0.878, 'R', 0.16]],
  // 九筒量自牌河：三排三列排滿，幾乎相接
  9: [[0.202, 'G'], [0.5, 'R'], [0.798, 'K']].flatMap(([v, k]) => [0.161, 0.5, 0.839].map((u) => /** @type {[number, number, 'K'|'R'|'G', number]} */ ([u, /** @type {number} */ (v), /** @type {'K'|'R'|'G'} */ (k), 0.169]))),
});
/** 平放的牌（牌河、副露）上一筒的大圓：影片是扁的橢圓（上家牌河 33.0 起：寬 28、高 22），手牌上才是正圓 */
const FLAT_BIG_DOT_SQUASH = 0.79;

/** @typedef {[number, number, number, number, 'K'|'R'|'G']} StickSpec 一串竹節 [u0, v0, u1, v1, 顏色]，兩端是整串的外緣 */
const COLS3 = [0.21, 0.5, 0.79];
/** 上下兩排竹節的範圍（影片的竹節稍微超出圖案框） */
const TOP = [-0.02, 0.468];
const BOTTOM = [0.54, 1.035];
/** @param {number[]} span @param {Array<'K'|'R'|'G'>} colors @param {number[]} [cols] @returns {StickSpec[]} */
const row3 = ([v0, v1], colors, cols = COLS3) => cols.map((u, i) => /** @type {StickSpec} */ ([u, v0, u, v1, colors[i]]));
/** @param {number} u @param {number[]} span @param {'K'|'R'|'G'} k @returns {StickSpec} */
const stick = (u, [v0, v1], k) => [u, v0, u, v1, k];
/** 竹節的粗細（S 的倍數），沒寫的 0.19；七條、九條細（每根三環） @type {Readonly<Record<number, number>>} */
const STICK_WIDTH = Object.freeze({ 7: 0.14, 8: 0.2, 9: 0.14 });
/**
 * 用第一顆與最後一顆圈的圈心寫一串竹節，換成 chain 要的整串外緣（照放大圈的圖案框 72×97.76、圈外徑 15 px 換算）。
 * @param {number} u0 @param {number} v0 @param {number} u1 @param {number} v1 @param {'K'|'R'|'G'} k @returns {StickSpec}
 */
const ringsAt = (u0, v0, u1, v1, k) => {
  const [w, h, half] = [72, 97.76, 7.5];
  const dx = (u1 - u0) * w;
  const dy = (v1 - v0) * h;
  const d = Math.hypot(dx, dy) || 1;
  const ou = ((dx / d) * half) / w;
  const ov = ((dy / d) * half) / h;
  return [u0 - ou, v0 - ov, u1 + ou, v1 + ov, k];
};
/** 條子的竹節位置與配色（量自參考影片：四條、五條、六條） @type {Readonly<Record<number, ReadonlyArray<StickSpec>>>} */
const STICKS = Object.freeze({
  2: [stick(0.5, TOP, 'G'), stick(0.5, BOTTOM, 'K')],
  3: [stick(0.5, TOP, 'K'), stick(0.27, BOTTOM, 'G'), stick(0.73, BOTTOM, 'G')],
  4: [stick(0.24, TOP, 'K'), stick(0.76, TOP, 'G'), stick(0.24, BOTTOM, 'G'), stick(0.76, BOTTOM, 'K')],
  // 五條量自放大圈（52.35、63.0 右家，79×104）：每根長 42、四角上 y 6–47、下 56–97，中間紅的 31–72
  5: [stick(0.205, [0, 0.456], 'K'), stick(0.795, [0, 0.456], 'G'), stick(0.5, [0.278, 0.733], 'R'), stick(0.205, [0.556, 1.011], 'G'), stick(0.795, [0.556, 1.011], 'K')],
  6: [...row3(TOP, ['K', 'K', 'K']), ...row3(BOTTOM, ['G', 'G', 'G'])],
  // 七條量自放大圈（55.0、58.3，80×104）：竹節細、每根三環；中間一行紅一根、黑兩根上下接成一長條（y 5–37–99），
  // 兩側各兩根綠的從紅色下端開始，列比六條分得開（中心 x 16.25、40、63.5）
  7: [stick(0.5, [0.019, 0.347], 'R'), ...row3([0.347, 0.664], ['G', 'K', 'G'], [0.172, 0.5, 0.828]), ...row3([0.664, 0.981], ['G', 'K', 'G'], [0.172, 0.5, 0.828])],
  // 八條量自放大圈（第三局 289.5 秒下家打的八條，79×103）：上半綠的「｜∧｜」、下半黑的「｜∨｜」，每串三顆圈（外徑 15、圈線 4 px）。
  // 外側兩豎直立在 x 0.2、0.8（同五條的四角），中間斜的兩根跟外側共用端點那顆圈：上半從兩豎的下端斜上到正中的尖（y 0.186），
  // 下半從兩豎的上端斜下到正中的底（y 0.814）
  8: [
    ringsAt(0.2, 0.101, 0.2, 0.396, 'G'), ringsAt(0.8, 0.101, 0.8, 0.396, 'G'), ringsAt(0.2, 0.396, 0.5, 0.186, 'G'), ringsAt(0.5, 0.186, 0.8, 0.396, 'G'),
    ringsAt(0.2, 0.606, 0.2, 0.901, 'K'), ringsAt(0.8, 0.606, 0.8, 0.901, 'K'), ringsAt(0.2, 0.606, 0.5, 0.814, 'K'), ringsAt(0.5, 0.814, 0.8, 0.606, 'K'),
  ],
  // 九條量自牌河：三列比六條分得開；竹節跟七條一樣細、每根三環，上中下三根頭尾相接
  // （第四局 356.701 對家打的九條放大圈：圈外徑約 10.5 px，綠的一行從 y 160 連到 253）
  9: [[0.02, 0.34], [0.34, 0.66], [0.66, 0.98]].flatMap((span) => row3(span, ['G', 'R', 'K'], [0.155, 0.5, 0.845])),
});
/**
 * 放大圈裡跟手牌排法不同的條子。六條量自第五局 449.85 秒你打的六條放大圈（牌面 80×104，第 26869 格）：
 * 三列的位置同手牌，但兩排竹節都短一點、上下留白（黑的 y 476–517、綠的 524–567；照手牌的排法會畫到 471–573，
 * 蓋到放大圈下緣）。手牌裡的六條照舊（第 26830 格逐列比過，差 1–2 px）。
 * @type {Readonly<Record<number, ReadonlyArray<StickSpec>>>}
 */
const POP_STICKS = Object.freeze({
  6: [...row3([0.025, 0.464], ['K', 'K', 'K']), ...row3([0.521, 0.979], ['G', 'G', 'G'])],
});

/**
 * @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} c
 * @param {number} x @param {number} y @param {number} w @param {number} h @param {number} r
 */
export function roundRectPath(c, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  c.beginPath();
  c.moveTo(x + rr, y);
  c.lineTo(x + w - rr, y);
  c.arcTo(x + w, y, x + w, y + rr, rr);
  c.lineTo(x + w, y + h - rr);
  c.arcTo(x + w, y + h, x + w - rr, y + h, rr);
  c.lineTo(x + rr, y + h);
  c.arcTo(x, y + h, x, y + h - rr, rr);
  c.lineTo(x, y + rr);
  c.arcTo(x, y, x + rr, y, rr);
  c.closePath();
}

/** @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} c */
function disk(c, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ r, /** @type {string} */ color) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, Math.max(0.3, r), 0, Math.PI * 2);
  c.fill();
}

/**
 * 筒子的一顆：實心圓，四片沿對角線的白色花瓣（尖端靠圓心、外端圓，最寬處約在半徑一半），
 * 中間留出粗十字、外圈留邊。花瓣大小照參考影片量的白色比例（每一圈半徑、每個角度）。
 * tip：花瓣尖端離圓心多遠（以半徑計）；width：花瓣寬度的倍數（一筒的花心用比較短、比較窄的花瓣）。
 * @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} c
 */
function rosette(c, /** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ r, /** @type {string} */ color, tip0 = 0.12, width = 1) {
  disk(c, x, y, r, color);
  c.fillStyle = PAPER;
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    /** 沿對角線 s、垂直方向 t（以半徑計） @param {number} s @param {number} t @returns {[number, number]} */
    const at = (s, t) => [x + (ca * s - sa * t) * r, y + (sa * s + ca * t) * r];
    const tip = at(tip0, 0);
    const end = at(0.82, 0);
    const near = Math.max(0.35, tip0 + 0.1);
    const a1 = at(near, 0.3 * width);
    const a2 = at(0.85, 0.32 * width);
    const b1 = at(0.85, -0.32 * width);
    const b2 = at(near, -0.3 * width);
    c.beginPath();
    c.moveTo(tip[0], tip[1]);
    c.bezierCurveTo(a1[0], a1[1], a2[0], a2[1], end[0], end[1]);
    c.bezierCurveTo(b1[0], b1[1], b2[0], b2[1], tip[0], tip[1]);
    c.closePath();
    c.fill();
  }
}

/**
 * 一筒的配色：0.9R 的細環是帶綠的淡綠（ring），花瓣是近白（petal），
 * 花瓣之間、花瓣與米白環之間是淺綠（inner），花心外的米白環（cream）。
 * 量自第三局手牌、第三局自己打與第四局上家打的一筒放大圈（最亮的兩成）：細環約 (196..202,245..249,203..206)、
 * 花瓣約 (224..230,253,226..231)——花瓣比細環白，手牌和放大圈都一樣。
 */
const BIG_DOT = Object.freeze({ ring: '#c6f6cb', petal: '#e4fde6', inner: '#6aa274', cream: '#f5e6cc' });

/**
 * 一筒：深綠大圓，0.9R 一條淡綠細環；十二片花瓣的中軸在 ±15°、±45°…（正上方是兩片之間），
 * 每片是近白的箭形：兩邊沿半徑從 0.55R 直到 0.68R（跨 ±11.5°），再直線收成 0.84R 的尖端，
 * 中間一條深綠細縫（±3.5°、從 0.45R 到 0.7R），看起來像白色描邊、裡面綠；花瓣之間靠內（0.66R 內）是淺綠、靠外是深綠的三角，
 * 花瓣根部和米白環之間隔一圈淺綠；米白環到 0.415R，紅色花心 0.37R（四片白花瓣短而窄、不碰到中心）。
 * 量自影片放大圈與手牌：每 0.02R 一圈、以花瓣中軸對齊（每 2° 一格）的平均顏色與白色比例。
 * @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} c
 */
function bigDot(c, /** @type {number} */ cx, /** @type {number} */ cy, /** @type {number} */ R) {
  disk(c, cx, cy, R, INK.green);
  disk(c, cx, cy, R * 0.66, BIG_DOT.inner);
  c.strokeStyle = BIG_DOT.ring;
  c.lineWidth = Math.max(0.5, R * 0.065);
  c.beginPath();
  c.arc(cx, cy, R * 0.9, 0, Math.PI * 2);
  c.stroke();
  const n = 12;
  const step = (Math.PI * 2) / n;
  const deg = Math.PI / 180;
  /** @param {number} r @param {number} a @returns {[number, number]} */
  const at = (r, a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
  /**
   * 一片箭形花瓣：兩邊沿半徑從 r0 直直到 rm（跨 ±w），再直線收成尖端 r1
   * @param {number} a @param {number} r0 @param {number} rm @param {number} r1 @param {number} w
   */
  const leaf = (a, r0, rm, r1, w) => {
    const pts = [at(r0, a - w), at(rm, a - w), at(r1, a), at(rm, a + w), at(r0, a + w)];
    c.beginPath();
    c.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts.slice(1)) c.lineTo(p[0], p[1]);
    c.closePath();
    c.fill();
  };
  for (let k = 0; k < n; k++) {
    const a = k * step - Math.PI / 2 + step / 2;
    c.fillStyle = BIG_DOT.petal;
    leaf(a, R * 0.55, R * 0.68, R * 0.84, 11.5 * deg);
    c.fillStyle = INK.green;
    leaf(a, R * 0.45, R * 0.63, R * 0.7, 3.5 * deg);
  }
  disk(c, cx, cy, R * 0.415, BIG_DOT.cream);
  rosette(c, cx, cy, R * 0.37, INK.red, 0.26, 0.85);
}

/**
 * 條子的一串竹節：從 (x0,y0) 到 (x1,y1) 等距排的圓圈（白心、粗的有色圈，相鄰的圈之間有一小段相連），
 * 兩端是整串的外緣。影片的竹節粗、每串約三節。
 * @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} c
 */
function chain(c, /** @type {number} */ x0, /** @type {number} */ y0, /** @type {number} */ x1, /** @type {number} */ y1, /** @type {number} */ sw, /** @type {string} */ color) {
  const len = Math.hypot(x1 - x0, y1 - y0);
  // 圈線：影片五條放大圈的紅圈線約 3.8 px（圈外徑 14.5）
  const lw = Math.max(0.6, sw * 0.26);
  const r = Math.max(0.4, sw / 2 - lw / 2);
  const n = Math.max(2, Math.round(len / (sw * 1.08)));
  const ux = len > 0 ? (x1 - x0) / len : 0;
  const uy = len > 0 ? (y1 - y0) / len : 1;
  const ax = x0 + ux * (sw / 2);
  const ay = y0 + uy * (sw / 2);
  const span = Math.max(0, len - sw);
  c.lineWidth = lw;
  c.strokeStyle = color;
  c.fillStyle = PAPER;
  c.beginPath();
  c.moveTo(ax, ay);
  c.lineTo(ax + ux * span, ay + uy * span);
  c.stroke();
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    c.beginPath();
    c.arc(ax + ux * span * t, ay + uy * span * t, r, 0, Math.PI * 2);
    c.fill();
    c.stroke();
  }
}

/** 量字用的字級（之後依目標框縮放） */
const GLYPH_PX = 100;

/**
 * 字在 GLYPH_PX 字級時的實際外框（textAlign center、textBaseline middle 時相對錨點）。
 * 沒有 actualBoundingBox 的環境（測試用的假 context）用估計值。
 * @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} c @param {string} text
 */
function glyphMetrics(c, text) {
  const m = c.measureText(text);
  const left = m.actualBoundingBoxLeft ?? GLYPH_PX * 0.45;
  const right = m.actualBoundingBoxRight ?? GLYPH_PX * 0.45;
  const ascent = m.actualBoundingBoxAscent ?? GLYPH_PX * 0.43;
  const descent = m.actualBoundingBoxDescent ?? GLYPH_PX * 0.43;
  return { left, right, ascent, descent, w: Math.max(1, left + right), h: Math.max(1, ascent + descent) };
}

/**
 * 毛筆字：楷書字型量出實際外框後，水平、垂直分別縮放填滿目標框（影片的字比楷書窄長），
 * 再描一圈同色的邊讓筆畫變粗。weight 是描邊寬度（以 GLYPH_PX 字級計）。
 * fit 給另一個字時，縮放比例照那個字算（同一組字大小一致，例如一到九）。
 * @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} c
 * @param {string} text @param {number} cx @param {number} cy @param {number} bw @param {number} bh
 * @param {string} color @param {number} weight
 * @param {{family?: 'ui'|'tile', fit?: string}} [o]
 */
function brush(c, text, cx, cy, bw, bh, color, weight, o = {}) {
  c.save();
  c.font = font(GLYPH_PX, o.family ?? 'tile', 'bold');
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const g = glyphMetrics(c, text);
  const ref = o.fit ? glyphMetrics(c, o.fit) : g;
  const sx = Math.max(1e-3, bw / (ref.w + weight));
  const sy = Math.max(1e-3, bh / (ref.h + weight));
  c.translate(cx, cy);
  c.scale(sx, sy);
  c.translate(-(g.right - g.left) / 2, -(g.descent - g.ascent) / 2);
  c.lineJoin = 'round';
  c.lineWidth = weight;
  c.strokeStyle = color;
  c.strokeText(text, 0, 0);
  c.fillStyle = color;
  c.fillText(text, 0, 0);
  c.restore();
}

/**
 * 字牌的字框：[寬, 高, 描邊粗細, 中心 u, 中心 v]（寬高相對於圖案框）。
 * 北、南、中量自參考影片的手牌，西、發量自牌河（外框、墨量與重心都對過），
 * 東量自出牌放大圈（第二局 119.5 秒：字 55×60、比牌面中線偏右 3 px，影片的東上半部墨比較多，字框稍微往上提）。
 * @type {Readonly<Record<string, [number, number, number, number, number]>>}
 */
const HONOR_BOX = Object.freeze({
  東: [0.793, 0.619, 1.5, 0.536, 0.487], 南: [0.75, 0.66, 1, 0.5, 0.493], 西: [0.8, 0.53, 2, 0.5, 0.5], 北: [0.72, 0.61, 2.5, 0.516, 0.47],
  中: [0.78, 0.686, 3.5, 0.5, 0.5], 發: [0.86, 0.6, 1.5, 0.5, 0.5],
});

/**
 * 出牌放大圈裡字牌的字框（格式同 HONOR_BOX，相對於放大圈的圖案框）。量自參考影片第三局四個方位的放大圈
 * （南 1 張、西 2 張、中 3 張、發 3 張、北 2 張，影片與重播用同一套量法相減）：放大圈的字比手牌的字框放大來得扁——
 * 墨框南 53×54、西 55×48、中 54×60、北 52×52、發 62×57，上下都置中在牌面中線（y 50.5；南、發下緣筆畫細，
 * 量出來的墨框比字框少 1 px，字框中心放低一點）；照手牌字框畫會高出 3–10 px、北還偏上 1.5 px。
 * 西再放低 1.5 px：影片的西中間那一橫比楷書低 4 px，外框對齊時比對器最像的位置差 3 px，放低後差 1 px、外框差 1.5 px。
 * 北的兩半影片分得比較開（右半那一豎差 5 px），字形不同，外框對齊就好。東跟手牌一樣（手牌的東本來就量自放大圈）。
 * @type {Readonly<Record<string, [number, number, number, number, number]>>}
 */
const POP_HONOR_BOX = Object.freeze({
  南: [0.75, 0.557, 1, 0.486, 0.493], 西: [0.8, 0.499, 2, 0.514, 0.5], 北: [0.742, 0.538, 2.5, 0.499, 0.485],
  中: [0.78, 0.616, 3.5, 0.5, 0.49], 發: [0.894, 0.59, 1.5, 0.502, 0.495],
});

/**
 * 萬子的排法：[中心 u, 中心 v, 寬, 高]（相對於圖案框）。數目字照「六」的字框縮放，一到九大小一致；萬是紅字。
 * tile：手牌（影片的萬子整組比牌面中線偏右約 2 px）；
 * pop：出牌放大圈（量自影片放大圈裡的二、三、一、五萬：數目字 y 10–47、萬 21–60 × 53–97，整組置中）；
 * flat：平放的牌（牌河、副露）。量自影片第六局 591.4 秒牌河裡的一、二、三、九萬（第 35313 格，牌寬 35）：
 * 數目字的墨重心在牌左緣往右 16.8（照手牌的排法畫在 18.0）、墨框寬約 17；萬的墨框 15×14、重心 17.0（照手牌的排法 14×16、18.7）——
 * 平放的萬子整組沒有手牌那種偏右，萬也比較扁。
 */
const MAN_LAYOUT = Object.freeze({
  tile: Object.freeze({ num: [0.52, 0.222, 0.56, 0.41], man: [0.545, 0.755, 0.53, 0.53] }),
  pop: Object.freeze({ num: [0.54, 0.245, 0.56, 0.44], man: [0.535, 0.764, 0.606, 0.497] }),
  flat: Object.freeze({ num: [0.48, 0.222, 0.6, 0.41], man: [0.488, 0.755, 0.585, 0.465] }),
});
/**
 * 萬子數目字個別的高度（照「六」的字框縮放之後再乘，中心不動）：影片的八比楷書扁——手牌第 24720 格墨框 35×19、
 * 第五局上家八萬的放大圈（第 25795 格）45×24，照六的字框畫是 36×25、41×32（同一格的四、六、九只差 1–3 px）。
 * @type {Readonly<Record<number, number>>}
 */
const NUMERAL_HEIGHT = Object.freeze({ 7: 0.76 });

/**
 * 在 (0,0,w,h) 的圖案框內畫出牌種圖案（圖案框是牌面扣掉上緣斜面與四周留白的範圍）。
 * @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} c
 * @param {number} kind
 * @param {number} w
 * @param {number} h
 * @param {'tile'|'pop'|'flat'} [layout]  pop：出牌放大圈裡的牌面（萬子排法、字牌字框不同）；flat：平放的牌（一筒的大圓壓扁）
 */
export function paintFace(c, kind, w, h, layout = 'tile') {
  c.save();
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  if (kind < 9) {
    // 外框、墨量與重心量自影片
    const M = MAN_LAYOUT[layout] ?? MAN_LAYOUT.tile;
    brush(c, NUMERALS[kind], w * M.num[0], h * M.num[1], w * M.num[2], h * M.num[3] * (NUMERAL_HEIGHT[kind] ?? 1), INK.black, 1.2, { fit: '六' });
    brush(c, '萬', w * M.man[0], h * M.man[1], w * M.man[2], h * M.man[3], INK.red, 2);
  } else if (kind < 18) {
    paintDots(c, kind - 8, w, h, layout);
  } else if (kind < 27) {
    paintBamboo(c, kind - 17, w, h, layout);
  } else if (kind < 33) {
    const name = NAMES[kind];
    const [bw, bh, weight, cu, cv] = (layout === 'pop' && POP_HONOR_BOX[name]) || HONOR_BOX[name] || [0.75, 0.62, 3, 0.5, 0.5];
    const color = kind === 31 ? INK.red : kind === 32 ? INK.green : INK.black;
    brush(c, name, w * cu, h * cv, w * bw, h * bh, color, weight);
  } else if (kind === 33) {
    whiteDragon(c, w, h);
  } else {
    // 花牌：春夏秋冬是紅字配黑數字、梅蘭菊竹是黑字配紅數字。數字是又寬又粗的黑體，在左上；字在下半部、左右置中
    // （量自影片第三局你的蘭：數字 13×10.6 px、字 18.8×19.4 px，牌面 35 寬；一比二三四窄，約 0.6 倍）
    const season = kind < 38;
    const n = ((kind - 34) % 4) + 1;
    brush(c, NAMES[kind], w * 0.51, h * 0.645, w * 0.66, h * 0.58, season ? INK.red : INK.black, 1.2);
    const [nu, nw] = n === 1 ? [0.2, 0.24] : [0.19, 0.42];
    brush(c, String(n), w * nu, h * 0.2, w * nw, h * 0.3, season ? INK.black : INK.red, 8, { family: 'ui' });
  }
  c.restore();
}

/**
 * 白板：黑色粗框、白色中心；粗框上每邊兩條白色描邊的膠囊（黑心），中間兩條短白條（量自參考影片）。
 * @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} c
 */
function whiteDragon(c, /** @type {number} */ w, /** @type {number} */ h) {
  const m = Math.min(w, h);
  roundRectPath(c, w * 0.05, h * 0.045, w * 0.9, h * 0.951, m * 0.035);
  c.fillStyle = INK.black;
  c.fill();
  roundRectPath(c, w * 0.26, h * 0.21, w * 0.48, h * 0.62, m * 0.02);
  c.fillStyle = PAPER;
  c.fill();
  const lw = Math.max(0.5, Math.min(h * 0.074, w * 0.093) * 0.4);
  c.strokeStyle = PAPER;
  c.lineWidth = lw;
  const capsule = (/** @type {number} */ px, /** @type {number} */ py, /** @type {number} */ pw, /** @type {number} */ ph) => {
    roundRectPath(c, px + lw / 2, py + lw / 2, pw - lw, ph - lw, Math.min(pw - lw, ph - lw) / 2);
    c.stroke();
  };
  for (const [ya, yb] of [[0.102, 0.176], [0.864, 0.938]]) {
    const py = h * ya;
    const ph = h * (yb - ya);
    capsule(w * 0.114, py, w * 0.265, ph);
    capsule(w * 0.621, py, w * 0.265, ph);
    c.fillRect(w * 0.449, py, w * 0.03, ph);
    c.fillRect(w * 0.521, py, w * 0.03, ph);
  }
  for (const [xa, xb] of [[0.114, 0.207], [0.793, 0.886]]) {
    const px = w * xa;
    const pw = w * (xb - xa);
    capsule(px, h * 0.217, pw, h * 0.205);
    capsule(px, h * 0.618, pw, h * 0.205);
    c.fillRect(px, h * 0.473, pw, h * 0.022);
    c.fillRect(px, h * 0.545, pw, h * 0.022);
  }
}

/**
 * 筒子、條子的基準寬度：手牌的圖案框（約 61×76）是 61；平放的牌圖案框比較扁（透視），取寬與 0.8 倍高的幾何平均。
 * @param {number} w @param {number} h
 */
const baseSize = (w, h) => Math.sqrt(w * h * 0.8);

/** @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} c */
function paintDots(c, /** @type {number} */ rank, /** @type {number} */ w, /** @type {number} */ h, /** @type {'tile'|'pop'|'flat'} */ layout = 'tile') {
  const S = baseSize(w, h);
  const squash = layout === 'pop' ? POP_DOT_SQUASH : layout === 'flat' && rank === 1 ? FLAT_BIG_DOT_SQUASH : 1;
  /** 以 (x, y) 為中心把高度壓扁後再畫 @param {number} x @param {number} y @param {() => void} draw */
  const squashed = (x, y, draw) => {
    if (squash === 1) return draw();
    c.save();
    c.translate(x, y);
    c.scale(1, squash);
    c.translate(-x, -y);
    draw();
    c.restore();
  };
  if (rank === 1) {
    squashed(w / 2, h / 2, () => bigDot(c, w / 2, h / 2, S * 0.49));
    return;
  }
  const layoutDots = (layout === 'pop' && POP_DOTS[rank]) || (layout === 'flat' && FLAT_DOTS[rank]) || DOTS[rank];
  for (const [u, v, k, r] of layoutDots) squashed(w * u, h * v, () => rosette(c, w * u, h * v, S * r, COLORS[k]));
}

/** @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} c */
function paintBamboo(c, /** @type {number} */ rank, /** @type {number} */ w, /** @type {number} */ h, /** @type {'tile'|'pop'|'flat'} */ layout = 'tile') {
  const S = baseSize(w, h);
  if (rank === 1) {
    bird(c, w, h, S);
    return;
  }
  // 竹節粗細：七條、九條最細（影片 80×104 放大圈裡 10.5 px）、八條最粗（15 px），其他 0.19
  const sw = S * (STICK_WIDTH[rank] ?? 0.19);
  const sticks = (layout === 'pop' && POP_STICKS[rank]) || STICKS[rank];
  for (const [u0, v0, u1, v1, k] of sticks) chain(c, w * u0, h * v0, w * u1, h * v1, sw, COLORS[k]);
}

/**
 * 一條：紅色的鳥停在綠色枝條上。頭上兩根角羽張成 V 字、身體圓胖、翅膀三道羽紋、尾巴往左下尖出；
 * 枝條從右上捲起的枝頭往左下彎到左邊的小圈，身體下方幾根短尾羽、一根長的往右下垂。
 * 構圖比例量自參考影片放大圈裡的一條（37.0 秒，80×104），線條自己畫。
 * @param {CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D} c
 * @param {number} w @param {number} h @param {number} S
 */
function bird(c, w, h, S) {
  const X = (/** @type {number} */ u) => u * w;
  const Y = (/** @type {number} */ v) => v * h;
  const lw = Math.max(0.6, S * 0.043);
  c.lineCap = 'round';
  c.lineJoin = 'round';
  /** 一段三次曲線：[u0,v0, u1,v1, u2,v2, u3,v3] @param {number[]} p @param {string} color @param {number} width */
  const curve = (p, color, width) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(X(p[0]), Y(p[1]));
    c.bezierCurveTo(X(p[2]), Y(p[3]), X(p[4]), Y(p[5]), X(p[6]), Y(p[7]));
    c.stroke();
  };
  /** 一段圓弧 @param {number} u @param {number} v @param {number} rad @param {number} a0 @param {number} a1 @param {string} color @param {number} width */
  const arc = (u, v, rad, a0, a1, color, width) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.arc(X(u), Y(v), S * rad, a0, a1);
    c.stroke();
  };
  const G = INK.green;
  /**
   * 紅色的鳥：照 BIRD_RED 以頭頂為準上下收、往右挪、筆畫變細（u、v 相對圖案框）。
   * @param {number[]} p @param {number} width
   */
  const red = (p, width) => curve(p.map((x, i) => (i % 2 ? BIRD_RED.top + (x - BIRD_RED.top) * BIRD_RED.sy : x + BIRD_RED.du)), INK.red, width * BIRD_RED.width);
  // 綠色枝條：右上捲起的枝頭往左下彎到左邊的小圈；身體下方幾根短尾羽，其中一根長的往右下垂
  arc(0.945, 0.375, 0.062, Math.PI * 0.55, Math.PI * 2.05, G, lw);
  curve([0.99, 0.39, 0.92, 0.45, 0.72, 0.5, 0.52, 0.6], G, lw);
  curve([0.52, 0.6, 0.4, 0.67, 0.26, 0.71, 0.12, 0.72], G, lw);
  arc(0.085, 0.74, 0.075, Math.PI * 0.15, Math.PI * 1.85, G, lw);
  curve([0.13, 0.78, 0.22, 0.8, 0.33, 0.77, 0.42, 0.72], G, lw);
  for (const [u0, u1] of [[0.32, 0.31], [0.38, 0.38], [0.45, 0.45], [0.52, 0.53], [0.59, 0.6]]) {
    curve([u0, 0.6, u0, 0.64, u1, 0.68, u1, 0.72], G, lw * 0.85);
  }
  curve([0.42, 0.71, 0.44, 0.8, 0.5, 0.88, 0.59, 0.93], G, lw);
  // 紅色的鳥：頭上兩根角羽張成 V 字、右邊一道弧當頭、一點眼睛；
  // 身體一道橫線當背、左邊往下收、右邊往左下包回來，翅膀三道短羽紋，尾巴往左下尖出去
  red([0.29, 0.125, 0.34, 0.14, 0.4, 0.17, 0.445, 0.2], lw * 0.9);
  red([0.665, 0.07, 0.635, 0.11, 0.6, 0.15, 0.555, 0.19], lw * 0.9);
  red([0.56, 0.2, 0.64, 0.205, 0.7, 0.26, 0.67, 0.315], lw);
  disk(c, X(0.51 + BIRD_RED.du), Y(BIRD_RED.top + (0.265 - BIRD_RED.top) * BIRD_RED.sy), S * 0.028 * Math.sqrt(BIRD_RED.width), INK.red);
  red([0.33, 0.3, 0.43, 0.32, 0.53, 0.31, 0.63, 0.32], lw);
  red([0.31, 0.31, 0.22, 0.37, 0.21, 0.46, 0.29, 0.5], lw);
  red([0.29, 0.5, 0.35, 0.53, 0.41, 0.54, 0.47, 0.52], lw);
  red([0.69, 0.31, 0.73, 0.41, 0.68, 0.51, 0.55, 0.56], lw);
  red([0.55, 0.56, 0.47, 0.6, 0.39, 0.58, 0.32, 0.57], lw);
  red([0.33, 0.555, 0.27, 0.58, 0.22, 0.615, 0.16, 0.65], lw);
  for (const u of [0.4, 0.47, 0.55]) red([u, 0.36, u + 0.01, 0.39, u + 0.012, 0.43, u + 0.004, 0.465], lw * 0.8);
}

/**
 * 一條的紅鳥再對一次影片（第六局 551 秒上家打出一條的放大圈，第 32901 格，牌面 78×103）：
 * 影片紅墨 288 px、外框 u 0.26–0.72、v 0.11–0.60、重心 (0.500, 0.359)；照第一局量的構圖畫是 437 px、
 * u 0.18–0.71、v 0.09–0.65、重心 (0.478, 0.399)——身體偏大偏下、整隻偏左、筆畫粗。
 * 以頭頂（top）為準上下收成 sy、往右挪 du、筆畫乘 width。
 */
const BIRD_RED = Object.freeze({ top: 0.07, sy: 0.92, du: 0.02, width: 0.8 });

function defaultCreateCanvas(/** @type {number} */ w, /** @type {number} */ h) {
  if (typeof OffscreenCanvas === 'function') return new OffscreenCanvas(w, h);
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  return null;
}

/**
 * 放大圈牌面上的圖案框（相對於牌面：左、上、寬、高）。量自參考影片放大圈裡的 19 張牌（80×104）：
 * 筒、條、字、花幾乎用滿牌面（寬 90%、高 94%，九筒三排從 10 到 93）；萬子比較寬鬆而且整組置中
 * （手牌那種偏右 2 px 在放大圈裡沒有，萬的重心 x 40）；白板的框比較扁（11–95）。
 */
const POP_FACE_BOX = Object.freeze({
  man: Object.freeze([0.04, 0.06, 0.86, 0.88]),
  white: Object.freeze([0.04, 0.07, 0.92, 0.86]),
  other: Object.freeze([0.05, 0.03, 0.9, 0.94]),
});

export class TilePainter {
  /** @param {{createCanvas?: (w:number, h:number) => (HTMLCanvasElement|OffscreenCanvas|null)}} [options] */
  constructor(options = {}) {
    this.createCanvas = options.createCanvas ?? defaultCreateCanvas;
    this.pixelScale = 1;
    /** @type {Map<string, HTMLCanvasElement|OffscreenCanvas>} */
    this.cache = new Map();
  }

  /** 設定邏輯座標到實際像素的倍率（縮放 × DPR）。 */
  setPixelScale(/** @type {number} */ scale) {
    if (Math.abs(scale - this.pixelScale) > 1e-6) {
      this.pixelScale = scale;
      this.cache.clear();
    }
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {{x:number, y:number, w:number, h:number, kind:number|null, style:string, edge?:number, front?:number, downFace?:number, faceTop?:number, glyph?:{squash:number, dy:number}, faceAs?:{w:number, h:number, edge:number}, dim?:boolean|'idle'|'idleDim', outline?:string, rotation?:number, faceTurn?:boolean, gold?:boolean}} item
   *   faceTurn：平放牌的圖案倒過來（朝對面）；gold：平放牌的牌面乘成金色（全開看牌時你聽的牌）；downFace：蓋著的牌近端牌側白色牌身的高度；
   *   faceAs：立牌的圖案照 w×h（上緣 edge）那種立牌的大小畫，對齊牌中心（拖著的牌）
   */
  draw(ctx, item) {
    if (item.style === 'slat') {
      this.drawSlat(ctx, /** @type {any} */ (item));
      return;
    }
    // 平躺在斜帶上的牌：把直立的 lw × lh 那張牌用仿射轉換貼到畫面上的平行四邊形（左右兩家攤牌）
    const m = /** @type {{matrix?: number[], lw?: number, lh?: number}} */ (item);
    if (m.matrix && m.lw && m.lh) {
      ctx.save();
      ctx.transform(m.matrix[0], m.matrix[1], m.matrix[2], m.matrix[3], m.matrix[4], m.matrix[5]);
      this.drawUpright(ctx, { ...item, x: 0, y: 0, w: m.lw, h: m.lh });
      ctx.restore();
      return;
    }
    if (item.rotation) {
      ctx.save();
      ctx.translate(item.x + item.w / 2, item.y + item.h / 2);
      ctx.rotate(item.rotation);
      this.drawUpright(ctx, { ...item, x: -item.h / 2, y: -item.w / 2, w: item.h, h: item.w });
      ctx.restore();
      return;
    }
    this.drawUpright(ctx, item);
  }

  /**
   * @param {CanvasRenderingContext2D} ctx
   * @param {{x:number, y:number, w:number, h:number, kind:number|null, style:string, edge?:number, front?:number, dim?:boolean|'idle'|'idleDim', outline?:string}} item
   */
  drawUpright(ctx, item) {
    const { x, y, w, h } = item;
    const T = THEME.tile;
    // 只有牌面的牌（放大圈）圓角小、沒有深色描邊（影片：80 寬的牌面圓角約 5 px）
    const faceOnly = item.style === 'face';
    const r = Math.max(1.5, Math.min(w, h) * (faceOnly ? 0.065 : 0.12));
    // canvas 的陰影參數不受座標轉換影響，要自己乘上像素倍率
    const ps = this.pixelScale;
    ctx.save();
    ctx.shadowColor = T.shadow;
    ctx.shadowBlur = Math.max(1.5, w * 0.08) * ps;
    ctx.shadowOffsetX = ps;
    ctx.shadowOffsetY = Math.max(1, h * 0.025) * ps;
    roundRectPath(ctx, x, y, w, h, r);
    ctx.fillStyle = T.backDark;
    ctx.fill();
    ctx.restore();

    ctx.save();
    roundRectPath(ctx, x, y, w, h, r);
    ctx.clip();
    const edge = item.edge ?? 0;
    switch (item.style) {
      case 'stand': this.standBody(ctx, item, edge); break;
      case 'back': this.backBody(ctx, item, edge); break;
      case 'face': this.faceBody(ctx, item); break;
      default: this.flatBody(ctx, item, edge);
    }
    ctx.restore();

    const marked = item.outline === 'selected' || item.outline === 'win' || item.outline === 'latest';
    if (marked || !faceOnly) {
      ctx.save();
      roundRectPath(ctx, x + 0.5, y + 0.5, w - 1, h - 1, r);
      if (marked) {
        const color = item.outline === 'selected' ? T.selected : item.outline === 'win' ? T.win : T.latest;
        ctx.shadowColor = color;
        ctx.shadowBlur = 10 * ps;
        ctx.strokeStyle = color;
        ctx.lineWidth = item.outline === 'latest' ? 2.2 : 3;
      } else {
        ctx.strokeStyle = T.outline;
        ctx.lineWidth = 1;
      }
      ctx.stroke();
      ctx.restore();
    }

    if (item.dim) {
      ctx.save();
      roundRectPath(ctx, x, y, w, h, r);
      // idleDim：聽牌後別家的回合，灰（idle）上面再蓋一層暗（影片第三局 207 × 0.59 = 122）
      ctx.fillStyle = item.dim === 'idle' || item.dim === 'idleDim' ? T.idle : T.dim;
      ctx.fill();
      if (item.dim === 'idleDim') {
        ctx.fillStyle = T.dim;
        ctx.fill();
      }
      ctx.restore();
    }
    // 整張牌蓋一層顏色（按住要打的牌時，牌河裡一樣的牌染成淺青色）
    if (item.tint) {
      ctx.save();
      roundRectPath(ctx, x, y, w, h, r);
      ctx.fillStyle = item.tint;
      ctx.fill();
      ctx.restore();
    }
  }

  /**
   * 牌面左右兩緣稍暗（牌身的圓角）。
   * @param {CanvasRenderingContext2D} ctx @param {number} x @param {number} y @param {number} w @param {number} h
   */
  sideShade(ctx, x, y, w, h) {
    const s = ctx.createLinearGradient(x, 0, x + w, 0);
    s.addColorStop(0, 'rgba(0,0,0,0.08)');
    s.addColorStop(0.1, 'rgba(0,0,0,0)');
    s.addColorStop(0.9, 'rgba(0,0,0,0)');
    s.addColorStop(1, 'rgba(0,0,0,0.08)');
    ctx.fillStyle = s;
    ctx.fillRect(x, y, w, h);
  }

  /** 立牌（自己的手牌）：上緣是牌背色頂面，接著一條淺灰斜面，下方是白色牌面（越往下越暗一點）。 */
  standBody(/** @type {CanvasRenderingContext2D} */ ctx, /** @type {any} */ item, /** @type {number} */ edge) {
    const { x, y, w, h } = item;
    const T = THEME.tile;
    const g = ctx.createLinearGradient(0, y, 0, y + edge);
    g.addColorStop(0, T.backLight);
    g.addColorStop(1, T.back);
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, edge + 2);
    if (item.kind == null) {
      ctx.fillStyle = this.backGradient(ctx, y + edge, h - edge);
      ctx.fillRect(x, y + edge, w, h - edge);
      return;
    }
    const body = h - edge;
    const bevel = Math.max(1, body * 0.14);
    const b = ctx.createLinearGradient(0, y + edge, 0, y + edge + bevel);
    b.addColorStop(0, T.bevel[0]);
    b.addColorStop(1, T.bevel[1]);
    ctx.fillStyle = b;
    ctx.fillRect(x, y + edge, w, bevel);
    const f = ctx.createLinearGradient(0, y + edge + bevel, 0, y + h);
    f.addColorStop(0, T.face);
    f.addColorStop(0.55, '#ffffff');
    f.addColorStop(1, T.faceShade);
    ctx.fillStyle = f;
    ctx.fillRect(x, y + edge + bevel, w, body - bevel);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fillRect(x, y + edge + bevel, w, Math.max(0.8, h * 0.012));
    this.sideShade(ctx, x, y + edge, w, body);
    const as = item.faceAs;
    if (as) {
      // 圖案照另一種大小的立牌畫、對牌中心的位置也照那張（拖著的牌比手牌大，影片的圖案跟手牌一樣大：
      // 第五局一筒的大圓手牌、拖著都是 60 px，圓心都在牌中心下方約 14 px）
      const ab = as.h - as.edge;
      const fw = as.w * 0.94;
      const fh = ab * 0.74;
      const dy = as.edge + ab * 0.215 + fh / 2 - as.h / 2;
      this.face(ctx, item.kind, x + (w - fw) / 2, y + h / 2 + dy - fh / 2, fw, fh);
      return;
    }
    this.face(ctx, item.kind, x + w * 0.03, y + edge + body * 0.215, w * 0.94, body * 0.74);
  }

  /**
   * 平放的牌（副露、牌河、花牌）：上方白色牌面，下緣先是淺灰的前緣（front，預設牌高 14%），最下面是牌背色（edge）。
   * faceTop：圖案框從牌面頂端往下讓出幾 px（全開看牌的花，圖案比桌上的花低）。
   */
  flatBody(/** @type {CanvasRenderingContext2D} */ ctx, /** @type {any} */ item, /** @type {number} */ edge) {
    const { x, y, w, h } = item;
    const T = THEME.tile;
    ctx.fillStyle = T.back;
    ctx.fillRect(x, y + h - edge - 1, w, edge + 1);
    if (item.kind == null) {
      // 蓋著平放的牌（你的暗槓）：牌背朝上，近端的牌側上面一截是牌背色（比牌背亮）、下面一截是白色的牌身
      // （影片第四局暗槓七筒：牌背 56 px、牌側牌背色 12 px、白 14 px）
      const down = Math.max(0, Math.min(item.downFace ?? 0, h - edge - 2));
      if (down > 0) {
        const fb = ctx.createLinearGradient(0, y + h - down, 0, y + h);
        fb.addColorStop(0, T.front[0]);
        fb.addColorStop(1, T.front[1]);
        ctx.fillStyle = fb;
        ctx.fillRect(x, y + h - down, w, down);
        ctx.fillStyle = T.backLight;
        ctx.fillRect(x, y + h - down - edge - 1, w, edge + 1);
      }
      const top = h - edge - down;
      ctx.fillStyle = this.backGradient(ctx, y, top);
      ctx.fillRect(x, y, w, top);
      ctx.fillStyle = 'rgba(255,255,255,0.18)';
      ctx.fillRect(x + w * 0.12, y + top * 0.12, w * 0.76, Math.max(1, top * 0.06));
      if (down > 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.14)';
        ctx.fillRect(x, y + top - 0.5, w, 1);
      }
      return;
    }
    const front = Math.max(0, Math.min(item.front ?? h * 0.14, h - edge - 2));
    const fh = h - edge - front;
    const f = ctx.createLinearGradient(0, y, 0, y + fh);
    f.addColorStop(0, '#ffffff');
    f.addColorStop(1, T.face);
    ctx.fillStyle = f;
    ctx.fillRect(x, y, w, fh);
    if (front > 0) {
      const fb = ctx.createLinearGradient(0, y + fh, 0, y + fh + front);
      fb.addColorStop(0, T.front[0]);
      fb.addColorStop(1, T.front[1]);
      ctx.fillStyle = fb;
      ctx.fillRect(x, y + fh, w, front);
      ctx.fillStyle = 'rgba(0,0,0,0.08)';
      ctx.fillRect(x, y + fh, w, Math.max(0.6, h * 0.01));
    }
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(x, y + h - edge - 1, w, 1);
    this.sideShade(ctx, x, y, w, h - edge);
    // 影片的平放牌（牌河、副露）圖案幾乎用滿白色牌面：從牌面頂端開始，寬 86%、高 92%；
    // item.glyph：整個圖案以牌頂為準上下壓扁 squash、再往下 dy px（槓疊上去那張）
    const top = item.faceTop ?? 0;
    const glyph = item.glyph;
    const paint = () => {
      if (glyph) {
        ctx.save();
        ctx.translate(0, y + glyph.dy);
        ctx.scale(1, glyph.squash);
        ctx.translate(0, -y);
      }
      this.face(ctx, item.kind, x + w * 0.07, y + top + (fh - top) * 0.01, w * 0.86, (fh - top) * 0.92, 'flat');
      if (glyph) ctx.restore();
    };
    if (item.faceTurn) {
      // 圖案朝向對面的人（例如對家的花）：只把牌面轉 180°，牌身的厚邊仍在靠你這一側
      ctx.save();
      ctx.translate(x + w / 2, y + fh / 2);
      ctx.rotate(Math.PI);
      ctx.translate(-(x + w / 2), -(y + fh / 2));
      paint();
      ctx.restore();
    } else {
      paint();
    }
    if (item.gold) {
      // 白色牌面與前緣乘成金色，圖案的深色照舊（不是蓋一層半透明的顏色）；牌背色那一條不變
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = T.gold;
      ctx.fillRect(x, y, w, h - edge - 1);
      ctx.restore();
    }
  }

  /**
   * 只有牌面的牌（出牌放大圈裡那張）：白色牌面，沒有厚度，圖案置中（圖案框見 POP_FACE_BOX）。
   */
  faceBody(/** @type {CanvasRenderingContext2D} */ ctx, /** @type {any} */ item) {
    const { x, y, w, h } = item;
    const T = THEME.tile;
    const f = ctx.createLinearGradient(0, y, 0, y + h);
    f.addColorStop(0, '#ffffff');
    f.addColorStop(1, T.face);
    ctx.fillStyle = f;
    ctx.fillRect(x, y, w, h);
    this.sideShade(ctx, x, y, w, h);
    if (item.kind == null) return;
    const [u, v, bw, bh] = item.kind < 9 ? POP_FACE_BOX.man : item.kind === 33 ? POP_FACE_BOX.white : POP_FACE_BOX.other;
    this.face(ctx, item.kind, x + w * u, y + h * v, w * bw, h * bh, 'pop');
  }

  /** 對家立牌的牌背：遠側頂面是白色細邊。 */
  backBody(/** @type {CanvasRenderingContext2D} */ ctx, /** @type {any} */ item, /** @type {number} */ edge) {
    const { x, y, w, h } = item;
    ctx.fillStyle = this.backGradient(ctx, y, h);
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = THEME.tile.face;
    ctx.fillRect(x, y, w, Math.max(2, edge));
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(x + w * 0.14, y + edge + h * 0.1, w * 0.72, Math.max(1, h * 0.05));
  }

  /**
   * 左右牌架上一片看不到的牌（參考畫面那條連續斜帶的一段）：白色牌頂＋朝桌心的牌背（＋一排最近那張的近端面）。
   * 沿牌架方向遠端亮、近端暗（一片片的立體感），橫跨牌架方向靠牌頂那一緣較暗；遠端接縫畫一條細線。
   * @param {CanvasRenderingContext2D} ctx
   * @param {{x:number, y:number, w:number, h:number, dim?:boolean,
   *   parts?: Array<{tone:string, points:number[][], along?:number[][], axis?:number[][]}>,
   *   farSeam?: {top:number[][]|null, back:number[][]|null}, innerEdge?: number[][]|null}} item
   */
  drawSlat(ctx, item) {
    const T = THEME.tile;
    const line = (/** @type {number[][]|null|undefined} */ seg, /** @type {string} */ color, /** @type {number} */ width, dy = 0) => {
      if (!seg) return;
      ctx.beginPath();
      ctx.moveTo(seg[0][0], seg[0][1] + dy);
      ctx.lineTo(seg[1][0], seg[1][1] + dy);
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.stroke();
    };
    const gradient = (/** @type {number[][]} */ seg, /** @type {Array<[number, string]>} */ stops) => {
      const g = ctx.createLinearGradient(seg[0][0], seg[0][1], seg[1][0], seg[1][1]);
      for (const [at, color] of stops) g.addColorStop(at, color);
      return g;
    };
    const vertical = [[item.x, item.y], [item.x, item.y + item.h]];
    ctx.save();
    ctx.lineCap = 'butt';
    // 牌架落在桌面上的影子
    line(item.innerEdge, 'rgba(0,0,0,0.3)', 3, 1.5);
    for (const part of item.parts ?? []) {
      const pts = part.points;
      if (!pts || pts.length < 3) continue;
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.closePath();
      if (part.tone === 'back') {
        ctx.fillStyle = gradient(part.along ?? vertical, [[0, T.backLight], [0.5, T.back], [1, T.backDark]]);
        ctx.fill();
        ctx.fillStyle = gradient(part.axis ?? vertical, [[0, 'rgba(0,0,0,0.4)'], [0.2, 'rgba(0,0,0,0)'], [0.55, 'rgba(255,255,255,0.08)'], [1, 'rgba(0,0,0,0.18)']]);
      } else if (part.tone === 'end') {
        // 近端那一面：比牌頂暗，往下更暗
        const ys = pts.map((p) => p[1]);
        const xs = pts.map((p) => p[0]);
        ctx.fillStyle = gradient([[0, Math.min(...ys)], [0, Math.max(...ys)]], [[0, T.faceShade], [1, '#b4b4b0']]);
        ctx.fill();
        ctx.fillStyle = gradient([[Math.min(...xs), 0], [Math.max(...xs), 0]], [[0, 'rgba(0,0,0,0.06)'], [1, 'rgba(0,0,0,0.16)']]);
      } else {
        ctx.fillStyle = gradient(part.along ?? vertical, [[0, T.face], [1, T.faceShade]]);
        ctx.fill();
        ctx.fillStyle = gradient(part.axis ?? vertical, [[0, 'rgba(255,255,255,0.4)'], [1, 'rgba(0,0,0,0.08)']]);
      }
      ctx.fill();
      if (item.dim) {
        ctx.fillStyle = T.dim;
        ctx.fill();
      }
    }
    line(item.farSeam?.top, 'rgba(90,90,90,0.3)', 1);
    line(item.farSeam?.back, 'rgba(3,10,26,0.62)', 1);
    line(item.innerEdge, 'rgba(3,10,26,0.5)', 1);
    ctx.restore();
  }

  backGradient(/** @type {CanvasRenderingContext2D} */ ctx, /** @type {number} */ y, /** @type {number} */ h) {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, THEME.tile.backLight);
    g.addColorStop(0.55, THEME.tile.back);
    g.addColorStop(1, THEME.tile.backDark);
    return g;
  }

  /**
   * 畫牌面圖案（快取成點陣圖）。
   * @param {CanvasRenderingContext2D} ctx
   * @param {number} kind
   * @param {number} fx @param {number} fy @param {number} fw @param {number} fh
   * @param {'tile'|'pop'|'flat'} [layout]
   */
  face(ctx, kind, fx, fy, fw, fh, layout = 'tile') {
    if (fw <= 0 || fh <= 0) return;
    const ps = this.pixelScale;
    // 點陣圖四周留白：竹節、筒子可以稍微畫出圖案框（影片就是這樣），超出牌身的部分由牌身的裁切擋掉
    const px = fw * FACE_PAD;
    const py = fh * FACE_PAD;
    const bw = fw + 2 * px;
    const bh = fh + 2 * py;
    const cw = Math.max(1, Math.round(bw * ps));
    const ch = Math.max(1, Math.round(bh * ps));
    const key = `${kind}|${cw}|${ch}|${layout}`;
    let bitmap = this.cache.get(key);
    if (!bitmap) {
      const canvas = this.createCanvas(cw, ch);
      const c = canvas ? /** @type {CanvasRenderingContext2D|null} */ (canvas.getContext('2d')) : null;
      if (!canvas || !c) {
        ctx.save();
        ctx.translate(fx, fy);
        paintFace(ctx, kind, fw, fh, layout);
        ctx.restore();
        return;
      }
      c.scale(cw / bw, ch / bh);
      c.translate(px, py);
      paintFace(c, kind, fw, fh, layout);
      bitmap = canvas;
      if (this.cache.size > 900) this.cache.delete(/** @type {string} */ (this.cache.keys().next().value));
      this.cache.set(key, bitmap);
    }
    ctx.drawImage(bitmap, fx - px, fy - py, bw, bh);
  }
}
