// @ts-check
/** 背景執行緒：比一批牌面（手牌平行讀），或讀一個比較慢的欄位（副露、牌河）。 */
import { parentPort, workerData } from 'node:worker_threads';
import { DIM, classify } from '../../src/vision/tiles.js';
import { SLOW, makeContext } from './readers/index.js';

const context = makeContext(workerData.cacheDir);
void context.tiles;
const port = /** @type {import('node:worker_threads').MessagePort} */ (parentPort);

/** @param {{vectors:ArrayBuffer} | {field:import('./readers/index.js').SlowField, width:number, height:number, data:SharedArrayBuffer}} job */
function run(job) {
  if ('vectors' in job) {
    const all = new Float32Array(job.vectors);
    return Array.from({ length: all.length / DIM }, (_, i) => classify(context.tiles, all.subarray(i * DIM, (i + 1) * DIM)));
  }
  return SLOW[job.field](context, { width: job.width, height: job.height, data: new Uint8Array(job.data) });
}

port.on('message', ({ id, job }) => {
  try { port.postMessage({ id, value: run(job) }); } catch (e) { port.postMessage({ id, error: String(/** @type {any} */ (e)?.stack ?? e) }); }
});
port.postMessage({ ready: true });
