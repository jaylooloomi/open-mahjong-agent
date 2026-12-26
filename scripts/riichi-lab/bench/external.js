// 外部策略當成打法：decide(obs, req, match) 和自己的打法同一個用法，實際上問的是一個獨立程序。
// 通訊協定見 README.md。不合法、當掉、超時都記下來，不會默默換人打。
import { MessageChannel, Worker, receiveMessageOnPort } from 'node:worker_threads';
import { Feed, possibleActions, toAction } from './mjai.js';

/** 只給外部程式這幾個環境變數；其他的（可能有金鑰）不給 */
const KEEP = ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'TEMP', 'TMP', 'TMPDIR', 'HOME', 'USERPROFILE', 'LANG', 'LD_LIBRARY_PATH'];
const cleanEnv = (extra = {}) => ({ ...Object.fromEntries(KEEP.filter((k) => process.env[k] !== undefined).map((k) => [k, process.env[k]])), ...extra });

export const blankFaults = () => ({ illegal: 0, timeout: 0, crash: 0, error: 0, fill: {} });

/** 一個常駐的外部程序，同步問答 */
export class Pipe {
  constructor({ command, args = [], cwd = undefined, env = {} }) {
    const { port1, port2 } = new MessageChannel(), signal = new SharedArrayBuffer(4);
    this.port = port1; this.flag = new Int32Array(signal); this.queue = [];
    this.worker = new Worker(new URL('./pipe-worker.js', import.meta.url), { workerData: { port: port2, signal, command, args, cwd, env: cleanEnv(env) }, transferList: [port2] });
    this.worker.unref(); this.port.unref();
  }
  write(text) { this.port.postMessage({ write: text }); }
  restart() { this.port.postMessage({ start: true }); this.queue = []; }
  /** 下一行；超時回傳 null @param {number} ms */
  read(ms) {
    const end = performance.now() + ms;
    for (;;) {
      const seen = Atomics.load(this.flag, 0), got = receiveMessageOnPort(this.port);
      if (got) return got.message;
      const left = end - performance.now();
      if (left <= 0) return null;
      Atomics.wait(this.flag, 0, seen, left);
    }
  }
  close() {
    this.worker.ref();
    return new Promise((ok) => {
      const timer = setTimeout(() => this.worker.terminate(), 2000);
      this.worker.once('exit', () => { clearTimeout(timer); ok(undefined); });
      this.port.postMessage({ close: true });
    });
  }
}

export class ExternalBot {
  /** @param {{name:string, command:string, args?:string[], cwd?:string, env?:object, timeout?:number, firstTimeout?:number, onFault?:(f:any)=>void}} o */
  constructor(o) {
    this.name = o.name; this.pipe = new Pipe(o);
    this.timeout = o.timeout ?? 10000;            // 每次決定最多等多久
    this.firstTimeout = o.firstTimeout ?? 60000;  // 剛啟動時可能要載入東西
    this.onFault = o.onFault ?? null;
    this.faults = blankFaults(); this.feed = null; this.log = []; this.seq = 0; this.fresh = true;
  }

  /** 新的一場之前叫一次；同一個程序可以一直用 */
  reset() { this.feed = null; this.log = []; }

  send(events) {
    for (const e of events) this.log.push(e);
    if (events.length) this.pipe.write(events.map((e) => `${JSON.stringify(e)}\n`).join(''));
  }

  fault(kind, detail, hand, req) {
    this.faults[kind]++;
    this.onFault?.({ kind, detail, seat: req.seat, seed: hand.seed, request: possibleActions(hand, req), log: this.log.slice() });
    // 程序的狀態已經不能信任：重開一個，把這一場到目前為止的事件重放一次
    if (kind === 'crash' || kind === 'timeout') { this.pipe.restart(); this.fresh = true; if (this.log.length) this.pipe.write(this.log.map((e) => `${JSON.stringify(e)}\n`).join('')); }
    return null;
  }

  /** 問一次，等到對應的回答 @returns {any|null} */
  ask(hand, req, possible) {
    const seq = ++this.seq, limit = this.fresh ? this.firstTimeout : this.timeout, end = performance.now() + limit;
    this.pipe.write(`${JSON.stringify({ type: 'request_action', seq, possible_actions: possible })}\n`);
    for (;;) {
      const got = this.pipe.read(Math.max(0, end - performance.now()));
      if (!got) return this.fault('timeout', `超過 ${limit} 毫秒`, hand, req);
      if (got.dead) return this.fault('crash', got.dead, hand, req);
      let reply;
      try { reply = JSON.parse(got.line); } catch { return this.fault('illegal', `不是 JSON：${got.line.slice(0, 200)}`, hand, req); }
      if (reply.seq !== seq) { if (typeof reply.seq === 'number' && reply.seq < seq) continue; return this.fault('illegal', `seq 不對：${got.line.slice(0, 200)}`, hand, req); }
      this.fresh = false;
      if (reply.type === 'error') return this.fault('error', String(reply.message ?? ''), hand, req);
      if (reply.fill) this.faults.fill[reply.fill] = (this.faults.fill[reply.fill] ?? 0) + 1;
      return reply;
    }
  }

  decide(obs, req, match) {
    void obs; // 只走 Feed，不用引擎的觀察
    const { hand } = match;
    this.feed ??= new Feed(req.seat);
    this.send(this.feed.take(match));
    const possible = possibleActions(hand, req), reply = this.ask(hand, req, possible);
    if (!reply) return this.neutral(hand, req);
    if (reply.type === 'reach') {
      const reach = possible.find((a) => a.type === 'reach');
      if (!reach) { this.fault('illegal', `不能立直：${JSON.stringify(reply)}`, hand, req); return this.neutral(hand, req); }
      this.send([{ type: 'reach', actor: req.seat }]);
      this.feed.markReach();
      const cut = this.ask(hand, req, reach.candidates.map((c) => ({ type: 'dahai', actor: req.seat, ...c })));
      const action = cut && toAction(hand, req, cut, true);
      if (action) return action;
      if (cut) this.fault('illegal', `立直後打的牌不對：${JSON.stringify(cut)}`, hand, req);
      // 已經喊了立直，只能替它挑一張宣言牌：摸切優先，不然第一張
      const ready = req.options.filter((o) => o.ready);
      return ready.find((o) => o.tile === hand.players[req.seat].drawn) ?? ready[0];
    }
    const action = toAction(hand, req, reply);
    if (action) return action;
    this.fault('illegal', JSON.stringify(reply), hand, req);
    return this.neutral(hand, req);
  }

  /** 出錯時的固定動作（牌局總得繼續）：不吃碰、摸切；每一次都已經計在 faults 裡 */
  neutral(hand, req) {
    if (req.kind !== 'turn') return req.options.find((o) => o.type === 'pass');
    const cuts = req.options.filter((o) => o.type === 'discard' && !o.ready);
    return cuts.find((o) => o.tile === hand.players[req.seat].drawn) ?? cuts[cuts.length - 1];
  }

  close() { return this.pipe.close(); }
}
