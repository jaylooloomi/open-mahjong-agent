// @ts-check
/**
 * 同步 RPC：主執行緒可以「同步」呼叫一個常駐的外部程序（例如 Docker 容器裡的 Python），
 * 因為 deal-lab／bot-eval 的牌局迴圈是同步的，電腦的 decide 必須立刻回傳。
 *
 * 做法：背景 worker 執行緒負責與子程序的 stdin／stdout 通訊（JSON 一行一筆）；
 * 主執行緒送出請求後用 Atomics.wait 停住，等 worker 把回應寫進共享記憶體再喚醒。
 * 只在 Node 主執行緒（非瀏覽器）可用。
 */
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const WORKER = fileURLToPath(new URL('./sync-rpc-worker.mjs', import.meta.url));
const PAYLOAD_BYTES = 4 << 20;
const READY = 1;
const ERROR = 2;

/**
 * @typedef {Object} SyncRpc
 * @property {(msg: object) => any} call  同步送出一筆 JSON 並等待回應（一行 JSON）
 * @property {() => void} close
 */

/**
 * @param {{ command: string, args: string[], env?: Record<string,string>, label?: string }} spec
 * @returns {SyncRpc}
 */
export function startSyncRpc(spec) {
  const sab = new SharedArrayBuffer(8 + PAYLOAD_BYTES);
  const ctrl = new Int32Array(sab, 0, 2);
  const payload = new Uint8Array(sab, 8);
  const worker = new Worker(WORKER, { workerData: { ...spec, sab } });
  // 子程序啟動失敗或 worker 出錯時，把錯誤記下來，下一次 call 直接丟出
  /** @type {string|null} */
  let fatal = null;
  worker.on('error', (err) => { fatal = String(err?.stack ?? err); Atomics.store(ctrl, 0, ERROR); Atomics.notify(ctrl, 0); });
  worker.unref();
  // 等子程序回應「就緒」一行
  const ready = call_raw({ op: 'ping' });
  if (!ready?.ok) throw new Error(`外部程序沒有就緒：${JSON.stringify(ready)}`);
  return { call: call_raw, close: () => { worker.postMessage({ type: 'close' }); } };

  /** @param {object} msg */
  function call_raw(msg) {
    if (fatal) throw new Error(`外部程序錯誤：${fatal}`);
    Atomics.store(ctrl, 0, 0);
    worker.postMessage({ type: 'req', line: JSON.stringify(msg) });
    Atomics.wait(ctrl, 0, 0);
    const status = Atomics.load(ctrl, 0);
    const text = Buffer.from(payload.slice(0, ctrl[1])).toString('utf8');
    if (status === ERROR) throw new Error(`外部程序錯誤：${text || fatal || 'unknown'}`);
    return JSON.parse(text);
  }
}
