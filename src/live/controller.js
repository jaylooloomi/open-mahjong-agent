// @ts-check
/**
 * 主控：截圖 → 讀 → 記憶 → 現在是什麼情況 → 決定 → 找位置 → 點擊 → 確認。
 * 不知道是哪個網站：看畫面、找位置都交給轉接層。時間、截圖、點擊、紀錄全部由 io 傳入，所以能離線重播。
 */
import { claimedTile, createBrain } from './brain.js';
import { commit, verdict } from './confirm.js';
import { DETAILS, decide } from './decide.js';
import { labelOf } from './describe.js';
import { createMemory, observe, seeMelds, syncReady } from './memory.js';
import { phaseOf } from './phase.js';
import { apply as neverPay } from './policies/g12-never-pay.js';
import { withRetry } from './policies/g13-capture-retry.js';
import { litButton, SURE } from './table-state.js';
import { viewKey, viewOf } from './view.js';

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
 * @property {() => number} now
 * @property {(ms:number) => Promise<void>} sleep
 * @property {() => boolean} enabled                                     現在可不可以真的點（不行就只顯示建議）
 * @property {(entry:Entry) => void} record
 * @property {(text:string, box:Click['box']|null) => void} [show]       提示框
 * @property {() => void} [hide]
 * @property {(name:string, im:Image) => void} [snapshot]               存截圖，之後拿來查問題
 */
/** @typedef {{stakes?:import('./table-state.js').Stakes, minCoins?:number, style?:string, syncMelds?:boolean}} Options  syncMelds：副露讀完才往下走（重播用） */

/** 每張截圖都要讀的；手牌比較慢，要搶時間的時候不讀 @type {readonly Field[]} */
const BASE = ['buttons', 'wall', 'coins', 'ready', 'stakes'];
/** 別家副露最快多久讀一次 */
const MELDS_EVERY = 500;
/** 沒做成的動作，同一個畫面這麼久之內不再試 */
const SKIP = 5000;
/** 沒做成最多再按幾次 */
const RETRIES = 2;
/** 輪到自己這麼久還沒動作：存截圖 */
const STUCK = 6000;
/** 認不得的畫面多久存一次截圖 */
const UNKNOWN_EVERY = 60000;
/** 看不出聽鈕按成了沒：這麼久還沒看到自己頭上的「聽」就當作沒報成 */
const DOUBT = 12000;

const OFF_TABLE = new Set(['lobby', 'pick', 'matchEnd', 'popup', 'unknown']);
/** 沒事做、可以安全停下來的時候 */
const IDLE = new Set([...OFF_TABLE, 'waiting', 'handEnd']);

/** 記進紀錄的牌面（重播、查問題用） @param {View} v @param {import('./memory.js').Memory} m */
const brief = (v, m) => ({
  hand: v.hand?.join(' ') ?? null, drawn: v.drawn, from: v.source, prompt: v.prompt,
  lit: (v.state.buttons ?? []).filter((b) => b.lit && b.action !== 'pass').map((b) => (b.score >= SURE ? b.action : `${b.action}?`)),
  own: v.own.map((g) => g.join(' ')), melds: m.melds.slice(1).map((gs) => gs.map((g) => g.join(' '))), rivers: m.rivers.map((r) => r.join(' ')), flowers: m.flowers.map((f) => f.join(' ')),
  badges: m.badges, wall: m.wall, roundWind: m.roundWind, seatWind: m.seatWind, dealer: m.dealer && [m.dealer.seat, m.dealer.streak], stakes: m.stakes && [m.stakes.base, m.stakes.perTai], coins: m.coins,
});

/**
 * @param {{adapter:import('./table-state.js').SiteAdapter, io:Io, options?:Options, brain?:import('./decide.js').Brain}} o
 */
export function createController({ adapter, io, options = {}, brain = createBrain({ style: options.style }) }) {
  const { timing, stableFrames } = adapter.defaults, memory = createMemory();
  const stakes = options.stakes ?? { base: adapter.rules.base ?? 0, perTai: adapter.rules.perTai ?? 0 }, minCoins = options.minCoins ?? adapter.defaults.minCoins;
  /** 連續幾張截圖一樣 */
  let same = { key: '', n: 0 };
  /** 沒做成的動作 */
  let skip = { key: '', until: 0 };
  /** 大廳類動作、取消代打最近一次按的時間 */
  let pressedAt = 0;
  /** 上一次記下的「等」，同樣的理由不重複記 */
  let waited = '';
  /** 只顯示建議時，已經顯示過的畫面 */
  let advised = '';
  /** 輪到自己、還沒動作：從什麼時候開始 @type {{since:number, told:boolean}|null} */
  let stuck = null;
  let unknownAt = -UNKNOWN_EVERY, phase = /** @type {Phase} */ ('unknown');
  /** 每家副露：上次開始讀的時間、還在不在讀 */
  const reading = [0, 1, 2, 3].map(() => ({ at: -MELDS_EVERY, busy: false }));

  const record = (/** @type {string} */ t, /** @type {object} */ rest) => io.record({ t, at: io.now(), hand: memory.hand, ...rest });
  const note = (/** @type {string} */ text) => record('note', { text });

  /** 副露在背景讀，不擋住出牌 @param {Image} im @param {number} now @param {number|null} own 自己有幾組 */
  function readMelds(im, now, own) {
    const jobs = [1, 2, 3, ...(own ? [0] : [])].filter((seat) => !reading[seat].busy && now - reading[seat].at >= MELDS_EVERY).map(async (seat) => {
      const r = reading[seat], hand = memory.hand;
      r.busy = true;
      r.at = now;
      try {
        const got = (await adapter.read(im, [/** @type {Field} */ (`melds${seat}`)])).melds?.[seat]?.value;
        // 讀完時已經換局：這是上一局的，丟掉
        if (got && hand === memory.hand) seeMelds(memory, seat, got.map((g) => g.tiles));
      } catch (e) { note(`讀副露出錯（座位 ${seat}）：${/** @type {Error} */ (e).message}`); } finally { r.busy = false; }
    });
    return Promise.all(jobs);
  }

  /** 依序點 @param {Click[]} clicks */
  async function press(clicks) {
    for (const c of clicks) {
      if (c.after) await io.sleep(c.after);
      await io.click(c.x, c.y);
    }
  }

  /** 找位置，並擋下付費鈕 @param {Intent} intent @param {TableState} state */
  const spotsOf = (intent, state) => neverPay(adapter.locate(intent, state), state);

  /** 沒做成：不改記憶，記一筆、存截圖 @param {Pending} p @param {Image} im @param {string} why */
  function fail(p, im, why) {
    const now = io.now();
    memory.pending = null;
    skip = { key: p.key, until: now + SKIP };
    record('confirm', { intent: p.intent, step: p.step, ok: false, why, tries: p.tries + 1, ms: now - p.since });
    io.snapshot?.(`fail-${p.intent.type}`, im);
    io.hide?.();
  }

  /** 按了之後看結果 @param {Pending} p @param {View} view @param {TableState} raw @param {Image} im @returns {Promise<boolean>} 這張截圖到此為止 */
  async function follow(p, view, raw, im) {
    const now = io.now(), v = verdict(p, raw, memory, { now, retry: timing.retry, choiceWait: timing.choiceWait, key: viewKey(view) });
    const again = async (/** @type {Intent} */ intent) => {
      const clicks = spotsOf(intent, view.state);
      if (clicks) await press(clicks);
      p.at = io.now();
      return clicks != null;
    };
    if (v === 'wait') return true;
    if (v === 'lost') { fail(p, im, '沒做成（被別人搶走，或畫面沒有變化）'); return false; }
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
      if (p.tries >= RETRIES) { fail(p, im, `按了 ${p.tries + 1} 次都沒反應`); return false; }
      p.tries++;
      await again(p.intent);
      return true;
    }
    memory.pending = null;
    commit(memory, p, raw, now);
    record('confirm', { intent: p.intent, ok: true, tries: p.tries + 1, ms: now - p.since });
    io.hide?.();
    return false;
  }

  /** 照決定去按 @param {Intent} intent @param {View} view @param {Image} im @param {string} key */
  async function act(intent, view, im, key) {
    const ready = intent.type === 'discard' && intent.ready, clicks = spotsOf(ready ? { type: 'ready' } : intent, view.state), aim = spotsOf(intent, view.state) ?? clicks;
    if (!clicks) {
      skip = { key, until: io.now() + SKIP };
      record('missing', { intent });
      io.snapshot?.(`missing-${intent.type}`, im);
      return;
    }
    const text = labelOf(intent, view), live = io.enabled();
    if (text) io.show?.(live ? text : `建議 ${text}`, aim?.[0].box ?? null);
    if (!live) { advised = key; return; }
    const now = io.now();
    if (intent.type === 'win') memory.winAt = now;
    if (intent.type === 'close' && view.state.screen === 'table') memory.closedAt = now;
    await press(clicks);
    pressedAt = io.now();
    // 大廳類的動作、關面板、取消代打：下一張截圖自然看得出來，不用確認
    if (view.state.screen !== 'table' || intent.type === 'close' || intent.type === 'cancelAuto') return;
    memory.pending = {
      intent, step: ready ? 'ready' : 'main', tries: 0, at: pressedAt, since: pressedAt, seen: 0, key,
      before: { hand: view.hand ?? [], drawn: view.drawn, wall: memory.wall, own: memory.own.read.length },
    };
  }

  /** 看一張截圖，該做事就做 @returns {Promise<void>} */
  async function tick() {
    const im = await withRetry(io.capture, { sleep: io.sleep, log: note }), at = io.now();
    const choosing = memory.pending?.intent.type === 'chow' && memory.pending.intent.choice.of > 1;
    /** @type {TableState} */
    const raw = { ...await adapter.read(im, choosing ? [...BASE, 'choices'] : BASE), at };
    const table = raw.screen === 'table';
    // 等你決定要不要吃碰時要搶時間：手牌用記得的，不重讀
    const needHand = () => table && !raw.hand && !(raw.prompt?.value === 'claim' && (memory.ready || memory.tiles));
    const readHand = async () => { const { hand, drawn, buttons, prompt, site } = await adapter.read(im, ['hand', 'buttons']); Object.assign(raw, { hand, drawn, buttons, prompt, site }); };
    if (needHand()) await readHand();
    for (const e of observe(memory, raw, at)) io.record(e);
    // 剛發現換局：記得的手牌已經清掉，這張要讀
    if (needHand()) await readHand();

    let view = viewOf(raw, memory, at);
    const synced = syncReady(memory, view, at, DOUBT);
    if (synced) { note(synced); view = viewOf(raw, memory, at); }
    if (table && view.prompt === 'none') { const jobs = readMelds(im, at, view.melds); if (options.syncMelds) await jobs; }

    if (memory.pending) {
      const p = memory.pending;
      // 確認看的是畫面真的讀到的，不看記憶補的；要再按一次時位置用補好的
      if (await follow(p, view, raw, im)) return;
      view = viewOf(raw, memory, at);
    }

    phase = phaseOf(view, memory);
    const key = viewKey(view);
    same = key === same.key ? { key, n: same.n + 1 } : { key, n: 1 };
    if (phase === 'waiting' || phase === 'handEnd') { memory.waits = {}; stuck = null; waited = ''; if (!memory.pending) io.hide?.(); }
    if (OFF_TABLE.has(phase)) { stuck = null; io.hide?.(); }
    if (phase === 'unknown' && same.n === 2 && at - unknownAt >= UNKNOWN_EVERY) { unknownAt = at; note('認不得這個畫面，不點'); io.snapshot?.('unknown', im); }

    // 剩餘張數剛變多：可能換局了，記得的手牌不一定對，再看一張
    if (memory.wallUp && phase === 'claim') return;
    if (same.n < (view.prompt === 'claim' ? stableFrames.claim : stableFrames.turn)) return;
    if (skip.key === key && at < skip.until) return;
    if (!io.enabled() && advised === key) return;
    if (at - pressedAt < (OFF_TABLE.has(phase) ? (phase === 'popup' ? timing.lobby / 2 : timing.lobby) : litButton(raw, 'cancelAuto') ? timing.retry : 0)) return;

    const more = DETAILS[phase];
    if (more) {
      const hand = memory.hand, details = await adapter.read(im, more);
      Object.assign(raw, Object.fromEntries(Object.entries(details).filter(([k, v]) => v !== undefined && !['at', 'screen'].includes(k))));
      for (const e of observe(memory, { at, screen: details.screen, rivers: details.rivers, flowers: details.flowers, roundWind: details.roundWind, seatWind: details.seatWind, dealer: details.dealer, stakes: details.stakes }, at)) io.record(e);
      if (hand !== memory.hand) return;
      view = viewOf(raw, memory, at);
      if (phase === 'claim' && view.whole) { const c = claimedTile(view); if (c) memory.asked = { tile: c.tile, tiles: view.hand ?? [] }; }
    }

    const { intent, changed } = decide({ view, memory, phase, brain, settings: { now: at, readyWait: timing.readyWait, stakes, minCoins } });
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
    record('decision', { phase, state: OFF_TABLE.has(phase) ? null : brief(view, memory), intent, ...(changed.length ? { policies: changed } : {}), click: io.enabled(), ms: io.now() - at });
    await act(intent, view, im, key);
    if (!OFF_TABLE.has(phase)) io.snapshot?.(`play-${intent.type}`, im);
  }

  return {
    memory,
    tick,
    /** 現在是什麼情況 */
    get phase() { return phase; },
    /** 沒有正在等結果的動作、也不是輪到自己 */
    idle: () => !memory.pending && IDLE.has(phase),
    /** 一直看到 stop() 說停；只在沒事的時候停。讀取出錯記一筆、下一張再試 @param {() => boolean} stop */
    async run(stop) {
      let last = '';
      while (!(stop() && !memory.pending && IDLE.has(phase))) {
        try { await tick(); last = ''; } catch (e) {
          const text = /** @type {Error} */ (e).stack ?? String(e);
          if (text !== last) record('error', { text });
          last = text;
        }
        await io.sleep(timing.poll);
      }
    },
  };
}
/** @typedef {ReturnType<typeof createController>} Controller */
