// @ts-check
/** 把 scene.js 排好的東西畫到畫布上。牌面、頭像都是程式畫的，沒有用任何遊戲的素材 */
import { isRedFive } from '../../core/riichi/tiles.js';
import { kindOf } from '../../core/tiles.js';
import { paintAvatar, shade } from '../avatar-painter.js';
import { paintFace, roundRectPath } from '../tile-painter.js';
import { HEIGHT, WIDTH, project } from './camera.js';
import { COLOR } from './scene.js';

const UI = '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC", system-ui, sans-serif', BRUSH = '"DFKai-SB", "BiauKai", "KaiTi", "Microsoft JhengHei", serif';
/** 牌面先畫成一張圖，之後只要貼上去 */
const TW = 168, TH = 227, WHITE = 33;

export class RiichiPainter {
  /** @param {HTMLCanvasElement} canvas */
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = /** @type {CanvasRenderingContext2D} */ (canvas.getContext('2d'));
    /** @type {Map<string, HTMLCanvasElement>} */
    this.prints = new Map();
    this.scale = 1;
  }

  /** 照實際大小調整畫布 @param {number} width 畫面上多寬（CSS 像素） @param {number} [dpr] */
  resize(width, dpr = 1) {
    this.scale = (width * dpr) / WIDTH;
    this.canvas.width = Math.round(WIDTH * this.scale);
    this.canvas.height = Math.round(HEIGHT * this.scale);
    this.canvas.style.width = `${width}px`;
    this.canvas.style.height = `${(width * HEIGHT) / WIDTH}px`;
  }

  /** 牌面的圖案（透明底）。赤五整張變紅；日麻的白是空白的 @private @param {number} kind @param {boolean} red */
  print(kind, red) {
    const key = `${kind}${red ? 'r' : ''}`, have = this.prints.get(key);
    if (have) return have;
    const c = document.createElement('canvas'), x = /** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    c.width = TW; c.height = TH;
    if (kind !== WHITE) {
      x.translate(TW * 0.09, TH * 0.07);
      paintFace(x, kind, TW * 0.82, TH * 0.86, 'pop');
    }
    if (red) {
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.globalCompositeOperation = 'source-atop';
      x.fillStyle = '#d42a2a';
      x.fillRect(0, 0, TW, TH);
    }
    this.prints.set(key, c);
    return c;
  }

  /** @param {ReturnType<typeof import('./scene.js').buildScene>} scene */
  draw(scene) {
    const c = this.ctx;
    c.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    c.lineJoin = 'round';
    const bg = c.createLinearGradient(0, 0, 0, HEIGHT);
    bg.addColorStop(0, '#26364a'); bg.addColorStop(1, '#10161f');
    c.fillStyle = bg;
    c.fillRect(0, 0, WIDTH, HEIGHT);
    for (const g of scene.ground) this.poly(g.pts, g.fill === 'felt' ? this.felt() : g.fill);
    for (const b of scene.boxes) this.box(b);
    for (const m of scene.marks) if (m.type === 'lying') this.lying(m); else this.pointer(m);
    for (const h of scene.hud) /** @type {any} */ (this)[`hud_${h.type}`](h);
  }

  /** @private */
  felt() {
    const [x, y] = project([0, 0, 0]), g = this.ctx.createRadialGradient(x, y, 60, x, y, 760);
    g.addColorStop(0, '#2f7f7b'); g.addColorStop(0.55, '#1f6063'); g.addColorStop(1, '#123c44');
    return g;
  }

  /** @private @param {[number,number][]} pts @param {string|CanvasGradient} fill */
  poly(pts, fill) {
    const c = this.ctx;
    c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }

  /** @private @param {import('./scene.js').Box} b */
  box(b) {
    const c = this.ctx;
    for (const f of b.faces) {
      this.poly(f.pts, f.fill);
      c.lineWidth = 0.7;
      c.strokeStyle = 'rgba(40,30,15,0.35)';
      c.stroke();
    }
    if (!b.print) return;
    const { pts: [tl, tr, br, bl], kind, red, tint } = b.print;
    if (tint) this.poly(b.print.pts, tint);
    // 牌很小，用平行四邊形貼上去就夠準
    const ex = [(tr[0] - tl[0] + br[0] - bl[0]) / 2, (tr[1] - tl[1] + br[1] - bl[1]) / 2], ey = [(bl[0] - tl[0] + br[0] - tr[0]) / 2, (bl[1] - tl[1] + br[1] - tr[1]) / 2];
    const cx = (tl[0] + tr[0] + br[0] + bl[0]) / 4, cy = (tl[1] + tr[1] + br[1] + bl[1]) / 4;
    c.save();
    c.transform(ex[0] / TW, ex[1] / TW, ey[0] / TH, ey[1] / TH, cx - (ex[0] + ey[0]) / 2, cy - (ex[1] + ey[1]) / 2);
    c.drawImage(this.print(kind, red), 0, 0);
    c.restore();
  }

  /** @private @param {any} t */
  lying(t) {
    const c = this.ctx;
    c.save();
    c.transform(...(/** @type {[number,number,number,number,number,number]} */ (t.m)));
    c.scale(t.size / 100, t.size / 100);
    c.font = `700 100px ${UI}`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = t.color;
    c.fillText(t.text, 0, 0);
    c.restore();
  }

  /** 剛打出來的那張上面的箭頭 @private @param {any} m */
  pointer({ x, y }) {
    this.poly([[x - 9, y - 14], [x + 9, y - 14], [x, y]], COLOR.gold);
    this.ctx.lineWidth = 1.5; this.ctx.strokeStyle = '#7a4d08'; this.ctx.stroke();
  }

  /** 打牌建議的箭頭 @private @param {any} t */
  hud_tip(t) { this.pointer(t); }

  /** @private @param {any} b */
  hud_box(b) {
    const c = this.ctx;
    roundRectPath(c, b.x, b.y, b.w, b.h, b.r ?? 0);
    c.fillStyle = b.fill; c.fill();
    if (b.stroke) { c.lineWidth = 2; c.strokeStyle = b.stroke; c.stroke(); }
  }

  /** @private @param {any} t */
  hud_text(t) {
    const c = this.ctx;
    c.font = `${t.bold ? 700 : 500} ${t.size}px ${UI}`;
    c.textAlign = t.align ?? 'left'; c.textBaseline = 'alphabetic';
    c.fillStyle = t.color;
    c.fillText(t.text, t.x, t.y);
  }

  /** 正面看的牌；side 是頭朝左橫放，x、y 是橫放之後的左上角 @private @param {any} t */
  hud_tile(t) {
    const c = this.ctx, { w, h } = t, r = w * 0.11, kind = t.kind ?? (t.tile === null || t.tile === undefined ? null : kindOf(t.tile)), back = t.back || kind === null;
    c.save();
    if (t.side) { c.translate(t.x, t.y + w); c.rotate(-Math.PI / 2); } else c.translate(t.x, t.y);
    roundRectPath(c, 1, 2, w - 1, h, r); c.fillStyle = 'rgba(0,0,0,0.35)'; c.fill();
    roundRectPath(c, 0.5, 0, w - 1, h, r); c.fillStyle = back ? COLOR.backDark : COLOR.back; c.fill();
    const lip = h * 0.05, g = c.createLinearGradient(0, lip, 0, h);
    if (back) { g.addColorStop(0, '#f0ad4c'); g.addColorStop(1, '#d6872a'); } else { g.addColorStop(0, '#fffdf6'); g.addColorStop(1, '#ece5d3'); }
    roundRectPath(c, 0.5, lip, w - 1, h - lip, r); c.fillStyle = g; c.fill();
    c.lineWidth = 1; c.strokeStyle = 'rgba(60,45,20,0.45)'; c.stroke();
    if (!back) c.drawImage(this.print(kind, t.kind === undefined && isRedFive(t.tile)), 0, lip, w, h - lip);
    if (t.glow) { c.lineWidth = 3; c.strokeStyle = 'rgba(255,190,40,0.9)'; roundRectPath(c, 2.5, lip + 2, w - 5, h - lip - 4, r); c.stroke(); }
    if (t.mark) { c.lineWidth = 4; c.strokeStyle = '#ff7a3c'; roundRectPath(c, 2, lip + 1, w - 4, h - lip - 3, r); c.stroke(); }
    if (t.dim) { roundRectPath(c, 0.5, 0, w - 1, h, r); c.fillStyle = 'rgba(15,22,32,0.45)'; c.fill(); }
    c.restore();
  }

  /** @private @param {any} b */
  hud_button(b) {
    const c = this.ctx, g = c.createLinearGradient(0, b.y, 0, b.y + b.h);
    g.addColorStop(0, shade(b.fill, 0.28)); g.addColorStop(0.5, b.fill); g.addColorStop(1, shade(b.fill, -0.3));
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 8; c.shadowOffsetY = 3;
    roundRectPath(c, b.x, b.y, b.w, b.h, 12); c.fillStyle = g; c.fill();
    c.restore();
    c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,0.55)'; c.stroke();
    c.font = `700 27px ${UI}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 4; c.strokeStyle = 'rgba(0,0,0,0.45)'; c.strokeText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
    c.fillStyle = '#ffffff'; c.fillText(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
  }

  /** @private @param {any} t */
  hud_toggle(t) {
    const c = this.ctx;
    roundRectPath(c, t.x, t.y, t.w, t.h, 7);
    c.fillStyle = t.on ? '#c98a2b' : COLOR.panel; c.fill();
    c.lineWidth = 1.2; c.strokeStyle = t.on ? '#ffe2a0' : 'rgba(255,255,255,0.25)'; c.stroke();
    c.font = `600 16px ${UI}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = t.on ? '#ffffff' : '#b9c6d2'; c.fillText(t.label, t.x + t.w / 2, t.y + t.h / 2 + 1);
  }

  /** 頭像加名牌 @private @param {any} a */
  hud_avatar(a) {
    const c = this.ctx, s = 78, x = a.x - s / 2, y = a.y - s / 2;
    c.save();
    roundRectPath(c, x, y, s, s, 12);
    const g = c.createLinearGradient(0, y, 0, y + s);
    g.addColorStop(0, '#4a6a86'); g.addColorStop(1, '#22364a');
    c.fillStyle = g; c.fill();
    c.clip();
    paintAvatar(c, { kind: a.kind, outfit: a.outfit, cx: a.x, cy: a.y + (a.kind === 'rabbit' ? 10 : 2), r: a.kind === 'rabbit' ? 21 : a.r, mood: a.mood, facing: 0 });
    c.fillStyle = 'rgba(8,14,22,0.78)'; c.fillRect(x, y + s - 21, s, 21);
    c.font = `600 13px ${UI}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#f3ead2'; c.fillText(`${a.name}・${a.sub}`, a.x, y + s - 10, s - 6);
    c.restore();
    roundRectPath(c, x, y, s, s, 12);
    c.lineWidth = a.active ? 4 : 2; c.strokeStyle = a.active ? COLOR.gold : 'rgba(255,255,255,0.35)'; c.stroke();
    if (a.ready) { roundRectPath(c, x + s - 34, y - 8, 42, 21, 6); c.fillStyle = '#d43a3a'; c.fill(); c.font = `700 14px ${UI}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.fillText('立直', x + s - 13, y + 3); }
  }

  /** 喊出來的大字 @private @param {any} s */
  hud_shout(s) {
    const c = this.ctx;
    c.save();
    c.globalAlpha = s.alpha;
    c.translate(s.x, s.y); c.scale(s.scale, s.scale);
    c.font = `700 ${s.text.length > 3 ? 64 : 84}px ${BRUSH}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.lineWidth = 12; c.strokeStyle = 'rgba(20,10,5,0.85)'; c.strokeText(s.text, 0, 0);
    c.lineWidth = 4; c.strokeStyle = s.hot ? '#ffd76a' : '#ffffff'; c.strokeText(s.text, 0, 0);
    c.fillStyle = s.hot ? '#e0402a' : '#2a7fc0'; c.fillText(s.text, 0, 0);
    c.restore();
  }
}
