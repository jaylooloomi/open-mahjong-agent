// @ts-check
/**
 * 節奏控制。邏輯層本身是同步的；有畫面時需要停頓讓人看得懂，無畫面時全速跑。
 * 兩種排程器實作同一個介面，由 DI 依模式注入。
 */

/**
 * @typedef {Object} Clock
 * @property {() => number} now
 * @property {(fn: () => void, ms: number) => unknown} setTimeout
 * @property {(handle: unknown) => void} clearTimeout
 */

/**
 * 停頓種類：
 *   think    電腦出牌前
 *   claim    有人吃碰槓胡之後
 *   deal     開局發牌後
 *   draw     流局後
 *   drawTile 照劇本打牌時，打出後到下一家摸牌（劇本模式才有摸牌這一步）
 * @typedef {'think'|'claim'|'deal'|'draw'|'drawTile'} PaceKind
 */

/**
 * @typedef {Object} Scheduler
 * @property {string} name
 * @property {boolean} realtime                 是否真的停頓（人類計時、結算倒數只在 realtime 時啟用）
 * @property {(kind: PaceKind, signal?: AbortSignal, ms?: number|null) => Promise<void>} pace  ms：這一次停多久（1 倍速毫秒，照劇本打時用劇本的間隔），沒給照種類
 * @property {(speed: number) => void} [setSpeed]
 * @property {() => number} [getSpeed]
 */

/** @type {Clock} */
export const systemClock = {
  now: () => (globalThis.performance?.now?.() ?? Date.now()),
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(/** @type {any} */ (handle)),
};

/**
 * 讓出執行緒一次（巨集任務），避免長時間模擬卡住瀏覽器或 Node 的 I/O。
 * @returns {Promise<void>}
 */
export function yieldToEventLoop() {
  const g = /** @type {any} */ (globalThis);
  if (typeof g.setImmediate === 'function') return new Promise((resolve) => g.setImmediate(resolve));
  if (typeof g.MessageChannel === 'function') {
    return new Promise((resolve) => {
      const channel = new g.MessageChannel();
      channel.port1.onmessage = () => { channel.port1.close(); resolve(undefined); };
      channel.port2.postMessage(0);
    });
  }
  return new Promise((resolve) => globalThis.setTimeout(resolve, 0));
}

/**
 * 可中斷的等待：時間到或 signal 中止時 resolve（不會 reject）。
 * @param {Clock} clock @param {number} ms @param {AbortSignal} [signal]
 * @returns {Promise<void>}
 */
export function sleep(clock, ms, signal) {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clock.clearTimeout(handle);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const handle = clock.setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

/** 無畫面：不停頓，每隔一段時間讓出一次執行緒。 */
export class ImmediateScheduler {
  /** @param {{clock?: Clock, sliceMs?: number}} [options] */
  constructor({ clock = systemClock, sliceMs = 12 } = {}) {
    this.name = 'immediate';
    this.realtime = false;
    this.clock = clock;
    this.sliceMs = sliceMs;
    this.sliceStart = clock.now();
  }

  /** @param {PaceKind} _kind @param {AbortSignal} [_signal] @param {number|null} [_ms] */
  async pace(_kind, _signal, _ms) {
    const now = this.clock.now();
    if (now - this.sliceStart < this.sliceMs) return;
    await yieldToEventLoop();
    this.sliceStart = this.clock.now();
  }
}

/** 停頓毫秒數（1 倍速） */
export const DEFAULT_PACE_MS = Object.freeze({ think: 650, claim: 450, deal: 700, draw: 600, drawTile: 300 });

/** 有畫面：依速度倍率停頓。 */
export class RealtimeScheduler {
  /** @param {{clock?: Clock, speed?: number, paceMs?: Partial<Record<PaceKind, number>>}} [options] */
  constructor({ clock = systemClock, speed = 1, paceMs = {} } = {}) {
    this.name = 'realtime';
    this.realtime = true;
    this.clock = clock;
    this.speed = speed;
    this.paceMs = { ...DEFAULT_PACE_MS, ...paceMs };
  }

  /** @param {number} speed */
  setSpeed(speed) {
    if (!(speed > 0)) throw new RangeError('速度必須大於 0');
    this.speed = speed;
  }

  getSpeed() { return this.speed; }

  /** @param {PaceKind} kind @param {AbortSignal} [signal] @param {number|null} [ms] */
  pace(kind, signal, ms = null) {
    return sleep(this.clock, Math.round((ms ?? this.paceMs[kind] ?? 0) / this.speed), signal);
  }
}

/**
 * 暫停閘門：暫停時 wait() 會卡住，resume() 或 step() 放行。
 */
export class Gate {
  constructor() {
    this.paused = false;
    /** @type {Array<() => void>} */
    this.waiters = [];
  }

  /** @param {AbortSignal} [signal] @returns {Promise<void>} */
  wait(signal) {
    if (!this.paused || signal?.aborted) return Promise.resolve();
    return new Promise((resolve) => {
      const release = () => {
        signal?.removeEventListener('abort', release);
        const i = this.waiters.indexOf(release);
        if (i >= 0) this.waiters.splice(i, 1);
        resolve();
      };
      this.waiters.push(release);
      signal?.addEventListener('abort', release, { once: true });
    });
  }

  pause() { this.paused = true; }

  resume() {
    this.paused = false;
    for (const release of this.waiters.splice(0)) release();
  }

  /** 暫停中放行一步 */
  step() {
    const release = this.waiters[0];
    if (release) release();
  }
}
