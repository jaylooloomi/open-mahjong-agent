// @ts-check
/**
 * 把 scene.js 產生的繪圖指令畫到 CanvasRenderingContext2D（只在瀏覽器使用）。
 * 呼叫前，ctx 的座標轉換必須已設成「1150×720 邏輯座標 → 實際像素」。
 * 這裡只照指令畫，不做版面決定，所以 groundTruth() 的座標就是畫出來的位置。
 */
import { paintAvatar } from './avatar-painter.js';
import { WIDTH, HEIGHT, TABLE } from './layout.js';
import { THEME, font } from './theme.js';
import { roundRectPath } from './tile-painter.js';

/** @typedef {import('./scene.js').Scene} Scene */
/** @typedef {import('./scene.js').SceneItem} SceneItem */
/** @typedef {import('./tile-painter.js').TilePainter} TilePainter */

/**
 * 桌面（透視梯形，量自參考畫面；見 layout.js 的 TABLE）：左上、右上、右下、左下。
 * @type {ReadonlyArray<ReadonlyArray<number>>}
 */
export const TABLE_OUTLINE = TABLE.felt;

/**
 * @typedef {Object} PaintOptions
 * @property {TilePainter} tilePainter
 * @property {number} [pixelScale]  邏輯座標 1 單位對應幾個實際像素（陰影要用）
 * @property {number|null} [hideTileId]  動畫中暫時不畫的牌（連同它的標記）
 * @property {SceneItem|null} [flying]  動畫中飛行的牌，最後畫
 * @property {{image: CanvasImageSource, opacity: number}|null} [overlay]  校準用的參考圖
 * @property {(ctx: CanvasRenderingContext2D, depth: number) => CanvasRenderingContext2D|null} [createLayer]
 *   開一層（scene 的 layer 指令）用的透明畫布，大小與座標轉換同 ctx；沒給就照 ctx.canvas 開一張（Node 沒有畫布時回 null）
 */

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {Scene} scene
 * @param {PaintOptions} options
 */
export function paintScene(ctx, scene, options) {
  const ps = options.pixelScale ?? 1;
  const hide = options.hideTileId ?? null;
  const createLayer = options.createLayer ?? layerCanvas;
  // layer … layerEnd：中間的東西先畫在一張透明畫布，收層時整張乘 alpha 貼回去（吃碰槓大字收掉時，外框、橘邊、字身整塊一起淡）。
  // 開不了畫布時退回每一筆各自乘 alpha（疊在一起的地方會互相透出來）
  /** @type {Array<{ctx: CanvasRenderingContext2D, alpha: number, layer: CanvasRenderingContext2D|null}>} */
  const stack = [];
  let target = ctx;
  let fallbackAlpha = 1;
  for (const item of scene.items) {
    if (item.type === 'layer') {
      const alpha = Math.max(0, Math.min(1, item.alpha ?? 1));
      const layer = createLayer(target, stack.length);
      stack.push({ ctx: target, alpha, layer });
      if (layer) target = layer;
      else fallbackAlpha *= alpha;
      continue;
    }
    if (item.type === 'layerEnd') {
      const top = stack.pop();
      if (!top) continue;
      if (top.layer) {
        top.ctx.save();
        top.ctx.setTransform(1, 0, 0, 1, 0, 0);
        top.ctx.globalAlpha = top.alpha;
        top.ctx.drawImage(top.layer.canvas, 0, 0);
        top.ctx.restore();
      } else {
        fallbackAlpha /= top.alpha || 1;
      }
      target = top.ctx;
      continue;
    }
    if (hide != null && (item.tileId === hide || item.forTileId === hide)) continue;
    const drawn = fallbackAlpha < 1 ? { ...item, alpha: (item.alpha ?? 1) * fallbackAlpha } : item;
    paintItem(target, drawn, options.tilePainter, ps);
  }
  if (options.flying) options.tilePainter.draw(ctx, /** @type {any} */ (options.flying));
  const overlay = options.overlay;
  if (overlay?.image) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, overlay.opacity));
    ctx.drawImage(overlay.image, 0, 0, WIDTH, HEIGHT);
    ctx.restore();
  }
}

/** 每一層深度各留一張畫布重複用 @type {Array<HTMLCanvasElement|OffscreenCanvas>} */
const layerPool = [];

/**
 * 跟 ctx 同樣大小（實際像素）、同樣座標轉換的透明畫布。沒有畫布可用（Node）時回 null。
 * @param {CanvasRenderingContext2D} ctx @param {number} depth
 * @returns {CanvasRenderingContext2D|null}
 */
function layerCanvas(ctx, depth) {
  const base = /** @type {HTMLCanvasElement|undefined} */ (ctx.canvas);
  if (!base || !(base.width > 0) || typeof ctx.getTransform !== 'function') return null;
  let canvas = layerPool[depth];
  if (!canvas || canvas.width !== base.width || canvas.height !== base.height) {
    if (typeof OffscreenCanvas !== 'undefined') canvas = new OffscreenCanvas(base.width, base.height);
    else if (typeof document !== 'undefined') {
      canvas = document.createElement('canvas');
      canvas.width = base.width;
      canvas.height = base.height;
    } else return null;
    layerPool[depth] = canvas;
  }
  const layer = /** @type {CanvasRenderingContext2D|null} */ (canvas.getContext('2d'));
  if (!layer) return null;
  layer.setTransform(1, 0, 0, 1, 0, 0);
  layer.clearRect(0, 0, canvas.width, canvas.height);
  layer.setTransform(ctx.getTransform());
  return layer;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {SceneItem} item
 * @param {TilePainter} tiles
 * @param {number} [ps]
 */
export function paintItem(ctx, item, tiles, ps = 1) {
  ctx.save();
  if (item.alpha != null) ctx.globalAlpha = item.alpha;
  // 整段一起左右滑動的東西（重播的提示列滑進滑出）
  if (item.shiftX) ctx.translate(item.shiftX, 0);
  // 只畫在一塊範圍裡：矩形（重播的「補花」字從中間往兩邊展開）或多邊形（「聽」字像時鐘指針掃過露出來）
  if (item.clip) {
    ctx.beginPath();
    const pts = /** @type {Array<[number, number]>|undefined} */ (item.clip.points);
    if (pts) {
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
      ctx.closePath();
    } else {
      ctx.rect(item.clip.x, item.clip.y, item.clip.w, item.clip.h);
    }
    ctx.clip();
  }
  // 以 cy 為中心上下伸縮（圓形的放射漸層變成柔和的橢圓：結算卡片的烏雲、贏家的光暈）
  if (item.squashY) {
    ctx.translate(0, item.squashY.cy);
    ctx.scale(1, item.squashY.k);
    ctx.translate(0, -item.squashY.cy);
  }
  // 以 (cx, cy) 為中心旋轉（先轉再壓扁：莊家方塊頂面上斜放的「莊」字）
  if (item.rotate) {
    ctx.translate(item.rotate.cx, item.rotate.cy);
    ctx.rotate(item.rotate.angle);
    ctx.translate(-item.rotate.cx, -item.rotate.cy);
  }
  switch (item.type) {
    case 'background':
      paintBackground(ctx);
      break;
    case 'table':
      paintTable(ctx);
      break;
    case 'wallStack':
      paintWallStack(ctx, item, ps);
      break;
    case 'avatar':
      paintAvatar(ctx, /** @type {any} */ (item));
      break;
    case 'bubble':
      paintBubble(ctx, item, ps);
      break;
    case 'band':
      paintBand(ctx, item);
      break;
    case 'rect':
      ctx.beginPath();
      ctx.rect(item.x, item.y, item.w, item.h);
      fillAndStroke(ctx, item, ps);
      break;
    case 'roundRect':
      roundRectPath(ctx, item.x, item.y, item.w, item.h, item.r ?? 0);
      fillAndStroke(ctx, item, ps);
      break;
    case 'circle':
      ctx.beginPath();
      ctx.arc(item.cx, item.cy, Math.max(0, item.r), 0, Math.PI * 2);
      fillAndStroke(ctx, item, ps);
      break;
    case 'ellipse':
      ctx.beginPath();
      ctx.ellipse(item.cx, item.cy, Math.max(0, item.rx), Math.max(0, item.ry), item.rotation ?? 0, 0, Math.PI * 2);
      fillAndStroke(ctx, item, ps);
      break;
    case 'arc':
      ctx.beginPath();
      ctx.arc(item.cx, item.cy, Math.max(0, item.r), item.start, item.end);
      ctx.lineCap = 'round';
      ctx.lineWidth = item.lineWidth ?? 2;
      ctx.strokeStyle = styleOf(ctx, item.stroke);
      ctx.stroke();
      break;
    case 'line':
      ctx.beginPath();
      ctx.moveTo(item.x1, item.y1);
      ctx.lineTo(item.x2, item.y2);
      ctx.lineCap = item.lineCap ?? 'butt';
      ctx.lineWidth = item.lineWidth ?? 1;
      ctx.strokeStyle = styleOf(ctx, item.stroke);
      ctx.stroke();
      break;
    case 'polyline': {
      // 不封口的折線（勾、箭頭）
      const pts = /** @type {Array<[number, number]>} */ (item.points ?? []);
      if (pts.length < 2) break;
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = item.lineWidth ?? 1;
      ctx.strokeStyle = styleOf(ctx, item.stroke);
      ctx.stroke();
      break;
    }
    case 'text':
      paintText(ctx, item, ps);
      break;
    case 'tile':
      tiles.draw(ctx, /** @type {any} */ (item));
      break;
    case 'icon':
      paintIcon(ctx, item);
      break;
    case 'chatButton':
      paintChatButton(ctx, item);
      break;
    case 'triangle':
      paintTriangle(ctx, item);
      break;
    case 'pointer':
      paintPointer(ctx, item);
      break;
    case 'polygon': {
      const pts = /** @type {Array<[number, number]>} */ (item.points ?? []);
      if (pts.length < 3) break;
      // radius：角畫成圓角，一個數字是每個角一樣，陣列是各角的半徑（別家倒數的箭頭）
      if (item.radius) roundedPolygon(ctx, pts, Array.isArray(item.radius) ? item.radius : pts.map(() => item.radius));
      else {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (const [x, y] of pts.slice(1)) ctx.lineTo(x, y);
        ctx.closePath();
      }
      ctx.lineJoin = 'round';
      fillAndStroke(ctx, item, ps);
      break;
    }
    default:
      break;
  }
  ctx.restore();
}

/**
 * 漸層規格轉 CanvasGradient；字串原樣回傳。
 * @param {CanvasRenderingContext2D} ctx
 * @param {any} spec
 * @returns {string|CanvasGradient}
 */
export function styleOf(ctx, spec) {
  if (!spec || typeof spec === 'string') return spec ?? 'transparent';
  const g = spec.kind === 'radial'
    ? ctx.createRadialGradient(spec.x0, spec.y0, spec.r0, spec.x1, spec.y1, spec.r1)
    : ctx.createLinearGradient(spec.x0, spec.y0, spec.x1, spec.y1);
  for (const [offset, color] of spec.stops) g.addColorStop(offset, color);
  return g;
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {SceneItem} item
 * @param {number} ps
 */
function fillAndStroke(ctx, item, ps) {
  if (item.fill) {
    if (item.shadow) {
      ctx.shadowColor = item.shadow.color;
      ctx.shadowBlur = (item.shadow.blur ?? 0) * ps;
      ctx.shadowOffsetX = (item.shadow.x ?? 0) * ps;
      ctx.shadowOffsetY = (item.shadow.y ?? 0) * ps;
    }
    ctx.fillStyle = styleOf(ctx, item.fill);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = 0;
  }
  if (item.stroke) {
    ctx.lineWidth = item.lineWidth ?? 1;
    ctx.strokeStyle = styleOf(ctx, item.stroke);
    ctx.stroke();
  }
}

/**
 * 多邊形路徑，指定的角畫成圓角（radii[i] = 第 i 個頂點的圓角半徑，0 = 尖角）。
 * @param {CanvasRenderingContext2D} ctx
 * @param {ReadonlyArray<ReadonlyArray<number>>} pts
 * @param {ReadonlyArray<number>} radii
 */
function roundedPolygon(ctx, pts, radii) {
  const n = pts.length;
  const last = pts[n - 1];
  const first = pts[0];
  ctx.beginPath();
  ctx.moveTo((last[0] + first[0]) / 2, (last[1] + first[1]) / 2);
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    if (radii[i] > 0) ctx.arcTo(p[0], p[1], q[0], q[1], radii[i]);
    else ctx.lineTo(p[0], p[1]);
  }
  ctx.closePath();
}

/** @param {CanvasRenderingContext2D} ctx */
function feltPath(ctx) {
  roundedPolygon(ctx, TABLE.felt, [TABLE.cornerRadius, TABLE.cornerRadius, 0, 0]);
}

/** @param {CanvasRenderingContext2D} ctx */
function rimPath(ctx) {
  roundedPolygon(ctx, TABLE.rim, [TABLE.cornerRadius + 14, TABLE.cornerRadius + 14, 0, 0]);
}

/** 背景光點：x, y, 半徑, 不透明度（固定位置） */
const BOKEH = Object.freeze([
  [196, 96, 26, 0.16], [262, 150, 14, 0.12], [410, 82, 18, 0.1], [736, 92, 22, 0.12],
  [930, 74, 16, 0.12], [1010, 300, 20, 0.1], [140, 330, 18, 0.08], [880, 150, 12, 0.1],
]);

/**
 * 原創背景：深青色的房間、桌子上方一圈暖光、淡淡的格窗線與幾顆柔和的光點。
 * 沒有人物、風景或參考遊戲的元素。
 * @param {CanvasRenderingContext2D} ctx
 */
function paintBackground(ctx) {
  const B = THEME.background;
  const room = ctx.createLinearGradient(0, 0, 0, HEIGHT);
  room.addColorStop(0, B.inner);
  room.addColorStop(1, B.outer);
  ctx.fillStyle = room;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const glow = ctx.createRadialGradient(575, 60, 20, 575, 140, 640);
  glow.addColorStop(0, 'rgba(255,214,150,0.16)');
  glow.addColorStop(0.45, 'rgba(111,242,200,0.07)');
  glow.addColorStop(1, 'rgba(111,242,200,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  // 牆上的格窗線條（很淡，只在桌子後方的空間）
  ctx.strokeStyle = 'rgba(212,168,75,0.07)';
  ctx.lineWidth = 2;
  for (const x0 of [330, 820]) {
    ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      ctx.moveTo(x0 - 60 + k * 30, 72);
      ctx.lineTo(x0 - 60 + k * 30, 176);
    }
    ctx.moveTo(x0 - 70, 104);
    ctx.lineTo(x0 + 70, 104);
    ctx.moveTo(x0 - 70, 146);
    ctx.lineTo(x0 + 70, 146);
    ctx.stroke();
  }
  for (const [x, y, r, a] of BOKEH) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(255,220,160,${a})`);
    g.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const vignette = ctx.createRadialGradient(575, 360, 300, 575, 360, 780);
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
}

/**
 * 牌桌：深胡桃木桌框（上緣與左右兩側，量自參考畫面）、內緣金線、桌面絨布與桌心淡金色紋章。
 * @param {CanvasRenderingContext2D} ctx
 */
function paintTable(ctx) {
  const R = THEME.rim;
  const F = THEME.felt;
  // 桌框
  rimPath(ctx);
  const wood = ctx.createLinearGradient(0, TABLE.rim[0][1], 0, HEIGHT);
  wood.addColorStop(0, R.top);
  wood.addColorStop(0.3, R.mid);
  wood.addColorStop(1, R.bottom);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = 16;
  ctx.shadowOffsetY = 6;
  ctx.fillStyle = wood;
  ctx.fill();
  ctx.restore();
  // 木紋：幾道很淡的線，順著桌框
  ctx.save();
  rimPath(ctx);
  ctx.clip();
  ctx.strokeStyle = 'rgba(255,220,180,0.06)';
  ctx.lineWidth = 1.2;
  const [tl, tr, br, bl] = TABLE.rim;
  for (let k = 0; k < 6; k++) {
    const t = 4 + k * 2.8;
    ctx.beginPath();
    ctx.moveTo(bl[0] + t * 1.4, HEIGHT);
    ctx.lineTo(tl[0] + t * 0.8, tl[1] + t);
    ctx.lineTo(tr[0] - t * 0.8, tr[1] + t);
    ctx.lineTo(br[0] - t * 1.4, HEIGHT);
    ctx.stroke();
  }
  ctx.restore();
  // 桌框外緣的高光
  rimPath(ctx);
  ctx.lineWidth = 2;
  ctx.strokeStyle = R.highlight;
  ctx.stroke();

  // 桌面
  feltPath(ctx);
  const felt = ctx.createRadialGradient(575, 380, 40, 575, 420, 640);
  felt.addColorStop(0, F.center);
  felt.addColorStop(0.55, F.mid);
  felt.addColorStop(1, F.edge);
  ctx.fillStyle = felt;
  ctx.fill();
  ctx.save();
  feltPath(ctx);
  ctx.clip();
  // 內側陰影：桌框在桌面上投下的暗邊
  ctx.lineWidth = 22;
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.stroke();
  const top = TABLE.felt[0][1];
  const shade = ctx.createLinearGradient(0, top, 0, top + 30);
  shade.addColorStop(0, 'rgba(0,0,0,0.34)');
  shade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, top, WIDTH, 30);
  // 參考畫面的桌心沒有任何花紋（倒數的鬧鐘就放在那裡）
  ctx.restore();
  // 內緣金線
  feltPath(ctx);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = R.inlay;
  ctx.stroke();
}

/**
 * 牌牆的一墩：照 layout.wallStackShape 的多邊形上色（留牌整張變暗），最上層牌背描邊。
 * @param {CanvasRenderingContext2D} ctx
 * @param {SceneItem} item
 * @param {number} ps
 */
function paintWallStack(ctx, item, ps) {
  const W = THEME.wall;
  for (const part of item.parts ?? []) {
    const pts = part.points;
    if (!pts?.length) continue;
    ctx.beginPath();
    pts.forEach((/** @type {number[]} */ p, /** @type {number} */ i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
    ctx.closePath();
    if (part.tone === 'face') {
      const [c0, c1] = part.reserved ? W.dimFace : W.face;
      const g = ctx.createLinearGradient(pts[0][0], pts[0][1], pts[2][0], pts[2][1]);
      g.addColorStop(0, c0);
      g.addColorStop(1, c1);
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 1 / Math.max(1, ps);
      ctx.strokeStyle = W.line;
      ctx.stroke();
    } else {
      ctx.fillStyle = part.tone === 'back' ? (part.reserved ? W.dimBack : W.back) : part.reserved ? W.dimCream : W.cream;
      ctx.fill();
    }
  }
}

/**
 * 對話框：圓角框身加一個指向說話者的尾巴（框身與尾巴一起填色，接縫不露線）。
 * @param {CanvasRenderingContext2D} ctx
 * @param {SceneItem} item
 * @param {number} ps
 */
function paintBubble(ctx, item, ps) {
  const { x, y, w, h } = item;
  const tail = item.tail ?? { x: x + 20, y: y + h + 10 };
  const half = 7;
  /** @type {number[][]} 尾巴底邊的兩端（貼在框身最靠近尖端的那一邊） */
  let base;
  if (tail.y >= y + h) {
    const bx = Math.max(x + 14, Math.min(x + w - 14, tail.x));
    base = [[bx - half, y + h - 1], [bx + half, y + h - 1]];
  } else if (tail.y <= y) {
    const bx = Math.max(x + 14, Math.min(x + w - 14, tail.x));
    base = [[bx + half, y + 1], [bx - half, y + 1]];
  } else if (tail.x <= x) {
    const by = Math.max(y + 10, Math.min(y + h - 10, tail.y));
    base = [[x + 1, by - half], [x + 1, by + half]];
  } else {
    const by = Math.max(y + 10, Math.min(y + h - 10, tail.y));
    base = [[x + w - 1, by + half], [x + w - 1, by - half]];
  }
  const path = () => {
    roundRectPath(ctx, x, y, w, h, item.r ?? h / 2);
    ctx.moveTo(base[0][0], base[0][1]);
    ctx.lineTo(tail.x, tail.y);
    ctx.lineTo(base[1][0], base[1][1]);
    ctx.closePath();
  };
  const fill = styleOf(ctx, item.fill ?? '#ffffff');
  path();
  if (item.shadow) {
    ctx.shadowColor = item.shadow.color;
    ctx.shadowBlur = (item.shadow.blur ?? 0) * ps;
    ctx.shadowOffsetX = (item.shadow.x ?? 0) * ps;
    ctx.shadowOffsetY = (item.shadow.y ?? 0) * ps;
  }
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  if (item.stroke) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = item.lineWidth ?? 1.5;
    ctx.strokeStyle = styleOf(ctx, item.stroke);
    ctx.stroke();
    // 再填一次蓋掉框身與尾巴接縫的線
    path();
    ctx.fillStyle = fill;
    ctx.fill();
  }
}

/**
 * 動作列的半透明橫帶。
 * @param {CanvasRenderingContext2D} ctx
 * @param {SceneItem} item
 */
function paintBand(ctx, item) {
  // 量自參考影片（同一個畫面有、沒有提示列時逐列比亮度）：
  //   帶子上方約 110 px 由透明漸暗到 38%；帶子裡是暗紅褐，上緣暗 65%、下緣暗 80%；
  //   上緣一條 4 px 的紅褐線。
  const { y, h } = item;
  const fade = 110;
  const f = ctx.createLinearGradient(0, y - fade, 0, y);
  f.addColorStop(0, 'rgba(0,0,0,0)');
  f.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = f;
  ctx.fillRect(0, y - fade, WIDTH, fade);
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, 'rgba(25,0,0,0.65)');
  g.addColorStop(1, 'rgba(8,0,0,0.8)');
  ctx.fillStyle = g;
  ctx.fillRect(0, y, WIDTH, h);
  const line = ctx.createLinearGradient(0, y, 0, y + 4);
  line.addColorStop(0, 'rgb(84,60,25)');
  line.addColorStop(0.5, 'rgb(86,63,28)');
  line.addColorStop(1, 'rgb(66,29,9)');
  ctx.fillStyle = line;
  ctx.fillRect(0, y, WIDTH, 4);
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {SceneItem} item
 * @param {number} [ps]
 */
function paintText(ctx, item, ps = 1) {
  // 橫向放大（以字的錨點為中心；「聽」的大字比字型寬）
  if (item.scaleX && item.scaleX !== 1) {
    ctx.translate(item.x, item.y);
    ctx.scale(item.scaleX, 1);
    ctx.translate(-item.x, -item.y);
  }
  ctx.font = font(item.size ?? 16, item.family ?? 'ui', item.weight ?? 'normal');
  ctx.textAlign = item.align ?? 'left';
  ctx.textBaseline = item.baseline ?? 'middle';
  const text = String(item.text ?? '');
  const max = item.maxWidth;
  // 外光只加在第一層（有外框就加在外框上）
  if (item.shadow) {
    ctx.shadowColor = item.shadow.color;
    ctx.shadowBlur = (item.shadow.blur ?? 0) * ps;
  }
  if (item.stroke) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = item.strokeWidth ?? 3;
    ctx.strokeStyle = styleOf(ctx, item.stroke);
    if (max) ctx.strokeText(text, item.x, item.y, max);
    else ctx.strokeText(text, item.x, item.y);
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
  }
  ctx.fillStyle = styleOf(ctx, item.color ?? THEME.panel.text);
  if (max) ctx.fillText(text, item.x, item.y, max);
  else ctx.fillText(text, item.x, item.y);
}

/**
 * 左上的聊天鈕（參考影片同一個按鈕在亮、暗兩個畫面解出來的半透明圖，半徑 42 時的座標相對圓心）：
 * 綠色圓盤 rgba(65,165,5,0.42)；裡面挖空成兩個對話框（前面大的、右下後面小的，中間留一道 1.6 px 的縫），
 * 對話框是 rgba(232,226,243,0.43)；前面那個框再挖三個點，點是 rgba(55,56,48,0.41)。
 * 挖空用 evenodd 剪裁（外框矩形＋形狀＝形狀以外），所以每一層都直接疊在底下的畫面上，不會兩層相加。
 * @param {CanvasRenderingContext2D} ctx
 * @param {SceneItem} item
 */
function paintChatButton(ctx, item) {
  const { cx, cy } = item;
  const k = item.r / 42;
  const P = (/** @type {number} */ x, /** @type {number} */ y) => /** @type {[number, number]} */ ([cx + x * k, cy + y * k]);
  /** 前面的大框：圓角 13.5 的方框（−22.5..19.5 × −22.5..8.5），左下角拉出往左下彎的尾巴 */
  const front = () => {
    const [x0, y0, x1, y1, r] = [-22.5, -22.5, 19.5, 8.5, 13.5];
    ctx.moveTo(...P(x0 + r, y0));
    ctx.lineTo(...P(x1 - r, y0));
    ctx.arc(...P(x1 - r, y0 + r), r * k, -Math.PI / 2, 0);
    ctx.lineTo(...P(x1, y1 - r));
    ctx.arc(...P(x1 - r, y1 - r), r * k, 0, Math.PI / 2);
    ctx.lineTo(...P(-2, y1));
    ctx.lineTo(...P(-4.5, 12));
    ctx.quadraticCurveTo(...P(-8, 14.5), ...P(-15, 15));
    ctx.lineTo(...P(-12.3, 8.1));
    ctx.arc(...P(x0 + r, y1 - r), r * k, (104 * Math.PI) / 180, Math.PI);
    ctx.lineTo(...P(x0, y0 + r));
    ctx.arc(...P(x0 + r, y0 + r), r * k, Math.PI, Math.PI * 1.5);
    ctx.closePath();
  };
  /** 前面那個框往外擴 1.6（後面的框在這裡留縫） */
  const frontGrown = () => {
    const g = 1.6;
    const [x0, y0] = P(-22.5 - g, -22.5 - g);
    const [x1, y1] = P(19.5 + g, 8.5 + g);
    const r = (13.5 + g) * k;
    ctx.moveTo(x0 + r, y0);
    ctx.arcTo(x1, y0, x1, y1, r);
    ctx.arcTo(x1, y1, x0, y1, r);
    ctx.arcTo(x0, y1, x0, y0, r);
    ctx.arcTo(x0, y0, x1, y0, r);
    ctx.closePath();
  };
  /** 後面的小框：圓角 10 的方框（−4.5..27.5 × −3..17.5），右下角一個小尾巴 */
  const back = () => {
    const [x0, y0, x1, y1, r] = [-4.5, -3, 27.5, 17.5, 10];
    ctx.moveTo(...P(x0 + r, y0));
    ctx.lineTo(...P(x1 - r, y0));
    ctx.arc(...P(x1 - r, y0 + r), r * k, -Math.PI / 2, 0);
    ctx.lineTo(...P(x1, y1 - r));
    ctx.arc(...P(x1 - r, y1 - r), r * k, 0, Math.PI * 0.35);
    ctx.lineTo(...P(21.5, 20.8));
    ctx.lineTo(...P(13, y1));
    ctx.lineTo(...P(x0 + r, y1));
    ctx.arc(...P(x0 + r, y1 - r), r * k, Math.PI / 2, Math.PI);
    ctx.lineTo(...P(x0, y0 + r));
    ctx.arc(...P(x0 + r, y0 + r), r * k, Math.PI, Math.PI * 1.5);
    ctx.closePath();
  };
  const dots = () => {
    for (const x of [-12, -1.25, 9.5]) {
      const [dx, dy] = P(x, -5.75);
      ctx.moveTo(dx + 2.8 * k, dy);
      ctx.arc(dx, dy, 2.8 * k, 0, Math.PI * 2);
    }
  };
  /** 剪裁成「這個形狀以外」 @param {() => void} shape */
  const outside = (shape) => {
    ctx.beginPath();
    ctx.rect(cx - item.r - 4, cy - item.r - 4, item.r * 2 + 8, item.r * 2 + 8);
    shape();
    ctx.clip('evenodd');
  };
  // 圓盤（兩個框的地方挖空）
  ctx.save();
  outside(front);
  outside(back);
  ctx.beginPath();
  ctx.arc(cx, cy, item.r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(65,165,5,0.42)';
  ctx.fill();
  // 外緣一圈淡淡的亮邊
  ctx.beginPath();
  ctx.arc(cx, cy, item.r - 0.8, 0, Math.PI * 2);
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(205,255,170,0.22)';
  ctx.stroke();
  ctx.restore();
  const bubble = 'rgba(232,226,243,0.43)';
  // 後面的小框（前面的框與它外擴的一圈都挖掉）
  ctx.save();
  outside(front);
  outside(frontGrown);
  ctx.beginPath();
  back();
  ctx.fillStyle = bubble;
  ctx.fill();
  ctx.restore();
  // 前面的大框（三個點挖掉）
  ctx.save();
  outside(dots);
  ctx.beginPath();
  front();
  ctx.fillStyle = bubble;
  ctx.fill();
  ctx.restore();
  ctx.beginPath();
  dots();
  ctx.fillStyle = 'rgba(55,56,48,0.41)';
  ctx.fill();
  if (item.open) {
    ctx.beginPath();
    ctx.arc(cx, cy, item.r + 1, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = THEME.accent.mint;
    ctx.stroke();
  }
}

/**
 * 頂列的小圖示（自行繪製的幾何圖形）。
 * @param {CanvasRenderingContext2D} ctx
 * @param {SceneItem} item
 */
function paintIcon(ctx, item) {
  const { cx, cy } = item;
  const s = item.size ?? 16;
  ctx.fillStyle = item.color ?? THEME.panel.text;
  ctx.strokeStyle = item.color ?? THEME.panel.text;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  switch (item.name) {
    case 'pause':
      roundRectPath(ctx, cx - s * 0.38, cy - s / 2, s * 0.27, s, s * 0.08);
      ctx.fill();
      roundRectPath(ctx, cx + s * 0.11, cy - s / 2, s * 0.27, s, s * 0.08);
      ctx.fill();
      break;
    case 'play':
      ctx.beginPath();
      ctx.moveTo(cx - s * 0.32, cy - s / 2);
      ctx.lineTo(cx + s * 0.5, cy);
      ctx.lineTo(cx - s * 0.32, cy + s / 2);
      ctx.closePath();
      ctx.fill();
      break;
    case 'gear': {
      // 實心齒輪（量自參考畫面：齒尖半徑 22.75、齒根 15.25、中間圓孔 9.5；8 齒，齒寬齒根 8.6、齒尖 6.8）
      const tip = s / 2;
      const root = tip * 0.67;
      const hole = tip * 0.42;
      const atRoot = Math.asin((tip * 0.19) / root);
      const atTip = Math.asin((tip * 0.15) / tip);
      const step = Math.PI / 4;
      const at = (/** @type {number} */ r, /** @type {number} */ a) => [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = i * step;
        const [x0, y0] = at(root, a - atRoot);
        if (i === 0) ctx.moveTo(x0, y0);
        else ctx.lineTo(x0, y0);
        ctx.lineTo(...at(tip, a - atTip));
        ctx.lineTo(...at(tip, a + atTip));
        ctx.lineTo(...at(root, a + atRoot));
        ctx.arc(cx, cy, root, a + atRoot, a + step - atRoot);
      }
      ctx.closePath();
      ctx.moveTo(cx + hole, cy);
      ctx.arc(cx, cy, hole, 0, Math.PI * 2, true);
      ctx.fill('evenodd');
      break;
    }
    case 'pin':
      // 地圖定位針：圓頭往下收成尖端，中間一個小孔
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.14, s * 0.32, Math.PI * 0.82, Math.PI * 2.18);
      ctx.lineTo(cx, cy + s * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.globalCompositeOperation = 'destination-out';
      ctx.beginPath();
      ctx.arc(cx, cy - s * 0.14, s * 0.12, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalCompositeOperation = 'source-over';
      break;
    case 'eye':
    case 'eyeOff':
      ctx.lineWidth = Math.max(1.5, s * 0.09);
      ctx.beginPath();
      ctx.moveTo(cx - s / 2, cy);
      ctx.quadraticCurveTo(cx, cy - s * 0.56, cx + s / 2, cy);
      ctx.quadraticCurveTo(cx, cy + s * 0.56, cx - s / 2, cy);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy, s * 0.15, 0, Math.PI * 2);
      ctx.fill();
      if (item.name === 'eyeOff') {
        ctx.lineWidth = Math.max(2, s * 0.11);
        ctx.beginPath();
        ctx.moveTo(cx - s * 0.46, cy + s * 0.46);
        ctx.lineTo(cx + s * 0.46, cy - s * 0.46);
        ctx.stroke();
      }
      break;
    default:
      break;
  }
}

/**
 * 參考影片的牌河指標：上寬下尖的三角（寬 24、高 24，見 L.RIVER_POINTER），左半橘、右半深紅，尖端壓到牌的上緣，外面貼著一圈黃光。
 * 黃光量自影片第二局 127.5 秒（指標左邊是綠桌布，一欄一欄算黃色蓋了幾成）：
 * 邊上約九成五、往外 4 px 剩一半、8 px 淡到看不見，形狀跟著三角形走（不是一團圓光）。
 * 用九層由寬到窄的描邊疊出來（第 k 層半寬 k + 0.5 px），每個環境畫出來都一樣。
 * @param {CanvasRenderingContext2D} ctx
 * @param {SceneItem} item
 */
function paintPointer(ctx, item) {
  const { cx, tipY } = item;
  const w = item.w ?? 24;
  const h = item.h ?? 24;
  const top = tipY - h;
  const path = () => {
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, top);
    ctx.lineTo(cx + w / 2, top);
    ctx.lineTo(cx, tipY);
    ctx.closePath();
  };
  ctx.save();
  ctx.fillStyle = 'rgba(70,60,10,0.45)';
  ctx.beginPath();
  ctx.ellipse(cx, tipY + 2, 3.5, 1.6, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineJoin = 'round';
  for (let k = POINTER_HALO.length - 1; k >= 0; k--) {
    path();
    ctx.strokeStyle = `rgba(255,236,130,${POINTER_HALO[k]})`;
    ctx.lineWidth = 2 * k + 1;
    ctx.stroke();
  }
  path();
  ctx.clip();
  const left = ctx.createLinearGradient(cx - w / 2, 0, cx, 0);
  left.addColorStop(0, '#eb8a4c');
  left.addColorStop(0.7, '#f08a5a');
  left.addColorStop(1, '#e0603a');
  ctx.fillStyle = left;
  ctx.fillRect(cx - w / 2, top, w / 2, h);
  const right = ctx.createLinearGradient(cx, 0, cx + w / 2, 0);
  right.addColorStop(0, '#b01e16');
  right.addColorStop(1, '#8a0c0a');
  ctx.fillStyle = right;
  ctx.fillRect(cx, top, w / 2, h);
  ctx.restore();
}

/**
 * 指標黃光每層描邊的透明度（第 k 層半寬 k + 0.5 px）。疊起來離邊 d px 的地方黃色蓋了
 * 0.5·erfc((d − 4) / 3.2)：d = 0 約 0.96、2 約 0.81、4 是 0.5、6 約 0.19、8 約 0.04。
 */
const POINTER_HALO = Object.freeze([0.56, 0.53, 0.42, 0.34, 0.25, 0.17, 0.11, 0.05, 0.04]);

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {SceneItem} item
 */
function paintTriangle(ctx, item) {
  const { cx, cy } = item;
  const h = (item.size ?? 8) / 2;
  /** @type {Record<string, number[][]>} */
  const shapes = {
    down: [[cx - h, cy - h], [cx + h, cy - h], [cx, cy + h]],
    up: [[cx - h, cy + h], [cx + h, cy + h], [cx, cy - h]],
    left: [[cx + h, cy - h], [cx + h, cy + h], [cx - h, cy]],
    right: [[cx - h, cy - h], [cx - h, cy + h], [cx + h, cy]],
  };
  const pts = shapes[item.dir] ?? shapes.down;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  ctx.lineTo(pts[1][0], pts[1][1]);
  ctx.lineTo(pts[2][0], pts[2][1]);
  ctx.closePath();
  ctx.fillStyle = styleOf(ctx, item.fill ?? THEME.accent.amber);
  ctx.fill();
  if (item.stroke) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = item.lineWidth ?? 1.2;
    ctx.strokeStyle = item.stroke;
    ctx.stroke();
  }
}
