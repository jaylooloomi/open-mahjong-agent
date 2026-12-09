// @ts-check
/**
 * 有畫面模式的 ViewPort：把 Frame 畫到 <canvas>，並把點擊／懸停換成 HitTarget 回報。
 *
 *   const view = new CanvasView({ container });
 *   view.onHit((target) => controller.handle(target));
 *   await view.present(frame, events);
 *
 * 畫布固定 1150:720，等比縮放置中（上下或左右留邊）；fixedScale = 1 時為原尺寸。
 * 背後的像素數依 devicePixelRatio 放大，畫面在高解析度螢幕也清晰。
 * 版面全部來自 scene.js（純函式），這裡只負責 DOM、縮放、動畫與事件。
 */
import { buildScene, groundTruth } from './scene.js';
import { hitTest, hitKey } from './hit-test.js';
import { paintScene } from './canvas-painter.js';
import { TilePainter } from './tile-painter.js';
import * as L from './layout.js';
import { THEME } from './theme.js';

/** @typedef {import('../core/contracts.js').Frame} Frame */
/** @typedef {import('../core/contracts.js').GameEvent} GameEvent */
/** @typedef {import('../core/contracts.js').HitTarget} HitTarget */
/** @typedef {import('./scene.js').Scene} Scene */
/** @typedef {import('./scene.js').SceneItem} SceneItem */
/** @typedef {(target: HitTarget, point: {x:number, y:number}) => void} PointerListener */

/** 捨牌飛到牌河的時間（毫秒）。 */
export const DISCARD_ANIMATION_MS = 180;
/** 按下手牌後移動超過幾個邏輯像素算拖牌 */
const DRAG_START = 8;
/** 放開的地方比手牌上緣高多少才算打出 */
const DRAG_DROP_MARGIN = 30;

/** @type {Scene} */
const EMPTY_SCENE = Object.freeze({ width: L.WIDTH, height: L.HEIGHT, items: [{ type: 'background' }], hits: [] });

const lerp = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ t) => a + (b - a) * t;

export class CanvasView {
  /**
   * @param {{container: HTMLElement, fixedScale?: number|null, animate?: boolean}} options
   *   fixedScale：指定倍率（1 = 1150×720 原尺寸）；null = 自動縮放填滿 container。
   *   animate：是否播放捨牌動畫（無畫面模式一律不播）。
   */
  constructor({ container, fixedScale = null, animate = true }) {
    if (!container) throw new TypeError('CanvasView 需要 container');
    this.name = 'canvas';
    this.container = container;
    this.fixedScale = fixedScale;
    this.animate = animate;
    this.doc = container.ownerDocument;
    this.win = /** @type {Window & typeof globalThis} */ (this.doc.defaultView ?? globalThis.window);
    this.canvas = this.doc.createElement('canvas');
    this.canvas.className = 'mahjong-canvas';
    Object.assign(this.canvas.style, {
      position: 'absolute', left: '0px', top: '0px', display: 'block', touchAction: 'manipulation', userSelect: 'none',
    });
    if (this.win.getComputedStyle(container).position === 'static') container.style.position = 'relative';
    if (!container.style.background) container.style.background = THEME.background.outer;
    container.appendChild(this.canvas);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) throw new Error('瀏覽器不支援 canvas 2D');
    this.ctx = ctx;
    this.tiles = new TilePainter();
    /** @type {TilePainter|null} */
    this.capturePainter = null;
    /** @type {Scene|null} */
    this.scene = null;
    /** @type {Frame|null} */
    this.frame = null;
    /** @type {{src:string, opacity:number, image: HTMLImageElement|null}|null} */
    this.overlay = null;
    /** @type {{raf:number, timeout:number, resolve:() => void, done:boolean}|null} */
    this.anim = null;
    /** @type {Set<PointerListener>} */
    this.hitListeners = new Set();
    /** @type {Set<PointerListener>} */
    this.hoverListeners = new Set();
    /** @type {Set<(frame: Frame, events: GameEvent[]) => void>} */
    this.presentListeners = new Set();
    this.hoverKey = hitKey(null);
    /** @type {{x:number, y:number}|null} 指標在畫布上的邏輯座標 */
    this.pointer = null;
    /** @type {ReturnType<typeof L.letterbox> & {dpr:number} | null} */
    this.layout = null;
    this.disposed = false;

    this.handleMove = (/** @type {PointerEvent} */ e) => {
      this.pointer = this.toLogical(e.clientX, e.clientY);
      const press = this.press;
      if (press && (press.moved || Math.hypot(this.pointer.x - press.x, this.pointer.y - press.y) > DRAG_START)) {
        press.moved = true;
        for (const cb of [...this.hitListeners]) cb({ kind: 'dragMove', tile: press.tile, x: this.pointer.x, y: this.pointer.y }, this.pointer);
        return;
      }
      this.updateHover();
    };
    this.handleLeave = () => {
      this.pointer = null;
      this.updateHover();
    };
    /**
     * 用滑鼠拖牌出牌（參考影片：把牌從手牌拖到桌面放開才打出）：在可打的手牌上按下、移動超過幾像素就算拖，
     * 拖動中回報 dragMove，放開在手牌上方算打出（dropTile），放回手牌算取消（dragCancel）；拖過之後的 click 不算點擊。
     * @type {{tile:number, x:number, y:number, moved:boolean}|null}
     */
    this.press = null;
    this.skipClick = false;
    const emit = (/** @type {HitTarget} */ target, /** @type {{x:number, y:number}} */ p) => {
      for (const cb of [...this.hitListeners]) cb(target, p);
    };
    this.handleDown = (/** @type {PointerEvent} */ e) => {
      const p = this.toLogical(e.clientX, e.clientY);
      const target = hitTest(this.scene, p.x, p.y);
      this.press = target?.kind === 'handTile' ? { tile: target.tile, x: p.x, y: p.y, moved: false } : null;
    };
    this.handleUp = (/** @type {PointerEvent} */ e) => {
      const press = this.press;
      this.press = null;
      if (!press?.moved) return;
      const p = this.toLogical(e.clientX, e.clientY);
      this.skipClick = true;
      emit(p.y < L.HAND.top - DRAG_DROP_MARGIN ? { kind: 'dropTile', tile: press.tile } : { kind: 'dragCancel' }, p);
    };
    this.handleClick = (/** @type {MouseEvent} */ e) => {
      if (this.skipClick) {
        this.skipClick = false;
        return;
      }
      const p = this.toLogical(e.clientX, e.clientY);
      const target = hitTest(this.scene, p.x, p.y);
      for (const cb of [...this.hitListeners]) cb(target, p);
    };
    this.handleResize = () => this.relayout();
    this.canvas.addEventListener('pointermove', this.handleMove);
    this.canvas.addEventListener('pointerdown', this.handleDown);
    this.canvas.addEventListener('pointerup', this.handleUp);
    this.canvas.addEventListener('pointerleave', this.handleLeave);
    this.canvas.addEventListener('click', this.handleClick);
    this.win.addEventListener('resize', this.handleResize);
    this.resizeObserver = typeof this.win.ResizeObserver === 'function' ? new this.win.ResizeObserver(this.handleResize) : null;
    this.resizeObserver?.observe(container);
    this.relayout();
  }

  // ── ViewPort ──────────────────────────────────────────────────────

  /**
   * 畫出最新狀態。事件裡有捨牌時播放約 180 ms 的飛牌動畫，播完才 resolve。
   * 新的 present 會立刻結束上一段動畫（上一個 Promise 也會 resolve）。
   * @param {Frame} frame
   * @param {GameEvent[]} [events]
   * @returns {Promise<void>}
   */
  present(frame, events = []) {
    if (this.disposed) return Promise.resolve();
    this.cancelAnimation();
    const prev = this.scene;
    this.frame = frame;
    for (const cb of [...this.presentListeners]) {
      try {
        cb(frame, events ?? []);
      } catch (error) {
        console.error(error); // 聲音之類的旁支出錯不能讓畫面停住
      }
    }
    this.scene = buildScene(frame);
    this.updateHover();
    const canAnimate = this.animate && frame.ui?.mode !== 'headless' && !this.doc.hidden && this.layout != null;
    const anim = canAnimate ? this.findDiscardAnimation(prev, this.scene, frame, events ?? []) : null;
    if (!anim) {
      this.paint();
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const start = this.win.performance.now();
      /** @type {{raf:number, timeout:number, resolve:() => void, done:boolean}} */
      const state = { raf: 0, timeout: 0, resolve, done: false };
      const finish = () => {
        if (state.done) return;
        state.done = true;
        this.win.cancelAnimationFrame(state.raf);
        this.win.clearTimeout(state.timeout);
        if (this.anim === state) this.anim = null;
        this.paint();
        resolve();
      };
      const flyingAt = (/** @type {number} */ t) => {
        const e = 1 - (1 - t) ** 3;
        const { from, to } = anim;
        return { ...anim.item, x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e), w: lerp(from.w, to.w, e), h: lerp(from.h, to.h, e) };
      };
      const step = (/** @type {number} */ now) => {
        if (state.done) return;
        const t = Math.min(1, (now - start) / DISCARD_ANIMATION_MS);
        if (t >= 1) {
          finish();
          return;
        }
        this.paint({ hideTileId: anim.tile, flying: flyingAt(t) });
        state.raf = this.win.requestAnimationFrame(step);
      };
      this.anim = state;
      this.paint({ hideTileId: anim.tile, flying: flyingAt(0) });
      state.raf = this.win.requestAnimationFrame(step);
      // 分頁在背景時 requestAnimationFrame 會停，靠計時器保證一定結束
      state.timeout = this.win.setTimeout(finish, DISCARD_ANIMATION_MS + 150);
    });
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.cancelAnimation();
    this.resizeObserver?.disconnect();
    this.win.removeEventListener('resize', this.handleResize);
    this.canvas.removeEventListener('pointermove', this.handleMove);
    this.canvas.removeEventListener('pointerdown', this.handleDown);
    this.canvas.removeEventListener('pointerup', this.handleUp);
    this.canvas.removeEventListener('pointerleave', this.handleLeave);
    this.canvas.removeEventListener('click', this.handleClick);
    this.hitListeners.clear();
    this.hoverListeners.clear();
    this.presentListeners.clear();
    this.canvas.remove();
  }

  // ── 事件 ──────────────────────────────────────────────────────────

  /**
   * 點擊畫布時回報 HitTarget（點到空白或面板遮罩時為 null）。
   * @param {PointerListener} cb
   * @returns {() => void} 取消訂閱
   */
  onHit(cb) {
    this.hitListeners.add(cb);
    return () => this.hitListeners.delete(cb);
  }

  /**
   * 懸停目標改變時回報（離開畫布時為 null）。
   * @param {PointerListener} cb
   * @returns {() => void} 取消訂閱
   */
  onHover(cb) {
    this.hoverListeners.add(cb);
    return () => this.hoverListeners.delete(cb);
  }

  /**
   * 每畫一格（present）就通知這一格的畫面資料與事件（聲音由此接上，見 audio/director.js）。
   * @param {(frame: Frame, events: GameEvent[]) => void} cb
   * @returns {() => void} 取消訂閱
   */
  onPresent(cb) {
    this.presentListeners.add(cb);
    return () => this.presentListeners.delete(cb);
  }

  // ── 查詢與工具 ────────────────────────────────────────────────────

  /** 目前場景（繪圖指令與點擊區域）。 */
  getScene() {
    return this.scene;
  }

  /** 畫面上的牌、按鈕、剩餘牌數與倒數，以及邏輯座標。 */
  groundTruth() {
    return this.scene ? groundTruth(this.scene) : [];
  }

  /**
   * 邏輯座標的點擊判定（自動化測試用）。
   * @param {number} x @param {number} y
   * @returns {HitTarget}
   */
  hitTest(x, y) {
    return hitTest(this.scene, x, y);
  }

  /**
   * 把目前畫面以邏輯尺寸（預設 1150×720）重畫成 PNG（不含校準參考圖與動畫中的飛牌）。
   * @param {{scale?: number}} [options]
   * @returns {Promise<Blob>}
   */
  captureFrame({ scale = 1 } = {}) {
    const c = this.renderOffscreen(scale);
    return new Promise((resolve, reject) => {
      c.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('無法輸出 PNG'))), 'image/png');
    });
  }

  /**
   * 同 captureFrame，但同步回傳 data URL（除錯、自動化用）。
   * @param {{scale?: number}} [options]
   */
  captureDataURL({ scale = 1 } = {}) {
    return this.renderOffscreen(scale).toDataURL('image/png');
  }

  /**
   * 目前畫面以邏輯尺寸重畫後的像素（不含參考圖與飛牌；比對工具用）。
   * @returns {ImageData|null}
   */
  captureImageData() {
    const c = this.renderOffscreen(1);
    return c.getContext('2d')?.getImageData(0, 0, c.width, c.height) ?? null;
  }

  /** @param {number} scale */
  renderOffscreen(scale) {
    const c = this.doc.createElement('canvas');
    c.width = Math.max(1, Math.round(L.WIDTH * scale));
    c.height = Math.max(1, Math.round(L.HEIGHT * scale));
    const ctx = c.getContext('2d');
    if (!ctx) return c;
    const ps = c.width / L.WIDTH;
    ctx.setTransform(ps, 0, 0, c.height / L.HEIGHT, 0, 0);
    if (!this.capturePainter) this.capturePainter = new TilePainter();
    this.capturePainter.setPixelScale(ps);
    paintScene(ctx, this.scene ?? EMPTY_SCENE, { tilePainter: this.capturePainter, pixelScale: ps });
    return c;
  }

  /**
   * 疊一張半透明參考圖（只供校準比例，畫在最上層，captureFrame 不含）。
   * @param {{src:string, opacity?:number}|null} options
   * @returns {Promise<void>}
   */
  setOverlay(options) {
    if (!options) {
      this.overlay = null;
      this.paintIfIdle();
      return Promise.resolve();
    }
    const opacity = Math.max(0, Math.min(1, options.opacity ?? 0.5));
    if (this.overlay && this.overlay.src === options.src) {
      this.overlay.opacity = opacity;
      this.paintIfIdle();
      return Promise.resolve();
    }
    /** @type {{src:string, opacity:number, image: HTMLImageElement|null}} */
    const entry = { src: options.src, opacity, image: null };
    this.overlay = entry;
    const img = new this.win.Image();
    return new Promise((resolve, reject) => {
      img.onload = () => {
        if (this.overlay === entry) {
          entry.image = img;
          this.paintIfIdle();
        }
        resolve();
      };
      img.onerror = () => {
        if (this.overlay === entry) this.overlay = null;
        reject(new Error(`無法載入參考圖：${options.src}`));
      };
      img.src = options.src;
    });
  }

  /**
   * 改變縮放方式：數字 = 固定倍率；null = 自動縮放。
   * @param {number|null} scale
   */
  setFixedScale(scale) {
    this.fixedScale = scale && scale > 0 ? scale : null;
    this.relayout();
  }

  // ── 內部 ──────────────────────────────────────────────────────────

  relayout() {
    if (this.disposed) return;
    const lb = L.letterbox(this.container.clientWidth, this.container.clientHeight, this.fixedScale);
    if (!(lb.scale > 0)) {
      this.layout = null;
      return;
    }
    const dpr = this.win.devicePixelRatio || 1;
    const pw = Math.max(1, Math.round(lb.width * dpr));
    const ph = Math.max(1, Math.round(lb.height * dpr));
    if (this.canvas.width !== pw) this.canvas.width = pw;
    if (this.canvas.height !== ph) this.canvas.height = ph;
    // CSS 尺寸與位置對齊實際像素，避免瀏覽器再縮放一次造成模糊
    const snap = (/** @type {number} */ v) => Math.round(v * dpr) / dpr;
    Object.assign(this.canvas.style, {
      width: `${pw / dpr}px`, height: `${ph / dpr}px`, left: `${snap(lb.offsetX)}px`, top: `${snap(lb.offsetY)}px`,
    });
    this.layout = { ...lb, dpr };
    this.tiles.setPixelScale(pw / L.WIDTH);
    this.paintIfIdle();
  }

  paintIfIdle() {
    if (!this.anim) this.paint();
  }

  /**
   * @param {{hideTileId?: number|null, flying?: SceneItem|null}} [extra]
   */
  paint(extra = {}) {
    if (this.disposed || !this.layout) return;
    const { canvas, ctx } = this;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const ps = canvas.width / L.WIDTH;
    ctx.setTransform(ps, 0, 0, canvas.height / L.HEIGHT, 0, 0);
    paintScene(ctx, this.scene ?? EMPTY_SCENE, {
      tilePainter: this.tiles,
      pixelScale: ps,
      overlay: this.overlay?.image ? /** @type {{image: HTMLImageElement, opacity: number}} */ (this.overlay) : null,
      ...extra,
    });
  }

  cancelAnimation() {
    const a = this.anim;
    if (!a) return;
    this.anim = null;
    a.done = true;
    this.win.cancelAnimationFrame(a.raf);
    this.win.clearTimeout(a.timeout);
    a.resolve();
  }

  /**
   * 視窗座標 → 邏輯座標。
   * @param {number} clientX @param {number} clientY
   */
  toLogical(clientX, clientY) {
    const r = this.canvas.getBoundingClientRect();
    if (!(r.width > 0) || !(r.height > 0)) return { x: -1, y: -1 };
    return L.toLogical(clientX - r.left, clientY - r.top, r.width, r.height);
  }

  updateHover() {
    const p = this.pointer;
    const target = p ? hitTest(this.scene, p.x, p.y) : null;
    this.canvas.style.cursor = target ? 'pointer' : 'default';
    const key = hitKey(target);
    if (key === this.hoverKey) return;
    this.hoverKey = key;
    for (const cb of [...this.hoverListeners]) cb(target, p ?? { x: -1, y: -1 });
  }

  /**
   * 找出這次要播的捨牌動畫：從上一格畫面裡那張牌的位置（看不到時用該家牌架）飛到牌河。
   * @param {Scene|null} prev
   * @param {Scene} next
   * @param {Frame} frame
   * @param {GameEvent[]} events
   */
  findDiscardAnimation(prev, next, frame, events) {
    // 照影片畫特效時，打出的牌由出牌放大圈（ui.discardPop）處理
    if (frame.ui?.fx) return null;
    /** @type {GameEvent|null} */
    let ev = null;
    for (let i = events.length - 1; i >= 0; i--) {
      if (events[i]?.type === 'discard' && events[i].tile != null) {
        ev = events[i];
        break;
      }
    }
    if (!ev) return null;
    const tile = /** @type {number} */ (ev.tile);
    // 落點：牌河；可以吃碰時那張改放大顯示在桌面上方（area = 'claim'），就飛到那裡
    const target = next.items.find((it) => it.type === 'tile' && it.tileId === tile && (it.gt?.area === 'river' || it.gt?.area === 'claim'));
    if (!target) return null;
    const to = { x: target.x, y: target.y, w: target.w, h: target.h };
    const source = prev?.items.find((it) => it.type === 'tile' && it.tileId === tile && !it.rotation
      && (it.gt?.area === 'hand' || it.gt?.area === 'drawn' || it.gt?.area === 'rack'));
    let from;
    if (source) {
      from = { x: source.x, y: source.y, w: source.w, h: source.h };
    } else {
      const seat = ev.seat ?? 0;
      const position = L.relativePosition(seat, frame.observation.viewer);
      if (position === L.POSITION.BOTTOM) {
        from = { x: L.HAND.extraX, y: L.HAND.top, w: L.HAND.tileW, h: L.HAND.tileH };
      } else {
        // 看不到是哪張：從那家牌架上最後一張（通常是剛摸的那張）飛出；上一格沒有牌架就用牌架中段
        const rack = (prev?.items ?? []).filter((it) => it.type === 'tile' && it.gt?.area === 'rack' && it.gt.seat === seat);
        const last = rack.reduce((a, b) => ((b.gt?.index ?? 0) > (a.gt?.index ?? 0) ? b : a), rack[0]);
        const c = last ? { cx: last.x + last.w / 2, cy: last.y + last.h / 2 } : L.rackSlot(position, 8);
        from = { x: c.cx - to.w * 0.4, y: c.cy - to.h * 0.4, w: to.w * 0.8, h: to.h * 0.8 };
      }
    }
    const { outline, ...item } = target;
    return { tile, from, to, item };
  }
}
