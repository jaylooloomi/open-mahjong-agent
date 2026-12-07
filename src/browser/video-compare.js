// @ts-check
/**
 * 參考影片 vs 劇本重播：同一秒逐元素比對（只在本機用；影片由 `npm start -- --video <路徑>` 從 /__video 提供，不會上傳）。
 *
 * 影片用 <video> 解碼：跳到第 t 秒，畫到 1150×720 的畫布後取像素。瀏覽器這時顯示的是第 floor(t × fps) 格，
 * 那一格是在那一格開始的時刻拍下的，所以重播畫那一格開始的時刻（劇本的時間也對齊到格子），兩邊才是同一刻；
 * 兩邊交給 compare/compare.js 逐元素判斷。
 * 動畫的起訖常跟影片差一兩格（0.03～0.1 秒），所以第一次沒對上的元素，
 * 再比重播早、晚 tolerance 秒的畫面，任一個對上就算對（記下差了幾秒）。
 */
import { compareElement, prepareFrame } from '../compare/compare.js';
import { REFERENCE_ELEMENTS, VIDEO_FPS } from '../compare/reference.js';

/** @typedef {import('../compare/compare.js').ElementSpec} ElementSpec */
/** @typedef {import('../compare/compare.js').ElementResult} ElementResult */
/** @typedef {ElementResult & {dt?: number}} TimedResult  dt：重播差幾秒才對上 */

/**
 * @typedef {Object} Sample  一個時間點的比對結果
 * @property {number} t
 * @property {number} counted  計分的元素數（至少一邊有）
 * @property {number} passed
 * @property {number} score    passed / counted（沒有元素時為 1）
 * @property {TimedResult[]} items
 * @property {TimedResult[]} failures
 */

/** 影片逐格取像素 */
export class VideoFrames {
  /** @param {{doc: Document, url?: string, width?: number, height?: number}} options */
  constructor({ doc, url = '/__video', width = 1150, height = 720 }) {
    this.url = url;
    this.video = doc.createElement('video');
    this.video.muted = true;
    this.video.preload = 'auto';
    this.video.playsInline = true;
    this.canvas = doc.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('無法建立畫布');
    this.ctx = ctx;
    /** @type {Promise<void>} */
    this.ready = new Promise((resolve, reject) => {
      this.video.addEventListener('loadeddata', () => resolve(), { once: true });
      this.video.addEventListener('error', () => reject(new Error(`無法載入參考影片 ${url}（啟動伺服器時加 --video <影片路徑>）`)), { once: true });
    });
    this.video.src = url;
  }

  /** 影片長度（秒；還沒載入時為 NaN） */
  get duration() {
    return this.video.duration;
  }

  /** 跳到第 t 秒，等那一格解碼好 @param {number} t */
  async seek(t) {
    await this.ready;
    const v = this.video;
    if (!v.seeking && Math.abs(v.currentTime - t) < 1e-6) return;
    await new Promise((resolve) => {
      v.addEventListener('seeked', resolve, { once: true });
      v.currentTime = t;
    });
  }

  /** 第 t 秒的像素 @param {number} t */
  async imageAt(t) {
    await this.seek(t);
    const { width, height } = this.canvas;
    this.ctx.drawImage(this.video, 0, 0, width, height);
    return this.ctx.getImageData(0, 0, width, height);
  }

  dispose() {
    this.video.removeAttribute('src');
    this.video.load();
  }
}

export class VideoComparer {
  /**
   * @param {{frames: {imageAt: (t: number) => Promise<ImageData>}, render: (t: number) => ImageData|null, specs?: readonly ElementSpec[], fps?: number|null}} deps
   *   render：重播第 t 秒的像素（沒有在重播時回 null）；fps：參考影片的格率（null = 重播就畫第 t 秒）
   */
  constructor({ frames, render, specs = REFERENCE_ELEMENTS, fps = VIDEO_FPS }) {
    this.frames = frames;
    this.render = render;
    this.specs = specs;
    this.fps = fps;
    /** @type {Sample[]} 上一次 run 的每個時間點 */
    this.last = [];
    /** @type {number[]} 上一次 run 跳過不比的時間點 */
    this.skipped = [];
  }

  /**
   * 比對第 t 秒。
   * @param {number} t @param {{tolerance?: number}} [options] tolerance：重播可以早或晚幾秒（0 = 只比同一秒）
   * @returns {Promise<Sample>}
   */
  async at(t, { tolerance = 0.1 } = {}) {
    const video = prepareFrame(await this.frames.imageAt(t));
    const offsets = tolerance > 0 ? [0, -tolerance, tolerance] : [0];
    /** @type {Map<string, TimedResult>} */
    const best = new Map();
    for (const dt of offsets) {
      const pending = dt === 0 ? this.specs : this.specs.filter((s) => !best.get(s.id)?.ok);
      if (!pending.length) break;
      const img = this.render(this.frameStart(t + dt));
      if (!img) throw new Error('沒有在重播劇本');
      const replay = prepareFrame(img);
      for (const spec of pending) {
        const r = compareElement(video, replay, spec);
        // 同一秒沒對上的元素一定有計分（至少一邊有），換個時間對上了仍算這一項
        if (dt === 0) best.set(spec.id, r);
        else if (r.ok) best.set(spec.id, { ...r, counted: true, dt });
      }
    }
    const items = this.specs.map((s) => /** @type {TimedResult} */ (best.get(s.id))).filter((r) => r.counted);
    const failures = items.filter((r) => !r.ok);
    const passed = items.length - failures.length;
    return { t, counted: items.length, passed, score: items.length ? passed / items.length : 1, items, failures };
  }

  /**
   * 瀏覽器在第 t 秒顯示的那一格的開始時刻（第 floor(t × fps) 格 = 那個數 / fps 秒）。
   * @param {number} t
   */
  frameStart(t) {
    return this.fps ? Math.floor(t * this.fps + 1e-6) / this.fps : round3(t);
  }

  /**
   * 從 from 到 to 每 step 秒比一次，回傳摘要（完整結果留在 this.last）。
   * skip：不比的時段 [起, 迄]（牌桌整個被蓋住的時候，例如戰況面板：面板上是名字、稱號、頭像，原創不比），
   * 落在裡面的取樣時間記在 this.skipped。
   * @param {{from: number, to: number, step?: number, tolerance?: number, skip?: ReadonlyArray<readonly [number, number]>, onSample?: (s: Sample) => void}} options
   */
  async run({ from, to, step = 0.5, tolerance = 0.1, skip = [], onSample }) {
    /** @type {Sample[]} */
    const samples = [];
    /** @type {number[]} */
    const skipped = [];
    const n = Math.floor((to - from) / step + 1e-9);
    for (let i = 0; i <= n; i++) {
      const t = round3(from + i * step);
      if (skip.some(([a, b]) => t >= a && t <= b)) {
        skipped.push(t);
        continue;
      }
      const s = await this.at(t, { tolerance });
      samples.push(s);
      onSample?.(s);
    }
    this.last = samples;
    this.skipped = skipped;
    return summarize(samples, { skipped });
  }
}

/**
 * 多個時間點的摘要：平均、最低、沒到門檻的時間點與每個元素錯了幾次。
 * @param {readonly Sample[]} samples
 * @param {{target?: number, skipped?: readonly number[]}} [options] target：每個時間點要到的分數；skipped：跳過不比的時間點（照抄進摘要）
 */
export function summarize(samples, { target = 0.98, skipped = [] } = {}) {
  const scores = samples.map((s) => s.score);
  /** @type {Record<string, number>} */
  const byElement = {};
  for (const s of samples) for (const f of s.failures) byElement[`${f.id}:${f.reason}`] = (byElement[`${f.id}:${f.reason}`] ?? 0) + 1;
  const below = samples.filter((s) => s.score < target);
  return {
    samples: samples.length,
    average: round3(scores.reduce((a, b) => a + b, 0) / Math.max(1, scores.length)),
    min: round3(Math.min(...scores, 1)),
    target,
    passing: samples.length - below.length,
    skipped: [...skipped],
    below: below.map((s) => ({ t: s.t, score: round3(s.score), failures: s.failures.map(describe) })),
    byElement: Object.fromEntries(Object.entries(byElement).sort((a, b) => b[1] - a[1])),
  };
}

/** 一個錯誤的短說明，例如 hand.03:unlike(0.41/0.52) @param {TimedResult} f */
export function describe(f) {
  const detail = f.reason === 'unlike' ? `(${f.ncc}/${f.coarse})`
    : f.reason === 'shift' ? `(${f.dx},${f.dy})`
      : f.reason === 'level' ? `(${f.levelVideo}/${f.levelReplay})` : '';
  return `${f.id}:${f.reason}${detail}`;
}

/** @param {number} v */
const round3 = (v) => Math.round(v * 1000) / 1000;
