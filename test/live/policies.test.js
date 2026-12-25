// @ts-check
/** 保護規則 G1～G15：每條至少重現一次當時的實戰狀況，再證明不該擋的時候不會亂擋。 */
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { createController } from '../../src/live/controller.js';
import { decide } from '../../src/live/decide.js';
import { observe, seeMelds } from '../../src/live/memory.js';
import { phaseOf } from '../../src/live/phase.js';
import { stick } from '../../src/live/policies/g09-melds-twice.js';
import { isNewHand, wallGrew } from '../../src/live/policies/g08-new-hand.js';
import { LIVE_GAMES, liveGame } from '../../src/live/games.js';
import { afterClaimHand, restAfterClaim } from '../../src/live/policies/g10-after-claim.js';
import { INTENT_POLICIES, POLICIES } from '../../src/live/policies/index.js';
import * as g01 from '../../src/live/policies/g01-self-draw.js';
import * as g02 from '../../src/live/policies/g02-claim-win.js';
import * as g03 from '../../src/live/policies/g03-no-pass-after-win.js';
import * as g04 from '../../src/live/policies/g04-ready-concealed-kong.js';
import * as g05 from '../../src/live/policies/g05-wait-for-draw.js';
import * as g06 from '../../src/live/policies/g06-ready-added-kong.js';
import * as g07 from '../../src/live/policies/g07-ready-confirmed.js';
import * as g11 from '../../src/live/policies/g11-stakes.js';
import * as g12 from '../../src/live/policies/g12-never-pay.js';
import * as g13 from '../../src/live/policies/g13-capture-retry.js';
import * as g14 from '../../src/live/policies/g14-min-coins.js';
import * as g15 from '../../src/live/policies/g15-cancel-auto.js';
import { seen } from '../../src/live/table-state.js';
import { viewOf } from '../../src/live/view.js';
import { SETTINGS, X, fakeTable, groups, lit, memoryOf, readyMemory, runFor, table, tiles, view } from './helpers.js';

/** @typedef {import('../../src/live/table-state.js').Intent} Intent */
/** @typedef {import('../../src/live/table-state.js').TableState} TableState */
/** @typedef {import('../../src/live/decide.js').Brain} Brain */
/** @typedef {import('../../src/live/policies/index.js').Settings} Settings */

/** @type {Intent} */
const WIN = { type: 'win' }, PASS = { type: 'pass' }, AGAIN = { type: 'again' }, PICK = { type: 'pickTable' };
/** @param {string} tile @param {{ready?:boolean, fromDrawn?:boolean}} [o] @returns {Intent} */
const discard = (tile, { ready = false, fromDrawn = false } = {}) => ({ type: 'discard', tile, ready, fromDrawn });
/** 打摸到的那張 @param {string} tile */
const drop = (tile) => discard(tile, { fromDrawn: true });
/** @param {Partial<Settings>} [o] @returns {Settings} */
const set = (o = {}) => ({ ...SETTINGS, ...o });
/** 照測試說的做的電腦；沒說要做什麼卻被問到就算錯 @param {Partial<Brain>} [o] @returns {Brain} */
const brainOf = (o = {}) => ({ turn: () => assert.fail('不該問電腦打哪張'), claim: () => assert.fail('不該問電腦要不要吃碰'), ...o });
/** 從畫面走到決定：情況由 phase.js 判斷 @param {TableState} state @param {import('./helpers.js').Memory} memory @param {{brain?:Brain, now?:number, minCoins?:number, stakes?:import('../../src/live/table-state.js').StakesRule}} [o] */
function run(state, memory, { brain = brainOf(), now = 0, minCoins = 0, stakes } = {}) {
  const v = viewOf(state, memory, now);
  return decide({ view: v, memory, phase: phaseOf(v, memory), brain, settings: set({ now, minCoins, ...(stakes ? { stakes } : {}) }) });
}
/** 不在牌桌的畫面 @param {'lobby'|'pick'|'matchEnd'|'popup'} screen @param {string} buttons @param {[number, number]} [stakes] @returns {TableState} */
const off = (screen, buttons, stakes) => ({ at: 0, screen, buttons: lit(buttons), prompt: seen(/** @type {const} */ ('none')), ...(stakes ? { stakes: seen({ base: stakes[0], perTai: stakes[1] }) } : {}) });
/** 選桌清單上的一列 @param {[number, number]} [stakes] */
const pickRow = (stakes) => { const s = off('pick', 'pickTable'); if (stakes) /** @type {any} */ (s.buttons)[0].stakes = { base: stakes[0], perTai: stakes[1] }; return s; };

test('保護規則有 15 條，編號與檔名連續，每條都有 id、title、stage', async () => {
  const dir = new URL('../../src/live/policies/', import.meta.url), files = readdirSync(dir).filter((f) => f !== 'index.js').sort();
  assert.equal(POLICIES.length, 15);
  assert.deepEqual(POLICIES.map((p) => p.id), Array.from({ length: 15 }, (_, i) => `G${i + 1}`));
  assert.deepEqual(files.map((f) => f.slice(0, 4)), POLICIES.map((_, i) => `g${String(i + 1).padStart(2, '0')}-`));
  for (const [i, f] of files.entries()) assert.equal(await import(new URL(f, dir).href), POLICIES[i], f);
  for (const p of POLICIES) {
    assert.ok(p.title.length > 0, p.id);
    assert.ok(['intent', 'memory', 'view', 'click', 'capture'].includes(p.stage), p.id);
  }
  assert.equal(new Set(POLICIES.map((p) => p.title)).size, 15);
  assert.deepEqual(INTENT_POLICIES.map((p) => p.id), POLICIES.filter((p) => p.stage === 'intent').map((p) => p.id), '改決定的規則照編號順序，一條都不能漏');
});

// ── G1 自摸 ──
/** 碰了 9 筒、手上還有 789 筒，沒聽牌 */
const PONG9 = '9p 9p 9p', NOT_READY = '1m 2m 3m 4m 5m 6m 7p 8p 9p 2s 4s E N';
/** 同樣碰了 9 筒，聽 3 條 */
const WAIT_3S = '1m 2m 3m 4m 5m 6m 7p 8p 9p 2s 4s E E';

test('G1：手上有 789 筒、碰過 9 筒，加槓鈕被認成胡：不按，改問電腦（不能再選胡）', () => {
  const state = table({ hand: NOT_READY, drawn: 'S', prompt: 'turn', buttons: 'win' }), memory = memoryOf({ own: { read: groups(PONG9), known: [] } });
  assert.equal(g01.apply(WIN, viewOf(state, memory, 0), memory), null);
  /** @type {string[][]} */
  const banned = [];
  const { intent, changed } = run(state, memory, { brain: brainOf({ turn: (v, m, b) => { banned.push([...b]); return drop('S'); } }) });
  assert.deepEqual(intent, drop('S'));
  assert.deepEqual(banned, [['win']]);
  assert.deepEqual(changed, [{ id: 'G1', from: WIN, to: null }]);
});

test('G1：手牌只讀到 5 張：不按胡也不亂打，再看一張', () => {
  const { intent } = run(table({ hand: '9p 2s 4s E N', drawn: 'S', prompt: 'turn', buttons: 'win' }), memoryOf());
  assert.equal(intent.type, 'wait');
});

test('G1：真的湊成胡就按；報聽後摸到的看不清、或認到「自摸」兩個字，也按', () => {
  assert.deepEqual(run(table({ hand: WAIT_3S, drawn: '3s', prompt: 'turn', buttons: 'win' }), memoryOf()), { intent: WIN, changed: [] });
  assert.deepEqual(run(table({ hand: '2s 2s', drawn: '?', prompt: 'turn', buttons: 'win' }), readyMemory(WAIT_3S, PONG9)).intent, WIN);
  assert.deepEqual(run(table({ hand: '9p 2s 4s E E', drawn: '3s', prompt: 'turn', buttons: 'win~' }), memoryOf()).intent, WIN);
});

test('G1：報聽後摸到的不是要胡的牌：胡鈕亮著也不按，摸什麼打什麼', () => {
  assert.deepEqual(run(table({ hand: WAIT_3S, drawn: '9s', prompt: 'turn', buttons: 'win' }), readyMemory(WAIT_3S, PONG9)).intent, drop('9s'));
});

test('G1：認到「自摸」兩個字、手牌也有聽牌：摸牌認錯了照樣按（不能因為一張牌認錯就把胡的牌打掉）', () => {
  const o = { hand: WAIT_3S, drawn: '9s', prompt: /** @type {const} */ ('turn') };
  assert.deepEqual(run(table({ ...o, buttons: 'win~' }), readyMemory(WAIT_3S, PONG9)).intent, WIN);
  assert.deepEqual(run(table({ ...o, buttons: 'win~' }), memoryOf()).intent, WIN);
  assert.equal(g01.apply(WIN, view({ ...o, hand: NOT_READY, buttons: 'win~' }), memoryOf()), null, '沒聽牌就不會是自摸');
});

test('G1：位置、顏色、「自摸」兩個字都對：手牌看起來沒聽也照按（是手牌認錯了）', () => {
  const o = { hand: NOT_READY, drawn: '9s', prompt: /** @type {const} */ ('turn') };
  assert.deepEqual(run(table({ ...o, buttons: 'win^~' }), memoryOf()), { intent: WIN, changed: [] });
  assert.equal(g01.apply(WIN, view({ ...o, buttons: 'win^' }), memoryOf()), null, '只有顏色對還不夠');
});

test('G1：手牌一直讀不全，最多等 3 秒（想牌時間短的桌 1.8 秒）：顏色是自摸專用的就按胡，不是就不按、去打牌', () => {
  const at = (/** @type {string} */ buttons, /** @type {number} */ now, pace = 1) => g01.apply(WIN, view({ hand: '9p 2s 4s E N', drawn: '3s', prompt: 'turn', buttons }), memoryOf({ waits: { unsure: 1000 } }), set({ now, pace }));
  assert.deepEqual([at('win^', 3999)?.type, at('win^', 4000)?.type, at('win', 4000)], ['wait', 'win', null]);
  assert.deepEqual([at('win^', 2799, 0.6)?.type, at('win^', 2800, 0.6)?.type], ['wait', 'win']);
});

// ── G2 胡別人的牌 ──
test('G2：碰過 9 筒、沒聽牌卻亮胡鈕：不按胡，改按「不要」', () => {
  const state = table({ prompt: 'claim', buttons: 'win pass' }), memory = memoryOf({ tiles: tiles(NOT_READY), own: { read: groups(PONG9), known: [] } });
  assert.equal(g02.apply(WIN, viewOf(state, memory, 0), memory), null);
  const { intent, changed } = run(state, memory);
  assert.equal(intent.type, 'pass');
  assert.deepEqual(changed, [{ id: 'G2', from: WIN, to: null }]);
});

test('G2：胡被擋下、槓鈕也亮著：改問電腦要不要槓', () => {
  /** @type {Intent} */
  const kong = { type: 'kong', tile: '9p' };
  assert.deepEqual(run(table({ prompt: 'claim', buttons: 'win kong pong pass' }), memoryOf({ tiles: tiles(NOT_READY) }), { brain: brainOf({ claim: () => kong }) }).intent, kong);
});

test('G2：有聽牌、已經報聽、或手牌有認不出的：照按胡', () => {
  const o = { prompt: /** @type {const} */ ('claim'), buttons: 'win pass' };
  assert.deepEqual(run(table(o), memoryOf({ tiles: tiles(WAIT_3S) })), { intent: WIN, changed: [] });
  assert.deepEqual(run(table(o), readyMemory(NOT_READY, PONG9)).intent, WIN);
  assert.deepEqual(run(table({ ...o, hand: NOT_READY.replace('E N', 'E ?') }), memoryOf()).intent, WIN);
});

test('G2：手牌變暗、16 張只讀到右邊 14 張：不算讀得完整，照按胡', () => {
  // 聽 4 條 7 條；還沒記過手牌（程式剛開、剛換局），只能看畫面
  const v = view({ hand: '3m 4m 5m 6m 7m 8m 9m 1p 2p 3p 5s 6s E E', prompt: 'claim', buttons: 'win pass' });
  assert.deepEqual(g02.apply(WIN, v, memoryOf()), WIN);
});

test('G2：胡鈕的位置和顏色都對：手牌看起來沒聽也照按胡，不能改按碰（實戰：7 筒記成 6 筒，9 萬該胡卻去碰）', () => {
  const wrong = '9m 9m 1p 1p 3p 4p 5p 6p 8p 9p 1s 2s 3s 4s 5s 6s', memory = memoryOf({ tiles: tiles(wrong) });
  /** @type {Intent} */
  const pong = { type: 'pong', tile: '9m' };
  assert.deepEqual(run(table({ prompt: 'claim', buttons: 'pong win^ pass' }), memory, { brain: brainOf({ claim: () => pong }) }), { intent: WIN, changed: [] });
});

// ── G3 按胡後 3 秒 ──
test('G3：剛按過胡，3 秒內不按「不要」', () => {
  const state = table({ prompt: 'claim', buttons: 'pong pass' }), memory = Object.assign(readyMemory(WAIT_3S, PONG9), { winAt: 1000 });
  assert.equal(run(state, memory, { now: 1000 }).intent.type, 'wait');
  const { intent, changed } = run(state, memory, { now: 3999 });
  assert.equal(intent.type, 'wait');
  assert.deepEqual(changed.map((c) => c.id), ['G3']);
});

test('G3：剛好滿 3 秒、沒按過胡：照按「不要」；別的動作不受影響', () => {
  const v = view({ prompt: 'claim', buttons: 'pass' });
  assert.equal(g03.apply(PASS, v, memoryOf({ winAt: 1000 }), set({ now: 4000 })), PASS);
  assert.equal(g03.apply(PASS, v, memoryOf({ winAt: null }), set({ now: 0 })), PASS);
  assert.equal(g03.apply(PASS, v, memoryOf({ winAt: 0 }), set({ now: 10 }))?.type, 'wait', '時間從 0 起算也要算數');
  assert.equal(g03.apply(WIN, v, memoryOf({ winAt: 1000 }), set({ now: 1500 })), WIN);
});

test('G3：胡按了沒反應又重按：從最後一次按胡開始算 3 秒', async () => {
  // 按到第三次才有反應：胡鈕暗掉，按鈕列還留著
  let wins = 0, gone = Infinity;
  const fake = fakeTable({
    look: (at) => table({ prompt: 'claim', buttons: at >= gone ? 'pass' : 'win pass', wall: 40 }),
    onClick: (x, at) => { if (x === X.win && ++wins === 3) gone = at + 100; },
  });
  const c = createController({ adapter: fake.adapter, io: fake.io, brain: brainOf() });
  Object.assign(c.memory, readyMemory(WAIT_3S, PONG9), { wall: 40 });
  await runFor(c, fake, 8000);
  const last = fake.clicks.filter((k) => k.x === X.win).at(-1), pass = fake.clicks.find((k) => k.x === X.pass);
  assert.equal(wins, 3);
  assert.ok(last && pass, '最後還是要按「不要」');
  assert.ok(pass.at - last.at >= 3000, `最後一次按胡之後只過了 ${pass.at - last.at} 毫秒就按「不要」`);
});

// ── 聽牌後看不清楚就先等（12/23 12:13:57：摸牌動畫蓋住手牌約 3 秒，接著亮「自摸」；這時打出去就把胡的牌丟了） ──
test('報聽後摸到的牌被動畫蓋住：先等，不打出去；蓋太久才打，免得超時', () => {
  const memory = readyMemory(WAIT_3S, PONG9), covered = table({ hand: '?', drawn: '?' });
  assert.equal(run(covered, memory, { now: 1000 }).intent.type, 'wait');
  memory.waits.covered = 1000;
  assert.equal(run(covered, memory, { now: 5000 }).intent.type, 'wait');
  assert.deepEqual(run(covered, memory, { now: 7500 }).intent, drop('?'));
  assert.deepEqual(run(table({ hand: WAIT_3S, drawn: '9s' }), memory, { now: 5000 }).intent, drop('9s'), '看得清楚就馬上打');
});

test('在問要不要，卻沒有一個鈕亮著：是還沒看清楚，先等再說，不馬上按「不要」', () => {
  for (const memory of [readyMemory(WAIT_3S, PONG9), memoryOf({ tiles: tiles(WAIT_3S) })]) {
    const asked = table({ prompt: 'claim', buttons: 'pass' });
    assert.equal(run(asked, memory, { now: 1000 }).intent.type, 'wait');
    memory.waits.unlit = 1000;
    assert.equal(run(asked, memory, { now: 1800 }).intent.type, 'wait');
    assert.equal(run(asked, memory, { now: 3000 }).intent.type, 'pass');
  }
});

// ── G4 報聽後暗槓 ──
/** 三張 6 筒，聽 6 萬 9 萬 */
const TRIPLE_6P = '7m 8m 6p 6p 6p 1s 2s 3s 4s 5s 6s 7s 8s 9s E E';

test('G4：手上三張 6 筒、聽 6 萬 9 萬，摸到第四張：暗槓', () => {
  assert.deepEqual(run(table({ hand: TRIPLE_6P, drawn: '6p', prompt: 'turn', buttons: 'kong' }), readyMemory(TRIPLE_6P)), { intent: { type: 'concealedKong', tile: '6p' }, changed: [] });
});

test('G4：槓了聽的牌會變（666 帶 7 筒）：不槓，改打摸到的', () => {
  // 槓之前聽 5、7、8 筒，槓完只剩 7 筒
  const hand = '6p 6p 6p 7p 1s 2s 3s 4s 5s 6s 7s 8s 9s E E E';
  const { intent, changed } = run(table({ hand, drawn: '6p', prompt: 'turn', buttons: 'kong' }), readyMemory(hand));
  assert.deepEqual(intent, drop('6p'));
  assert.deepEqual(changed, [{ id: 'G4', from: { type: 'concealedKong', tile: '6p' }, to: null }]);
});

test('G4：手上不是三張、不知道是哪張、聽牌手有認不出的：不槓；還沒報聽的暗槓不管', () => {
  const v = view({ hand: TRIPLE_6P, drawn: '6p', prompt: 'turn', buttons: 'kong' });
  const kong = (/** @type {string|null} */ tile) => /** @type {Intent} */ ({ type: 'concealedKong', tile });
  assert.equal(g04.apply(kong('E'), v, readyMemory(TRIPLE_6P), SETTINGS), null);
  assert.equal(g04.apply(kong(null), v, readyMemory(TRIPLE_6P), SETTINGS), null);
  assert.equal(g04.apply(kong('6p'), v, readyMemory(TRIPLE_6P.replace('7m', '?')), SETTINGS), null);
  const own = kong('6p');
  assert.equal(g04.apply(own, v, memoryOf(), SETTINGS), own);
});

// ── G5 等摸牌出現 ──
/** 三張 7 條，聽 1 萬 4 萬 */
const TRIPLE_7S = '2m 3m 1p 2p 3p 4p 5p 6p 7p 8p 9p 7s 7s 7s E E';

test('G5：三張 7 條、槓鈕亮著、還沒看到摸牌：先等，看到第四張就暗槓', () => {
  const memory = readyMemory(TRIPLE_7S), state = table({ prompt: 'claim', buttons: 'kong? pass' });
  const first = run(state, memory, { now: 5000 }).intent;
  assert.equal(first.type === 'wait' && first.key, 'G5');
  memory.waits.G5 = 5000;
  assert.equal(run(state, memory, { now: 6499 }).intent.type, 'wait');
  assert.deepEqual(run(table({ drawn: '7s', hand: '', prompt: 'claim', buttons: 'kong? pass' }), memory, { now: 5600 }).intent, { type: 'concealedKong', tile: '7s' });
});

test('G5：等滿 1.5 秒還沒看到摸牌：真的是別人出牌，按「不要」', () => {
  const memory = Object.assign(readyMemory(TRIPLE_7S), { waits: { G5: 5000 } });
  assert.equal(run(table({ prompt: 'claim', buttons: 'kong? pass' }), memory, { now: 6500 }).intent.type, 'pass');
});

test('G5：能胡、槓鈕沒亮、手上沒刻子、還沒報聽：不等', () => {
  const claim = (/** @type {string} */ buttons) => view({ prompt: 'claim', buttons });
  assert.equal(run(table({ prompt: 'claim', buttons: 'win kong pass' }), readyMemory(TRIPLE_7S)).intent.type, 'win');
  assert.equal(run(table({ prompt: 'claim', buttons: 'pong pass' }), readyMemory(TRIPLE_7S)).intent.type, 'pass');
  assert.equal(g05.apply(PASS, claim('kong pass'), readyMemory(WAIT_3S, PONG9), SETTINGS), PASS);
  assert.equal(g05.apply(PASS, claim('kong pass'), memoryOf({ tiles: tiles(TRIPLE_7S) }), SETTINGS), PASS);
});

// ── G6 報聽後加槓 ──
/** 碰了 5 筒，聽 1 萬 4 萬 */
const PONG5 = '5p 5p 5p', AFTER_PONG5 = '2m 3m 1s 2s 3s 4s 5s 6s 7s 8s 9s E E';

test('G6：碰過 5 筒、聽牌後又摸到，只跳出右下角小框：加槓', () => {
  assert.deepEqual(run(table({ drawn: '5p', hand: '', buttons: 'kong?' }), readyMemory(AFTER_PONG5, PONG5)), { intent: { type: 'addedKong', tile: '5p' }, changed: [] });
});

test('G6：摸到的沒碰過，槓鈕是認錯的：不槓，摸什麼打什麼', () => {
  const { intent, changed } = run(table({ drawn: '9m', hand: '', prompt: 'turn', buttons: 'kong?' }), readyMemory(AFTER_PONG5, PONG5));
  assert.deepEqual(intent, drop('9m'));
  assert.deepEqual(changed, [{ id: 'G6', from: { type: 'addedKong', tile: '9m' }, to: null }]);
});

test('G6：吃過 5 筒不算碰過', () => {
  const v = view({ drawn: '5p', hand: '', buttons: 'kong' }, readyMemory(AFTER_PONG5, '4p 5p 6p'));
  assert.equal(g06.apply({ type: 'addedKong', tile: '5p' }, v, readyMemory(AFTER_PONG5, '4p 5p 6p'), SETTINGS), null);
});

test('G6：摸牌或副露看不清：手上沒刻子才用猜的', () => {
  /** @type {Intent} */
  const blind = { type: 'addedKong', tile: null };
  const plain = readyMemory(AFTER_PONG5, PONG5), triple = readyMemory(AFTER_PONG5.replace('1s 2s 3s', '7s 7s 7s'), PONG5);
  assert.equal(g06.apply(blind, view({ buttons: 'kong' }, plain), plain, SETTINGS), blind);
  assert.equal(g06.apply(blind, view({ buttons: 'kong' }, triple), triple, SETTINGS), null);
  // 還沒報聽：由電腦決定，不管
  assert.equal(g06.apply(blind, view({ hand: AFTER_PONG5, buttons: 'kong' }), memoryOf(), SETTINGS), blind);
});

test('G6：另一組副露看不清，但碰 5 筒那組看得到：已經確認了，照樣加槓', () => {
  const memory = memoryOf({ ready: { tiles: tiles('2m 3m 7s 7s 7s 1p 2p 3p E E'), melds: 2 }, own: { read: groups(PONG5), known: [] } });
  assert.deepEqual(run(table({ drawn: '5p', hand: '', prompt: 'turn', buttons: 'kong' }), memory).intent, { type: 'addedKong', tile: '5p' });
});

// ── G7 報聽要真的按成 ──
/** 打 3 筒就聽 */
const TO_READY = '1m 2m 3m 4m 5m 6m 7m 8m 9m 3p 5s 6s 7s E E N';
const DECLARE = discard('3p', { ready: true });

test('G7：想報聽但聽鈕沒亮：先等，等不到就照打、不算報聽', () => {
  const brain = brainOf({ turn: () => DECLARE }), state = table({ hand: TO_READY, drawn: 'N', prompt: 'turn', buttons: '' }), memory = memoryOf();
  const first = run(state, memory, { brain, now: 1000 }).intent;
  assert.equal(first.type === 'wait' && first.key, 'G7');
  memory.waits.G7 = 1000;
  assert.equal(run(state, memory, { brain, now: 2499 }).intent.type, 'wait');
  assert.deepEqual(run(state, memory, { brain, now: 2500 }).intent, discard('3p'));
});

test('G7：聽鈕亮著就報聽；不太確定的聽鈕不算；不報聽的牌不用等', () => {
  const at = (/** @type {string} */ buttons) => view({ hand: TO_READY, drawn: 'N', prompt: 'turn', buttons });
  assert.equal(g07.apply(DECLARE, at('ready'), memoryOf(), SETTINGS), DECLARE);
  assert.equal(g07.apply(DECLARE, at('ready?'), memoryOf(), SETTINGS)?.type, 'wait');
  const plain = discard('3p');
  assert.equal(g07.apply(plain, at(''), memoryOf(), SETTINGS), plain);
});

test('G7：報聽成立：聽鈕變成按下的樣子，或自己頭上出現標記', () => {
  assert.equal(g07.isReady({ pressed: true, badge: false }), true);
  assert.equal(g07.isReady({ pressed: false, badge: true }), true);
  assert.equal(g07.isReady({ pressed: false, badge: false }), false);
  assert.equal(g07.isReady({ badge: false }), false);
});

/** 打出 3 筒之後的假牌桌：聽鈕按 toggle 決定有沒有反應，0.2 秒後畫面才變 @param {{pressed:boolean, works:boolean}} o */
function readyTable({ pressed, works }) {
  let on = pressed, changeAt = Infinity, out = Infinity;
  const after = [...tiles(TO_READY).filter((t) => t !== '3p'), 'N'].join(' ');
  const fake = fakeTable({
    look: (at) => {
      if (at >= out) return table({ hand: after, wall: 50 });
      if (at >= changeAt) { on = !on; changeAt = Infinity; }
      const s = table({ hand: TO_READY, drawn: 'N', prompt: 'turn', buttons: 'ready', wall: 50 });
      /** @type {any} */ (s.buttons)[0].pressed = on;
      return s;
    },
    onClick: (x, at) => { if (x === X.ready && works) changeAt = at + 200; if (x >= 3000) out = at + 200; },
  });
  return { fake, c: createController({ adapter: fake.adapter, io: fake.io, brain: brainOf({ turn: () => DECLARE }) }) };
}

test('G7：聽鈕怎麼按都沒反應：牌照打，不進入報聽狀態（免得之後摸什麼打什麼）', async () => {
  const { fake, c } = readyTable({ pressed: false, works: false });
  await runFor(c, fake, 6500);
  assert.deepEqual(fake.clicks.map((k) => k.x), [X.ready, X.ready, X.ready, 3090, 3090]);
  assert.equal(c.memory.ready, null);
  assert.ok(c.memory.tiles && !c.memory.tiles.includes('3p'));
});

test('G7：聽鈕已經是按下去的（變成「取消聽」）：不能再按，直接打牌', async () => {
  const { fake, c } = readyTable({ pressed: true, works: true });
  await runFor(c, fake, 5000);
  assert.deepEqual(fake.clicks.map((k) => k.x), [3090, 3090], '再按一次就把報聽取消了');
  assert.ok(c.memory.ready);
});

// ── G8 換局 ──
test('G8：新局開始（剩餘張數連續兩次變多）：上一局的手牌、聽牌、吃碰都清掉', () => {
  const memory = Object.assign(readyMemory('3p', '1m 1m 1m|2m 2m 2m|3m 3m 3m|4m 4m 4m|5m 5m 5m'), { tiles: ['3p'], wall: 12, melds: [[], groups('E E E'), [], []], winAt: 5, coins: 900 });
  assert.deepEqual(observe(memory, table({ wall: 60 }), 100), []);
  assert.deepEqual(memory.tiles, ['3p'], '只看到一次可能是讀錯');
  assert.deepEqual(observe(memory, table({ wall: 60 }), 250).map((e) => e.t), ['newHand']);
  assert.deepEqual([memory.tiles, memory.ready, memory.winAt, memory.melds[1], memory.own.read], [null, null, null, [], []]);
  assert.deepEqual([memory.hand, memory.wall, memory.coins], [2, 60, 900]);
  // 9 條要用新的手牌判斷，不能拿上一局剩的 3 筒
  assert.equal(view({ prompt: 'claim', buttons: 'chow pass', hand: TO_READY }, memory).source, 'screen');
});

test('G8：剩餘張數讀不到時，四家牌河少了一半以上也算換局', () => {
  assert.equal(isNewHand({ wallUp: 0, before: 40, now: 3 }), true);
  assert.equal(isNewHand({ wallUp: 0, before: 40, now: 20 }), false, '剛好一半不算');
  assert.equal(isNewHand({ wallUp: 0, before: 40, now: null }), false, '讀不到牌河不能當作清空');
  assert.equal(isNewHand({ wallUp: 0, before: 1, now: 0 }), false, '剛開局：唯一一張棄牌被碰走，不是換局');
});

test('G8：剩餘張數只讀錯一次、或牌河被浮層蓋住：還是同一局', () => {
  const memory = memoryOf({ tiles: tiles(TO_READY), wall: 30, rivers: [tiles('1m 2m 3m'), tiles('E S'), tiles('9p'), tiles('1s 1s')] });
  for (const wall of [80, 30, 80, 29]) observe(memory, table({ wall }), 0);
  observe(memory, table({ wall: 28, rivers: ['', '', '9p', ''] }), 0);
  assert.equal(memory.hand, 1);
  assert.deepEqual(memory.tiles, tiles(TO_READY));
  assert.deepEqual(memory.rivers[0], tiles('1m 2m 3m'));
});

// ── G9 副露 ──
test('G9：副露認錯一次不算，連續兩次一樣才算；之後少讀到也不會消失', () => {
  const memory = memoryOf(), see = (/** @type {string} */ text) => { seeMelds(memory, 2, groups(text), 0); return memory.melds[2]; };
  assert.deepEqual(see('3s 3s 3s'), []);
  assert.deepEqual(see('8s 8s 8s'), [], '兩次不一樣，都不算');
  assert.deepEqual(see('8s 8s 8s'), groups('8s 8s 8s'));
  assert.deepEqual(see(''), groups('8s 8s 8s'));
  assert.deepEqual(see('8s 8s 8s|1m 2m 3m'), groups('8s 8s 8s'));
  assert.deepEqual(see('8s 8s 8s|1m 2m 3m'), groups('8s 8s 8s|1m 2m 3m'));
});

test('G9：自己的副露也一樣：多出來的那組要連續兩次讀到；剛按的吃碰槓讀到同一組，一次就算；少了就是少了', () => {
  const at = (/** @type {any} */ intent, own = '') => {
    const memory = memoryOf({ own: { read: groups(own), known: [] }, pending: intent && /** @type {any} */ ({ intent, step: 'main' }) });
    return (/** @type {string} */ text) => { seeMelds(memory, 0, groups(text), 0); return memory.own.read; };
  };
  const see = at(null);
  assert.deepEqual([see('5p 5p 5p'), see('E E E'), see('E E E'), see('5p 5p 5p'), see('')], [[], [], groups('E E E'), groups('E E E'), []]);
  const chow = { type: 'chow', tiles: tiles('6p 7p 8p'), claimed: '7p', choice: { index: 0, of: 1 } };
  for (const [intent, text] of /** @type {[any, string][]} */ ([[{ type: 'pong', tile: 'E' }, 'E E E'], [chow, '6p 7p 8p'], [chow, '6p 8p 7p'], [{ type: 'kong', tile: 'E' }, 'E E E E'], [{ type: 'concealedKong', tile: 'E' }, 'E back back back'], [{ type: 'concealedKong', tile: 'E' }, 'back back back back']])) {
    assert.deepEqual(at(intent, '1s 1s 1s')(`1s 1s 1s|${text}`), groups(`1s 1s 1s|${text}`), text);
    assert.deepEqual(at(intent, '1s 1s 1s')('1s 1s 1s|5p 5p 5p'), groups('1s 1s 1s'), `${text}：讀到別的一組`);
    assert.deepEqual(at(intent, '1s 1s 1s')(`? 1s 1s|${text}`), groups(`1s 1s 1s|${text}`), `${text}：別組這次剛好認錯，也不能拖慢`);
  }
  assert.deepEqual(at({ type: 'addedKong', tile: 'E' }, 'E E E')('E E E E'), groups('E E E E'), '碰變成槓');
  assert.deepEqual(at({ type: 'addedKong', tile: 'E' }, '1s 1s 1s|E E E')('? 1s 1s|E E E E'), groups('1s 1s 1s|E E E E'));
  assert.deepEqual(at(chow, '1s 1s 1s|6p 7p 8p')('? 1s 1s|6p 7p 8p|6p 7p 8p'), groups('1s 1s 1s|6p 7p 8p|6p 7p 8p'), '兩組一樣的順子');
  assert.deepEqual(at(null, 'E E E')('E E E E'), groups('E E E'));
});

test('G9：碰變成槓：換掉原本那組，不會兩組都留', () => {
  const pong = groups('5p 5p 5p'), kong = groups('5p 5p 5p 5p');
  assert.deepEqual(stick(pong, kong, pong), pong, '第一次讀到槓還不算');
  assert.deepEqual(stick(pong, kong, kong), kong);
});

test('G9：已經是槓，之後兩次都只看到三張：還是一組槓', () => {
  const pong = groups('5p 5p 5p'), kong = groups('5p 5p 5p 5p');
  assert.deepEqual(stick(kong, pong, pong), kong);
});

test('G9：兩組一樣的順子：第二組也要讀到兩次才算', () => {
  const one = groups('1m 2m 3m'), two = groups('1m 2m 3m|1m 2m 3m');
  assert.deepEqual(stick(two, one, one), two, '只增不減');
  assert.deepEqual(stick(one, two, two), two);
  assert.deepEqual(stick(one, two, one), one, '第二組只讀到一次');
});

// ── G10 吃碰後的手牌 ──
const BEFORE_CHOW = tiles('1m 2m 3m 4m 5m 6m 2p 3p 4p 6p 7p 6s 7s 8s C C'), REST = tiles('1m 2m 3m 4m 5m 6m 2p 3p 4p 6s 7s 8s C C');
/** 用 6、7 筒吃 8 筒 @param {number} [at] @returns {import('../../src/live/memory.js').Claim} */
const chow8p = (at = 0) => ({ kind: 'chow', claimed: '8p', tiles: tiles('6p 7p 8p'), rest: restAfterClaim(BEFORE_CHOW, tiles('6p 7p 8p'), '8p'), at, confirmed: true });

test('G10：吃 8 筒後只讀到 6 條與紅中：用吃之前的手牌推算，電腦看得到整副牌', () => {
  const memory = memoryOf({ claim: chow8p() }), state = table({ hand: '6s C', drawn: 'C' });
  assert.deepEqual(memory.claim?.rest, REST);
  /** @type {any} */
  let got = null;
  const { intent } = run(state, memory, { now: 800, brain: brainOf({ turn: (v) => { got = v; return discard('6s'); } }) });
  assert.deepEqual([got.hand, got.drawn, got.melds, got.source], [REST.slice(0, 13), 'C', 1, 'rest']);
  assert.deepEqual(intent, discard('6s'));
});

test('G10：碰扣掉兩張一樣的；用掉的牌不在手上就推不出來', () => {
  assert.deepEqual(restAfterClaim(tiles('C C C 1m'), tiles('C C C'), 'C'), tiles('1m C'));
  assert.equal(restAfterClaim(tiles('1m 2m 3m'), tiles('6p 7p 8p'), '8p'), null);
});

test('G10：手牌讀得全、已經打出去、沒吃碰、或超過 15 秒：不推算，以畫面為準', () => {
  const whole = REST.slice(0, 13);
  assert.equal(afterClaimHand(whole, 'C', chow8p(), 800), null);
  assert.equal(afterClaimHand(REST, '', chow8p(), 800), null, '最右邊那張還沒移到摸牌的位置');
  assert.equal(afterClaimHand(whole, '', chow8p(), 800), null, '剛打出去');
  assert.equal(afterClaimHand(tiles('6s C'), 'C', null, 800), null);
  assert.equal(afterClaimHand(tiles('6s C'), 'C', chow8p(), 15000), null);
  assert.ok(afterClaimHand(tiles('6s C'), 'C', chow8p(), 14999));
  assert.ok(afterClaimHand(['?', ...whole.slice(1)], 'C', chow8p(), 800), '張數對但有認不出的，還是要推算');
});

test('G10：剛好少讀三張（張數看起來合理）：跟推算的張數不同，還是讀不全', () => {
  assert.deepEqual(afterClaimHand(REST.slice(3, 13), 'C', chow8p(), 800), { hand: REST.slice(0, 13), drawn: 'C' });
});

// ── G11 底台 ──
test('G11：這桌是 120 底 60 台：不按「再玩一局」；結算畫面看不到底台就用記得的', () => {
  const { intent, changed } = run(off('matchEnd', 'again', [120, 60]), memoryOf({ stakes: { base: 100, perTai: 50 } }));
  assert.equal(intent.type, 'wait');
  assert.deepEqual(changed.map((c) => c.id), ['G11']);
  assert.equal(run(off('matchEnd', 'again'), memoryOf({ stakes: { base: 120, perTai: 60 } })).intent.type, 'wait');
  assert.equal(run(off('matchEnd', 'again'), memoryOf()).intent.type, 'wait', '不知道底台就不按');
});

test('G11：選桌只找到 1000/500 那一列、看不出底台、或沒找到：不點', () => {
  assert.equal(run(pickRow([1000, 500]), memoryOf()).intent.type, 'wait');
  assert.equal(run(pickRow([100, 60]), memoryOf()).intent.type, 'wait', '底對台不對也不行');
  assert.equal(run(pickRow(), memoryOf()).intent.type, 'wait');
  assert.equal(run(off('pick', ''), memoryOf()).intent.type, 'wait');
});

test('G11：底台對就照按；大廳的「自選底台」還沒選桌，不擋', () => {
  assert.deepEqual(run(off('matchEnd', 'again', [100, 50]), memoryOf()).intent, AGAIN);
  assert.deepEqual(run(off('matchEnd', 'again'), memoryOf({ stakes: { base: 100, perTai: 50 } })).intent, AGAIN);
  assert.deepEqual(run(pickRow([100, 50]), memoryOf()).intent, { ...PICK, stakes: { base: 100, perTai: 50 } });
  assert.deepEqual(run(off('lobby', 'pickTable'), memoryOf()).intent, PICK);
  const play = drop('E');
  assert.equal(g11.apply(play, view({ hand: TO_READY, drawn: 'E', stakes: [120, 60] }), memoryOf(), SETTINGS), play, '已經在打的這局照打');
});

test('G11：底台不對、結算頁又有「返回」：回去重新選桌，不用等人手動換', () => {
  const { intent, changed } = run(off('matchEnd', 'again back', [500, 200]), memoryOf());
  assert.deepEqual([intent, changed.map((c) => c.id)], [{ type: 'back' }, ['G11']]);
  assert.deepEqual(run(off('matchEnd', 'again back', [100, 50]), memoryOf()).intent, AGAIN);
});

test('G11：能打多大就打多大：打完一律回去重新挑，不管剛才打多大，都不直接按「再玩一局」', () => {
  for (const stakes of /** @type {[number, number][]} */ ([[100, 50], [1000, 500]])) {
    assert.deepEqual(run(off('matchEnd', 'again back', stakes), memoryOf(), { stakes: 'max' }).intent, { type: 'back' });
    assert.equal(run(off('matchEnd', 'again', stakes), memoryOf(), { stakes: 'max' }).intent.type, 'wait', '找不到「返回」也不能改按「再玩一局」');
  }
});

test('G11：結算頁有「玩大局」：能打多大就打多大時直接按它；固定底台時不按', () => {
  const end = () => off('matchEnd', 'again back bigger', [100, 50]), memory = memoryOf();
  assert.deepEqual(run(end(), memory, { stakes: 'max' }).intent, { type: 'bigger' });
  assert.deepEqual(run(end(), memoryOf()).intent, AGAIN);
  memory.waits.bigger = 1000;
  assert.deepEqual(run(end(), memory, { stakes: 'max', now: 8000 }).intent, { type: 'bigger' }, '還沒反應：再按');
  assert.deepEqual(run(end(), memory, { stakes: 'max', now: 9000 }).intent, { type: 'back' }, '按了 8 秒還在結算頁：進不去，改回去自己挑');
});

// ── G12 付費鈕 ──
/** 促銷彈窗：關閉鈕在 (800, 50)，付費鈕中心在 x @param {number} x @param {{w:number, h:number}} [size] @returns {TableState} */
const promo = (x, size) => ({ ...off('popup', 'close'), buttons: [...lit('close'), { action: 'buy', lit: true, x, y: 50, score: 1, ...(size ? { size } : {}) }] });

test('G12：要點的地方落在付費鈕裡：整個不點', () => {
  const size = { w: 100, h: 40 };
  assert.equal(g12.apply([{ x: 800, y: 50 }], promo(800, size)), null);
  assert.equal(g12.apply([{ x: 800, y: 50 }], promo(750, size)), null, '邊緣也算');
  assert.equal(g12.apply([{ x: 100, y: 50 }, { x: 800, y: 50 }], promo(800, size)), null, '點兩下的只要有一下碰到就不點');
  assert.equal(g12.apply([{ x: 800, y: 50 }], promo(100)), null, '不知道付費鈕多大：什麼都不點');
});

test('G12：關閉鈕在付費鈕外面、或沒有付費鈕：照點；找不到位置還是找不到', () => {
  const clicks = [{ x: 800, y: 50 }];
  assert.equal(g12.apply(clicks, promo(749, { w: 100, h: 40 })), clicks);
  assert.equal(g12.apply(clicks, off('popup', 'close')), clicks);
  assert.equal(g12.apply(null, promo(800, { w: 100, h: 40 })), null);
});

test('G12：主控真的有擋：促銷彈窗的付費鈕不按，正常的關閉鈕照按', async () => {
  for (const [x, clicked] of /** @type {[number, number[]][]} */ ([[800, []], [500, [X.close]]])) {
    const fake = fakeTable({ look: () => promo(x, { w: 100, h: 40 }) }), c = createController({ adapter: fake.adapter, io: fake.io, brain: brainOf() });
    await runFor(c, fake, 1200);
    assert.deepEqual(fake.clicks.map((k) => k.x), clicked);
  }
});

// ── G13 截圖失敗 ──
/** 前 n 次截圖會失敗 @param {number} n */
const flaky = (n) => async () => { if (n-- > 0) throw new Error('視窗縮小了'); return 'ok'; };

test('G13：視窗縮小、截圖連續失敗：每 2 秒再試，只在第一次失敗與恢復時各記一筆', async () => {
  /** @type {number[]} */
  const slept = [];
  /** @type {string[]} */
  const said = [];
  const got = await g13.withRetry(flaky(3), { sleep: async (ms) => { slept.push(ms); }, log: (t) => { said.push(t); } });
  assert.equal(got, 'ok');
  assert.deepEqual(slept, [2000, 2000, 2000]);
  assert.equal(said.length, 2);
  assert.match(said[0], /視窗縮小了/);
});

test('G13：截圖正常：不等、不記', async () => {
  const fail = () => assert.fail('不該等，也不該記');
  assert.equal(await g13.withRetry(flaky(0), { sleep: fail, log: fail }), 'ok');
});

test('G13：主控遇到截圖失敗不會當掉，恢復後照打', async () => {
  const fake = fakeTable({ look: () => table({ hand: TO_READY, drawn: 'N', wall: 50 }) }), capture = fake.io.capture;
  let fails = 2;
  fake.io.capture = async () => { if (fails-- > 0) throw new Error('視窗縮小了'); return capture(); };
  const c = createController({ adapter: fake.adapter, io: fake.io, brain: brainOf({ turn: () => drop('N') }) });
  await c.tick();
  await c.tick();
  assert.equal(fake.clicks[0].x, 2000);
  assert.ok(fake.clicks[0].at >= 5000);
});

// ── G14 寄幣下限 ──
test('G14：寄幣低於下限：不按再玩一局，也不選桌', () => {
  const memory = memoryOf({ coins: 999, stakes: { base: 100, perTai: 50 } });
  const { intent, changed } = run(off('matchEnd', 'again'), memory, { minCoins: 1000 });
  assert.equal(intent.type, 'wait');
  assert.deepEqual(changed.map((c) => c.id), ['G14']);
  assert.equal(run(off('lobby', 'pickTable'), memory, { minCoins: 1000 }).intent.type, 'wait');
  assert.equal(run(pickRow([100, 50]), memory, { minCoins: 1000 }).intent.type, 'wait');
  for (const buttons of ['again back', 'again back bigger']) assert.equal(run(off('matchEnd', buttons), memory, { minCoins: 1000, stakes: 'max' }).intent.type, 'wait', '停在結算頁，不進下一桌');
});

test('G14：剛好等於下限、沒設下限、或這局還沒打完：不擋', () => {
  const v = view({}), o = set({ minCoins: 1000 }), play = drop('E');
  assert.equal(g14.apply(AGAIN, v, memoryOf({ coins: 1000 }), o), AGAIN);
  assert.equal(g14.apply(AGAIN, v, memoryOf({ coins: null }), set({ minCoins: 0 })), AGAIN);
  assert.equal(g14.apply(AGAIN, v, memoryOf({ coins: 0 }), set({ minCoins: 0 })), AGAIN);
  assert.equal(g14.apply(play, v, memoryOf({ coins: 0 }), o), play);
});

test('G14：設了下限卻還沒讀到寄幣：不能當作夠，先不進下一桌', () => {
  assert.equal(g14.apply(AGAIN, view({}), memoryOf(), set({ minCoins: 1000 }))?.type, 'wait');
});

test('G14：結算頁的寄幣比牌桌上記的新：照新的算', () => {
  const o = set({ minCoins: 1000 }), v = view({});
  assert.equal(g14.apply(AGAIN, v, memoryOf({ coins: 1200, purse: 900 }), o)?.type, 'wait', '最後一局輸掉了');
  assert.equal(g14.apply(AGAIN, v, memoryOf({ coins: 900, purse: 1200 }), o), AGAIN);
});

// ── G15 取消代打 ──
test('G15：被切成代打：不管現在輪到誰，先按「取消代打」', () => {
  const cancel = { type: 'cancelAuto' };
  assert.deepEqual(run(table({ hand: TO_READY, drawn: 'N', buttons: 'cancelAuto' }), memoryOf(), { brain: brainOf({ turn: () => drop('N') }) }).intent, cancel);
  assert.deepEqual(run(table({ hand: TO_READY, buttons: 'cancelAuto' }), memoryOf()).intent, cancel, '等別人時也要按');
  assert.deepEqual(run(table({ hand: '6s C', drawn: 'C', buttons: 'cancelAuto' }), memoryOf()).intent, cancel, '手牌讀不清楚時也要按');
});

test('G15：沒有「取消代打」、或鈕沒亮：照原本的做', () => {
  const play = drop('N'), v = view({ hand: TO_READY, drawn: 'N' });
  assert.equal(g15.apply(play, v, memoryOf(), SETTINGS), play);
  const dark = view({ hand: TO_READY, drawn: 'N', buttons: 'cancelAuto' });
  for (const b of dark.state.buttons ?? []) b.lit = false;
  assert.equal(g15.apply(play, dark, memoryOf(), SETTINGS), play);
});

test('G8 一局最多能摸幾張由規則包給：台灣 144 − 64 − 16 留牌，多留 4 張', () => {
  const most = LIVE_GAMES.taiwan.mostDraws;
  assert.equal(most, 68);
  assert.equal(wallGrew({ wall: 60, last: null, discards: 8, most }), false);
  assert.equal(wallGrew({ wall: 60, last: null, discards: 9, most }), true);
  assert.throws(() => liveGame('nope'), /還不會看畫面打這種麻將/);
});
