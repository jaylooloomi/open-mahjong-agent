// @ts-check
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Advisor, sameState } from '../../src/assist/taiwan/advisor.js';
import { createRules } from '../../src/core/taiwan/rules.js';
import { kindFromLabel, kindOf } from '../../src/core/tiles.js';

const EMPTY = '·';
/** @param {Record<string, string>} marks */
const screen = (marks) => /** @type {any} */ ({
  hand: ['1m', '2m', '3m', '3m'], drawn: null, melds: [[], [], [], []], flowers: [[], [], [], []], rivers: [[], [], [], []],
  pop: { position: 1, label: '1p' }, minScore: 1,
  marks: { 'btn.chow': '吃-', 'btn.pong': '碰-', 'btn.kong': '槓-', 'btn.ready': '聽-', 'btn.win': '胡-', cancel: EMPTY, ...marks },
});

test('Advisor：搶槓（胡鈕發光認成暗的、只有取消亮）建議胡', () => {
  const a = new Advisor(/** @type {any} */ (null));
  assert.equal(a.decide(screen({ cancel: '取消' }))?.action.type, 'ron');
});

test('Advisor：胡鈕亮著但手牌認不準、算不出能胡時，照畫面建議胡', () => {
  const a = new Advisor(/** @type {any} */ (null));
  assert.equal(a.decide(screen({ 'btn.win': '胡', cancel: '取消' }))?.action.type, 'ron');
});

test('Advisor：輪到你時槓鈕沒亮，就不建議槓', () => {
  const a = new Advisor(/** @type {any} */ (null));
  const s = { ...screen({}), pop: null, hand: ['1m', '1m', '1m', '1m', '2p', '3p', '4p', '5s', '6s', '7s', '8s', '8s', '9p', 'E', 'E', 'E'], drawn: 'S' };
  for (let i = 0; i < 3; i++) a.tracker.update(s);
  const d = a.decide(s);
  assert.ok(d && d.action.type !== 'concealedKong', JSON.stringify(d?.action));
});

test('Advisor：剛吃碰完，規則不准打的牌（畫面上是灰的，點了沒反應）不建議打', () => {
  const a = new Advisor(/** @type {any} */ (null));
  const s = { ...screen({}), pop: null, hand: ['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '1p', '1p', '2s', '3s', 'E', 'E', 'N'], drawn: 'F' };
  for (let i = 0; i < 3; i++) a.tracker.update(s);
  const d = a.decide(s);
  assert.ok(d && d.action.type === 'discard');
  const banned = kindOf(/** @type {any} */ (d.action).tile);
  a.tracker.myClaim = { kind: 'pong', claimed: banned, base: banned };
  const d2 = a.decide(s);
  assert.ok(d2 && d2.action.type === 'discard' && kindOf(/** @type {any} */ (d2.action).tile) !== banned);
});

test('Advisor：別人打的牌能不能碰、輪到你能不能報聽，都照給的規則', () => {
  const options = (/** @type {any} */ s, /** @type {any} */ rules) => {
    const a = new Advisor(/** @type {any} */ (null), { rules: createRules(rules) });
    a.tracker.update(s);
    a.tracker.drawable = 10;
    return (a.decide(s)?.request.options ?? []).map((o) => (o.type === 'discard' && o.ready ? 'ready' : o.type));
  };
  const claim = { ...screen({ 'btn.pong': '碰', cancel: '取消' }), hand: ['1m', '2m', '3m', '4m', '5m', '6m', '1p', '1p', '7s', '8s', '9s', '3p', '5p', 'E', 'E', 'N'] };
  assert.ok(options(claim, {}).includes('pong'));
  assert.ok(!options(claim, { endgameClaimLimit: 10 }).includes('pong'), '剩 10 張以下不能吃碰的網站');
  const turn = { ...screen({}), pop: null, hand: ['1m', '2m', '3m', '4m', '5m', '6m', '7m', '8m', '9m', '1p', '2p', '3p', '4s', '5s', 'E', 'E'], drawn: 'N' };
  assert.ok(options(turn, {}).includes('ready'));
  assert.ok(!options(turn, { allowReady: false }).includes('ready'));
});

test('sameState：連莊字、圈風字跳動不影響「畫面穩定」，按鈕變了就不穩定', () => {
  const base = screen({});
  const s1 = { ...base, marks: { ...base.marks, streak2: '1', 'round.wind': '東' } };
  const s2 = { ...base, marks: { ...base.marks, streak2: EMPTY, 'round.wind': '南' } };
  assert.equal(sameState(s1, s2), true);
  assert.equal(sameState(s1, { ...s1, marks: { ...s1.marks, cancel: '取消' } }), false);
});

test('Advisor：槓鈕亮著、剛摸那張停在摸牌動畫認不到時，從碰過的牌推回摸到第四張，給出加槓的選項', () => {
  const a = new Advisor(/** @type {any} */ (null));
  const s = {
    ...screen({ 'btn.kong': '槓', cancel: '取消' }), pop: null, drawn: null,
    hand: ['4m', '5m', '6m', '3p', '4p', '5p', '6p', '7p', 'W', 'W'],
    melds: [[['N', 'N', 'N'], ['F', 'F', 'F']], [], [], []],
  };
  for (let i = 0; i < 3; i++) a.tracker.update(s);
  const d = a.decide(s);
  assert.ok(d, '要給建議');
  assert.ok(d.request.options.some((o) => o.type === 'addedKong' && o.kind === kindFromLabel('N')), JSON.stringify(d.request.options));
});

test('sameState：牌河某一格認到的牌在跳（被動畫壓到）不算不穩定，張數變了才算', () => {
  const base = screen({});
  const a = { ...base, rivers: [[], [], [], ['W', '1p', '4p']] };
  assert.equal(sameState(a, { ...a, rivers: [[], [], [], ['W', '3m', '4p']] }), true);
  assert.equal(sameState(a, { ...a, rivers: [[], [], [], ['W', '1p', '4p', 'E']] }), false);
});

test('Tracker：畫面寫了自己的門風（seat.wind），四家門風以它為準、不從莊家推', () => {
  const a = new Advisor(/** @type {any} */ (null));
  const s = { ...screen({}), pop: null, hand: ['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '1p', '1p', '2s', '3s', 'E', 'E', 'N'], drawn: 'F' };
  s.marks = { ...s.marks, dealer2: '莊', 'seat.wind': '東' };
  a.tracker.update(s);
  const seats = a.tracker.observation().seats;
  assert.deepEqual(seats.map((x) => x.wind), [0, 1, 2, 3]);
  assert.equal(seats[2].isDealer, true);
});

test('Tracker：畫面沒寫門風、圈風：門風照莊家推，圈風沿用上次的，不能當成「東」', () => {
  const a = new Advisor(/** @type {any} */ (null));
  const s = { ...screen({}), pop: null, hand: ['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '1p', '1p', '2s', '3s', 'E', 'E', 'N'], drawn: 'F' };
  a.tracker.update({ ...s, marks: { counter: '50', dealer2: '莊', 'round.wind': '南' } });
  a.tracker.update({ ...s, marks: { counter: '50', dealer2: '莊' } });
  const o = a.tracker.observation();
  assert.deepEqual(o.seats.map((x) => x.wind), [2, 3, 0, 1]);
  assert.equal(o.match.roundWind, 1);
});

test('Tracker：畫面讀到底台（rules.base／rules.perTai）就覆蓋，沒讀到用 DEFAULT_RULES', async () => {
  const { DEFAULT_RULES } = await import('../../src/core/taiwan/rules.js');
  const a = new Advisor(/** @type {any} */ (null));
  const s = { ...screen({}), pop: null, hand: ['1m', '2m', '3m', '4p', '5p', '6p', '7s', '8s', '9s', '1p', '1p', '2s', '3s', 'E', 'E', 'N'], drawn: 'F' };
  a.tracker.update(s);
  let m = a.tracker.observation().match;
  assert.equal(m.base, DEFAULT_RULES.base);
  assert.equal(m.perTai, DEFAULT_RULES.perTai);
  a.tracker.update({ ...s, marks: { ...s.marks, 'rules.base': '120', 'rules.perTai': '60' } });
  m = a.tracker.observation().match;
  assert.equal(m.base, 120);
  assert.equal(m.perTai, 60);
  a.tracker.update({ ...s, marks: { ...s.marks, 'rules.base': 'x' } });
  assert.equal(a.tracker.observation().match.base, 120);
});
