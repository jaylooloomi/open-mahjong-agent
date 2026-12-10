// @ts-check
/**
 * 胡牌過場的神獸（本沙盒自己畫的）：佔影片神獸同一塊位置（第九局 941–944 秒量：約 x 505–880、y 15–425，四腳踩在橫幅上，
 * 正中大字的上方偏右）。影片的神獸是別人的圖，這裡改成兩隻自己畫的：紅鬃金獅（舞獅的樣子）與橘色老虎，
 * 依贏家的座位輪流出現；出場時從下往上彈一下、之後每 1.2 秒輕輕上下晃。
 */

/** @typedef {import('./win-scenes.js').Builder} Builder */

export const BEAST_LAYOUT = Object.freeze({
  cx: 692, footY: 418, w: 375, h: 405,
  /** 出場：0.18 秒從下面 40 px 彈上來 */
  rise: 0.18, riseFrom: 40, bob: 1.2, bobPx: 4,
  kinds: Object.freeze(['lion', 'tiger']),
});

const clamp01 = (/** @type {number} */ v) => Math.max(0, Math.min(1, v));
const r1 = (/** @type {number} */ v) => Math.round(v * 10) / 10;

/** 依贏家選神獸 @param {number} seat */
export const beastKindOf = (seat) => BEAST_LAYOUT.kinds[((seat % 2) + 2) % 2];

/**
 * @param {Builder} b @param {string} kind @param {number} t 過場開始後幾秒 @param {number} seat
 */
export function beast(b, kind, t, seat) {
  const B = BEAST_LAYOUT;
  const k = clamp01(t / B.rise);
  const lift = (1 - k) * B.riseFrom - Math.sin((t / B.bob) * Math.PI * 2) * B.bobPx * k;
  const cx = B.cx;
  const fy = B.footY + lift;
  const from = b.items.length;
  b.push({ type: 'ellipse', cx, cy: B.footY + 4, rx: 150, ry: 16, fill: 'rgba(0,0,0,0.18)', gt: { type: 'beast', label: kind, area: 'win', seat, index: 0 } });
  if (kind === 'tiger') tiger(b, cx, fy);
  else lion(b, cx, fy);
  if (k < 1) for (const it of b.items.slice(from + 1)) it.alpha = r1(0.3 + 0.7 * k);
}

/** 四條腿（前兩條在左、後兩條在右） @param {Builder} b @param {number} cx @param {number} fy @param {any} fill @param {string} paw */
function legs(b, cx, fy, fill, paw) {
  for (const [x, back] of [[-95, true], [-45, false], [55, true], [105, false]]) {
    const lx = cx + Number(x);
    b.push({ type: 'roundRect', x: lx - 20, y: fy - 120, w: 40, h: 112, r: 18, fill, stroke: back ? 'rgba(80,40,0,0.5)' : '#7a4500', lineWidth: 2.5, alpha: back ? 0.92 : 1 });
    b.push({ type: 'ellipse', cx: lx, cy: fy - 8, rx: 27, ry: 13, fill: paw, stroke: '#7a4500', lineWidth: 2 });
  }
}

/** 一對眼睛（白底、黑眼珠、亮點） @param {Builder} b @param {number} x @param {number} y @param {number} r */
function eyes(b, x, y, r) {
  for (const dx of [-r * 1.5, r * 1.5]) {
    b.push({ type: 'circle', cx: x + dx, cy: y, r, fill: '#ffffff', stroke: '#3a1a00', lineWidth: 3 });
    b.push({ type: 'circle', cx: x + dx - r * 0.2, cy: y + r * 0.1, r: r * 0.55, fill: '#1a0d00' });
    b.push({ type: 'circle', cx: x + dx - r * 0.38, cy: y - r * 0.2, r: r * 0.2, fill: '#ffffff' });
  }
}

/** 紅鬃金獅：大頭、一圈火焰般的紅鬃、綠色額頭寶珠、張口笑；身上金色鱗紋、尾巴一團紅毛 @param {Builder} b @param {number} cx @param {number} fy */
function lion(b, cx, fy) {
  const gold = { kind: 'linear', x0: 0, y0: fy - 260, x1: 0, y1: fy, stops: [[0, '#fff0a0'], [0.45, '#f6c431'], [1, '#c77a08']] };
  // 尾巴
  b.push({ type: 'arc', cx: cx + 150, cy: fy - 210, r: 52, start: Math.PI * 0.55, end: Math.PI * 1.85, stroke: '#d99a12', lineWidth: 16 });
  for (const [dx, dy, r] of [[178, -262, 26], [200, -240, 20], [160, -275, 18]]) b.push({ type: 'circle', cx: cx + dx, cy: fy + dy, r, fill: '#e0262c', stroke: '#8a0a0a', lineWidth: 2 });
  legs(b, cx, fy, gold, '#fff3c0');
  // 身體與鱗紋
  b.push({ type: 'ellipse', cx: cx + 10, cy: fy - 165, rx: 140, ry: 75, fill: gold, stroke: '#7a4500', lineWidth: 3 });
  for (let i = 0; i < 5; i++) for (let j = 0; j < 2; j++) b.push({ type: 'arc', cx: cx - 40 + i * 38 + j * 19, cy: fy - 180 + j * 30, r: 16, start: 0.15 * Math.PI, end: 0.85 * Math.PI, stroke: 'rgba(160,90,0,0.55)', lineWidth: 3 });
  b.push({ type: 'ellipse', cx: cx - 20, cy: fy - 130, rx: 70, ry: 30, fill: 'rgba(255,250,220,0.7)' });
  // 鬃毛：繞著頭一圈的火焰尖角
  const hx = cx - 75;
  const hy = fy - 270;
  const spikes = 14;
  for (let i = 0; i < spikes; i++) {
    const a = (i / spikes) * Math.PI * 2;
    const a1 = a - 0.32;
    const a2 = a + 0.32;
    const R = 92;
    const tip = 140 + (i % 2) * 18;
    b.push({ type: 'polygon', points: [[hx + R * Math.cos(a1), hy + R * Math.sin(a1)], [hx + tip * Math.cos(a), hy + tip * Math.sin(a)], [hx + R * Math.cos(a2), hy + R * Math.sin(a2)]].map(([x, y]) => [r1(x), r1(y)]), fill: i % 2 ? '#f0512a' : '#d01a22', stroke: '#7a0a00', lineWidth: 2 });
  }
  b.push({ type: 'circle', cx: hx, cy: hy, r: 100, fill: '#e83a22', stroke: '#7a0a00', lineWidth: 3 });
  // 臉
  b.push({ type: 'circle', cx: hx, cy: hy + 6, r: 78, fill: gold, stroke: '#7a4500', lineWidth: 3 });
  b.push({ type: 'circle', cx: hx, cy: hy - 58, r: 13, fill: '#2fbf6a', stroke: '#0e5a2a', lineWidth: 2.5 });
  b.push({ type: 'circle', cx: hx - 4, cy: hy - 62, r: 4, fill: '#d8ffe6' });
  eyes(b, hx, hy - 20, 16);
  b.push({ type: 'line', x1: hx - 46, y1: hy - 48, x2: hx - 14, y2: hy - 40, stroke: '#7a2a00', lineWidth: 6, lineCap: 'round' });
  b.push({ type: 'line', x1: hx + 46, y1: hy - 48, x2: hx + 14, y2: hy - 40, stroke: '#7a2a00', lineWidth: 6, lineCap: 'round' });
  b.push({ type: 'ellipse', cx: hx, cy: hy + 10, rx: 20, ry: 13, fill: '#e0262c', stroke: '#7a0a00', lineWidth: 2 });
  // 張口笑：紅嘴、白牙
  b.push({ type: 'polygon', points: [[hx - 46, hy + 30], [hx + 46, hy + 30], [hx + 30, hy + 64], [hx - 30, hy + 64]], radius: 12, fill: '#9a0a10', stroke: '#5a0000', lineWidth: 2.5 });
  for (const dx of [-30, -12, 6, 24]) b.push({ type: 'rect', x: hx + dx, y: hy + 30, w: 12, h: 10, fill: '#ffffff' });
  b.push({ type: 'ellipse', cx: hx, cy: hy + 55, rx: 18, ry: 7, fill: '#ff7a8a' });
  // 腮邊的白鬚
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) b.push({ type: 'line', x1: hx + s * 40, y1: hy + 18 + i * 8, x2: hx + s * 74, y2: hy + 10 + i * 14, stroke: '#fff6d0', lineWidth: 3, lineCap: 'round' });
}

/** 橘色老虎：圓臉、白色口鼻、額頭三道黑紋、身上黑紋、尾巴一圈一圈 @param {Builder} b @param {number} cx @param {number} fy */
function tiger(b, cx, fy) {
  const fur = { kind: 'linear', x0: 0, y0: fy - 280, x1: 0, y1: fy, stops: [[0, '#ffb45a'], [0.5, '#f08a1c'], [1, '#b85a08']] };
  // 尾巴（黑白一節一節）
  for (let i = 0; i < 6; i++) {
    const a = Math.PI * (0.15 + i * 0.22);
    b.push({ type: 'circle', cx: r1(cx + 150 + 40 * Math.cos(a) + i * 6), cy: r1(fy - 200 - 60 * Math.sin(a)), r: 15, fill: i % 2 ? '#1a1208' : '#f08a1c', stroke: '#5a2a00', lineWidth: 1.5 });
  }
  legs(b, cx, fy, fur, '#fff4e0');
  b.push({ type: 'ellipse', cx: cx + 10, cy: fy - 160, rx: 140, ry: 72, fill: fur, stroke: '#5a2a00', lineWidth: 3 });
  b.push({ type: 'ellipse', cx: cx - 10, cy: fy - 122, rx: 85, ry: 28, fill: '#fff4e0' });
  for (let i = 0; i < 5; i++) {
    const x = cx - 50 + i * 38;
    b.push({ type: 'polygon', points: [[x - 8, fy - 228], [x + 10, fy - 228], [x + 4, fy - 170], [x - 2, fy - 172]], fill: '#1a1208' });
  }
  // 頭
  const hx = cx - 80;
  const hy = fy - 262;
  for (const s of [-1, 1]) {
    b.push({ type: 'circle', cx: hx + s * 62, cy: hy - 62, r: 28, fill: fur, stroke: '#5a2a00', lineWidth: 3 });
    b.push({ type: 'circle', cx: hx + s * 62, cy: hy - 60, r: 15, fill: '#ffd8c0' });
  }
  b.push({ type: 'ellipse', cx: hx, cy: hy, rx: 98, ry: 86, fill: fur, stroke: '#5a2a00', lineWidth: 3 });
  for (const dx of [-16, 0, 16]) b.push({ type: 'polygon', points: [[hx + dx - 6, hy - 84], [hx + dx + 6, hy - 84], [hx + dx, hy - 50]], fill: '#1a1208' });
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) b.push({ type: 'polygon', points: [[hx + s * 96, hy - 10 + i * 24], [hx + s * 96, hy + 2 + i * 24], [hx + s * 62, hy - 2 + i * 22]], fill: '#1a1208' });
  b.push({ type: 'ellipse', cx: hx, cy: hy + 40, rx: 58, ry: 40, fill: '#fff4e0' });
  eyes(b, hx, hy - 16, 15);
  b.push({ type: 'polygon', points: [[hx - 14, hy + 16], [hx + 14, hy + 16], [hx, hy + 30]], radius: 4, fill: '#e04a5a', stroke: '#6a1010', lineWidth: 2 });
  b.push({ type: 'arc', cx: hx - 13, cy: hy + 34, r: 13, start: 0.1 * Math.PI, end: 0.9 * Math.PI, stroke: '#3a1a00', lineWidth: 3 });
  b.push({ type: 'arc', cx: hx + 13, cy: hy + 34, r: 13, start: 0.1 * Math.PI, end: 0.9 * Math.PI, stroke: '#3a1a00', lineWidth: 3 });
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) b.push({ type: 'line', x1: hx + s * 36, y1: hy + 36 + i * 7, x2: hx + s * 86, y2: hy + 26 + i * 12, stroke: '#ffffff', lineWidth: 2.5, lineCap: 'round' });
}
