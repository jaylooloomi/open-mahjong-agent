// 載入 AlphaJong 的原始碼（在 repo 外，一個字都不改）並給它假的瀏覽器和假的時鐘。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OPS } from './table.js';

const read = (dir, files) => files.map((f) => readFileSync(join(dir, f), 'utf8')).join('\n\n');
/** 和它的 build.py 同樣的檔案、同樣的順序 */
const FILES = ['parameters', 'gui', 'api', 'utils', 'logging', 'yaku', 'ai_offense', 'ai_defense', 'main'].map((f) => `src/${f}.js`);

/** 假時鐘：不真的等，只照時間先後叫；結果和電腦快慢無關 */
class Clock {
  constructor() { this.now = 0; this.list = []; this.id = 0; }
  set = (fn, ms = 0) => { this.list.push({ at: this.now + ms, id: ++this.id, fn }); return this.id; };
  next() {
    if (!this.list.length) return null;
    const t = this.list.reduce((a, b) => (b.at < a.at || (b.at === a.at && b.id < a.id) ? b : a));
    this.list.splice(this.list.indexOf(t), 1); this.now = t.at;
    return t.fn;
  }
}
/** 把已經可以繼續的 async 都跑完 */
const settle = () => new Promise((ok) => { setImmediate(ok); });

/** 什麼都不做的網頁元素（它的按鈕、選單） */
const element = () => ({ style: {}, options: [], appendChild() {}, innerHTML: '', value: '' });
const page = () => ({ createElement: element, createTextNode: element, body: element() });

/** 變數全部關在函式裡：每一場都是全新的一份，等於重新整理網頁 */
export function load(dir, table, log = () => {}) {
  const clock = new Clock(), rooms = { map_: { 0: { room: 0 } }, forEach() {}, get() {} };
  const storage = { alphajongAutorun: 'true', alphajongAIMode: '0' };  // 自動模式
  const world = {
    window: { localStorage: { getItem: (k) => storage[k] ?? null, setItem() {} } },
    document: page(), console: { log }, setTimeout: clock.set, setInterval: () => 0, alert() {},
    location: { reload() { throw new Error('AlphaJong 想重新整理網頁'); } },
    view: { DesktopMgr: { Inst: table.desk, player_link_state: [1, 1, 1, 1] } },
    mjcore: { E_PlayOperation: OPS }, cfg: { desktop: { matchmode: rooms } }, GameMgr: { Inst: { login_loading_end: true }, client_language: 'en' },
    uiscript: { UI_Hanguplogout: { Inst: null }, UI_DesktopInfo: { Inst: { _timecd: { _add: 20, _pre_sec: 25 } } } },  // 時間永遠充足，不會啟動省時模式
    app: { NetAgent: { sendReq2MJ: (channel, name, data) => table.send(channel, name, data) } }, Laya: {}, game: {},
  };
  const tail = '\n;return { main, turn: mainOwnTurn, state: () => ({ strategy, busy: threadIsRunning, timeSave, performance: PERFORMANCE_MODE, playerDiscardSafetyList, riichiTiles }), release() { threadIsRunning = false; } };';
  const script = new Function(...Object.keys(world), `${read(dir, FILES)}${tail}`)(...Object.values(world));
  return new Script(script, clock);
}

class Script {
  constructor(inner, clock) { this.inner = inner; this.clock = clock; }
  state() { return this.inner.state(); }

  /** 讓它的主迴圈跑到「這一次輪到自己」處理完 */
  async run() {
    let over = false, failed = null;
    while (!over) {
      const fn = this.clock.next();
      if (!fn) throw new Error('AlphaJong 停住了，沒有下一步');
      const p = fn();
      // 只有 mainOwnTurn 會回傳 Promise；它裡面還會睡，所以不能在這裡等，要繼續推時鐘
      if (fn === this.inner.turn) p.then(() => { over = true; }, (e) => { over = true; failed = e; });
      await settle();
    }
    if (failed) { this.inner.release(); this.clock.list = []; this.clock.set(this.inner.main, 1000); throw failed; }
  }
}

/** 它自己的測試環境（test/test_api.js）：由除錯字串擺出場面，直接問它要切哪張；給 call 就改問要不要吃碰，回答 [動作, 第幾種吃法] 或 null。用來對照轉接有沒有接錯 */
export async function askTestHarness(dir, debugString, { performance = 3, over = '', track = null, call = null } = {}) {
  const clock = new Clock(), files = ['src/parameters.js', 'src/gui.js', 'test/test_api.js', 'src/utils.js', 'src/logging.js', 'src/yaku.js', 'src/ai_offense.js', 'src/ai_defense.js', 'src/main.js', 'test/test_utils.js'];
  const vars = 'var DEBUG = true, testCallTile = {}, testPlayerRiichi = [0, 0, 0, 0], testPlayerHand = [13, 13, 13, 13];\n';
  const tail = `\n${over}\n;return async (text, performance, track, call) => { resetGlobals(); PERFORMANCE_MODE = performance; readDebugString(text); seatWind = Number(seatWind); roundWind = Number(roundWind); tilesLeft = Number(tilesLeft); initialDiscardedTilesSafety(); if (track) { riichiTiles = track.riichiTiles; playerDiscardSafetyList = track.pushing; strategy = track.strategy; discards.forEach((l, p) => l.forEach((t, i) => { t.numberOfPlayerHandChanges = track.changes[p][i]; })); } updateAvailableTiles(); determineStrategy(); if (!call) return discard(); let made = null; makeCallWithOption = (op, i) => { made = [op, i]; }; testCallTile = getTileFromString(call.tile); for (const { type, combination } of call.ops) { if (!made) await callTriple(combination, type); } return made; };`;
  const body = element(); Object.defineProperty(body, 'innerHTML', { get: () => '', set() {} });
  const ask = new Function('window', 'document', 'setTimeout', `${vars}${read(dir, files)}${tail}`)({ localStorage: { getItem: () => null, setItem() {} } }, { ...page(), body }, clock.set);
  let out; const p = ask(debugString, performance, track, call).then((t) => { out = t; });
  while (out === undefined) { await Promise.race([p, settle()]); clock.next()?.(); }
  return out;
}
