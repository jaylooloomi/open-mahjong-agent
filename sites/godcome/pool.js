// @ts-check
/** 執行緒池：手牌分給好幾條執行緒一起比；慢的欄位各自在背景讀，不擋住出牌。 */
import { Worker } from 'node:worker_threads';
import { DIM, classify } from '../../src/vision/tiles.js';
import { SLOW, makeContext } from './readers/index.js';

/** @typedef {import('../../src/vision/color.js').Image} Image */
/** @typedef {import('../../src/vision/tiles.js').Match} Match */
/** @typedef {import('./readers/index.js').SlowField} SlowField */

/** 一群執行緒，工作排隊，誰閒著誰做 @param {number} size @param {string|null} cacheDir */
async function team(size, cacheDir) {
  /** @typedef {{job:object, transfer:ArrayBuffer[], ok:(v:any) => void, fail:(e:Error) => void}} Task */
  /** @type {Task[]} */
  const queue = [];
  /** @type {Map<number, {task:Task, worker:Worker}>} */
  const running = new Map();
  /** @type {Set<Worker>} */
  const workers = new Set();
  /** @type {Worker[]} */
  const idle = [];
  let seq = 0, closed = false;
  const next = () => {
    while (idle.length && queue.length) {
      const worker = /** @type {Worker} */ (idle.pop()), task = /** @type {Task} */ (queue.shift()), id = ++seq;
      running.set(id, { task, worker });
      worker.postMessage({ id, job: task.job }, task.transfer);
    }
  };
  const start = () => new Promise((/** @type {(v:void) => void} */ ok, fail) => {
    const w = new Worker(new URL('./worker.js', import.meta.url), { workerData: { cacheDir } });
    let ready = false;
    workers.add(w);
    w.on('message', (m) => {
      if (m.ready) { ready = true; ok(); } else {
        const r = running.get(m.id);
        running.delete(m.id);
        if (m.error) r?.task.fail(new Error(m.error)); else r?.task.ok(m.value);
      }
      idle.push(w);
      next();
    });
    // 執行緒掛掉：手上的工作算失敗，再開一條補上（一開始就起不來的不重開，免得一直重來）
    w.on('error', (e) => {
      fail(e);
      for (const [id, r] of running) if (r.worker === w) { running.delete(id); r.task.fail(e instanceof Error ? e : new Error(String(e))); }
      workers.delete(w);
      if (ready && !closed) start().catch(() => {});
    });
  });
  await Promise.all(Array.from({ length: size }, start));
  return {
    size,
    run: (/** @type {object} */ job, /** @type {ArrayBuffer[]} */ transfer = []) => new Promise((/** @type {(v:any) => void} */ ok, fail) => { queue.push({ job, transfer, ok, fail }); next(); }),
    async close() { closed = true; await Promise.all([...workers].map((w) => w.terminate())); },
  };
}

/**
 * @param {{cacheDir?: string|null, compare?: number, fields?: number}} [o] compare：比手牌的執行緒數；fields：讀慢欄位的執行緒數
 */
export async function openPool({ cacheDir = null, compare = 6, fields = 5 } = {}) {
  const [hands, slow] = await Promise.all([team(compare, cacheDir), team(fields, cacheDir)]);
  /**
   * 截圖複製一份給各執行緒共用。同一張只複製一次；都讀完就收回來給下一張用：
   * 每張都開新的話，執行緒很久才回收一次，一小時會佔到 6 GB。
   * @type {WeakMap<Image, {data:SharedArrayBuffer, jobs:number}>}
   */
  const shared = new WeakMap();
  /** @type {SharedArrayBuffer[]} */
  const spare = [];
  const share = (/** @type {Image} */ im) => {
    let s = shared.get(im);
    if (!s) {
      const i = spare.findIndex((b) => b.byteLength === im.data.length), data = i >= 0 ? spare.splice(i, 1)[0] : new SharedArrayBuffer(im.data.length);
      new Uint8Array(data).set(im.data);
      shared.set(im, s = { data, jobs: 0 });
    }
    return s;
  };
  return {
    /** 每個向量最像哪張牌（結果跟自己算完全一樣） @param {Float32Array[]} vs @returns {Promise<Match[]>} */
    async compare(vs) {
      const per = Math.max(1, Math.ceil(vs.length / hands.size));
      const parts = [];
      for (let i = 0; i < vs.length; i += per) {
        const part = vs.slice(i, i + per), all = new Float32Array(part.length * DIM);
        part.forEach((v, j) => all.set(v, j * DIM));
        parts.push(hands.run({ vectors: all.buffer }, [all.buffer]));
      }
      return (await Promise.all(parts)).flat();
    },
    /** 在背景讀一個欄位 @param {SlowField} field @param {Image} im @returns {Promise<any>} */
    async field(field, im) {
      const s = share(im);
      s.jobs++;
      try { return await slow.run({ field, width: im.width, height: im.height, data: s.data }); } finally {
        // 視窗大小變過，舊大小的用不到了：最多留幾塊
        if (--s.jobs === 0) { shared.delete(im); spare.unshift(s.data); spare.length = Math.min(spare.length, fields); }
      }
    },
    close: () => Promise.all([hands.close(), slow.close()]).then(() => {}),
  };
}
/** @typedef {Awaited<ReturnType<typeof openPool>>} Pool */

/** 不開執行緒，直接在這裡算（測試、量速度用） @param {string|null} cacheDir @returns {Pool} */
export function openInline(cacheDir) {
  const context = makeContext(cacheDir);
  return {
    compare: async (vs) => vs.map((v) => classify(context.tiles, v)),
    field: async (field, im) => SLOW[field](context, im),
    close: async () => {},
  };
}
