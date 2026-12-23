// @ts-check
/**
 * 同步 RPC：主執行緒可以「同步」呼叫一個常駐的外部程序（例如 Docker 容器裡的 Python），
 * 因為 deal-lab／bot-eval 的牌局迴圈是同步的，電腦的 decide 必須立刻回傳。
 *
 * 做法：背景 worker 執行緒負責與子程序的 stdin／stdout 通訊（JSON 一行一筆）；
 * 主執行緒送出請求後用 Atomics.wait 停住，等 worker 把回應寫進共享記憶體再喚醒。
 *
 * 不會永遠卡住：子程序啟動失敗、結束、寫入失敗都會立刻變成錯誤；完全沒回應則逾時，
 * 逾時後子程序強制結束、這條連線作廢（避免下一筆收到上一筆遲來的回應）。
 * 子程序只拿得到白名單裡的環境變數（childEnv），不會看到 token 之類的內容。
 */
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';

const WORKER = fileURLToPath(new URL('./sync-rpc-worker.mjs', import.meta.url));
const PAYLOAD_BYTES = 1 << 20;
const ERROR = 2;

/** 可以傳給外部程式的環境變數（大小寫不分；SystemRoot 是 Windows 啟動程式必要的） */
const ENV_ALLOW = new Set(['PATH', 'LANG', 'LANGUAGE', 'LC_ALL', 'LC_CTYPE', 'TZ', 'SYSTEMROOT']);

/** @param {Record<string, string|undefined>} source @param {Record<string,string>} [extra] 明確指定要多給的 */
export function childEnv(source, extra = {}) {
  /** @type {Record<string,string>} */
  const env = {};
  for (const [key, value] of Object.entries(source)) if (value !== undefined && ENV_ALLOW.has(key.toUpperCase())) env[key] = value;
  return { ...env, ...extra };
}

/**
 * @typedef {Object} SyncRpc
 * @property {(msg: object) => any} call  同步送出一筆 JSON 並等待回應（一行 JSON）；失敗丟錯
 * @property {() => void} close
 * @property {() => boolean} alive  false：這條連線不能再用，要重開
 */

/**
 * @param {{ command: string, args?: string[], env?: Record<string,string>, cwd?: string, timeoutMs?: number, startTimeoutMs?: number }} spec
 * @returns {SyncRpc}
 */
export function startSyncRpc({ command, args = [], env = {}, cwd, timeoutMs = 60_000, startTimeoutMs = 120_000 }) {
  const sab = new SharedArrayBuffer(8 + PAYLOAD_BYTES);
  const ctrl = new Int32Array(sab, 0, 2);
  const payload = new Uint8Array(sab, 8);
  // env 也限制 worker 自己：worker 預設會複製整份 process.env
  const worker = new Worker(WORKER, { workerData: { command, args, cwd, env: childEnv(process.env, env), sab }, env: {} });
  worker.on('error', () => { fatal ??= '通訊執行緒出錯'; });
  worker.unref();
  /** @type {string|null} */
  let fatal = null;

  /** @param {boolean} kill */
  const shut = (kill) => worker.postMessage({ type: 'close', kill });

  /** @param {object} msg @param {number} limit */
  const send = (msg, limit) => {
    if (fatal) throw new Error(`外部程序錯誤：${fatal}`);
    Atomics.store(ctrl, 0, 0);
    worker.postMessage({ type: 'req', line: JSON.stringify(msg) });
    if (Atomics.wait(ctrl, 0, 0, limit) === 'timed-out') {
      fatal = `超過 ${limit} 毫秒沒有回應`;
      shut(true);
      throw new Error(`外部程序錯誤：${fatal}`);
    }
    const text = Buffer.from(payload.slice(0, ctrl[1])).toString('utf8');
    if (Atomics.load(ctrl, 0) === ERROR) {
      fatal = text || 'unknown';
      throw new Error(`外部程序錯誤：${fatal}`);
    }
    try {
      return JSON.parse(text);
    } catch {
      fatal = `回應不是 JSON：${text.slice(0, 200)}`;
      shut(true);
      throw new Error(`外部程序錯誤：${fatal}`);
    }
  };

  const ready = send({ op: 'ping' }, startTimeoutMs);
  if (!ready?.ok) {
    shut(true);
    throw new Error(`外部程序沒有就緒：${JSON.stringify(ready)}`);
  }
  return {
    call: (msg) => send(msg, timeoutMs),
    close: () => { fatal ??= '已關閉'; shut(false); },
    alive: () => fatal === null,
  };
}
