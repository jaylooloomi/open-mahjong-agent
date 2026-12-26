// @ts-check
/**
 * 有畫面的日麻牌局流程：三家電腦加上你，照時間一步一步走。不碰畫面，也不碰瀏覽器；時鐘由外面給，測試可以用假時鐘。
 *
 *   const table = new RiichiTable({ clock, bots, onChange, onEvents });
 *   table.play({ seed });        開一場（再叫一次就重開）
 *   table.frame();               畫面要的資料
 *   table.press(id)、table.discard(tile)、table.choose(n)、table.next()
 *
 * 操作照雀魂：每一手 5 秒，用完扣這一局的 20 秒；可以開自動和牌、不吃碰槓、自動摸切。
 */
import { Match } from '../../core/riichi/match.js';
import { createRules } from '../../core/riichi/rules.js';
import { waits } from '../../core/riichi/shape.js';
import { doraOf, isRedFive } from '../../core/riichi/tiles.js';
import { countsOfIds, kindOf } from '../../core/tiles.js';
import { unseenCounts } from '../../core/unseen.js';
import { systemClock } from '../scheduler.js';

export const ME = 0;
/** 每一手的秒數、每一局的備用秒數 */
export const TURN_MS = 5000;
export const BANK_MS = 20000;
/** 每一步停多久（毫秒，速度 1） */
export const PACE = Object.freeze({ deal: 900, draw: 220, think: 650, claim: 500, call: 700, drop: 260, reveal: 1300, own: 450, auto: 2500 });

/** @typedef {{id:string, label:string}} Button */
/** @typedef {{kind:number, left:number}} Wait */
/**
 * @typedef {Object} Ask 等你決定的事
 * @property {any} req
 * @property {'main'|'ready'|'variants'} mode   ready：選立直要打哪一張；variants：選怎麼吃、槓哪一種
 * @property {Button[]} buttons
 * @property {{label:string, tiles:number[], action:any}[]} variants
 * @property {Set<number>} selectable           現在能打的牌
 * @property {number} base                      這一手剩多少毫秒
 * @property {any} [advice]                     打牌建議，要用時才算，算過就記著
 */
/**
 * @typedef {Object} Options
 * @property {number} speed
 * @property {boolean} timer      有沒有時間限制
 * @property {boolean} peek       看四家手牌
 * @property {boolean} autoPlay   電腦替你打
 * @property {boolean} autoWin    自動和牌
 * @property {boolean} noCall     不吃碰槓
 * @property {boolean} autoDrop   自動摸切
 * @property {boolean} advice     輪到你時顯示打牌建議
 */
/** @type {Readonly<Options>} */
export const DEFAULT_OPTIONS = Object.freeze({ speed: 1, timer: true, peek: false, autoPlay: false, autoWin: false, noCall: false, autoDrop: false, advice: false });

const LABELS = Object.freeze({ chow: '吃', pong: '碰', kong: '槓', ready: '立直', ron: '和', tsumo: '自摸', abort: '流局', pass: '跳過' });
const CALLS = Object.freeze({ chow: '吃', pong: '碰', kong: '槓', concealedKong: '槓', addedKong: '槓' });
class Stopped extends Error {}

export class RiichiTable {
  /**
   * @param {{clock?:any, bots:any[], rules?:any, options?:Partial<Options>, names?:string[], onChange?:()=>void, onEvents?:(events:any[])=>void, onError?:(e:any)=>void}} o
   *   bots：四個電腦，第 0 個是替你打的
   */
  constructor({ clock = systemClock, bots, rules = {}, options = {}, names = ['你', '下家', '對家', '上家'], onChange = () => {}, onEvents = () => {}, onError = (e) => { throw e; } }) {
    this.clock = clock; this.bots = bots; this.rules = rules; this.names = names;
    this.onChange = onChange; this.onEvents = onEvents; this.onError = onError;
    /** @type {Options} */
    this.options = { ...DEFAULT_OPTIONS, ...options };
    /** 每重開一次加一；舊的那一場醒來發現號碼不對就自己結束 */
    this.turnOf = 0;
    /** @type {Match|null} */
    this.match = null;
    /** @type {Ask|null} */
    this.ask = null;
    /** @type {((a:any)=>void)|null} */
    this.answer = null;
    /** @type {any} 結算畫面 */
    this.screen = null;
    /** @type {(()=>void)|null} */
    this.proceed = null;
    /** @type {{seat:number, text:string, at:number}[]} 喊出來的字 */
    this.calls = [];
    /** @type {{seat:number, tile:number, from:'hand'|'drawn', at:number}|null} 正在飛的那張 */
    this.flying = null;
    this.bank = BANK_MS;
    this.revealed = false;
    /** @type {Set<any>} */
    this.timers = new Set();
    this.seed = '';
  }

  // ------------------------------------------------------------ 開始、結束

  /** 開一場。wallOrders、startingDealer 可以指定牌山（測試、重現局面） @param {{seed?:string, rules?:any, wallOrders?:number[][], startingDealer?:number|null, scores?:number[]}} [o] */
  play({ seed = String(this.clock.now()), rules = this.rules, wallOrders = [], startingDealer = null, scores = undefined } = {}) {
    this.stop();
    const id = this.turnOf;
    this.seed = seed;
    this.rules = rules;
    this.running = this.loop(id, { seed, rules: createRules(rules), wallOrders, startingDealer, scores }).catch((e) => { if (!(e instanceof Stopped)) this.onError(e); });
    return this.running;
  }

  stop() {
    this.turnOf++;
    for (const t of this.timers) { this.clock.clearTimeout(t.id); t.wake(); }
    this.timers.clear();
    this.answer?.(null);
    this.proceed?.();
    this.ask = this.answer = this.screen = this.proceed = this.flying = null;
    this.calls = [];
    this.revealed = false;
  }

  /** @private @param {number} id */
  check(id) { if (id !== this.turnOf) throw new Stopped(); }

  /** @private @param {number} id @param {number} ms */
  async sleep(id, ms) {
    await new Promise((wake) => {
      const t = { id: /** @type {any} */ (null), wake: () => wake(null) };
      t.id = this.clock.setTimeout(() => { this.timers.delete(t); wake(null); }, ms / this.options.speed);
      this.timers.add(t);
    });
    this.check(id);
  }

  /** @private @param {number} id @param {any} o */
  async loop(id, { seed, rules, wallOrders, startingDealer, scores }) {
    for (let n = 0; ; n++) {
      const match = this.match = new Match({ rules, seed: n ? `${seed}#${n + 1}` : seed, names: this.names, drawStep: true, startingDealer: n ? null : startingDealer, wallOrders: n ? [] : wallOrders, resume: n || !scores ? undefined : { scores } });
      while (!match.over) await this.playHand(id, match);
      await this.show(id, { type: 'final', placement: match.placement });
    }
  }

  /** @private @param {number} id @param {Match} match */
  async playHand(id, match) {
    const hand = match.startHand();
    this.bank = BANK_MS;
    this.revealed = false;
    this.flying = null;
    this.calls = [];
    this.emit(hand);
    await this.sleep(id, PACE.deal);
    while (!hand.result) {
      const asks = hand.pending();
      if (asks[0].kind === 'draw') {
        await this.sleep(id, PACE.draw);
        hand.submit(asks[0].seat, { type: 'draw' });
        this.emit(hand);
        continue;
      }
      const picks = await Promise.all(asks.map(async (req) => {
        const obs = match.observe(req.seat);
        if (req.seat === ME) return { seat: ME, act: await this.mine(id, obs, req) };
        return { seat: req.seat, act: this.bots[req.seat].decide(obs, req) };
      }));
      this.check(id);
      const quiet = picks.every((p) => p.act.type === 'pass');
      if (!quiet && !picks.some((p) => p.seat === ME && p.act.type !== 'pass')) await this.sleep(id, asks[0].kind === 'turn' ? PACE.think : PACE.claim);
      for (const { seat, act } of picks) hand.submit(seat, act);
      this.emit(hand);
      await this.sleep(id, picks.some((p) => p.act.type in CALLS) ? PACE.call : quiet ? 0 : PACE.drop);
    }
    await this.finish(id, match, hand);
  }

  /** 胡牌、流局之後的畫面 @private @param {number} id @param {Match} match @param {any} hand */
  async finish(id, match, hand) {
    const r = hand.result, before = match.points;
    await this.sleep(id, PACE.reveal);
    this.revealed = true;
    this.onChange();
    if (r.type === 'win') for (const [n, win] of r.wins.entries()) await this.show(id, { type: 'win', win, winType: r.winType, loser: r.loser, tile: r.tile, dora: r.dora, ura: match.hand?.players[win.seat].ready.declared ? r.ura : [], hand: r.revealed[win.seat], last: n === r.wins.length - 1 });
    else await this.sleep(id, PACE.reveal);
    match.finishHand();
    await this.show(id, { type: 'scores', reason: r.reason, tenpai: r.reason === '荒牌流局' ? r.tenpai : null, before, after: match.points, deltas: match.points.map((p, i) => p - before[i]) });
  }

  /** @private @param {number} id @param {any} screen */
  async show(id, screen) {
    this.screen = { ...screen, at: this.clock.now() };
    this.onChange();
    const wait = new Promise((done) => { this.proceed = () => done(null); });
    if (this.options.autoPlay) await Promise.race([wait, this.sleep(id, PACE.auto)]); else await wait;
    this.proceed = null;
    this.check(id);
    this.screen = null;
    this.onChange();
  }

  /** 牌局事件 → 喊出來的字、飛牌；再交給外面放聲音 @private @param {any} hand */
  emit(hand) {
    const events = hand.drainEvents(), at = this.clock.now();
    for (const e of events) {
      if (e.type === 'discard') { this.flying = { seat: e.seat, tile: e.tile, from: e.data.fromDrawn ? 'drawn' : 'hand', at }; if (e.data.ready) this.call(e.seat, '立直'); }
      else if (e.type in CALLS) this.call(e.seat, CALLS[/** @type {keyof typeof CALLS} */ (e.type)]);
      else if (e.type === 'win') for (const w of hand.result.wins) this.call(w.seat, e.data.winType === 'tsumo' ? '自摸' : '和');
      else if (e.type === 'exhaustiveDraw') this.call(-1, hand.result.reason);
    }
    this.onEvents(events);
    this.onChange();
  }

  /** @private @param {number} seat @param {string} text */
  call(seat, text) {
    const at = this.clock.now();
    this.calls = [...this.calls.filter((c) => at - c.at < 1200 && c.seat !== seat), { seat, text, at }];
  }

  // ------------------------------------------------------------ 你的決定

  /** 這一步輪到你：自動的先處理，其餘等你按 @private @param {number} id @param {any} obs @param {any} req */
  async mine(id, obs, req) {
    if (this.options.autoPlay) { if (req.kind === 'turn') await this.sleep(id, PACE.think); return this.bots[ME].decide(obs, req); }
    const auto = this.automatic(obs, req);
    if (auto) { if (req.kind === 'turn') await this.sleep(id, PACE.own); return auto; }
    this.begin(req);
    const act = await new Promise((done) => { this.answer = done; this.tick(id); });
    this.ask = this.answer = null;
    this.check(id);
    return act;
  }

  /** 開著自動和牌、不吃碰槓、自動摸切，或立直後沒得選：直接做；不是就回傳 null @param {any} obs @param {any} req */
  automatic(obs, req) {
    const o = req.options, win = o.find((/** @type {any} */ x) => x.type === 'tsumo' || x.type === 'ron');
    if (win) return this.options.autoWin ? win : null;
    if (req.kind !== 'turn') return this.options.noCall ? { type: 'pass' } : null;
    const others = o.some((/** @type {any} */ x) => x.type !== 'discard'), me = obs.seats[ME];
    if (me.ready.declared && !others) return o[0];
    if (me.ready.declared && this.options.noCall) return o.find((/** @type {any} */ x) => x.type === 'discard');
    return this.options.autoDrop && me.drawn !== null ? o.find((/** @type {any} */ x) => x.type === 'discard' && !x.ready && x.tile === me.drawn) ?? null : null;
  }

  /** @private @param {any} req */
  begin(req) {
    const has = (/** @type {(o:any)=>boolean} */ f) => req.options.some(f), ids = [];
    if (has((o) => o.type === 'chow')) ids.push('chow');
    if (has((o) => o.type === 'pong')) ids.push('pong');
    if (has((o) => /kong/i.test(o.type))) ids.push('kong');
    if (has((o) => o.ready)) ids.push('ready');
    if (has((o) => o.type === 'abort')) ids.push('abort');
    if (has((o) => o.type === 'ron')) ids.push('ron');
    if (has((o) => o.type === 'tsumo')) ids.push('tsumo');
    if (ids.length) ids.push('pass');
    this.ask = { req, mode: 'main', buttons: ids.map((id) => ({ id, label: LABELS[/** @type {keyof typeof LABELS} */ (id)] })), variants: [], selectable: this.tiles(req, false), base: TURN_MS };
    this.onChange();
  }

  /** @private @param {any} req @param {boolean} ready @returns {Set<number>} */
  tiles(req, ready) { return new Set(req.kind === 'turn' ? req.options.filter((/** @type {any} */ o) => o.type === 'discard' && !!o.ready === ready).map((/** @type {any} */ o) => o.tile) : []); }

  /** 倒數：先扣這一手的 5 秒，再扣這一局的 20 秒 @private @param {number} id */
  tick(id) {
    const ask = this.ask;
    let last = this.clock.now();
    const step = () => {
      if (id !== this.turnOf || !ask || this.ask !== ask) return;
      const now = this.clock.now(), spent = this.options.timer ? now - last : 0;
      last = now;
      const from = Math.min(ask.base, spent);
      ask.base -= from;
      this.bank = Math.max(0, this.bank - (spent - from));
      if (this.options.timer && ask.base <= 0 && this.bank <= 0) return this.timeout();
      this.onChange();
      this.clock.setTimeout(step, 200);
    };
    this.clock.setTimeout(step, 200);
  }

  /** @private */
  timeout() {
    const { req } = /** @type {Ask} */ (this.ask);
    if (req.kind !== 'turn') return this.send({ type: 'pass' });
    const drawn = this.match?.hand?.players[ME].drawn, list = req.options.filter((/** @type {any} */ o) => o.type === 'discard' && !o.ready);
    this.send(list.find((/** @type {any} */ o) => o.tile === drawn) ?? list[list.length - 1]);
  }

  /** @private @param {any} act */
  send(act) { const done = this.answer; this.answer = null; done?.(act); }

  /** 按按鈕 @param {string} id @returns {boolean} */
  press(id) {
    const ask = this.ask;
    if (!ask || !this.answer) return false;
    const o = ask.req.options, turn = ask.req.kind === 'turn';
    if (id === 'pass' || id === 'back') {
      if (ask.mode !== 'main') { ask.mode = 'main'; ask.variants = []; ask.selectable = this.tiles(ask.req, false); }
      else if (!turn) this.send({ type: 'pass' });
      else if (this.match?.hand?.players[ME].ready.declared) this.send(o.find((/** @type {any} */ x) => x.type === 'discard')); // 立直後放著不胡、不槓：摸什麼打什麼
      else ask.buttons = [];
      this.onChange();
      return true;
    }
    if (!ask.buttons.some((b) => b.id === id)) return false;
    if (id === 'ready') { ask.mode = 'ready'; ask.selectable = this.tiles(ask.req, true); this.onChange(); return true; }
    const list = id === 'chow' ? this.chows(o, ask.req.tile) : id === 'kong' ? o.filter((/** @type {any} */ x) => /kong/i.test(x.type)).map((/** @type {any} */ x) => ({ label: '槓', tiles: Array(4).fill((x.kind ?? kindOf(ask.req.tile)) * 4 + 1), action: x })) : [{ label: '', tiles: [], action: o.find((/** @type {any} */ x) => x.type === id) }];
    if (list.length === 1) this.send(list[0].action);
    else { ask.mode = 'variants'; ask.variants = list; this.onChange(); }
    return true;
  }

  /** 每一種吃法；手上同一種五有赤有普通時，兩種都列 @private @param {any[]} options @param {number} tile */
  chows(options, tile) {
    const hand = this.match?.hand?.players[ME].hand ?? [], k = kindOf(tile);
    return options.filter((o) => o.type === 'chow').flatMap((o) => {
      const [a, b] = [o.base, o.base + 1, o.base + 2].filter((x) => x !== k).map((x) => { const have = hand.filter((id) => kindOf(id) === x); return [have.find(isRedFive), have.find((id) => !isRedFive(id))].filter((id) => id !== undefined); });
      return a.flatMap((x) => b.map((y) => ({ label: '吃', tiles: /** @type {number[]} */ ([x, y]), action: { ...o, tiles: [x, y] } })));
    });
  }

  /** 選吃法、槓哪一種 @param {number} n */
  choose(n) { const v = this.ask?.variants[n]; if (!v || !this.answer) return false; this.send(v.action); return true; }

  /** 打牌 @param {number} tile */
  discard(tile) {
    const ask = this.ask;
    if (!ask || !this.answer || ask.mode === 'variants' || !ask.selectable.has(tile)) return false;
    this.send(ask.req.options.find((/** @type {any} */ o) => o.type === 'discard' && o.tile === tile && !!o.ready === (ask.mode === 'ready')));
    return true;
  }

  /** 結算畫面按確認 */
  next() { if (!this.proceed) return false; this.proceed(); return true; }

  /** 改設定；等你決定時打開代打或自動，馬上接手 @param {Partial<Options>} patch */
  set(patch) {
    Object.assign(this.options, patch);
    const ask = this.ask;
    if (ask && this.answer && this.match) {
      const obs = this.match.observe(ME), act = this.options.autoPlay ? this.bots[ME].decide(obs, ask.req) : this.automatic(obs, ask.req);
      if (act) this.send(act);
    }
    if (this.options.autoPlay) this.next();
    this.onChange();
  }

  // ------------------------------------------------------------ 給畫面的資料

  /** 打掉這張之後聽哪些牌、各剩幾張、會不會振聽；沒聽回傳 null。tile 給 null 就是看現在的手牌 @param {number|null} tile */
  waitsAfter(tile) {
    const hand = this.match?.hand, p = hand?.players[ME];
    if (!hand || !p) return null;
    const held = tile === null ? p.hand : [...p.hand, ...(p.drawn === null ? [] : [p.drawn])].filter((id) => id !== tile);
    if (held.length % 3 !== 1) return null;
    const list = waits(countsOfIds(held), 4 - p.melds.length);
    if (!list.length) return null;
    const obs = /** @type {Match} */ (this.match).observe(ME), left = unseenCounts(obs, ME), river = new Set([...p.discards.map((d) => kindOf(d.tile)), ...(tile === null ? [] : [kindOf(tile)])]);
    for (const id of hand.doraIndicators) if (left[kindOf(id)]) left[kindOf(id)]--;
    return { waits: list.map((kind) => ({ kind, left: left[kind] })), furiten: p.passedForever || (tile === null && p.passed) || list.some((k) => river.has(k)) };
  }

  /** 輪到你時，替你打的那個電腦會怎麼做；只給它看你看得到的（開著看四家手牌也一樣） @returns {import('../../ai/riichi/bots.js').Advice|null} */
  advice() {
    const { ask, match } = this;
    if (!this.options.advice || !ask || !this.answer || !match) return null;
    if (ask.advice === undefined) ask.advice = this.bots[ME].advise?.(match.observe(ME), ask.req) ?? null;
    return ask.advice;
  }

  /** @returns {any} 還沒開局回傳 null */
  frame() {
    const match = this.match, hand = match?.hand;
    if (!match || !hand) return null;
    const obs = match.observe(this.options.peek ? -1 : ME), r = hand.result;
    // 局末亮牌：胡的人、聽牌的人（observe 已經處理）；亮之前先蓋著
    if (r && !this.revealed && !this.options.peek) for (const s of obs.seats) if (s.seat !== ME) { s.hand = null; s.drawn = null; }
    return { obs, points: match.points, now: this.clock.now(), ask: this.ask, advice: this.advice(), bank: this.bank, options: { ...this.options }, calls: this.calls, flying: this.flying, screen: this.screen, over: !!r, revealed: this.revealed, doraKinds: hand.doraIndicators.map((id) => doraOf(kindOf(id))), names: this.names, seed: this.seed };
  }
}
