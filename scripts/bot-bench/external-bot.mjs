// @ts-check
/**
 * 把外部程式包成跟 createBot() 一樣的 { decide(obs, req) }，並記錄出錯、不合法、每次決定花的時間。
 * 出錯或不合法一律走固定退路（view.mjs 的 fallbackAction），不會悄悄換成別的打法。
 */
import { buildView, fallbackAction, toAction } from './view.mjs';

/** @returns {{asked:number, illegal:number, errors:number, restarts:number, ms:number[], samples:any[]}} */
export const newStats = () => ({ asked: 0, illegal: 0, errors: 0, restarts: 0, ms: [], samples: [] });

const MAX_RESTARTS = 20;

export class ExternalBot {
  /**
   * @param {Object} o
   * @param {() => import('./sync-rpc.mjs').SyncRpc} o.start  （重新）啟動外部程式
   * @param {string} [o.name]
   */
  constructor({ start, name = 'external' }) {
    this.name = name;
    this.start = start;
    /** @type {import('./sync-rpc.mjs').SyncRpc|null} */
    this.rpc = null;
    this.seed = 0;
    this.fresh = true;
    this.stats = newStats();
    this.spawned = 0;
  }

  /** 新的一局：清掉上一局的記憶；亂數種子只由局號與座位決定（可重現） @param {number} seed */
  newHand(seed) {
    this.seed = seed;
    this.fresh = true;
  }

  /** @param {any} msg */
  call(msg) {
    if (!this.rpc?.alive()) {
      if (this.spawned > MAX_RESTARTS) throw new Error('外部程式一直掛掉');
      if (this.spawned++) this.stats.restarts++;
      this.rpc = this.start();
      this.fresh = true;
    }
    const rpc = /** @type {import('./sync-rpc.mjs').SyncRpc} */ (this.rpc);
    if (this.fresh) {
      rpc.call({ op: 'new', seed: this.seed });
      this.fresh = false;
    }
    return rpc.call(msg);
  }

  /** @param {any} obs @param {import('../../src/core/contracts.js').DecisionRequest} req */
  decide(obs, req) {
    // 只有一種選擇（宣告聽牌後只能打剛摸的牌）：不用問，也不算進時間與不合法比例
    if (req.options.length === 1) return req.options[0];
    const st = this.stats;
    const view = buildView(obs, req);
    const t0 = performance.now();
    let res;
    try {
      st.asked++;
      res = this.call({ op: 'act', view });
      if (res?.error) throw new Error(res.error);
    } catch (error) {
      if (this.spawned > MAX_RESTARTS) throw error;
      st.errors++;
      this.note('error', view, error instanceof Error ? error.message : String(error));
      return fallbackAction(req, obs);
    } finally {
      st.ms.push(Math.round((performance.now() - t0) * 10) / 10);
    }
    const action = toAction(res, req, obs);
    if (action) return action;
    st.illegal++;
    this.note('illegal', view, res);
    return fallbackAction(req, obs);
  }

  /** @param {string} why @param {any} view @param {any} detail */
  note(why, view, detail) {
    if (this.stats.samples.length < 3) this.stats.samples.push({ why, detail, view });
  }

  close() { this.rpc?.close(); }
}
