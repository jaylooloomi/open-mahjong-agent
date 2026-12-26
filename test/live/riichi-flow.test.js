// @ts-check
/** 日麻看畫面打牌：主控、保護規則用 13 張、赤五、立直的情況各走一次。 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createController } from '../../src/live/controller.js';
import { decide } from '../../src/live/decide.js';
import { LIVE_GAMES, liveGame } from '../../src/live/games.js';
import { createMemory } from '../../src/live/memory.js';
import { phaseOf } from '../../src/live/phase.js';
import { seen } from '../../src/live/table-state.js';
import { viewOf } from '../../src/live/view.js';
import { X, fakeTable, runFor, table, tiles } from './helpers.js';

/** @typedef {import('../../src/live/table-state.js').TableState} TableState */
const GAME = LIVE_GAMES.riichi, NONE = [[], [], [], []];
const BASE = { roundWind: 0, seatWind: 0, dealer: /** @type {[number, number]} */ ([0, 0]), badges: [0, 0, 0, 0], melds: ['', '', '', ''], rivers: ['', '', '', ''], wall: 60, last: /** @type {false} */ (false) };
/** 一張日麻牌桌 @param {Parameters<typeof table>[0]} o @param {Partial<TableState>} [more] @returns {TableState} */
const desk = (o, more = {}) => ({ ...table({ ...BASE, ...o }), dora: seen(['9m']), points: seen([25000, 25000, 25000, 25000]), honba: seen(0), deposits: seen(0), roundHand: seen(0), riverSide: [null, null, null, null], banned: seen([]), ...more });
/** @param {(at:number) => TableState} look @param {(x:number, at:number) => void} [onClick] */
function start(look, onClick) {
  const fake = fakeTable({ look, onClick });
  Object.assign(fake.adapter, { game: 'riichi', rules: {} });
  Object.assign(fake.adapter.defaults, { watch: true, autoDrop: true });
  return { fake, controller: createController({ adapter: fake.adapter, io: fake.io }) };
}
const intents = (/** @type {ReturnType<typeof fakeTable>} */ fake) => fake.log.filter((e) => e.t === 'decision').map((e) => e.intent.type);
/** 只問一次現在會做什麼 @param {TableState} s @param {import('../../src/live/memory.js').Memory} [memory] @param {number} [now] */
function ask(s, memory = createMemory(GAME.hand), now = 0) {
  const view = viewOf(s, memory, now);
  return decide({ view, memory, phase: phaseOf(view, memory), brain: GAME.createBrain(), settings: { now, readyWait: 600, stakes: null, minCoins: 0, autoDrop: true, isWin: GAME.isWin, winSoon: GAME.winSoon } });
}
/** 立直之後的記憶 @param {string} hand @param {number} [melds] */
const riichi = (hand, melds = 0) => Object.assign(createMemory(GAME.hand), { ready: { tiles: tiles(hand), melds }, badges: [true, false, false, false] });

test('不分底台；七對子、國士也算胡和聽牌', () => {
  assert.deepEqual([liveGame('riichi').hand, GAME.stakes, GAME.mostDraws], [13, false, 74]);
  const counts = (/** @type {string} */ t) => { const c = new Array(34).fill(0); for (const x of tiles(t)) c['ESWNCFP'.includes(x) ? 27 + ['E', 'S', 'W', 'N', 'C', 'F', 'P'].indexOf(x) : 'mps'.indexOf(x[1]) * 9 + Number(x[0]) - 1]++; return c; };
  const pairs = counts('1m 1m 3m 3m 5p 5p 7p 7p 9s 9s E E N');
  assert.deepEqual(GAME.waits?.(pairs, 4, pairs), [30]);
  assert.equal(GAME.isWin?.(counts('1m 1m 3m 3m 5p 5p 7p 7p 9s 9s E E N N'), 4), true);
  assert.equal(GAME.waits?.(counts('1m 9m 1p 9p 1s 9s E S W N C F P'), 4, new Array(34).fill(0)).length, 13);
  assert.deepEqual(GAME.waits?.(counts('1m 1m 1m 1m 2m 3m 4m 5m 6m 7m 8m 9m 9m'), 4, counts('1m 1m 1m 1m')).includes(0), false, '四張都用掉的不可能再來');
});

test('立直：先按「立直」，看到按下去了才打牌；之後等沙盒自己摸切，不搶著點', async () => {
  const hand = '2m 3m 4m 5m 6m 7m 2p 3p 4p 6s 7s 8s 8s';
  let pressed = false, done = 0;
  const { fake, controller } = start((at) => (done ? desk({ hand: hand.replace('8s 8s', '8s 8s'), drawn: at - done > 2000 && at - done < 4500 ? 'N' : '', badges: [1, 0, 0, 0], rivers: ['E', '', '', ''], wall: 59 }) : desk({ hand, drawn: 'E', buttons: pressed ? 'ready* pass' : 'ready pass', prompt: 'turn' })), (x, at) => { if (x === X.ready) pressed = true; else if (pressed) done = at; });
  await runFor(controller, fake, 8000);
  assert.deepEqual(fake.clicks.map((c) => c.x), [X.ready, 2000, 2000], '立直鈕、打東（點兩下）；摸到的北沒有點');
  assert.deepEqual(controller.memory.ready?.tiles, tiles(hand));
});

test('立直後沙盒太久沒自己打掉：四秒後才自己點', () => {
  const s = desk({ hand: '', drawn: 'N', prompt: 'none', badges: [1, 0, 0, 0] }), m = riichi('2m 3m 4m 5m 6m 7m 2p 3p 4p 6s 7s 8s 8s');
  assert.equal(ask(s, m).intent.type, 'wait');
  m.waits.autoDrop = 0;
  assert.equal(ask(s, m, 4100).intent.type, 'discard');
});

test('碰有役的字牌，接著打一張不是剛碰的', async () => {
  let taken = false;
  const hand = '2m 3m 4m 0p 5p 5p 7s 8s 9s 1s 1s C C', after = '2m 3m 4m 0p 5p 5p 7s 8s 9s 1s 1s';
  const { fake, controller } = start(() => (taken ? desk({ hand: after.slice(0, -3), drawn: '1s', prompt: 'none', melds: ['C C C', '', '', ''] }) : desk({ hand, buttons: 'pong pass', prompt: 'claim', rivers: ['', 'C', '', ''], last: [1, 'C'] })), (x) => { if (x === X.pong) taken = true; });
  await runFor(controller, fake, 2500);
  assert.equal(fake.clicks[0].x, X.pong, '中：有役，碰');
  assert.equal(intents(fake)[1], 'discard');
  assert.ok(!['C'].includes(fake.log.filter((e) => e.t === 'decision')[1].intent.tile));
});

test('喊立直的大字蓋住箭頭：等看得到是哪張再決定；一直看不到才跳過', async () => {
  const hand = '2m 3m 4m 0p 5p 5p 7s 8s 9s 1s 1s C C', claim = (/** @type {boolean} */ hidden) => desk({ hand, buttons: 'pong pass', prompt: 'claim', rivers: ['', 'C', '', ''], last: hidden ? false : [1, 'C'] });
  const a = start((at) => claim(at < 1200));
  await runFor(a.controller, a.fake, 1900);
  assert.equal(a.fake.clicks[0].x, X.pong);
  const b = start(() => claim(true));
  await runFor(b.controller, b.fake, 3000);
  assert.equal(b.fake.clicks[0].x, X.pass);
});

test('吃的時候說清楚用掉哪兩張（赤五、普通五分開），選第幾種也對', () => {
  const s = desk({ hand: '2m 3m 4m 3p 0p 5p 6p 7s 8s 9s 1s 1s C', buttons: 'chow pass', prompt: 'claim', rivers: ['', '', '', '4p'], last: [3, '4p'] }), view = viewOf(s, createMemory(GAME.hand), 0);
  const ate = (/** @type {number[]} */ use) => GAME.createBrain({ bot: { decide: () => ({ type: 'chow', base: 12, tiles: use }) } }).claim(view, createMemory(GAME.hand));
  // 赤五筒是 52 號；普通的五筒、六筒是 53、56
  assert.deepEqual(ate([53, 56]), { type: 'chow', tiles: ['4p', '5p', '6p'], claimed: '4p', choice: { index: 3, of: 4 } });
  assert.deepEqual(ate([52, 56]), { type: 'chow', tiles: ['4p', '0p', '6p'], claimed: '4p', choice: { index: 2, of: 4 } });
});

test('食替：碰了之後不打同一種；畫面上變暗的也不打', () => {
  const m = createMemory(GAME.hand);
  m.claim = { kind: 'chow', claimed: '4m', tiles: ['4m', '5m', '6m'], rest: tiles('1p 1p 2p 3p 4p 4m 7m 9s 9s 9s P'), at: 0, confirmed: true };
  const brain = GAME.createBrain(), view = viewOf(desk({ hand: '4m 7m 1p 1p 2p 3p 4p 9s 9s 9s', drawn: 'P' }, { banned: seen(['P']) }), m, 0), a = brain.turn(view, m, new Set());
  assert.ok(a?.type === 'discard' && !['4m', '7m', 'P'].includes(a.tile), JSON.stringify(a));
});

test('湊成了但胡鈕沒亮（沒有役）：只等一下就照常打；胡鈕亮著就胡', () => {
  const own = { melds: ['5p 6p 7p', '', '', ''] }, hand = '1m 2m 3m 7s 8s 9s 2p 2p 3s 4s', m = createMemory(GAME.hand);
  m.own = { read: [tiles('5p 6p 7p')], known: [] };
  assert.equal(ask(desk({ ...own, hand, drawn: '5s' }), m).intent.type, 'wait');
  m.waits.winSoon = 0;
  assert.equal(ask(desk({ ...own, hand, drawn: '5s' }), m, 900).intent.type, 'discard');
  const lit = desk({ ...own, hand, drawn: '5s', buttons: 'win^~ pass', prompt: 'turn' });
  assert.equal(ask(lit, m, 900).intent.type, 'win');
});

test('立直後暗槓：聽的牌不變才槓（G4）', () => {
  const kong = (/** @type {string} */ hand, /** @type {string} */ drawn) => ask(desk({ hand, drawn, buttons: 'kong pass', prompt: 'turn', badges: [1, 0, 0, 0] }), riichi(hand)).intent.type;
  assert.equal(kong('E E E 2m 3m 4m 5p 6p 7p 1s 2s 9s 9s', 'E'), 'concealedKong');
  assert.notEqual(kong('3m 3m 3m 4m 5m 5p 6p 7p 7s 8s 9s 9s 9s', '3m'), 'concealedKong', '槓了聽的牌會變');
});

test('結算面板按確認、再來一場照按；換局清掉上一局', async () => {
  /** @type {'play'|'result'|'end'|'next'} */
  let stage = 'play';
  const { fake, controller } = start((at) => (stage === 'play' && at > 2500 ? ((stage = 'result'), desk({})) : stage === 'result' ? { ...table({ buttons: 'close' }), screen: 'result' } : stage === 'end' ? { ...table({ buttons: 'again' }), screen: 'matchEnd' } : desk({ hand: '1m 2m 3m 4m 5m 6m 7m 8m 9m 1p 2p 3p E', rivers: stage === 'play' ? ['N', 'S', '', ''] : ['', '', '', ''] })), (x) => { stage = x === X.close ? 'end' : 'next'; });
  await runFor(controller, fake, 9000);
  assert.deepEqual(fake.clicks.map((c) => c.x), [X.close, X.again]);
  assert.equal(controller.memory.hand, 2);
  assert.deepEqual(controller.memory.rivers, NONE);
  assert.equal(fake.log.filter((e) => e.t === 'matchEnd').length, 1);
});

test('九種九牌：電腦要流局就按「流局」', () => {
  const s = desk({ hand: '1m 9m 1p 9p 1s 9s E S W 3m 4p 6s 7s', drawn: 'N', buttons: 'abort pass', prompt: 'turn', wall: 69 });
  assert.equal(ask(s).intent.type, 'abort');
});
