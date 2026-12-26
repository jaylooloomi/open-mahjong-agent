// @ts-check
/**
 * 主控：截圖 → 讀 → 記憶 → 現在是什麼情況 → 決定 → 找位置 → 點擊 → 確認。
 * 不知道是哪個網站：看畫面、找位置都交給轉接層。時間、截圖、點擊、紀錄全部由 io 傳入，所以能離線重播。
 */
import { asksOf, commit, verdict } from './confirm.js';
import { DETAILS, decide, rowsKey, scrolled } from './decide.js';
import { labelOf } from './describe.js';
import { createMemory, lastPlayed, newHand, newTenpai, observe, seeMelds, syncReady, touched } from './memory.js';
import { phaseOf, promptOf } from './phase.js';
import { apply as neverPay } from './policies/g12-never-pay.js';
import { withRetry } from './policies/g13-capture-retry.js';
import { liveGame } from './games.js';
import { rulesOf } from './site-rules.js';
import { id as G15, apply as cancelFirst } from './policies/g15-cancel-auto.js';
import { litButton, seen, SURE } from './table-state.js';
import { fresh, viewKey, viewOf } from './view.js';

/** @typedef {import('../vision/color.js').Image} Image */
/** @typedef {import('./table-state.js').TableState} TableState */
/** @typedef {import('./table-state.js').Field} Field */
/** @typedef {import('./table-state.js').Intent} Intent */
/** @typedef {import('./table-state.js').Click} Click */
/** @typedef {import('./memory.js').Pending} Pending */
/** @typedef {import('./phase.js').Phase} Phase */
/** @typedef {import('./view.js').View} View */
/** @typedef {{t:string, at:number, hand:number, [key:string]:any}} Entry  一行紀錄 */
/**
 * @typedef {Object} Io
 * @property {() => Promise<Image>} capture
 * @property {(x:number, y:number) => Promise<void>} click
 * @property {() => Promise<boolean>} [reload]  重新整理遊戲網頁（會回到大廳，還在打的牌局會接回去）；做不到回 false
 * @property {(x:number, y:number, notches:number) => Promise<void>} [wheel]  在這裡轉滾輪（負的往下）；沒有就不會捲選桌清單
 * @property {() => number} now
 * @property {(ms:number) => Promise<void>} sleep
 * @property {() => boolean} enabled                                     現在可不可以真的點（不行就只顯示建議）
 * @property {(entry:Entry) => void} record
 * @property {(text:string, box:Click['box']|null) => void} [show]       提示框
 * @property {() => void} [hide]
 * @property {(name:string, im:Image) => void} [snapshot]               存截圖，之後拿來查問題
 */
/** @typedef {{stakes?:import('./table-state.js').StakesRule, once?:boolean, minCoins?:number, readyMin?:number, style?:string, syncMelds?:boolean, untilBroke?:boolean}} Options  once：只打一桌；untilBroke：沒有打得起的桌就結束，不留在選桌頁等；readyMin：聽的牌剩幾張以上才按聽；syncMelds：副露讀完才往下走（重播用） */

/** 每張截圖都要讀的；手牌比較慢，要搶時間的時候不讀 @type {readonly Field[]} */
const BASE = ['buttons', 'wall', 'coins', 'ready', 'stakes'];
/** 一次看完整張牌桌的網站（defaults.watch）：每張截圖連這些也讀 @type {readonly Field[]} */
const TABLE = ['rivers', 'flowers', 'lastDiscard', 'roundWind', 'seatWind', 'dealer', 'melds0', 'melds1', 'melds2', 'melds3'];
/** 在背景讀的（副露；看不到剩餘張數時的牌河）最快多久讀一次 */
const EVERY = 500;
/** 決定前讀牌河（平常約 0.1 秒）、桌上別的資料，最多等多久：太久就用記得的 */
const RIVER_WAIT = 400, DETAIL_WAIT = 1000;
/** 喊出來的大字最多蓋住牌這麼久 */
const SHOUT_WAIT = 1500;
/** 沒做成的動作，同一個畫面這麼久之內不再試；輪到自己時限只有約 9 秒，等短一點 */
const SKIP = 5000, SKIP_TURN = 1500;
/** 同一個畫面連續這麼多次沒做成（每次都已經重按過）：不再按，等畫面變了再說 */
const HOPELESS = 3;
/** 牌桌外同一個畫面按了這麼多次都沒有變：改成很久才再試一次，並提醒 */
const OFF_TRIES = 5, OFF_SLOW = 30000;
/** 沒做成最多再按幾次 */
const RETRIES = 2;
/** 畫面一直停不下來（剩餘張數疑似變多、手牌一張一張截圖認得不一樣）：最多等這麼久就照看到的做。報聽後摸牌的動畫約 3 秒，動畫中可能認成別張 */
const RESTLESS = 1000, FLICKER = 3500;
/** 輪到自己這麼久還沒動作：存截圖 */
const STUCK = 6000;
/** 認不得的畫面多久存一次截圖 */
const UNKNOWN_EVERY = 60000;
/** 看不出聽鈕按成了沒：這麼久還沒看到自己頭上的「聽」就當作沒報成 */
const DOUBT = 12000;

const OFF_TABLE = new Set(['lobby', 'pick', 'result', 'matchEnd', 'popup', 'unknown']);
/** 看到這些畫面，剛才那一局一定結束了（彈窗、認不得的畫面可能只是蓋在牌桌上） */
const LEFT_TABLE = new Set(['lobby', 'pick', 'matchEnd']);
/** 單桌結算等寄幣的時間上限，包含返回、關廣告和截圖重試 */
const SETTLE_WAIT = 15000;
/** 做成了手牌會變少的動作 */
const TAKES = new Set(['chow', 'pong', 'kong', 'concealedKong', 'addedKong']);
/** 自己的回合槓：槓完會補一張 */
const KONGS = new Set(['concealedKong', 'addedKong']);
/** 槓完看不到結果：之後這麼久都去看自己的副露（平常手上沒有副露就不讀，省時間） */
const KONG_LOOK = 10000;
/** 問要不要吃碰時等的事（memory.waits 的名稱） */
const ASKED = ['unlit', 'kongOnly', 'details'];
/** 一直沒有打得起的桌：看這麼久都一樣才結束（剛結算完，寄幣可能還沒更新） */
const BROKE = 30000;
/** 停在看不懂、關不掉的畫面這麼久：重新整理網頁回大廳（活動頁的花樣教不完）；一直沒坐上桌的話最多幾次 */
const WEDGED = 40000, RELOADS = 5;
/** 沒事做、可以安全停下來的時候 */
const IDLE = new Set([...OFF_TABLE, 'waiting', 'handEnd']);

/** 現在問的是什麼：只看亮著哪些鈕。手牌變暗時每張截圖讀到的可能不一樣，不能算進來；「取消代打」不是在問問題 @param {TableState} s */
const askKey = (s) => JSON.stringify([s.prompt?.value ?? 'none', (s.buttons ?? []).filter((b) => b.lit && b.action !== 'cancelAuto').map((b) => [b.action, b.score >= SURE, b.pressed ?? false])]);
/** 這一局記過東西了沒 @param {import('./memory.js').Memory} m */
const used = (m) => touched(m) || m.wall != null;
/** 摸到的牌看不到：當成看不清楚 @param {View} v @returns {View} */
const blindDraw = (v) => ({ ...v, drawn: '?', state: { ...v.state, drawn: seen('?') } });
/** 記進紀錄的牌面（重播、查問題用） @param {View} v @param {import('./memory.js').Memory} m */
const brief = (v, m) => ({
  hand: v.hand?.join(' ') ?? null, drawn: v.drawn, from: v.source, prompt: v.prompt,
  lit: (v.state.buttons ?? []).filter((b) => b.lit && b.action !== 'pass').map((b) => (b.score >= SURE ? b.action : `${b.action}?`)),
  own: v.own.map((g) => g.join(' ')), melds: m.melds.slice(1).map((gs) => gs.map((g) => g.join(' '))), rivers: m.rivers.map((r) => r.join(' ')), flowers: m.flowers.map((f) => f.join(' ')),
  badges: [...m.badges], wall: m.wall, roundWind: m.roundWind, seatWind: m.seatWind, dealer: m.dealer && [m.dealer.seat, m.dealer.streak], stakes: m.stakes && [m.stakes.base, m.stakes.perTai], coins: m.coins,
});

/**
 * @param {{adapter:import('./table-state.js').SiteAdapter, io:Io, options?:Options, rules?:import('../core/taiwan/rules.js').Rules, brain?:import('./decide.js').Brain}} o  rules：沒寫就照網站的
 */
export function createController({ adapter, io, options = {}, rules = rulesOf(adapter.rules, adapter.game), brain = liveGame(adapter.game).createBrain({ style: options.style, rules, watch: adapter.defaults.watch, readyMin: options.readyMin ?? adapter.defaults.readyMin, foldDraws: adapter.defaults.foldDraws }) }) {
  const game = liveGame(adapter.game), { timing, stableFrames, watch = false } = adapter.defaults, { fast } = timing, memory = createMemory(game.hand);
  const stakes = game.stakes === false ? null : options.stakes ?? { base: rules.base, perTai: rules.perTai }, minCoins = options.minCoins ?? adapter.defaults.minCoins;
  /** 每張截圖要讀的 @type {readonly Field[]} */
  const every = [...BASE, ...(watch ? TABLE : []), ...(game.reads ?? [])];
  /** 整張牌桌連續幾張截圖一樣（watch 才用） */
  let still = { key: '', n: 0 };
  /** 連續幾張截圖一樣 */
  let same = { key: '', n: 0 };
  /** 沒做成的動作：同一個畫面（含剩餘張數）連續幾次、什麼時候可以再試 */
  let skip = { key: '', until: 0, n: 0 };
  /** 牌桌外同一個畫面按了幾次 */
  let off = { key: '', n: 0 };
  /** 「取消代打」連續幾張截圖亮著（seen）、按了幾次還亮著（n）、最近一次什麼時候按的（at）；按了很多次都沒用就先不管它，照常打牌 */
  let auto = { seen: 0, n: 0, at: -Infinity, until: 0 };
  /** 大廳類動作最近一次按的時間 */
  let pressedAt = 0;
  /** 最近一次槓完看不到結果 */
  let kongAt = -Infinity;
  /** 上一次記下的「等」，同樣的理由不重複記 */
  let waited = '';
  /** 只顯示建議時，已經顯示過的畫面 */
  let advised = '';
  /** 輪到自己、還沒動作：從什麼時候開始 @type {{since:number, told:boolean}|null} */
  let stuck = null;
  let unknownAt = -UNKNOWN_EVERY, phase = /** @type {Phase} */ ('unknown');
  /** 每家副露、牌河（最後一個）：上次開始讀的時間、還在不在讀 */
  const reading = [0, 1, 2, 3, 4].map(() => ({ at: -EVERY, busy: false }));
  /** 牌河上一次讀到就已經少很多（連續兩次才信）；決定前的那次還在讀 */
  let fewer = false, riverBusy = false;
  /** 哪一項讀不到、為什麼：一直一樣只記一次 @type {Map<string, string>} */
  const trouble = new Map();
  /** 要求停止了沒；停止時截圖一直失敗也要停得下來 */
  let stopping = () => false, blind = false;
  let settleUntil = 0, finished = false, broke = false;
  /** 從什麼時候開始沒有打得起的桌 @type {number|null} */
  let poor = null;
  /** 從什麼時候開始不在牌桌上、寄幣又低於能玩的最低金額 @type {number|null} */
  let short = null;
  /** 從什麼時候開始卡在同一種關不掉的畫面；上次坐上桌之後重新整理了幾次 @type {{since:number|null, n:number}} */
  const wedge = { since: null, n: 0 };
  /** 只比較離桌後連續兩張的讀數，不能用牌桌上的舊數字湊第二張 @type {number|null} */
  let previousBalance = null;
  const sent = new Set();

  const record = (/** @type {string} */ t, /** @type {object} */ rest) => io.record({ t, at: io.now(), hand: memory.hand, ...rest });
  const note = (/** @type {string} */ text) => record('note', { text });

  /** 在背景讀一項，不擋住出牌 @param {number} slot @param {number} now @param {string} what @param {() => Promise<void>} job */
  async function background(slot, now, what, job) {
    const r = reading[slot];
    if (r.busy || now - r.at < EVERY) return;
    r.busy = true;
    r.at = now;
    try { await job(); } catch (e) { note(`讀${what}出錯：${/** @type {Error} */ (e).message}`); } finally { r.busy = false; }
  }

  /** 副露 @param {Image} im @param {number} now @param {number|null} own 自己有幾組 */
  const readMelds = (im, now, own) => Promise.all([1, 2, 3, ...(own ? [0] : [])].map((seat) => background(seat, now, `副露（座位 ${seat}）`, async () => {
    const hand = memory.hand, got = (await adapter.read(im, [/** @type {Field} */ (`melds${seat}`)])).melds?.[seat]?.value;
    // 讀完時已經換局：這是上一局的，丟掉
    if (got && hand === memory.hand) seeMelds(memory, seat, got.map((g) => g.tiles), now);
  })));

  /**
   * 等讀取的結果，最多等 ms 毫秒：失敗、太久都回 null，記一筆，用記得的繼續。
   * @template T @param {string} what @param {Promise<T>} job @param {number} ms @returns {Promise<T|null>}
   */
  async function soon(what, job, ms) {
    let done = false, why = '太久';
    const safe = job.then((v) => { done = true; why = ''; return v; }, (e) => { done = true; why = `出錯：${/** @type {Error} */ (e).message}`; return null; });
    // 已經讀好的馬上就有，不用排計時
    for (let i = 0; i < 20 && !done; i++) await null;
    const got = done || ms > 0 ? await Promise.race([safe, ...(done ? [] : [io.sleep(ms).then(() => null)])]) : null;
    if (!why) trouble.delete(what); else if (trouble.get(what) !== why) { trouble.set(what, why); note(`讀${what}${why}，先用記得的`); }
    return got;
  }

  const count = (/** @type {string[][]} */ rs) => rs.reduce((sum, r) => sum + r.length, 0);
  /** 決定前讀牌河。讀得慢、決定完才讀到也記下來；這時變少的不算（是比較早的截圖，被蓋住了） @param {Image} im @param {number} at @param {{late:boolean}} o */
  async function lastRivers(im, at, o) {
    const { hand } = memory;
    riverBusy = true;
    try {
      const { screen, rivers, riverCut } = await adapter.read(im, ['rivers']);
      if (hand !== memory.hand || (o.late && count((rivers ?? []).map((r) => r?.value ?? [])) < count(memory.rivers))) return null;
      for (const e of observe(memory, { at, screen, rivers }, at, game.mostDraws)) io.record(e);
      return rivers ? { rivers, riverCut } : null;
    } finally { riverBusy = false; }
  }

  /**
   * 決定前再讀一次桌上的資料。牌河慢，跟別的分開讀；讀不到都不擋住出牌。
   * @param {Image} im @param {readonly Field[]} more @param {TableState} raw 讀到的放進來 @param {number} at @param {number} riverWait @returns {Promise<boolean>} 牌河以外的都讀到了
   */
  async function readDetails(im, more, raw, at, riverWait) {
    const rest = more.filter((f) => f !== 'rivers'), o = { late: false }, from = io.now();
    const job = rest.length ? adapter.read(im, rest) : null, river = rest.length < more.length && !riverBusy ? lastRivers(im, at, o) : null;
    river?.catch(() => {});
    const got = job && await soon('桌上的資料', job, DETAIL_WAIT);
    if (got) {
      Object.assign(raw, Object.fromEntries(Object.entries(got).filter(([k, v]) => v !== undefined && !['at', 'screen'].includes(k))));
      for (const e of observe(memory, { at, screen: got.screen, flowers: got.flowers, roundWind: got.roundWind, seatWind: got.seatWind, dealer: got.dealer, stakes: got.stakes }, at, game.mostDraws)) io.record(e);
    }
    const rivers = river && await soon('牌河', river, riverWait - (io.now() - from));
    if (rivers) Object.assign(raw, rivers); else o.late = true;
    return !job || got != null;
  }

  /**
   * 看不到剩餘張數的牌桌，換局只能從牌河看出來；平常輪到自己才讀牌河，報聽後更是整局都不讀（上一局的聽牌一路帶到新的一局，連打七張摸到的牌）。
   * @param {Image} im @param {number} now
   */
  const readRivers = (im, now) => background(4, now, '牌河', async () => {
    const hand = memory.hand, { rivers } = await adapter.read(im, ['rivers']);
    if (hand !== memory.hand || !rivers?.every((r) => r?.value)) return;
    const few = count(rivers.map((r) => /** @type {string[]} */ (r.value))) * 2 < count(memory.rivers);
    if (few && !fewer) { fewer = true; return; }
    fewer = false;
    for (const e of observe(memory, { at: now, screen: 'table', rivers }, now, game.mostDraws)) io.record(e);
  });

  /** 依序點；每一下之前都再看一次能不能點（使用者隨時可以接手） @param {Click[]} clicks @returns {Promise<boolean>} 全部點完了 */
  async function press(clicks) {
    for (const c of clicks) {
      if (c.after) await io.sleep(c.after);
      if (!io.enabled()) return false;
      // 分頁剛被切走、視窗關了：這次當作沒按
      try { await (c.wheel ? io.wheel?.(c.x, c.y, c.wheel) : io.click(c.x, c.y)); } catch (e) { note(`沒點成：${/** @type {Error} */ (e).message}`); return false; }
    }
    return true;
  }

  /** 一將只記最後一局；沒看到餘額、那一局也還沒記就是不知道 @param {number|null} balance */
  function matchOver(balance) {
    const last = lastPlayed(memory), { coins } = memory;
    if (last) record('matchEnd', { hand: last.hand, coins: balance ?? (last.paid ? coins : null), stakes: last.stakes && [last.stakes.base, last.stakes.perTai], ready: last.ready, tenpai: last.tenpai });
  }

  /** 這一局第一次聽牌就記一筆，之後才算得出聽牌率 */
  function noteTenpai() {
    const got = newTenpai(memory, game.waits);
    if (got) record('tenpai', got);
  }

  function expired() {
    return settleUntil !== 0 && (io.now() >= settleUntil || stopping());
  }

  /** @param {number|null} balance */
  function finish(balance) {
    finished = true;
    matchOver(balance);
  }

  /** 找位置，並擋下付費鈕 @param {Intent} intent @param {TableState} state */
  function spotsOf(intent, state) {
    const clicks = adapter.locate(intent, state), safe = neverPay(clicks, state);
    if (clicks && !safe) record('blocked', { policy: 'G12', intent, at: clicks.map((c) => [Math.round(c.x), Math.round(c.y)]) });
    return safe;
  }

  /** 這個畫面記成沒做成 @param {string} key @param {boolean} turn 輪到自己 */
  function giveUp(key, turn) {
    const n = skip.key === key ? skip.n + 1 : 1;
    skip = { key, n, until: n >= HOPELESS ? Infinity : io.now() + (turn ? SKIP_TURN : SKIP) };
    if (n === HOPELESS) note('同一個畫面試了好幾次都沒反應：先不按，等畫面變了再說');
  }
  /** 畫面加上剩餘張數：手牌、鈕剛好一樣，但已經是另一張牌 @param {string} key */
  const shotOf = (key) => `${memory.wall}|${key}`;
  /** 沒做成：不改記憶，記一筆、存截圖 @param {Pending} p @param {Image} im @param {string} why */
  function fail(p, im, why) {
    const now = io.now();
    memory.pending = null;
    // 牌沒打出去：還是同一輪，等過的時間照算；問要不要吃碰的重新算
    if (p.intent.type === 'discard') for (const k of ASKED) delete memory.waits[k]; else memory.waits = {};
    record('confirm', { intent: p.intent, step: p.step, ok: false, why, tries: p.tries + 1, ms: now - p.since });
    io.snapshot?.(`fail-${p.intent.type}`, im);
    io.hide?.();
  }

  /**
   * 等結果時被切成代打：先按掉「取消代打」，舊的動作不重按；牌其實打出去了就照看到的記（結果要留著，不能丟掉）。按掉之後還沒看到結果，就重新決定。
   * @param {Pending} p @param {import('./confirm.js').Verdict} v @param {View} view @param {Image} im @returns {Promise<boolean|null>} 這張截圖到此為止；跟代打沒關係回 null
   */
  async function followAuto(p, v, view, im) {
    if ((v === 'ok' && p.step !== 'ready') || v === 'lost' || !io.enabled()) return null;
    const intent = cancelFirst(p.intent, view);
    if (intent !== p.intent) {
      p.auto = true;
      phase = phaseOf(view, memory);
      if (auto.seen < stableFrames.turn || io.now() - auto.at < timing.retry) return true;
      record('decision', { phase, state: brief(view, memory), intent, policies: [{ id: G15, from: p.intent, to: intent }], click: true, ms: io.now() - view.state.at });
      // 找不到位置也隔一下再試，不要每張截圖都記一筆
      auto.at = io.now();
      await act(intent, view, im, viewKey(view));
      return true;
    }
    // 吃法選擇框是自己按出來的，照選；其他的要重新想過
    if (!p.auto || v === 'wait' || v === 'choose') return null;
    fail(p, im, '等結果時被切成代打：重新決定');
    return false;
  }

  /** 按了之後看結果 @param {Pending} p @param {View} view @param {TableState} raw @param {Image} im @returns {Promise<boolean>} 這張截圖到此為止 */
  async function follow(p, view, raw, im) {
    const now = io.now(), v = verdict(p, raw, memory, { now, retry: timing.retry, discard: timing.discard, choiceWait: timing.choiceWait, key: askKey(raw) });
    /** 使用者中途接手：放掉這個動作，之後照畫面判斷他做了什麼 */
    const release = () => { memory.pending = null; io.hide?.(); note('不能點了：剛才的動作不再重按'); return true; };
    const again = async (/** @type {Intent} */ intent) => {
      const b = p.before, h = view.hand;
      // 牌變暗、被動畫蓋住時讀不全，照這張截圖找會點到別的格子：用按的時候的手牌找（按的時候就看不到摸牌的也是）
      const state = intent.type === 'discard' && b.hand.length && (!h || h.includes('?') || h.length < b.hand.length || (b.drawn === '?' && !view.drawn)) ? { ...view.state, hand: seen(b.hand), drawn: seen(b.drawn) } : view.state;
      const clicks = spotsOf(intent, state);
      if (intent.type === 'win') memory.winAt = io.now();
      const done = !clicks || await press(clicks);
      p.at = io.now();
      return done || release();
    };
    const held = await followAuto(p, v, view, im);
    if (held != null) return held;
    if (v === 'wait') return true;
    // 看不到結果（離開牌桌，或槓完只看到摸牌換了、看不出手牌少了沒）：可能做成了，記得的手牌不能再用
    const unseen = raw.screen !== 'table' || (KONGS.has(p.intent.type) && raw.drawn?.value !== p.before.drawn);
    if (v === 'lost' && unseen && TAKES.has(p.intent.type) && !memory.ready) memory.tiles = null;
    if (v === 'lost' && unseen && KONGS.has(p.intent.type)) kongAt = now;
    if (v === 'lost') { fail(p, im, raw.screen === 'table' ? '沒做成（被別人搶走，或已經換了一個問題）' : '離開牌桌，看不到結果'); return false; }
    if (v !== 'ok' && !io.enabled()) return release();
    if (p.step === 'ready') {
      if (v === 'again' && p.tries < RETRIES) { p.tries++; await again({ type: 'ready' }); return true; }
      // 聽鈕按成了（或怎麼按都沒反應：不報聽了，牌照打）→ 接著打牌
      const button = raw.buttons?.find((b) => b.action === 'ready');
      p.pressed = v === 'ok' && (button?.pressed ?? 'maybe');
      if (!p.pressed) p.intent = { .../** @type {Extract<Intent, {type:'discard'}>} */ (p.intent), ready: false };
      record('confirm', { intent: { type: 'ready' }, ok: p.pressed !== false, tries: p.tries + 1, ms: now - p.since });
      Object.assign(p, { step: 'main', tries: 0, since: now });
      await again(p.intent);
      return true;
    }
    if (v === 'choose') {
      p.step = 'choice';
      p.tries = 0;
      await again(p.intent);
      return true;
    }
    if (v === 'again') {
      if (p.tries >= RETRIES) { if (p.shot != null) giveUp(p.shot, view.prompt !== 'claim'); fail(p, im, `按了 ${p.tries + 1} 次都沒反應`); return false; }
      p.tries++;
      await again(p.intent);
      return true;
    }
    memory.pending = null;
    // 下一個問題（槓完補進來的牌、下一次詢問）從頭等起
    memory.waits = {};
    commit(memory, p, raw, now);
    record('confirm', { intent: p.intent, ok: true, tries: p.tries + 1, ms: now - p.since });
    io.hide?.();
    return false;
  }

  /** 照決定去按 @param {Intent} intent @param {View} view @param {Image} im @param {string} key */
  async function act(intent, view, im, key) {
    // 一直看不到摸到的牌、只能打最右邊那格：當成有一張看不清楚的摸牌，才找得到位置、看得出打出去了沒
    if (intent.type === 'discard' && intent.fromDrawn && !view.drawn) view = blindDraw(view);
    // 聽鈕已經是按下去的（這時它是「取消聽」）：再按就取消了，直接打牌
    const button = litButton(view.state, 'ready'), down = intent.type === 'discard' && intent.ready && (button?.pressed === true || (button?.pressed == null && memory.heard)), ready = intent.type === 'discard' && intent.ready && !down;
    const clicks = spotsOf(ready ? { type: 'ready' } : intent, view.state), aim = ready ? spotsOf(intent, view.state) ?? clicks : clicks, shot = shotOf(key);
    if (!clicks) {
      giveUp(shot, view.prompt !== 'claim');
      record('missing', { intent });
      io.snapshot?.(`missing-${intent.type}`, im);
      return;
    }
    const text = labelOf(intent, view), live = io.enabled();
    if (text) io.show?.(live ? text : `建議 ${text}`, aim?.[0].box ?? null);
    if (!live) { advised = shot; return; }
    const now = io.now();
    if (intent.type === 'win') memory.winAt = now;
    if (intent.type === 'close' && view.state.screen === 'table') memory.closedAt = now;
    if (intent.type === 'bigger') memory.waits.bigger ??= now;
    // 換桌了：底台是剛選的那種，還沒讀到之前不能當成上一桌的
    if (!settleUntil && (intent.type === 'bigger' || intent.type === 'back' || intent.type === 'pickTable')) memory.stakes = (intent.type === 'pickTable' && intent.stakes) || null;
    if (intent.type === 'scroll') memory.scroll = scrolled(memory.scroll, rowsKey(view.state), intent.down);
    if (stakes === 'min' && intent.type === 'pickTable' && intent.stakes) memory.lowest = intent.stakes;
    if (intent.type === 'pickTable') memory.listTop = view.state.screen === 'lobby';
    if (!await press(clicks)) return;
    pressedAt = io.now();
    if (ready && button?.pressed == null) memory.heard = true;
    if (intent.type === 'cancelAuto') auto.at = pressedAt;
    if (intent.type === 'cancelAuto' && ++auto.n >= OFF_TRIES) {
      auto.until = pressedAt + OFF_SLOW;
      if (auto.n === OFF_TRIES) { note(`「取消代打」按了 ${OFF_TRIES} 次還在：先照常打牌，${OFF_SLOW / 1000} 秒後再按`); io.snapshot?.('stuck-cancelAuto', im); }
    }
    // 大廳類的動作、關面板、取消代打：下一張截圖自然看得出來，不用確認
    if (view.state.screen !== 'table' || intent.type === 'close' || intent.type === 'cancelAuto') return;
    memory.pending = {
      intent, step: ready ? 'ready' : 'main', tries: 0, at: pressedAt, since: pressedAt, seen: 0, key: askKey(view.state), shot, asks: asksOf(view.state, memory.ready != null), ...(down ? { pressed: button?.pressed ?? 'maybe' } : {}),
      // 剩餘張數這張截圖讀不到就不拿來比；自己的副露可能還沒讀到，用手牌張數推的
      before: { hand: view.hand ?? [], drawn: view.drawn, wall: view.state.wall?.value == null ? null : memory.wall, own: Math.max(memory.own.read.length, view.melds ?? 0), thrown: memory.thrown.length },
    };
  }

  /** 看一張截圖，該做事就做 @returns {Promise<void>} */
  async function tick() {
    if (finished) return;
    if (expired()) return finish(null);
    blind = true;
    const im = await withRetry(io.capture, { sleep: io.sleep, log: note, stopped: () => stopping() || expired(), lost: () => { same = { key: '', n: 0 }; previousBalance = null; } }), at = io.now();
    blind = false;
    const choosing = memory.pending?.intent.type === 'chow' && memory.pending.intent.choice.of > 1;
    /** @type {TableState} */
    const raw = { ...await adapter.read(im, choosing ? [...every, 'choices'] : every), at };
    const balance = LEFT_TABLE.has(raw.screen) ? raw.coins?.value ?? null : null;
    const confirmed = balance === previousBalance ? balance : null;
    // observe 也會判斷輸贏。補讀時它必須和整桌結算用同一對連續截圖。
    if (options.once && LEFT_TABLE.has(raw.screen) && (settleUntil || used(memory))) memory.purseOnce = previousBalance;
    previousBalance = balance;
    if (settleUntil) {
      if (expired()) return finish(null);
      // 只補讀結算、大廳、選桌頁。廣告上的數字與後來的牌桌都不能算進來。
      if (!LEFT_TABLE.has(raw.screen) && raw.screen !== 'popup') return;
    }
    const table = raw.screen === 'table';
    // 等你決定要不要吃碰時要搶時間：手牌用記得的，不重讀。只有槓亮著時可能是自己摸到第四張（按鈕用等吃碰的排法），要看有沒有摸牌
    const needHand = () => table && !raw.hand && !(raw.prompt?.value === 'claim' && (memory.ready || fresh(memory)) && asksOf(raw).join() !== 'kong' && asksOf(raw).length > 0);
    const readHand = async () => { const { hand, drawn, buttons, prompt, site } = await adapter.read(im, ['hand', 'buttons']); Object.assign(raw, { hand, drawn, buttons, prompt, site }); };
    if (needHand()) await readHand();
    if (!settleUntil || raw.screen !== 'popup') {
      for (const e of observe(memory, raw, at, game.mostDraws)) io.record(e);
    }
    if (settleUntil && confirmed != null) return finish(confirmed);
    // 剛發現換局：記得的手牌已經清掉，這張要讀
    if (needHand()) await readHand();
    // 之後（確認結果、找位置）都照這個
    if (raw.prompt?.value) raw.prompt = seen(promptOf(raw), raw.prompt.score);

    const cancel = litButton(raw, 'cancelAuto');
    if (table && !cancel) auto = { seen: 0, n: 0, at: -Infinity, until: 0 };
    if (cancel) auto.seen++;
    if (cancel && at < auto.until) raw.buttons = raw.buttons?.filter((b) => b.action !== 'cancelAuto');

    let view = viewOf(raw, memory, at);
    const synced = syncReady(memory, view, at, DOUBT);
    if (synced) { note(synced); view = viewOf(raw, memory, at); }
    if (table) noteTenpai();
    if (watch && table) {
      brain.see?.(raw);
      const now = JSON.stringify([raw.hand, raw.drawn, raw.rivers, raw.melds, raw.lastDiscard, raw.ready, raw.wall]);
      still = now === still.key ? { key: now, n: still.n + 1 } : { key: now, n: 1 };
      if (still.n === stableFrames.turn) brain.watch?.(view, memory);
    }
    // 按了暗槓、加槓：牌變暗、剩餘張數又讀不到時，只有自己的副露看得出槓成了沒（也可能晚一點才讀到）
    if (!watch && table && view.prompt === 'none') { const n = raw.hand?.value?.length ?? game.hand, kong = KONGS.has(memory.pending?.intent.type ?? '') || at - kongAt < KONG_LOOK ? 1 : 0, jobs = Promise.all([readMelds(im, at, Math.max(kong, view.melds ?? 0, Math.floor((game.hand - n) / 3))), raw.wall?.value == null ? readRivers(im, at) : null]); if (options.syncMelds) await jobs; }

    if (memory.pending) {
      const p = memory.pending;
      // 確認看的是畫面真的讀到的，不看記憶補的；要再按一次時位置用補好的
      const done = await follow(p, view, raw, im);
      noteTenpai();
      if (done) return;
      view = viewOf(raw, memory, at);
    }

    phase = phaseOf(view, memory);
    const key = viewKey(view);
    same = key === same.key ? { key, n: same.n + 1 } : { key, n: 1 };
    // 回到等別人：下一次詢問就算手牌、鈕都一樣，也是新的一張牌
    if (phase === 'waiting' || phase === 'handEnd') { memory.waits = {}; stuck = null; waited = ''; skip = { key: '', until: 0, n: 0 }; if (!litButton(raw, 'cancelAuto')) { advised = ''; if (!memory.pending) io.hide?.(); } }
    if (OFF_TABLE.has(phase)) { stuck = null; io.hide?.(); } else off = { key: '', n: 0 };
    // 離開牌桌了：這一局的記憶（手牌、報聽）不能帶到下一桌
    if (options.once && !settleUntil && LEFT_TABLE.has(phase) && (used(memory) || phase === 'matchEnd')) {
      if (same.n < 2) return;
      if (!used(memory)) { finished = true; note('啟動時已在結算頁，不續桌'); return; }
      if (confirmed != null || lastPlayed(memory)?.paid) return finish(confirmed);
      settleUntil = at + SETTLE_WAIT;
      note('整桌結算，等寄幣顯示，不續桌');
    } else if (!options.once && LEFT_TABLE.has(phase) && same.n === 2 && used(memory)) {
      newHand(memory);
      if (phase === 'matchEnd') matchOver(balance === memory.purse ? balance : null);
      record('newHand', { wall: null });
    }
    // 每局有結算面板的網站：這一局一定結束了
    if (phase === 'result' && same.n === 2 && used(memory)) { newHand(memory); record('newHand', { wall: null }); }
    // 不分底台的沒有寄幣可看：整場打完只記一筆
    if (phase === 'matchEnd' && !stakes && same.n === 2) record('matchEnd', { hand: memory.hand - 1, coins: null });
    if (settleUntil && phase !== 'matchEnd' && phase !== 'popup') return;
    if (phase === 'unknown' && same.n === 2 && at - unknownAt >= UNKNOWN_EVERY) { unknownAt = at; note('認不得這個畫面，不點'); io.snapshot?.('unknown', im); }

    // 剩餘張數剛變多：可能換局了，記得的手牌、報聽不一定對，再看一張。之後一直讀不到就不等了；胡鈕亮著時只准按胡
    const maybeNew = memory.wallUp > 0 && table && at - (memory.waits.wallUp ??= at) < RESTLESS;
    if (!memory.wallUp) delete memory.waits.wallUp;
    if (maybeNew && !litButton(raw, 'win')) return;
    // 這桌想牌的時間比較短：各種等待乘上這個
    const pace = fast && (memory.stakes?.base ?? fast.base) >= fast.base ? fast.pace : 1;
    // 自摸的字和顏色都對：不用等手牌停下來
    const win = litButton(raw, 'win'), need = view.prompt === 'claim' ? stableFrames.claim : win?.byText && win.byColor ? 1 : stableFrames.turn;
    if (same.n >= need) delete memory.waits.flicker;
    else if (OFF_TABLE.has(phase) || at - (memory.waits.flicker ??= at) < FLICKER * pace) return;
    // 已經等了這麼久：等看清楚、等摸牌的時間從那時候算起
    else { memory.waits.unsure ??= memory.waits.flicker; memory.waits.covered ??= memory.waits.flicker; }
    if (skip.key === shotOf(key) && at < skip.until) return;
    if (!io.enabled() && advised === shotOf(key)) return;
    if (OFF_TABLE.has(phase) && off.key !== key) { off = { key, n: 0 }; delete memory.waits.rows; }
    if (phase !== 'pick') memory.scroll = null;
    if (OFF_TABLE.has(phase) ? at - pressedAt < (off.n >= OFF_TRIES ? OFF_SLOW : phase === 'popup' ? timing.lobby / 2 : timing.lobby) : litButton(raw, 'cancelAuto') && at - auto.at < timing.retry) return;

    // 報聽後不用讀別的；剩餘張數讀不到時靠牌河看是不是已經換局了
    const more = DETAILS[phase] ?? (phase === 'ready' && raw.wall?.value == null ? /** @type {const} */ (['rivers']) : null);
    if (more) {
      // 一次看完整張牌桌的網站：這張截圖剛才就讀過、記過了
      if (!watch) {
        // 報聽後讀牌河是要看換局了沒，多等一下
        const hand = memory.hand, whole = await readDetails(im, more, raw, at, phase === 'ready' ? DETAIL_WAIT : RIVER_WAIT);
        if (hand !== memory.hand) return;
        // 問要不要時看不出是哪張就只能按「不要」：再看幾張截圖；能胡的不用等
        if (!whole && phase === 'claim' && !litButton(raw, 'win') && io.now() - (memory.waits.details ??= at) < DETAIL_WAIT) return;
        view = viewOf(raw, memory, at);
      }
      // 有人喊立直的大字可能蓋住「剛打出」的箭頭：等字消失再決定
      else if (phase === 'claim' && !litButton(raw, 'win') && !game.claimedTile(view) && at - (memory.waits.details ??= at) < SHOUT_WAIT) return;
      if (phase === 'claim' && view.whole) memory.asked = { tile: game.claimedTile(view)?.tile ?? null, tiles: view.hand ?? [] };
    }

    const { intent, changed } = decide({ view, memory, phase, brain, settings: { now: at, readyWait: timing.readyWait, stakes, minCoins, once: options.once, live: io.enabled(), scroll: io.wheel != null, pace, autoDrop: adapter.defaults.autoDrop, isWin: game.isWin, winSoon: game.winSoon } });
    if (maybeNew && intent.type !== 'win') return;
    const gone = () => { broke = finished = true; record('broke', { coins: memory.purse ?? memory.coins }); };
    // 低於能玩的最低金額：不管現在是大廳還是跳出哪種推銷視窗（關掉又跳，永遠到不了選桌頁），都不用再試
    if (!OFF_TABLE.has(phase) || memory.purse == null || memory.purse >= (adapter.defaults.low ?? 1)) short = null;
    else if (options.untilBroke && at - (short ??= at) >= BROKE) return gone();
    if (!OFF_TABLE.has(phase)) wedge.n = 0;
    const wedged = phase === 'unknown' || (phase === 'popup' && (intent.type === 'wait' || off.n >= OFF_TRIES));
    if (!wedged) wedge.since = null;
    else if (io.reload && io.enabled() && !options.once && !stopping() && wedge.n < RELOADS && at - (wedge.since ??= at) >= WEDGED) {
      wedge.since = null;
      wedge.n++;
      io.snapshot?.('wedged', im);
      const ok = await io.reload().catch(() => false);
      note(ok ? `卡在這個畫面 ${WEDGED / 1000} 秒了：重新整理網頁，回大廳` : '卡住了，但這個視窗不能自動重新整理：請看一下遊戲視窗');
      return;
    }
    if (intent.type !== 'wait' || !intent.broke) poor = null;
    else if (options.untilBroke && at - (poor ??= at) >= BROKE) return gone();
    if (intent.type === 'wait') {
      if (intent.key) memory.waits[intent.key] ??= at;
      if (phase !== 'waiting' && phase !== 'handEnd' && phase !== 'unknown') {
        if (waited !== intent.reason) { waited = intent.reason; record('wait', { phase, reason: intent.reason, ...(changed.length ? { policies: changed } : {}) }); }
        if (!OFF_TABLE.has(phase)) {
          stuck ??= { since: at, told: false };
          if (!stuck.told && at - stuck.since >= STUCK) { stuck.told = true; record('stuck', { phase, state: brief(view, memory) }); io.snapshot?.('stuck', im); }
        }
      }
      return;
    }
    waited = '';
    stuck = null;
    if (OFF_TABLE.has(phase)) {
      // 要停了就不再進桌
      if (stopping()) return;
      if (settleUntil) {
        if (expired() || (intent.type !== 'back' && intent.type !== 'close') || sent.has(intent.type)) return;
        sent.add(intent.type);
      }
      // 捲清單不算：整頁都是暗的時候看不出有沒有動，捲到底由 decide.js 判斷
      if (intent.type !== 'scroll' && ++off.n === OFF_TRIES) { note(`按了 ${OFF_TRIES} 次畫面都沒有變：改成 ${OFF_SLOW / 1000} 秒才試一次，請看一下遊戲視窗`); io.snapshot?.(`stuck-${intent.type}`, im); }
    }
    record('decision', { phase, state: OFF_TABLE.has(phase) ? null : brief(view, memory), intent, ...(changed.length ? { policies: changed } : {}), click: io.enabled(), ms: io.now() - at });
    await act(intent, view, im, key);
    if (!OFF_TABLE.has(phase)) io.snapshot?.(`play-${intent.type}`, im);
  }

  return {
    memory,
    tick,
    /** 現在是什麼情況 */
    get phase() { return phase; },
    /** 因為沒有打得起的桌才結束的 */
    get broke() { return broke; },
    /** 沒有正在等結果的動作、也不是輪到自己 */
    idle: () => !memory.pending && IDLE.has(phase),
    /** 一直看到 stop() 說停；只在沒事的時候停。讀取出錯記一筆、下一張再試 @param {() => boolean} stop */
    async run(stop) {
      let last = '';
      stopping = stop;
      while (!finished && !(stop() && (blind || (!memory.pending && IDLE.has(phase))))) {
        try { await tick(); last = ''; } catch (e) {
          const text = /** @type {Error} */ (e).stack ?? String(e);
          // 連紀錄都寫不進去（磁碟滿了）也要繼續打
          if (text !== last && !(blind && (stop() || expired()))) try { record('error', { text }); } catch { /* 下一張再試 */ }
          last = text;
        }
        await io.sleep(timing.poll);
      }
      if (settleUntil && !finished) finish(null);
    },
  };
}
/** @typedef {ReturnType<typeof createController>} Controller */
